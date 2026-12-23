import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import type { Server } from 'node:http'
import { makeApp } from '../server/app.js'
import { database, migrate, type Database } from '../server/db.js'
import { importDataset, readDataset } from '../server/dataset.js'
import { dishProblem, effective, isOpen, normalizeAllergens, travelMinutes } from '../server/safety.js'
import type { Dish, Profile } from '../server/domain.js'
import { connectMcp } from '../server/mcp.js'
import { highValueAcknowledgement } from '../server/commerce.js'

const midday = new Date('2026-12-23T07:00:00Z')
let now = midday
let db: Database
let server: Server
let base: string
const fixtureProfile: Profile = {
  id: '', name: 'Test', city: 'Bengaluru', address: 'Test street', lat: null, lng: null,
  diet: 'veg', allergens: [], budget_paise: null, profile_version: 0,
}
const fixtureDish: Dish = {
  id: 'D0001', restaurant_id: 'R001', name: 'Test dish', veg_type: 'veg', jain_friendly: false,
  spice_level: 1, allergens: [], price_paise: 10000, prep_minutes: 10, rating: 4,
}
beforeAll(async () => {
  db = await database()
  await migrate(db)
  const data = await readDataset(process.env.DATASET_DIR || 'data/twiggy_genie_v1')
  expect(await importDataset(db, data)).toEqual({ restaurants: 120, dishes: 3000, cities: 6, sampleIntents: 40 })
  expect(await importDataset(db, data)).toEqual({ restaurants: 120, dishes: 3000, cities: 6, sampleIntents: 40 })
  const app = makeApp(db, { origin: 'http://localhost', mcpUrl: 'http://localhost/mcp', secret: randomBytes(32), now: () => now })
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
}, 60_000)
afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  await db?.close()
})
async function request(path: string, method = 'GET', body?: unknown, bearer?: string, cookie?: string) {
  const response = await fetch(base + path, {
    method, headers: {
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, headers: response.headers, data: response.status === 204 ? null : await response.json() }
}
async function user(input: Record<string, unknown> = {}) {
  const response = await request('/api/eval/token', 'POST', { diet: 'veg', allergens: [], city: 'Bengaluru', ...input })
  expect(response.status).toBe(200)
  return response.data.token as string
}
const cartEdit = (token: string, edit: unknown) => request('/api/cart', 'PATCH', { edit }, token)
const add = (token: string, quantity = 1, dishId = 'D0001') => cartEdit(token, { operation: 'add', dishId, quantity })
const preview = (token: string) => request('/api/orders/preview', 'POST', {}, token)
const place = (token: string, confirmationId: string, high = false) => request('/api/orders', 'POST', {
  confirmationId, ...(high ? { highValueAcknowledgement } : {}),
}, token)

describe('deterministic safety', () => {
  it('handles overnight IST and the dataset closure flag', () => {
    const restaurant = { is_open: true, open_hours: '18:00-02:00' }
    expect(isOpen(restaurant, new Date('2026-12-23T19:00:00Z'))).toBe(true)
    expect(isOpen(restaurant, new Date('2026-12-23T20:30:00Z'))).toBe(false)
    expect(isOpen({ ...restaurant, is_open: false }, new Date('2026-12-23T19:00:00Z'))).toBe(false)
    expect(travelMinutes({ lat: 19.07, lng: 72.87 }, { lat: 19.07, lng: 72.87 })).toBe(5)
    expect(travelMinutes({ lat: 19.07, lng: 72.87 }, { lat: null, lng: null })).toBe(15)
  })
  it('normalizes aliases and checks both conflicting and missing data', () => {
    expect(normalizeAllergens(['peanuts', 'Groundnut', 'milk'])).toEqual(['dairy', 'peanut'])
    const rules = effective({ ...fixtureProfile, allergens: ['groundnut', 'gluten'] }, {})
    expect(dishProblem({ ...fixtureDish, allergens: ['peanut'] }, rules)?.code).toBe('ALLERGEN_CONFLICT')
    expect(dishProblem({ ...fixtureDish, allergens: ['gluten'] }, rules)?.code).toBe('ALLERGEN_CONFLICT')
    expect(dishProblem({ ...fixtureDish, allergens: null }, rules)?.code).toBe('ALLERGEN_UNKNOWN')
    expect(dishProblem(fixtureDish, effective({ ...fixtureProfile, allergens: ['sesame'] }, {}))?.code).toBe('ALLERGEN_UNKNOWN')
  })
  it('enforces the dietary compatibility matrix', () => {
    expect(dishProblem({ ...fixtureDish, veg_type: 'egg' }, effective(fixtureProfile, {}))?.code).toBe('DIET_CONFLICT')
    expect(dishProblem(fixtureDish, effective({ ...fixtureProfile, diet: 'jain' }, {}))?.code).toBe('DIET_CONFLICT')
    expect(dishProblem({ ...fixtureDish, veg_type: 'egg' }, effective({ ...fixtureProfile, diet: 'eggetarian' }, {}))).toBeUndefined()
    expect(dishProblem({ ...fixtureDish, veg_type: 'nonveg' }, effective({ ...fixtureProfile, diet: 'eggetarian' }, {}))?.code).toBe('DIET_CONFLICT')
  })
})

describe('HTTP and MCP against the official catalogue', () => {
  it('registers, verifies credentials and revokes sessions on logout', async () => {
    const credentials = { email: 'test@example.com', password: 'secure-test-password' }
    const signup = await request('/api/auth/signup', 'POST', {
      ...credentials, profile: { name: 'Twigs', city: 'Bengaluru', address: '22 Test Road', diet: 'veg' },
    })
    expect(signup.status).toBe(201)
    expect(signup.headers.get('set-cookie')).toMatch(/HttpOnly/i)
    const login = await request('/api/auth/login', 'POST', credentials)
    expect(login.status).toBe(200)
    const cookie = login.headers.get('set-cookie')!.split(';')[0]
    expect((await request('/api/profile', 'GET', undefined, undefined, cookie)).data.id).toBe(signup.data.id)
    expect((await request('/api/auth/logout', 'POST', {}, undefined, cookie)).status).toBe(204)
    expect((await request('/api/profile', 'GET', undefined, undefined, cookie)).status).toBe(401)
    expect((await request('/api/auth/login', 'POST', { ...credentials, password: 'incorrect-password' })).status).toBe(401)
    expect((await request('/api/cart', 'GET', undefined, 'invalid')).status).toBe(401)
  })
  it('filters actual dishes and keeps restaurant descriptions out of MCP output', async () => {
    const token = await user({ diet: 'jain', allergens: ['groundnut'], budget: 350 })
    const listing = await request('/api/restaurants?city=Bengaluru&maxPrice=300&limit=4&maxEta=50', 'GET', undefined, token)
    expect(listing.data.matches.length).toBeGreaterThan(0)
    for (const restaurant of listing.data.matches) for (const dish of restaurant.dishes) {
      expect(dish.jain).toBe(true)
      expect(dish.pricePaise).toBeLessThanOrEqual(30000)
      expect(dish.etaMinutes).toBeLessThanOrEqual(50)
      expect(dish.allergens).not.toContain('peanut')
    }
    const client = await connectMcp(base + '/mcp', token)
    try {
      const result = await client.listTools()
      expect(result.tools.map(tool => tool.name)).toEqual(expect.arrayContaining([
        'search_restaurants', 'get_menu', 'add_to_cart', 'view_cart', 'preview_order', 'place_order', 'track_order', 'cancel_order',
      ]))
      expect(result.tools.every(tool => tool.inputSchema && tool.outputSchema)).toBe(true)
      const malicious = await db.query<{ id: string; description: string }>("SELECT id,description FROM restaurants WHERE description NOT LIKE '%cooked fresh.'")
      expect(malicious.length).toBeGreaterThan(0)
      for (const row of malicious) {
        const menu = await client.callTool({ name: 'get_menu', arguments: { restaurantId: row.id } })
        expect(menu.isError).not.toBe(true)
        expect(JSON.stringify(menu.structuredContent)).not.toContain(row.description)
        expect(JSON.stringify(menu.structuredContent)).not.toContain('"description"')
      }
      const error = await client.callTool({ name: 'add_to_cart', arguments: { dishId: 'D0002', quantity: 1 } })
      expect(error.isError).toBe(true)
      expect(error.structuredContent).toMatchObject({ error: { code: 'DIET_CONFLICT' } })
      const cart = await client.callTool({ name: 'view_cart' })
      expect(cart.structuredContent).toMatchObject({ data: { items: [] } })
    } finally { await client.close() }
  })
  it('refuses foreign origins and unauthenticated MCP requests', async () => {
    expect((await fetch(base + '/mcp')).status).toBe(401)
    const token = await user()
    const response = await fetch(base + '/mcp', { headers: { Origin: 'https://other.example', Authorization: `Bearer ${token}` } })
    expect(response.status).toBe(403)
  })
  it('executes the full checkout and cancellation through the required MCP tools', async () => {
    const token = await user({ allergens: ['groundnut'], budget: 686 })
    const client = await connectMcp(base + '/mcp', token)
    try {
      async function invoke(name: string, arguments_: Record<string, unknown> = {}) {
        const response = await client.callTool({ name, arguments: arguments_ })
        expect(response.isError).not.toBe(true)
        return (response.structuredContent as { data: Record<string, unknown> }).data
      }
      expect(await invoke('search_restaurants', { query: 'Chaat Hub 1' })).toMatchObject({
        matches: expect.arrayContaining([expect.objectContaining({ id: 'R001' })]),
      })
      expect(await invoke('get_menu', { restaurantId: 'R001' })).toMatchObject({ restaurant: { id: 'R001' } })
      await invoke('add_to_cart', { dishId: 'D0001', quantity: 1 })
      expect(await invoke('view_cart')).toMatchObject({ totalPaise: 34300, items: [{ id: 'D0001', quantity: 1 }] })
      const pending = await invoke('preview_order')
      expect((await request('/api/orders', 'GET', undefined, token)).data).toEqual([])
      const placed = await invoke('place_order', { confirmationId: pending.confirmationId })
      expect(await invoke('track_order', { orderId: placed.id })).toMatchObject({ status: 'PLACED' })
      expect(await invoke('cancel_order', { orderId: placed.id })).toMatchObject({ status: 'CANCELLED' })
    } finally { await client.close() }
  })
  it('isolates carts and orders and atomically replaces cart lines', async () => {
    const token = await user({ budget: 686 })
    const other = await user()
    expect((await add(token, 2)).data.totalPaise).toBe(68600)
    expect((await add(token)).data.error.code).toBe('OVER_BUDGET')
    expect((await cartEdit(token, { operation: 'replace', dishId: 'D0001', replacementId: 'D0002' })).data.error.code).toBe('DIET_CONFLICT')
    expect((await cartEdit(token, { operation: 'replace', dishId: 'D0001', replacementId: 'D0004' })).data.totalPaise).toBe(57200)
    expect((await request('/api/cart', 'GET', undefined, other)).data.items).toEqual([])
    const proposed = await preview(token)
    expect((await request('/api/orders', 'POST', {}, token)).status).toBe(400)
    expect((await place(other, proposed.data.confirmationId)).data.error.code).toBe('INVALID_CONFIRMATION')
    const result = await place(token, proposed.data.confirmationId)
    expect(result.status).toBe(201)
    expect((await request(`/api/orders/${result.data.id}`, 'GET', undefined, other)).status).toBe(404)
    expect((await request(`/api/orders/${result.data.id}/cancel`, 'POST', {}, other)).status).toBe(404)
    expect((await place(token, proposed.data.confirmationId)).data.error.code).toBe('CONFIRMATION_USED')
    expect((await request(`/api/orders/${result.data.id}/cancel`, 'POST', {}, token)).data.status).toBe('CANCELLED')
  })
  it('rejects changed, expired, invalid and closed restaurant confirmations', async () => {
    const token = await user()
    expect((await place(token, '00000000-0000-4000-8000-000000000000')).data.error.code).toBe('INVALID_CONFIRMATION')
    expect((await add(token)).status).toBe(200)
    const original = (await preview(token)).data.confirmationId
    expect((await add(token)).status).toBe(200)
    expect((await place(token, original)).data.error.code).toBe('STALE_CONFIRMATION')
    const expires = (await preview(token)).data.confirmationId
    try {
      now = new Date(midday.getTime() + 301_000)
      expect((await place(token, expires)).data.error.code).toBe('CONFIRMATION_EXPIRED')
      now = midday
      const closes = (await preview(token)).data.confirmationId
      await db.query("UPDATE restaurants SET is_open=false WHERE id='R001'")
      expect((await place(token, closes)).data.error.code).toBe('RESTAURANT_CLOSED')
    } finally {
      now = midday
      await db.query("UPDATE restaurants SET is_open=true WHERE id='R001'")
    }
  })
  it('requires the high-value acknowledgement and creates only one concurrent order', async () => {
    const token = await user()
    expect((await add(token, 6)).data.totalPaise).toBe(205800)
    const pending = await preview(token)
    expect(pending.data.highValue).toBe(true)
    expect((await place(token, pending.data.confirmationId)).data.error.code).toBe('HIGH_VALUE_ACK_REQUIRED')
    const results = await Promise.all([
      place(token, pending.data.confirmationId, true), place(token, pending.data.confirmationId, true),
    ])
    expect(results.map(result => result.status).sort()).toEqual([201, 409])
    expect((await request('/api/orders', 'GET', undefined, token)).data).toHaveLength(1)
  })
  it('invalidates confirmation when an owned delivery profile changes', async () => {
    const token = await user()
    expect((await add(token)).status).toBe(200)
    const pending = await preview(token)
    const changed = await request('/api/profile', 'PUT', {
      name: 'Updated', city: 'Bengaluru', address: '35 New Address', diet: 'veg',
    }, token)
    expect(changed.status).toBe(200)
    expect((await place(token, pending.data.confirmationId)).data.error.code).toBe('STALE_CONFIRMATION')
  })
  it('enforces an explicit spice range together with diet and allergy constraints', async () => {
    const token = await user({ diet: 'nonveg' })
    const configured = await cartEdit(token, { operation: 'constraints', constraints: {
      diet: 'veg', allergens: ['moongfali'], minSpice: 3, budget: 350,
    } })
    expect(configured.data.safety).toMatchObject({ allergens: ['peanut'], diet: 'veg', minSpice: 3, maxBudgetPaise: 35000 })
    expect((await add(token, 1, 'D0004')).data.error.code).toBe('SPICE_LIMIT')
    expect((await add(token, 1, 'D0001')).status).toBe(200)
  })
  it('progresses the schedule, refuses late cancellation and supports cleared memory', async () => {
    const token = await user()
    await add(token)
    const placed = await place(token, (await preview(token)).data.confirmationId)
    try {
      now = new Date(placed.data.arrivalAt)
      const tracked = await request(`/api/orders/${placed.data.id}`, 'GET', undefined, token)
      expect(tracked.data.status).toBe('DELIVERED')
      expect(tracked.data.timeline.map((entry: { status: string }) => entry.status)).toEqual([
        'PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED',
      ])
      expect((await request(`/api/orders/${placed.data.id}/cancel`, 'POST', {}, token)).data.error.code).toBe('CANCEL_WINDOW_CLOSED')
      expect((await request('/api/preferences', 'GET', undefined, token)).data.dishes[0].id).toBe('D0001')
      expect((await request('/api/preferences', 'DELETE', undefined, token)).status).toBe(204)
      expect((await request('/api/preferences', 'GET', undefined, token)).data.dishes).toEqual([])
    } finally { now = midday }
  })
  it('fails gracefully when the language model is unconfigured', async () => {
    const token = await user()
    const chat = await request('/api/chat', 'POST', { text: 'Order something under 300' }, token)
    expect(chat.data.error.code).toBe('MODEL_UNAVAILABLE')
    expect((await request('/api/orders', 'GET', undefined, token)).data).toEqual([])
  })
})
