import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { jwtVerify, SignJWT } from 'jose'
import { z } from 'zod'
import type { Database, Sql } from './db.js'
import { evaluatorInput, Problem, profileInput, toPaise, uuid, type Profile } from './domain.js'
import { normalizeAllergens } from './safety.js'

const credentials = z.strictObject({
  email: z.email().max(254).transform(email => email.toLowerCase()),
  password: z.string().min(10).refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Password must fit within 72 UTF-8 bytes.'),
})
export const loginInput = credentials
export const signupInput = credentials.extend({ profile: profileInput })
const forbidden = () => new Problem('UNAUTHENTICATED', 'Sign in with a valid Twiggy session.', 401)
const columns = 'id,name,city,address,lat,lng,diet,allergens,budget_paise,profile_version'
const unusedHash = bcrypt.hash('unregistered-account-password', 12)

export async function getProfile(sql: Sql, id: string, lock = false) {
  const [profile] = await sql.query<Profile>(
    `SELECT ${columns} FROM users WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [id],
  )
  if (!profile) throw forbidden()
  return profile
}
async function cityLocation(sql: Sql, name: string) {
  const [row] = await sql.query<{ city: string; lat: number; lng: number }>(
    'SELECT city,avg(lat) AS lat,avg(lng) AS lng FROM restaurants WHERE lower(city)=lower($1) GROUP BY city', [name],
  )
  if (!row) throw new Problem('INVALID_CITY', 'Choose a city from the Twiggy catalogue.')
  return row
}
export async function estimateLocation(sql: Sql, profile: Profile, city = profile.city) {
  if (profile.city.toLowerCase() === city.toLowerCase() && profile.lat !== null && profile.lng !== null) return profile
  return { ...profile, ...await cityLocation(sql, city) }
}
export async function updateProfile(db: Database, id: string, profile: z.infer<typeof profileInput>) {
  return db.transaction(async sql => {
    await getProfile(sql, id, true)
    const { city } = await cityLocation(sql, profile.city)
    await sql.query(`UPDATE users SET name=$2,city=$3,address=$4,lat=$5,lng=$6,diet=$7,allergens=$8,
      budget_paise=$9,profile_version=profile_version+1 WHERE id=$1`, [
      id, profile.name, city, profile.address, profile.lat ?? null, profile.lng ?? null, profile.diet,
      normalizeAllergens(profile.allergens), profile.budget == null ? null : toPaise(profile.budget),
    ])
    return getProfile(sql, id)
  })
}

export class Auth {
  readonly key: Uint8Array
  constructor(readonly db: Database, secret: string | Uint8Array) {
    this.key = typeof secret === 'string' ? new TextEncoder().encode(secret) : secret
  }
  async issue(sql: Sql, id: string, seconds: number) {
    const session = randomUUID()
    const expires = Math.floor(Date.now() / 1000) + seconds
    await sql.query('INSERT INTO sessions VALUES ($1,$2,$3)', [session, id, new Date(expires * 1000)])
    return new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setIssuer('twiggy-genie')
      .setAudience('twiggy-commerce').setSubject(id).setJti(session).setIssuedAt().setExpirationTime(expires).sign(this.key)
  }
  async verify(token?: string) {
    if (!token || token.length > 2048) throw forbidden()
    let claims
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'], issuer: 'twiggy-genie', audience: 'twiggy-commerce', requiredClaims: ['exp', 'sub', 'jti'],
      })
      claims = { id: uuid.parse(payload.sub), session: uuid.parse(payload.jti) }
    } catch {
      throw forbidden()
    }
    const [session] = await this.db.query('SELECT id FROM sessions WHERE id=$1 AND user_id=$2 AND expires_at>now()', [
      claims.session, claims.id,
    ])
    if (!session) throw forbidden()
    return { ...claims, token }
  }
  async signup(input: z.infer<typeof signupInput>) {
    const hash = await bcrypt.hash(input.password, 12)
    return this.db.transaction(async sql => {
      const profile = input.profile
      const { city } = await cityLocation(sql, profile.city)
      const id = randomUUID()
      const inserted = await sql.query(`INSERT INTO users
        (id,email,password_hash,name,city,address,lat,lng,diet,allergens,budget_paise)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (email) DO NOTHING RETURNING id`, [
        id, input.email, hash, profile.name, city, profile.address, profile.lat ?? null, profile.lng ?? null,
        profile.diet, normalizeAllergens(profile.allergens), profile.budget == null ? null : toPaise(profile.budget),
      ])
      if (!inserted.length) throw new Problem('EMAIL_IN_USE', 'An account already uses this email.', 409)
      await sql.query('INSERT INTO carts (id,user_id) VALUES ($1,$2)', [randomUUID(), id])
      return { token: await this.issue(sql, id, 86400), profile: await getProfile(sql, id) }
    })
  }
  async login(input: z.infer<typeof credentials>) {
    const [row] = await this.db.query<{ id: string; password_hash: string }>(
      'SELECT id,password_hash FROM users WHERE email=$1', [input.email],
    )
    if (!await bcrypt.compare(input.password, row?.password_hash ?? await unusedHash) || !row) throw forbidden()
    return this.db.transaction(async sql => {
      const [current] = await sql.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id=$1 FOR UPDATE', [row.id])
      if (!current || current.password_hash !== row.password_hash) throw forbidden()
      return { token: await this.issue(sql, row.id, 86400), profile: await getProfile(sql, row.id) }
    })
  }
  async evaluator(input: z.infer<typeof evaluatorInput>) {
    return this.db.transaction(async sql => {
      const location = await cityLocation(sql, input.city)
      await sql.query(`DELETE FROM users WHERE id IN (
        SELECT id FROM users WHERE evaluator_until < now()
        ORDER BY evaluator_until LIMIT 32 FOR UPDATE SKIP LOCKED
      )`)
      const id = randomUUID()
      await sql.query(`INSERT INTO users (id,name,city,address,lat,lng,diet,allergens,budget_paise,evaluator_until)
        VALUES ($1,'Evaluator',$2,$3,$4,$5,$6,$7,$8,now()+interval '2 hours')`, [
        id, location.city, `Simulated delivery, ${location.city}`, location.lat, location.lng,
        input.diet, normalizeAllergens(input.allergens), input.budget == null ? null : toPaise(input.budget),
      ])
      await sql.query('INSERT INTO carts (id,user_id) VALUES ($1,$2)', [randomUUID(), id])
      return await this.issue(sql, id, 7200)
    })
  }
  async logout(id: string, session: string) {
    await this.db.query('DELETE FROM sessions WHERE id=$1 AND user_id=$2', [session, id])
  }
}
