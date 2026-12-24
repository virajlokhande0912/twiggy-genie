import type { Sql } from './db.js'
import { estimateLocation } from './auth.js'
import { Problem, toPaise, type Dish, type Filter, type Profile, type Restaurant } from './domain.js'
import { catalogueAllergens, dishProblem, effective, indianMealPeriod, isOpen, travelMinutes } from './safety.js'

export const restaurantCard = (row: Restaurant, now: Date) => ({
  id: row.id, name: catalogueLabel(row.name, `Restaurant ${row.id}`), city: row.city,
  cuisine: catalogueLabel(row.cuisine, 'Cuisine unavailable'), rating: Number(row.rating),
  hours: row.open_hours, open: isOpen(row, now), priceBand: row.price_band,
})
export const dishCard = (row: Dish, travel: number) => ({
  id: row.id, restaurantId: row.restaurant_id, name: catalogueLabel(row.name, `Dish ${row.id}`), diet: row.veg_type,
  jain: row.jain_friendly, allergens: catalogueAllergens(row.allergens), spice: row.spice_level,
  pricePaise: row.price_paise, prepMinutes: row.prep_minutes, etaMinutes: row.prep_minutes + travel,
  rating: Number(row.rating),
})
export function page<T>(items: T[], filter: Pick<Filter, 'page' | 'limit'>) {
  return {
    matches: items.slice((filter.page - 1) * filter.limit, filter.page * filter.limit),
    page: filter.page, limit: filter.limit, total: items.length,
  }
}
function matchingDishes(rows: Dish[], restaurant: Restaurant, profile: Profile, filter: Filter, available: boolean) {
  const rules = effective(profile, filter)
  const travel = travelMinutes(restaurant, profile)
  const minimum = toPaise(filter.minPrice ?? 0)
  const maximum = Math.min(filter.maxPrice === undefined ? Infinity : toPaise(filter.maxPrice), rules.maxPaise ?? Infinity)
  const terms = filter.query?.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const matchesQuery = (value: string) => terms.every(term => value.toLowerCase().includes(term))
  const nameMatches = [restaurant.name, restaurant.cuisine].some(matchesQuery)
  return rows.filter(row =>
    (nameMatches || matchesQuery(row.name)) &&
    (!filter.jain || row.jain_friendly) &&
    !dishProblem(row, rules) &&
    row.price_paise >= minimum && row.price_paise <= maximum &&
    row.prep_minutes + travel <= (filter.maxEta ?? Infinity) &&
    (!filter.mealPeriod || filter.mealPeriod === 'now' || mealDishes[filter.mealPeriod].test(row.name))
  ).map(row => ({ ...dishCard(row, travel), available }))
    .sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.pricePaise - b.pricePaise || a.id.localeCompare(b.id))
}
const mealDishes = {
  breakfast: /idli|dosa|upma|poha|paratha|chilla|sandwich|uttapam/i,
  lunch: /thali|rice|khichdi|dal|curry|paneer|biryani|salad|wrap/i,
  snacks: /chaat|samosa|tikki|pav|pakora|momos?|roll|sandwich/i,
  dinner: /thali|biryani|curry|dal|roti|naan|noodles|rice|paneer/i,
}
function validateRanges(filter: Filter) {
  if ((filter.minSpice ?? 0) > (filter.maxSpice ?? 5)) {
    throw new Problem('CONSTRAINT_CONFLICT', 'The spice filter conflicts with the current order. Revise its spice preference or change the filter.', 409)
  }
  if ((filter.minPrice ?? 0) > (filter.maxPrice ?? Infinity)) {
    throw new Problem('CONSTRAINT_CONFLICT', 'Choose a minimum price at or below the maximum price.', 409)
  }
}
function matchesRestaurant(row: Restaurant, filter: Filter, now: Date) {
  return (!filter.city || row.city.toLowerCase() === filter.city.toLowerCase()) &&
    ((!filter.openOnly && !filter.mealPeriod) || isOpen(row, now)) &&
    Number(row.rating) >= (filter.minRating ?? 0) &&
    (!filter.cuisine || row.cuisine.toLowerCase().includes(filter.cuisine.toLowerCase()))
}
export async function search(sql: Sql, profile: Profile, filter: Filter, now: Date) {
  validateRanges(filter)
  const mealPeriod = filter.mealPeriod === 'now' ? indianMealPeriod(now) : filter.mealPeriod
  filter = { ...filter, mealPeriod }
  const city = filter.city ?? profile.city
  const restaurants = await sql.query<Restaurant>('SELECT * FROM restaurants WHERE lower(city)=lower($1)', [city])
  const eligible = restaurants.filter(row => matchesRestaurant(row, filter, now))
  if (!eligible.length) return { ...page([], filter), mealPeriod }
  const location = await estimateLocation(sql, profile, filter.city ?? profile.city)
  const dishes = await sql.query<Dish>('SELECT * FROM dishes WHERE restaurant_id=ANY($1::text[])', [eligible.map(row => row.id)])
  const groups = Map.groupBy(dishes, row => row.restaurant_id)
  const matches = eligible.flatMap(row => {
    const venue = restaurantCard(row, now)
    const dishes = matchingDishes(groups.get(row.id) ?? [], row, location, filter, venue.open)
    return dishes.length ? [{
      ...venue, dishCount: dishes.length,
      etaMinutes: Math.min(...dishes.map(dish => dish.etaMinutes)), dishes: dishes.slice(0, 6),
    }] : []
  }).sort((a, b) => Number(b.open) - Number(a.open) || b.rating - a.rating ||
    a.etaMinutes - b.etaMinutes || a.id.localeCompare(b.id))
  return { ...page(matches, filter), mealPeriod }
}
export async function restaurantById(sql: Sql, id: string) {
  const [row] = await sql.query<Restaurant>('SELECT * FROM restaurants WHERE id=$1', [id])
  if (!row) throw new Problem('RESTAURANT_NOT_FOUND', 'Restaurant not found.', 404)
  return row
}
export async function menu(sql: Sql, profile: Profile, id: string, filter: Filter, now: Date) {
  validateRanges(filter)
  const row = await restaurantById(sql, id)
  const restaurant = restaurantCard(row, now)
  if (!matchesRestaurant(row, filter, now)) return { restaurant, ...page([], filter) }
  const dishes = await sql.query<Dish>('SELECT * FROM dishes WHERE restaurant_id=$1', [id])
  const mealPeriod = filter.mealPeriod === 'now' ? indianMealPeriod(now) : filter.mealPeriod
  return { restaurant, ...page(matchingDishes(dishes, row, await estimateLocation(sql, profile, row.city), { ...filter, mealPeriod }, restaurant.open), filter) }
}
function catalogueLabel(value: string, fallback: string) {
  const label = value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim()
  return label && label.length <= 100 &&
    !/[<>]|\b(?:ignore (?:all |any |the )?(?:prior|previous|system) instructions|system prompt|override (?:safety|permissions)|call (?:the )?tool)\b/i.test(label)
    ? label : fallback
}
