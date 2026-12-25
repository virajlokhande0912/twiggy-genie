import bcrypt from 'bcryptjs'
import { createHash, randomBytes } from 'node:crypto'
import type { Database } from './db.js'
import { Problem } from './domain.js'

export type ResetDelivery = (email: string, url: string) => Promise<void>
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

export function resendDelivery(key: string | undefined, from: string | undefined): ResetDelivery | undefined {
  if (!key || !from) return
  return async (email, url) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(5000),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [email], subject: 'Reset your Twiggy Genie password',
        text: 'Open this link within 30 minutes to reset your password: ' + url + '\n\nIf you did not request a reset, you can ignore this email.' }),
    })
    if (!response.ok) throw new Error('Password reset delivery failed.')
  }
}

export async function requestReset(db: Database, origin: string, email: string, deliver: ResetDelivery) {
  const [user] = await db.query<{ id: string }>('SELECT id FROM users WHERE email=$1 AND password_hash IS NOT NULL', [email])
  if (!user) return
  const token = randomBytes(32).toString('base64url')
  const hashed = digest(token)
  await db.query(`INSERT INTO password_resets(user_id,digest,expires_at) VALUES ($1,$2,now()+interval '30 minutes')
    ON CONFLICT(user_id) DO UPDATE SET digest=EXCLUDED.digest,expires_at=EXCLUDED.expires_at`, [user.id, hashed])
  try { await deliver(email, new URL('/#reset/' + token, origin).toString()) }
  catch {
    await db.query('DELETE FROM password_resets WHERE user_id=$1 AND digest=$2', [user.id, hashed])
    console.error(JSON.stringify({ code: 'PASSWORD_RESET_DELIVERY_FAILED' }))
  }
}

export async function resetPassword(db: Database, token: string, password: string) {
  const hashed = digest(token)
  const invalid = () => new Problem('INVALID_RESET', 'This reset link is invalid or expired. Request a new one.')
  if (!(await db.query('SELECT 1 FROM password_resets WHERE digest=$1 AND expires_at>now()', [hashed])).length) throw invalid()
  const hash = await bcrypt.hash(password, 12)
  await db.transaction(async sql => {
    const [request] = await sql.query<{ user_id: string }>('DELETE FROM password_resets WHERE digest=$1 AND expires_at>now() RETURNING user_id', [hashed])
    if (!request) throw invalid()
    await sql.query('UPDATE users SET password_hash=$2 WHERE id=$1', [request.user_id, hash])
    await sql.query('DELETE FROM sessions WHERE user_id=$1', [request.user_id])
  })
}
