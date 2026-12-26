import express, { type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { createHash, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { z } from 'zod'
import { Agent, conversation } from './agent.js'
import { Auth, getProfile, loginInput, signupInput, updateProfile } from './auth.js'
import { menu, restaurantById, restaurantCard, search } from './catalogue.js'
import { Commerce, highValueAcknowledgement, notificationKinds } from './commerce.js'
import type { Database } from './db.js'
import { cartInput, dishId, evaluatorInput, filterInput, problem, Problem, profileInput, restaurantId, uuid } from './domain.js'
import { handleMcp } from './mcp.js'
import { acquireTurn, limitRequests } from './coordination.js'
import { mergeConstraints } from './safety.js'
import type { Constraints, Filter } from './domain.js'
import { requestReset, resetPassword, type ResetDelivery } from './password-reset.js'
import { Groups } from './groups.js'
import { cityWeather } from './weather.js'

type Config = {
  secret: string | Uint8Array; origin: string; mcpUrl: string; secure?: boolean; proxyHops?: number
  now?: () => Date; confirmationSeconds?: number; simulationSpeed?: number; model?: string; googleKey?: string
  deliverReset?: ResetDelivery
}
const cookie = 'twiggy_session'
const checkout = z.strictObject({
  confirmationId: uuid, highValueAcknowledgement: z.literal(highValueAcknowledgement).optional(),
  highValueChallenge: uuid.optional(), beginHighValue: z.boolean().optional(),
})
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
function filters(query: Request['query'], openOnly = true) {
  return filterInput.parse({ openOnly, ...Object.fromEntries(Object.entries(query).map(([key, value]) => {
    if (typeof value !== 'string') throw new Problem('INVALID_INPUT', 'Use one value per filter.')
    if (['openOnly', 'jain'].includes(key)) return [key, value === 'true' ? true : value === 'false' ? false : value]
    if (key === 'allergens') return [key, value.split(',').filter(Boolean)]
    if (['budget', 'maxEta', 'minPrice', 'maxPrice', 'minSpice', 'maxSpice', 'minRating', 'page', 'limit'].includes(key)) {
      return [key, value === '' ? value : Number(value)]
    }
    return [key, value]
  })) })
}

export function makeApp(db: Database, config: Config) {
  const app = express()
  app.disable('x-powered-by')
  if (config.proxyHops) app.set('trust proxy', config.proxyHops)
  const auth = new Auth(db, config.secret)
  const commerce = new Commerce(db, config.now, config.confirmationSeconds, config.simulationSpeed)
  const groups = new Groups(db, commerce.now, config.secret)
  const agent = new Agent(db, config.mcpUrl, config.model, config.googleKey, commerce.now)
  const streams = new Map<string, number>()
  const cookieOptions = { httpOnly: true, secure: Boolean(config.secure), sameSite: 'strict' as const, path: '/' }
  const verify = (req: Request) => auth.verify(token(req))
  const user = async (req: Request) => (await verify(req)).id
  const ipScope = (req: Request) => createHash('sha256').update(req.ip ?? 'unknown').digest('hex')
  const activeFilters = async (id: string, filter: Filter): Promise<Filter> => {
    const [row] = await db.query<{ constraints: Constraints }>('SELECT constraints FROM carts WHERE user_id=$1', [id])
    return { ...filter, ...mergeConstraints(row?.constraints ?? {}, filter) }
  }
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
  app.post('/api/auth/forgot', limiter(8, 60_000), async (req, res) => {
    const { email } = loginInput.pick({ email: true }).parse(req.body)
    if (!config.deliverReset) throw new Problem('RESET_UNAVAILABLE', 'Password recovery email is temporarily unavailable.', 503)
    await limitRequests(db, `password-reset:${ipScope(req)}`, 8)
    const wait = new Promise(resolve => setTimeout(resolve, 5250))
    try {
      await limitRequests(db, `password-account:${createHash('sha256').update(email).digest('hex')}`, 2)
      await requestReset(db, config.origin, email, config.deliverReset)
    } catch (error) {
      if (!(error instanceof Problem && error.status === 429)) throw error
    } finally { await wait }
    res.status(204).end()
  })
  app.post('/api/auth/reset', limiter(10, 60_000), async (req, res) => {
    const input = loginInput.pick({ password: true }).extend({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).parse(req.body)
    await limitRequests(db, `password-confirm:${ipScope(req)}`, 10)
    await resetPassword(db, input.token, input.password)
    res.clearCookie(cookie, cookieOptions).status(204).end()
  })
  app.post('/api/eval/token', limiter(80, 60_000), async (req, res) => {
    const input = evaluatorInput.parse(req.body)
    await limitRequests(db, `evaluator:${ipScope(req)}`, 60)
    res.json({ token: await auth.evaluator(input) })
  })
  app.get('/api/profile', async (req, res) => res.json(await getProfile(db, await user(req))))
  app.put('/api/profile', async (req, res) => res.json(await updateProfile(db, await user(req), profileInput.parse(req.body))))
  app.get('/api/preferences', async (req, res) => res.json(await commerce.preferences(await user(req))))
  app.delete('/api/preferences', async (req, res) => {
    await db.query('UPDATE users SET memory_since=now() WHERE id=$1', [await user(req)])
    res.status(204).end()
  })
  app.get('/api/restaurants', async (req, res) => {
    const id = await user(req)
    res.json(await search(db, await getProfile(db, id), await activeFilters(id, filters(req.query)), commerce.now()))
  })
  app.get('/api/restaurants/:id', async (req, res) => {
    await user(req)
    const row = await restaurantById(db, restaurantId.parse(req.params.id))
    res.json({ ...restaurantCard(row, commerce.now()), description: row.description })
  })
  app.get('/api/restaurants/:id/menu', async (req, res) => {
    const id = await user(req)
    res.json(await menu(db, await getProfile(db, id), restaurantId.parse(req.params.id),
      await activeFilters(id, filters(req.query, false)), commerce.now()))
  })
  app.get('/api/recommendations', async (req, res) => {
    const id = await user(req)
    const profile = await getProfile(db, id)
    const filter = await activeFilters(id, filters({ city: profile.city, limit: '4' }))
    const now = commerce.now()
    const meal = await search(db, profile, { ...filter, mealPeriod: 'now' }, now)
    const weather = req.query.weather === 'true' ? await cityWeather(db, profile.city) : null
    for (const query of weather?.queries ?? []) {
      const result = await search(db, profile, { ...filter, query }, now)
      if (result.total) { res.json({ meal, weather, weatherMatches: result.matches }); return }
    }
    res.json({ meal, weather, weatherMatches: [] })
  })
  app.get('/api/groups', async (req, res) => res.json(await groups.list(await user(req))))
  app.get('/api/groups/restaurants', async (req, res) => res.json(await groups.restaurants(await user(req))))
  app.post('/api/groups', limiter(12, 60_000), async (req, res) =>
    res.status(201).json(await groups.create(await user(req), z.strictObject({ restaurantId }).parse(req.body).restaurantId)))
  app.post('/api/groups/join', limiter(30, 60_000), async (req, res) => {
    const id = await user(req)
    const input = z.strictObject({ invite: z.string().regex(/^(?:[\w-]{32}|[a-f\d]{32}[\w-]{32})$/) }).safeParse(req.body)
    if (!input.success) throw new Problem('INVALID_INVITE', 'This invitation is invalid. Ask the group host for a fresh link.', 404)
    res.json(await groups.join(id, input.data.invite))
  })
  app.get('/api/groups/:id', async (req, res) => res.json(await groups.view(await user(req), uuid.parse(req.params.id))))
  app.delete('/api/groups/:id/membership', async (req, res) => {
    await groups.leave(await user(req), uuid.parse(req.params.id))
    res.status(204).end()
  })
  app.get('/api/groups/:id/menu', async (req, res) => res.json(await groups.menu(await user(req), uuid.parse(req.params.id),
    z.coerce.number().int().min(1).max(100).default(1).parse(req.query.page))))
  app.patch('/api/groups/:id', async (req, res) => {
    const { dishId: dish, ...change } = z.union([
      z.strictObject({ dishId, quantity: z.number().int().min(0).max(20), version: z.number().int().min(0) }),
      z.strictObject({ dishId, delta: z.union([z.literal(-1), z.literal(1)]) }),
    ]).parse(req.body)
    res.json(await groups.change(await user(req), uuid.parse(req.params.id), dish, change))
  })
  app.post('/api/groups/:id/invite', limiter(20, 60_000), async (req, res) =>
    res.json(await groups.rotate(await user(req), uuid.parse(req.params.id))))
  app.get('/api/groups/:id/invite', async (req, res) =>
    res.json(await groups.currentInvite(await user(req), uuid.parse(req.params.id))))
  app.post('/api/groups/:id/review', async (req, res) =>
    res.json(await commerce.stageGroup(await user(req), uuid.parse(req.params.id), z.strictObject({ version: z.number().int().min(0) }).parse(req.body).version)))
  app.get('/api/cart', async (req, res) => res.json(await commerce.cart(await user(req))))
  app.patch('/api/cart', async (req, res) => {
    const { edit, version } = z.strictObject({ edit: cartInput, version: z.number().int().min(0).optional() }).parse(req.body)
    res.json(await commerce.edit(await user(req), edit, version))
  })
  app.post('/api/orders/preview', async (req, res) => res.json(await commerce.preview(await user(req))))
  app.post('/api/orders', async (req, res) => {
    const input = checkout.parse(req.body)
    const result = await commerce.place(await user(req), input.confirmationId, input.highValueAcknowledgement,
      input.highValueChallenge, input.beginHighValue)
    res.status('requiresHighValue' in result ? 200 : 201).json(result)
  })
  app.get('/api/orders', async (req, res) => res.json(await commerce.history(await user(req))))
  app.put('/api/orders/:id/notifications/:kind/read', async (req, res) => {
    await commerce.markNotificationRead(await user(req), uuid.parse(req.params.id), z.enum(notificationKinds).parse(req.params.kind))
    res.status(204).end()
  })
  app.get('/api/orders/:id', async (req, res) => res.json(await commerce.order(await user(req), uuid.parse(req.params.id))))
  app.post('/api/orders/:id/cancel', async (req, res) => res.json(await commerce.order(await user(req), uuid.parse(req.params.id), true)))
  app.get('/api/live', async (req, res) => {
    const id = await user(req)
    await limitRequests(db, `live:${id}`, 16)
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
        const payload = { orders, cart, ...(orderId ? {} : { notificationReads: await commerce.notificationReads(id, orders) }) }
        const encoded = JSON.stringify(payload)
        if (last !== encoded) {
          last = encoded
          emit('update', { ...payload, serverTime: commerce.now().toISOString() })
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
  app.delete('/api/conversations/:id', async (req, res) => {
    const owner = await user(req)
    const id = uuid.parse(req.params.id)
    const release = await acquireTurn(db, owner)
    try {
      await db.transaction(async sql => {
        const [removed] = await sql.query<{ pending: { confirmationId?: string } | null }>(
          'DELETE FROM conversations WHERE id=$1 AND user_id=$2 RETURNING pending', [id, owner],
        )
        if (!removed) throw new Problem('CONVERSATION_NOT_FOUND', 'Conversation not found.', 404)
        const confirmationId = removed.pending?.confirmationId
        if (confirmationId) await sql.query('UPDATE confirmations SET expires_at=LEAST(expires_at,$3) WHERE id=$1 AND user_id=$2 AND consumed_at IS NULL',
          [confirmationId, owner, commerce.now()])
      })
      res.status(204).end()
    } finally { await release().catch(() => undefined) }
  })
  app.post('/api/chat', limiter(100, 60_000), async (req, res) => {
    const identity = await verify(req)
    const input = chat.parse(req.body)
    await limitRequests(db, `chat:ip:${ipScope(req)}`, 60)
    await limitRequests(db, `chat:user:${identity.id}`, 20)
    const release = await acquireTurn(db, identity.id)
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
      await release().catch(() => undefined)
      emit('done', {})
      res.end()
    }
  })
  app.post('/api/conversations/:id/approve', async (req, res) => {
    const identity = await verify(req)
    const input = approve.parse(req.body)
    const release = await acquireTurn(db, identity.id)
    try {
      res.json(await agent.approve(identity.id, identity.token, uuid.parse(req.params.id), input.confirmationId, input.highValue))
    } finally {
      await release().catch(() => undefined)
    }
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
