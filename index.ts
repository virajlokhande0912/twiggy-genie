import express from 'express'
import { makeApp } from './server/app.js'
import { database } from './server/db.js'

const app = express()
app.disable('x-powered-by')

async function initialize() {
  const { DATABASE_URL, JWT_SECRET, APP_ORIGIN, VERCEL_PROJECT_PRODUCTION_URL, GENIE_MODEL, GOOGLE_GENERATIVE_AI_API_KEY } = process.env
  const host = APP_ORIGIN || (VERCEL_PROJECT_PRODUCTION_URL && `https://${VERCEL_PROJECT_PRODUCTION_URL}`)
  if (!DATABASE_URL || !JWT_SECRET || JWT_SECRET.length < 32 || !host?.startsWith('https://')) {
    throw new Error('Production service configuration is incomplete.')
  }
  const origin = new URL(host).origin
  const db = await database(DATABASE_URL, undefined, true)
  return makeApp(db, {
    secret: JWT_SECRET, origin, mcpUrl: `${origin}/mcp`, secure: true, proxyHops: 1,
    model: GENIE_MODEL, googleKey: GOOGLE_GENERATIVE_AI_API_KEY,
  })
}

let ready: ReturnType<typeof initialize> | undefined
app.use(async (req, res, next) => {
  try {
    const core = await (ready ??= initialize())
    core(req, res, next)
  } catch {
    ready = undefined
    res.status(503).json({ error: { code: 'STARTUP_UNAVAILABLE', message: 'Twiggy is waiting for its production configuration.' } })
  }
})

export default app
