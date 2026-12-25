import { randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'
import { makeApp } from './app.js'
import { database, migrate } from './db.js'
import { resendDelivery } from './password-reset.js'

const env = z.object({
  NODE_ENV: z.string().optional(), PORT: z.coerce.number().int().min(1).max(65535).default(4173),
  HOST: z.string().optional(), APP_ORIGIN: z.url().optional(), JWT_SECRET: z.string().min(32).optional(),
  DATABASE_URL: z.url().optional(), LOCAL_DATABASE_DIR: z.string().default('.local/postgres'),
  DATABASE_SCHEMA: z.enum(['public', 'twiggy']).default('public'),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(), GENIE_MODEL: z.string().optional(),
  CONFIRMATION_SECONDS: z.coerce.number().int().min(20).max(900).default(300),
  SIMULATION_SPEED: z.coerce.number().min(1).max(120).default(60),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
}).parse(Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== '')))
const production = env.NODE_ENV === 'production'
if (production && (!env.DATABASE_URL || !env.JWT_SECRET || !env.APP_ORIGIN?.startsWith('https://'))) {
  throw new Error('Production requires DATABASE_URL, a 32+ character JWT_SECRET, and a public HTTPS APP_ORIGIN.')
}
if (!env.DATABASE_URL) await mkdir(dirname(env.LOCAL_DATABASE_DIR), { recursive: true })
const privateSchema = Boolean(env.DATABASE_URL && env.DATABASE_SCHEMA === 'twiggy')
const db = await database(env.DATABASE_URL, env.LOCAL_DATABASE_DIR, privateSchema)
await migrate(db, privateSchema)
const origin = new URL(env.APP_ORIGIN || `http://localhost:${env.PORT}`).origin
const app = makeApp(db, {
  secret: env.JWT_SECRET ?? randomBytes(32), origin, mcpUrl: `http://127.0.0.1:${env.PORT}/mcp`,
  secure: production, proxyHops: env.TRUST_PROXY_HOPS, confirmationSeconds: env.CONFIRMATION_SECONDS,
  simulationSpeed: env.SIMULATION_SPEED, model: env.GENIE_MODEL, googleKey: env.GOOGLE_GENERATIVE_AI_API_KEY,
  deliverReset: resendDelivery(process.env.RESEND_API_KEY, process.env.PASSWORD_RESET_FROM),
})
const cleanup = setInterval(() => {
  void db.transaction(async sql => {
    await sql.query('DELETE FROM users WHERE evaluator_until < now()')
    await sql.query('DELETE FROM sessions WHERE expires_at < now()')
    await sql.query("DELETE FROM confirmations WHERE expires_at < now()-interval '1 day'")
  }).catch(() => console.error(JSON.stringify({ code: 'CLEANUP_FAILED' })))
}, 15 * 60_000)
cleanup.unref()
const server = app.listen(env.PORT, env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1'), () =>
  console.log(JSON.stringify({ event: 'listening', origin })),
)
function shutdown() {
  clearInterval(cleanup)
  server.close(() => { void db.close() })
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
