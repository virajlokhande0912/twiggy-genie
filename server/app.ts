import express, { type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { z } from 'zod'
import { Agent, conversation } from './agent.js'
import { Auth, getProfile, loginInput, signupInput, updateProfile } from './auth.js'
import { menu, restaurantById, restaurantCard, search } from './catalogue.js'
import { Commerce, highValueAcknowledgement } from './commerce.js'
import type { Database } from './db.js'
import { cartInput, evaluatorInput, filterInput, problem, Problem, profileInput, restaurantId, uuid } from './domain.js'
import { handleMcp } from './mcp.js'

type Config = {
  secret: string | Uint8Array; origin: string; mcpUrl: string; secure?: boolean; proxyHops?: number
  now?: () => Date; confirmationSeconds?: number; simulationSpeed?: number; model?: string; googleKey?: string
}
const cookie = 'twiggy_session'
const checkout = z.strictObject({ confirmationId: uuid, highValueAcknowledgement: z.literal(highValueAcknowledgement).optional() })
const chat = z.strictObject({ conversationId: uuid.optional(), text: z.string().trim().min(1).max(2000) })
const approve = z.strictObject({ confirmationId: uuid, highValue: z.boolean().default(false) })

function token(req: Request, bearerOnly = false) {
  const header = req.get('authorization')
  if (header !== undefined) return /^Bearer ([^\s]+)$/i.exec(header)?.[1]
  if (!bearerOnly) return /(?:^|;\s*)twiggy_session=([^;\s]+)/.exec(req.get('cookie') ?? '')?.[1]
}
function events(res: Response) {
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no',
  }).flushHeaders()
  return (name: string, value: unknown) => {
    if (!res.writableEnded && !res.destroyed) res.write(`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`)
  }
}
function filters(query: Request['query']) {
  return filterInput.parse(Object.fromEntries(Object.entries(query).map(([key, value]) => {
    if (typeof value !== 'string') throw new Problem('INVALID_INPUT', 'Use one value per filter.')
    if (['openOnly', 'jain'].includes(key)) return [key, value === 'true' ? true : value === 'false' ? false : value]
    if (key === 'allergens') return [key, value.split(',').filter(Boolean)]
    if (['budget', 'maxEta', 'minPrice', 'maxPrice', 'minSpice', 'maxSpice', 'minRating', 'page', 'limit'].includes(key)) {
      return [key, value === '' ? value : Number(value)]
    }
    return [key, value]
  })))
}

export function makeApp(db: Database, config: Config) {
  const app = express()
  app.disable('x-powered-by')
  if (config.proxyHops) app.set('trust proxy', config.proxyHops)
  const auth = new Auth(db, config.secret)
  const commerce = new Commerce(db, config.now, config.confirmationSeconds, config.simulationSpeed)
  const agent = new Agent(db, config.mcpUrl, config.model, config.googleKey, commerce.now)
  const activeChats = new Set<string>()
  const streams = new Map<string, number>()
  const cookieOptions = { httpOnly: true, secure: Boolean(config.secure), sameSite: 'strict' as const, path: '/' }
  const verify = (req: Request) => auth.verify(token(req))
  const user = async (req: Request) => (await verify(req)).id
  const limiter = (limit: number, windowMs: number) => rateLimit({
    windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMIT', message: 'Please wait before trying again.' } }),
  })

  app.use((req, res, next) => {
    res.locals.requestId = randomUUID()
    res.set({
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY', 'X-Request-Id': res.locals.requestId,
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    })
    const origin = req.get('origin')
    if (origin && origin !== config.origin) return next(new Problem('ORIGIN_DENIED', 'Origin is not allowed.', 403))
    if (req.path.startsWith('/api') || req.path === '/mcp') res.set('Cache-Control', 'no-store')
    next()
  })
  app.use(express.json({ limit: '32kb' }))
  app.use('/api', limiter(600, 60_000))
  app.get('/health', async (_req, res) => {
    const [row] = await db.query<{ ready: boolean }>('SELECT EXISTS(SELECT 1 FROM restaurants) AS ready')
    res.status(row.ready ? 200 : 503).json({ ok: row.ready, catalogue: row.ready, genie: agent.available })
  })
  app.get('/api/cities', async (_req, res) => res.json(
    (await db.query<{ city: string }>('SELECT DISTINCT city FROM restaurants ORDER BY city')).map(row => row.city),
  ))
  app.post('/api/auth/signup', limiter(10, 60_000), async (req, res) => {
    const result = await auth.signup(signupInput.parse(req.body))
    res.cookie(cookie, result.token, { ...cookieOptions, maxAge: 86_400_000 }).status(201).json(result.profile)
  })
  app.post('/api/auth/login', limiter(20, 60_000), async (req, res) => {
    const result = await auth.login(loginInput.parse(req.body))
    res.cookie(cookie, result.token, { ...cookieOptions, maxAge: 86_400_000 }).json(result.profile)
  })
  app.post('/api/auth/logout', async (req, res) => {
    const identity = await verify(req)
    await auth.logout(identity.id, identity.session)
    res.clearCookie(cookie, cookieOptions).status(204).end()
  })
  app.post('/api/eval/token', limiter(80, 60_000), async (req, res) => {
    res.json({ token: await auth.evaluator(evaluatorInput.parse(req.body)) })
  })
  app.get('/api/profile', async (req, res) => res.json(await getProfile(db, await user(req))))
  app.put('/api/profile', async (req, res) => res.json(await updateProfile(db, await user(req), profileInput.parse(req.body))))
  app.get('/api/preferences', async (req, res) => res.json(await commerce.preferences(await user(req))))
  app.delete('/api/preferences', async (req, res) => {
    await db.query('UPDATE users SET memory_since=now() WHERE id=$1', [await user(req)])
    res.status(204).end()
  })
  app.get('/api/restaurants', async (req, res) => res.json(await search(db, await getProfile(db, await user(req)), filters(req.query), commerce.now())))
  app.get('/api/restaurants/:id', async (req, res) => {
    await user(req)
    const row = await restaurantById(db, restaurantId.parse(req.params.id))
    res.json({ ...restaurantCard(row, commerce.now()), description: row.description })
  })
  app.get('/api/restaurants/:id/menu', async (req, res) => res.json(
    await menu(db, await getProfile(db, await user(req)), restaurantId.parse(req.params.id), filters(req.query), commerce.now()),
  ))
  app.get('/api/cart', async (req, res) => res.json(await commerce.cart(await user(req))))
  app.patch('/api/cart', async (req, res) => {
    const { edit, version } = z.strictObject({ edit: cartInput, version: z.number().int().min(0).optional() }).parse(req.body)
    res.json(await commerce.edit(await user(req), edit, version))
  })
  app.post('/api/orders/preview', async (req, res) => res.json(await commerce.preview(await user(req))))
  app.post('/api/orders', async (req, res) => {
    const input = checkout.parse(req.body)
    res.status(201).json(await commerce.place(await user(req), input.confirmationId, input.highValueAcknowledgement))
  })
  app.get('/api/orders', async (req, res) => res.json(await commerce.history(await user(req))))
  app.get('/api/orders/:id', async (req, res) => res.json(await commerce.order(await user(req), uuid.parse(req.params.id))))
  app.post('/api/orders/:id/cancel', async (req, res) => res.json(await commerce.order(await user(req), uuid.parse(req.params.id), true)))
  app.get('/api/live', async (req, res) => {
    const id = await user(req)
    const orderId = req.query.orderId === undefined ? undefined : uuid.parse(req.query.orderId)
    if (orderId) await commerce.order(id, orderId)
    if ((streams.get(id) ?? 0) >= 4) throw new Problem('STREAM_LIMIT', 'Close an existing live tab.', 429)
    streams.set(id, (streams.get(id) ?? 0) + 1)
    const emit = events(res)
    let closed = false
    const controller = new AbortController()
    res.once('close', () => {
      closed = true
      controller.abort()
      const count = streams.get(id) ?? 1
      if (count <= 1) streams.delete(id)
      else streams.set(id, count - 1)
    })
    let last = ''
    const maxTime = Date.now() + 50_000
    const { setTimeout: delay } = await import('node:timers/promises')
    while (!closed && Date.now() < maxTime) {
      try {
        await verify(req)
        const orders = orderId ? [await commerce.order(id, orderId)] : await commerce.history(id)
        const cart = orderId ? null : await commerce.cart(id)
        const payload = { orders, cart }
        const encoded = JSON.stringify(payload)
        if (last !== encoded) {
          last = encoded
          emit('update', payload)
        } else res.write(': heartbeat\n\n')
        if (orderId && ['DELIVERED', 'CANCELLED'].includes(orders[0].status)) break
        await delay(2500, undefined, { signal: controller.signal })
      } catch (error) {
        if (!closed) emit('problem', { code: problem(error).code })
        break
      }
    }
    if (!closed) res.end()
  })
  app.get('/api/conversations', async (req, res) => res.json(await db.query(
    'SELECT id,title,state FROM conversations WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 30', [await user(req)],
  )))
  app.get('/api/conversations/:id', async (req, res) => res.json(await conversation(db, await user(req), uuid.parse(req.params.id))))
  app.post('/api/chat', limiter(100, 60_000), async (req, res) => {
    const identity = await verify(req)
    const input = chat.parse(req.body)
    if (activeChats.has(identity.id)) throw new Problem('TURN_IN_PROGRESS', 'Wait for the current Genie response.', 409)
    if (!agent.available) throw new Problem('MODEL_UNAVAILABLE', 'Genie is offline. Order directly from the catalogue.', 503)
    activeChats.add(identity.id)
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    const emit = events(res)
    try {
      await agent.chat(identity.id, identity.token, input.text, input.conversationId, abort.signal, emit)
    } catch (error) {
      const failure = problem(error)
      emit('problem', { code: failure.code, message: failure.message })
      if (failure.status >= 500) console.error(JSON.stringify({ requestId: res.locals.requestId, code: failure.code }))
    } finally {
      activeChats.delete(identity.id)
      emit('done', {})
      res.end()
    }
  })
  app.post('/api/conversations/:id/approve', async (req, res) => {
    const identity = await verify(req)
    const input = approve.parse(req.body)
    res.json(await agent.approve(identity.id, identity.token, uuid.parse(req.params.id), input.confirmationId, input.highValue))
  })
  app.all('/mcp', limiter(900, 60_000), async (req, res) => {
    let identity
    try {
      identity = await auth.verify(token(req, true))
    } catch (error) {
      res.set('WWW-Authenticate', 'Bearer realm="twiggy-genie"')
      throw error
    }
    await handleMcp(req, res, commerce, identity.id)
  })
  app.use('/api', (_req, _res, next) => next(new Problem('NOT_FOUND', 'Endpoint not found.', 404)))
  const assets = resolve('dist/web')
  if (existsSync(assets)) {
    app.use(express.static(assets))
    app.get(/.*/, (_req, res) => res.sendFile(resolve(assets, 'index.html')))
  }
  app.use((error: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    if (res.headersSent) { res.end(); return }
    const httpError = error as { status?: number }
    const failure = httpError?.status === 413 ? new Problem('REQUEST_TOO_LARGE', 'Request payload exceeds the limit.', 413)
      : error instanceof SyntaxError && httpError.status === 400 ? new Problem('INVALID_JSON', 'Request must contain valid JSON.')
      : problem(error)
    if (failure.status >= 500) console.error(JSON.stringify({ requestId: res.locals.requestId, code: failure.code }))
    res.status(failure.status).json({ error: { code: failure.code, message: failure.message } })
  })
  return app
}
