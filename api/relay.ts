import express from 'express'
import { makeApp } from '../server/app.js'
import { database } from '../server/db.js'
import { resendDelivery } from '../server/password-reset.js'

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
  const speed = Number(process.env.SIMULATION_SPEED || 1)
  return makeApp(db, {
    secret: JWT_SECRET, origin, mcpUrl: `${origin}/mcp`, secure: true, proxyHops: 1,
    model: GENIE_MODEL, googleKey: GOOGLE_GENERATIVE_AI_API_KEY,
    simulationSpeed: Number.isFinite(speed) && speed >= 1 && speed <= 120 ? speed : 1,
    deliverReset: resendDelivery(process.env.RESEND_API_KEY, process.env.PASSWORD_RESET_FROM),
  })
}

let ready: ReturnType<typeof initialize> | undefined
app.use(async (req, res, next) => {
  try {
    const path = new URL(req.url, 'http://twiggy.internal')
    if (path.pathname === '/api/relay') {
      const target = path.searchParams.get('twiggy_path')
      if (!target || !/^(?:mcp|health|api\/[A-Za-z0-9/_-]+)$/.test(target)) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } })
        return
      }
      path.pathname = `/${target}`
    }
    path.searchParams.delete('twiggy_path')
    path.searchParams.delete('path')
    req.url = path.pathname + path.search
    const core = await (ready ??= initialize())
    core(req, res, next)
  } catch {
    ready = undefined
    res.status(503).json({ error: { code: 'STARTUP_UNAVAILABLE', message: 'Twiggy is waiting for its production configuration.' } })
  }
})

export default app
