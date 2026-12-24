import type { Cart } from './commerce.js'
import type { toolDefinitions } from './mcp.js'

export type AgentTool = (name: keyof typeof toolDefinitions, args: Record<string, unknown>) => Promise<{
  data?: unknown; error?: unknown
}>
type Dish = Pick<Cart['items'][number], 'id' | 'name' | 'pricePaise'>
type Choice = { name: string; quantity: number }

function label(value: string) {
  return value.toLowerCase().trim().replace(/\s+/g, ' ')
    .replace(/\b(vada|dosa|pizza|burger|roll|paratha)s\b/g, '$1')
}
function namedDish<T extends { name: string }>(items: T[], name: string) {
  const wanted = label(name)
  const exact = items.filter(item => label(item.name) === wanted)
  if (exact.length === 1) return exact[0]
  if (exact.length > 1) return undefined
  const base = items.filter(item => label(item.name).replace(/\s*\([^)]*\)$/, '') === wanted)
  return base.length === 1 ? base[0] : undefined
}
function menuDish(items: Dish[], name: string) {
  const exact = items.filter(item => label(item.name) === label(name))
  return exact.sort((a, b) => a.pricePaise - b.pricePaise || a.id.localeCompare(b.id))[0] ?? namedDish(items, name)
}
const failure = (response: Awaited<ReturnType<AgentTool>>) =>
  (response.error as { message?: string } | undefined)?.message

export function cartReceipt(cart: Cart) {
  if (!cart.items.length) return 'Your cart is empty.'
  const total = (cart.totalPaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })
  return 'Your cart contains ' + cart.items.map(item => item.quantity + ' × ' + item.name).join(', ') + '. Total ₹' + total + '.'
}

export async function applyComposition(run: AgentTool, cart: Cart, choices: Choice[]) {
  const listing = cart.restaurant ? undefined : await run('search_restaurants', { query: label(choices[0].name), limit: 4 })
  const lookupFailure = listing && failure(listing)
  if (lookupFailure) return lookupFailure
  const matches = (listing?.data as { matches: { id: string }[] } | undefined)?.matches ?? []
  const venues = cart.restaurant ? [cart.restaurant.id] : matches.map(venue => venue.id)
  for (const restaurantId of venues) {
    const items = []
    for (const choice of choices) {
      const existing = namedDish(cart.items, choice.name)
      const menu = await run('get_menu', { restaurantId, query: existing?.name ?? label(choice.name), openOnly: true, limit: 20 })
      const issue = failure(menu)
      if (issue) return issue
      const matches = (menu.data as { matches: Dish[] } | undefined)?.matches ?? []
      const dish = existing ? matches.find(item => item.id === existing.id) : menuDish(matches, choice.name)
      if (!dish) break
      items.push({ dishId: dish.id, quantity: choice.quantity })
    }
    if (items.length !== choices.length) continue
    const changed = await run('edit_cart', { edit: { operation: 'set_items', items }, restaurantId, expectedVersion: cart.version })
    return failure(changed) ?? cartReceipt(changed.data as Cart)
  }
  return 'I couldn’t verify all those dishes together in one eligible menu. Which dish or restaurant would you like to change?'
}

export async function applySwap(run: AgentTool, cart: Cart, from: string, to: string) {
  const candidates = cart.items.filter(item => label(item.name).includes(label(from)))
  const item = namedDish(cart.items, from) ?? (candidates.length === 1 ? candidates[0] : undefined)
  const restaurantId = cart.restaurant?.id
  if (!item || !restaurantId) return 'Which dish in your cart would you like to swap?'
  const lessSpicy = /\b(?:less spicy|milder|mild)\b/i.test(to)
  if (lessSpicy && item.spice === 0) return 'That dish is already at the lowest spice level. Which replacement would you like?'
  const menu = await run('get_menu', { restaurantId, openOnly: true, limit: 20,
    ...(lessSpicy ? { maxSpice: item.spice - 1 } : { query: label(to) }),
  })
  const issue = failure(menu)
  if (issue) return issue
  const options = (menu.data as { matches: Dish[] } | undefined)?.matches ?? []
  const replacement = lessSpicy ? options[0] : menuDish(options, to)
  if (!replacement) return 'I couldn’t find an eligible replacement in this restaurant. Which other dish would you like?'
  const changed = await run('edit_cart', {
    edit: { operation: 'replace', dishId: item.id, replacementId: replacement.id, lessSpicy },
    restaurantId, expectedVersion: cart.version,
  })
  return failure(changed) ?? cartReceipt(changed.data as Cart)
}

export function quantityTarget(cart: Cart, name: string) {
  return namedDish(cart.items, name)
}
