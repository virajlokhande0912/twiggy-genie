import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { Request, Response } from 'express'
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError, ToolSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { getProfile } from './auth.js'
import { menu, search } from './catalogue.js'
import { Commerce, highValueAcknowledgement } from './commerce.js'
import { cartInput, constraintsInput, dishId, filterInput, problem, Problem, quantity, restaurantId, uuid, type Constraints } from './domain.js'
import { mergeConstraints } from './safety.js'

const dish = z.object({
  id: dishId, restaurantId, name: z.string(), diet: z.enum(['veg', 'egg', 'nonveg']), jain: z.boolean(),
  allergens: z.array(z.string()).nullable(), spice: z.number(), pricePaise: z.number().int(),
  prepMinutes: z.number().int(), etaMinutes: z.number().int(), rating: z.number(),
})
const restaurant = z.object({
  id: restaurantId, name: z.string(), city: z.string(), cuisine: z.string(), rating: z.number(),
  hours: z.string(), open: z.boolean(), priceBand: z.number().int(),
})
const paging = { page: z.number(), limit: z.number(), total: z.number() }
const cart = z.object({
  version: z.number(), profileVersion: z.number().optional(), items: z.array(dish.extend({ quantity, lineTotalPaise: z.number() })),
  restaurant: restaurant.nullable(), subtotalPaise: z.number(), deliveryPaise: z.number(),
  taxPaise: z.number(), totalPaise: z.number(), etaMinutes: z.number().nullable(),
  etaLocation: z.enum(['city-centre', 'provided-coordinates']).optional(),
  safety: z.object({
    diet: z.string(), allergens: z.array(z.string()), maxBudgetPaise: z.number().nullable(),
    maxEta: z.number().nullable(), issues: z.array(z.object({ code: z.string(), message: z.string() })),
    minSpice: z.number().optional(), maxSpice: z.number().optional(),
    allergyNotice: z.string(),
  }),
})
const preview = cart.extend({ address: z.string(), confirmationId: uuid, expiresAt: z.iso.datetime(), highValue: z.boolean() })
const order = z.object({
  id: uuid, status: z.string(), createdAt: z.iso.datetime(), statusAt: z.iso.datetime(),
  arrivalAt: z.iso.datetime().nullable(), timeline: z.array(z.object({ status: z.string(), at: z.iso.datetime() })),
  tracking: z.object({ preparationStartsAt: z.iso.datetime().nullable(), readyAt: z.iso.datetime(), dispatchAt: z.iso.datetime(), speed: z.number().nullable() }),
  milestones: z.array(z.object({ kind: z.enum(['PREPARATION_COMPLETE', 'OUT_FOR_DELIVERY']), at: z.iso.datetime() })),
  cart, simulated: z.literal(true),
})
const noInput = z.strictObject({})
const catalogueDish = dish.extend({ available: z.boolean() })
const searchOutput = z.object({
  ...paging, matches: z.array(restaurant.extend({ dishes: z.array(catalogueDish), dishCount: z.number(), etaMinutes: z.number() })),
  mealPeriod: z.enum(['breakfast', 'lunch', 'snacks', 'dinner']).optional(),
})
const menuOutput = z.object({ ...paging, restaurant, matches: z.array(catalogueDish) })
export const toolDefinitions = {
  search_restaurants: {
    description: 'Search restaurant names, cuisines, or dish names in the delivery city. Use mealPeriod=now for suggestions based on Indian local time, or choose breakfast, lunch, snacks, or dinner. Budget and price filters are in rupees, returned prices are in paise. Spice is 0–5. ETA in minutes.',
    input: filterInput, output: searchOutput, readOnly: true,
  },
  get_menu: {
    description: 'Get paginated, profile-compatible dishes and current availability for one restaurant. Set openOnly=true to omit dishes from a closed restaurant.',
    input: filterInput.extend({ restaurantId, openOnly: z.boolean().default(false) }), output: menuOutput, readOnly: true,
  },
  add_to_cart: {
    description: 'Add quantity servings of a dish to the current single-restaurant cart. Relies on the active cart constraints.',
    input: z.strictObject({ dishId, quantity: quantity.default(1), restaurantId: restaurantId.optional() }), output: cart,
  },
  view_cart: { description: 'View this user’s cart, totals, ETA and deterministic safety checks.', input: noInput, output: cart, readOnly: true },
  preview_order: {
    description: 'Validate the exact current cart and create a short-lived total and delivery review. A successful preview never places an order. Wait for explicit consent.',
    input: z.strictObject({ restaurantId: restaurantId.optional() }), output: preview,
  },
  place_order: {
    description: `Place a simulated order after the user explicitly approves the preview. Over ₹2,000 requires separate approval and highValueAcknowledgement equal to "${highValueAcknowledgement}".`,
    input: z.strictObject({
      confirmationId: uuid, highValueAcknowledgement: z.literal(highValueAcknowledgement).optional(),
      highValueChallenge: uuid.optional(), beginHighValue: z.boolean().optional(),
    }),
    output: z.union([order, z.object({ requiresHighValue: z.literal(true), highValueChallenge: uuid, confirmationId: uuid, totalPaise: z.number() })]), destructive: true,
  },
  track_order: {
    description: 'Track a simulated order by ID, or omit the ID for the latest order.',
    input: z.strictObject({ orderId: uuid.optional() }), output: order, readOnly: true,
  },
  cancel_order: {
    description: 'Cancel the user’s simulated order before it goes out for delivery.',
    input: z.strictObject({ orderId: uuid }), output: order, destructive: true,
  },
  edit_cart: {
    description: 'Change an existing cart using exact dish IDs from view_cart or get_menu. Use set to replace a line quantity, remove to delete a line, and replace for a same-restaurant swap. Changes invalidate the previous preview. Clear or set the whole cart only when the user explicitly requests it.',
    input: z.strictObject({ edit: cartInput, expectedVersion: z.number().int().min(0).optional(), restaurantId: restaurantId.optional() }), output: cart, destructive: true,
  },
  set_cart_constraints: {
    description: 'Set stricter current order diet, excluded allergens, spice range (0–5), maximum total budget in rupees or delivery time limit in minutes. The current cart retains these restrictions until checkout or the user clears the cart in the app.',
    input: constraintsInput, output: cart,
  },
  order_history: {
    description: 'List recent simulated orders for the authenticated user.',
    input: noInput, output: z.object({ orders: z.array(order) }), readOnly: true,
  },
  preference_memory: {
    description: 'Get preferences based on delivered orders and a repeat suggestion checked against current catalogue and profile.',
    input: noInput, output: z.object({
      dishes: z.array(z.object({ id: dishId, name: z.string(), count: z.number() })),
      cuisines: z.array(z.string()), restaurants: z.array(z.string()), spice: z.number().nullable(), repeat: cart.nullable(),
    }), readOnly: true,
  },
  discard_preview: {
    description: 'Invalidate a previously issued preview owned by this account without placing an order or changing the cart.',
    input: z.strictObject({ confirmationId: uuid }), output: z.object({ discarded: z.literal(true) }), destructive: true,
  },
} as const

type Definition = { description: string; input: z.ZodType; output: z.ZodType; readOnly?: boolean; destructive?: boolean }
type ToolHandler = (input: unknown) => Promise<CallToolResult>
const toolMetadata = Object.entries<Definition>(toolDefinitions).map(([name, definition]) => ToolSchema.parse({
  name, description: definition.description,
  inputSchema: z.toJSONSchema(definition.input, { io: 'input' }),
  outputSchema: z.toJSONSchema(z.object({
    data: definition.output.optional(),
    error: z.object({ code: z.string(), message: z.string() }).optional(),
  })),
  annotations: { readOnlyHint: definition.readOnly ?? false, destructiveHint: definition.destructive ?? false, openWorldHint: false },
}))

function toolResult(structuredContent: Record<string, unknown>, isError = false): CallToolResult {
  return { structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }], isError }
}

function register<I extends z.ZodType, O extends z.ZodType>(
  handlers: Map<string, ToolHandler>, name: string, definition: Definition & { input: I; output: O },
  execute: (value: z.output<I>) => Promise<z.input<O>>,
) {
  handlers.set(name, async input => {
    const parsed = definition.input.safeParse(input)
    if (!parsed.success) {
      return toolResult({ error: { code: 'INVALID_INPUT', message: 'Arguments do not match the tool input schema.' } }, true)
    }
    try {
      const data = definition.output.safeParse(await execute(parsed.data))
      if (!data.success) throw new Problem('INTERNAL_ERROR', 'The service could not complete the request.', 500)
      return toolResult({ data: data.data })
    } catch (error) {
      const failure = problem(error)
      return toolResult({ error: { code: failure.code, message: failure.message } }, true)
    }
  })
}

export async function handleMcp(req: Request, res: Response, service: Commerce, id: string) {
  if (req.method !== 'POST') {
    res.set('Allow', 'POST').status(405).json({
      jsonrpc: '2.0', id: null, error: { code: -32000, message: 'This stateless endpoint accepts MCP requests over POST.' },
    })
    return
  }
  const server = new Server({ name: 'twiggy-genie', version: '0.1.0' }, { capabilities: { tools: {} } })
  const handlers = new Map<string, ToolHandler>()
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  const profile = () => getProfile(service.db, id)
  const rules = async (filter: Constraints) => {
    const [row] = await service.db.query<{ constraints: Constraints }>('SELECT constraints FROM carts WHERE user_id=$1', [id])
    return mergeConstraints(row?.constraints ?? {}, filter)
  }
  const tools = toolDefinitions
  register(handlers, 'search_restaurants', tools.search_restaurants, async filter =>
    search(service.db, await profile(), { ...filter, ...await rules(filter) }, service.now()),
  )
  register(handlers, 'get_menu', tools.get_menu, async ({ restaurantId, ...filter }) =>
    menu(service.db, await profile(), restaurantId, { ...filter, ...await rules(filter) }, service.now()),
  )
  register(handlers, 'add_to_cart', tools.add_to_cart, async ({ restaurantId, ...input }) =>
    service.edit(id, { operation: 'add', ...input }, undefined, false, restaurantId))
  register(handlers, 'view_cart', tools.view_cart, async () => service.cart(id))
  register(handlers, 'preview_order', tools.preview_order, async ({ restaurantId }) => service.preview(id, restaurantId))
  register(handlers, 'discard_preview', tools.discard_preview, async ({ confirmationId }) => service.discardPreview(id, confirmationId))
  register(handlers, 'place_order', tools.place_order, async input =>
    service.place(id, input.confirmationId, input.highValueAcknowledgement, input.highValueChallenge, input.beginHighValue))
  register(handlers, 'track_order', tools.track_order, async ({ orderId }) => {
    const result = orderId ? await service.order(id, orderId) : (await service.history(id))[0]
    if (!result) throw new Problem('ORDER_NOT_FOUND', 'You have no orders yet.', 404)
    return result
  })
  register(handlers, 'cancel_order', tools.cancel_order, async ({ orderId }) => service.order(id, orderId, true))
  register(handlers, 'edit_cart', tools.edit_cart, async ({ edit, expectedVersion, restaurantId }) =>
    service.edit(id, edit, expectedVersion, true, restaurantId))
  register(handlers, 'set_cart_constraints', tools.set_cart_constraints, async constraints =>
    service.edit(id, { operation: 'constraints', constraints }),
  )
  register(handlers, 'order_history', tools.order_history, async () => ({ orders: await service.history(id) }))
  register(handlers, 'preference_memory', tools.preference_memory, async () => service.preferences(id))
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: toolMetadata }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const handler = handlers.get(params.name)
    if (!handler) throw new McpError(ErrorCode.InvalidParams, 'Unknown tool.')
    return handler(params.arguments ?? {})
  })
  res.once('close', () => { void server.close().catch(() => undefined) })
  await server.connect(transport)
  await transport.handleRequest(req, res, req.body)
}
export async function connectMcp(endpoint: string, token: string, signal?: AbortSignal) {
  const client = new Client({ name: 'genie-agent', version: '0.1.0' })
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers: { Authorization: `Bearer ${token}` }, redirect: 'error' },
  })
  try {
    await client.connect(transport, { timeout: 8000, signal })
    return client
  } catch (error) {
    await client.close().catch(() => undefined)
    throw error
  }
}
