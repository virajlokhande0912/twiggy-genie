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
  const item = namedDish(cart.items, from) ?? (candidates.length === 1 ? candidates[0] :
    /^(?:this|that|current|the) dish$/i.test(from) && cart.items.length === 1 ? cart.items[0] : undefined)
  const restaurantId = cart.restaurant?.id
  if (!item || !restaurantId) return 'Which dish in your cart would you like to swap?'
  const lessSpicy = /\b(?:less spicy|milder|mild)\b/i.test(to)
  const cheaper = /\b(?:cheaper|lower[- ]priced|less expensive)\b/i.test(to)
  if (lessSpicy && item.spice === 0) return 'That dish is already at the lowest spice level. Which replacement would you like?'
  if (cheaper && item.pricePaise <= 1) return 'I couldn’t find a cheaper replacement.'
  const menu = await run('get_menu', { restaurantId, openOnly: true, limit: 20,
    ...(lessSpicy ? { maxSpice: item.spice - 1 } : {}),
    ...(cheaper ? { maxPrice: (item.pricePaise - 1) / 100 } : {}),
    ...(!lessSpicy && !cheaper ? { query: label(to) } : {}),
  })
  const issue = failure(menu)
  if (issue) return issue
  const options = (menu.data as { matches: Dish[] } | undefined)?.matches ?? []
  const replacement = cheaper ? options.sort((a, b) => a.pricePaise - b.pricePaise)[0] :
    lessSpicy ? options[0] : menuDish(options, to)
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

export async function addNamedDish(run: AgentTool, cart: Cart, name: string, quantity: number, location?: string) {
  const wanted = label(name.split(/\s+from\s+/i)[0].replace(/\s+(?:dish|meal)$/i, ''))
  if (cart.restaurant && location && label(cart.restaurant.name) !== label(location)) {
    return 'Your cart is from another restaurant. Clear it first if you want to switch.'
  }
  let options: Dish[]
  if (cart.restaurant) {
    const result = await run('get_menu', { restaurantId: cart.restaurant.id, query: wanted, openOnly: true, limit: 20 })
    if (result.error) return failure(result)!
    options = (result.data as { matches: Dish[] }).matches
  } else {
    const result = await run('search_restaurants', { query: location ?? wanted, limit: 12 })
    if (result.error) return failure(result)!
    const venues = (result.data as { matches: { id: string; name: string; dishes: Dish[] }[] }).matches
    if (location) {
      const venue = venues.find(venue => label(venue.name) === label(location))
      if (!venue) return 'I couldn’t find that restaurant with eligible options. Would you like to see other restaurants?'
      const menu = await run('get_menu', { restaurantId: venue.id, query: wanted, openOnly: true, limit: 20 })
      if (menu.error) return failure(menu)!
      options = (menu.data as { matches: Dish[] }).matches
    } else options = venues.flatMap(venue => venue.dishes)
  }
  options = options.filter(dish => label(dish.name).includes(wanted))
    .sort((a, b) => Number(label(b.name) === wanted) - Number(label(a.name) === wanted) || a.pricePaise - b.pricePaise)
  const candidate = options.find(dish => cart.safety.maxBudgetPaise === null ||
    cart.totalPaise + dish.pricePaise * quantity <= cart.safety.maxBudgetPaise)
  if (!candidate) return options.length
    ? 'Those servings would take your cart over budget. Try a smaller quantity or ask for a lower-priced option.'
    : 'I couldn’t verify a matching dish with your current restrictions. Would you like to see eligible alternatives?'
  const result = await run('add_to_cart', { dishId: candidate.id, quantity })
  return failure(result) ?? cartReceipt(result.data as Cart)
}
