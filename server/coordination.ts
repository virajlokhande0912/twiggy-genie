import { randomUUID } from 'node:crypto'
import type { Database } from './db.js'
import { Problem } from './domain.js'

export async function acquireTurn(db: Database, userId: string) {
  const lease = randomUUID()
  const rows = await db.query(`INSERT INTO agent_leases VALUES ($1, $2, now() + interval '80 seconds')
    ON CONFLICT (user_id) DO UPDATE SET lease_id = EXCLUDED.lease_id, expires_at = EXCLUDED.expires_at
    WHERE agent_leases.expires_at <= now() RETURNING lease_id`, [userId, lease])
  if (!rows.length) throw new Problem('TURN_IN_PROGRESS', 'Wait for the current Genie response.', 409)
  return () => db.query('DELETE FROM agent_leases WHERE user_id=$1 AND lease_id=$2', [userId, lease])
}

export async function limitRequests(db: Database, scope: string, max: number) {
  const [row] = await db.query<{ hits: number }>(`INSERT INTO request_windows VALUES ($1, date_trunc('minute', now()), 1)
    ON CONFLICT (scope, window_start) DO UPDATE SET hits = request_windows.hits + 1
    WHERE request_windows.hits < $2 RETURNING hits`, [scope, max])
  if (!row) throw new Problem('RATE_LIMIT', 'Please wait before trying again.', 429)
  if (row.hits === 1) {
    await db.query(`DELETE FROM request_windows WHERE (scope,window_start) IN
      (SELECT scope,window_start FROM request_windows WHERE window_start < now() - interval '10 minutes'
       ORDER BY window_start LIMIT 32 FOR UPDATE SKIP LOCKED)`)
  }
}
