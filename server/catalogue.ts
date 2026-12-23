import type { Sql } from './db.js'
import { Problem, type Dish, type Filter, type Profile, type Restaurant } from './domain.js'
import { dishProblem, effective, isOpen, travelMinutes } from './safety.js'

export const restaurantCard = (row: Restaurant, now: Date) => ({
  id: row.id, name: row.name, city: row.city, cuisine: row.cuisine, rating: Number(row.rating),
  hours: row.open_hours, open: isOpen(row, now), priceBand: row.price_band,
})
export const dishCard = (row: Dish, travel: number) => ({
  id: row.id, restaurantId: row.restaurant_id, name: row.name, diet: row.veg_type,
  jain: row.jain_friendly, allergens: row.allergens, spice: row.spice_level,
  pricePaise: row.price_paise, prepMinutes: row.prep_minutes, etaMinutes: row.prep_minutes + travel,
  rating: Number(row.rating),
})
export function page<T>(items: T[], filter: Pick<Filter, 'page' | 'limit'>) {
  return {
    matches: items.slice((filter.page - 1) * filter.limit, filter.page * filter.limit),
    page: filter.page, limit: filter.limit, total: items.length,
  }
}
function matchingDishes(rows: Dish[], restaurant: Restaurant, profile: Profile, filter: Filter) {
  const rules = effective(profile, filter)
  const travel = travelMinutes(restaurant, profile)
  const terms = filter.query?.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const matchesQuery = (value: string) => terms.every(term => value.toLowerCase().includes(term))
  const nameMatches = [restaurant.name, restaurant.cuisine].some(matchesQuery)
  return rows.filter(row =>
    (nameMatches || matchesQuery(row.name)) &&
    (!filter.jain || row.jain_friendly) &&
    !dishProblem(row, rules) &&
    row.price_paise >= (filter.minPrice ?? 0) * 100 &&
    row.price_paise <= Math.min((filter.maxPrice ?? Infinity) * 100, rules.maxPaise ?? Infinity) &&
    row.spice_level >= (filter.minSpice ?? 0) && row.spice_level <= (filter.maxSpice ?? 5) &&
    row.prep_minutes + travel <= (filter.maxEta ?? Infinity)
  ).map(row => dishCard(row, travel))
    .sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.pricePaise - b.pricePaise || a.id.localeCompare(b.id))
}
export async function search(sql: Sql, profile: Profile, filter: Filter, now: Date) {
  const city = filter.city ?? profile.city
  const restaurants = await sql.query<Restaurant>('SELECT * FROM restaurants WHERE lower(city)=lower($1)', [city])
  const eligible = restaurants.filter(row =>
    (!filter.openOnly || isOpen(row, now)) && Number(row.rating) >= (filter.minRating ?? 0) &&
    (!filter.cuisine || row.cuisine.toLowerCase().includes(filter.cuisine.toLowerCase())),
  )
  if (!eligible.length) return page([], filter)
  const dishes = await sql.query<Dish>('SELECT * FROM dishes WHERE restaurant_id=ANY($1::text[])', [eligible.map(row => row.id)])
  const groups = Map.groupBy(dishes, row => row.restaurant_id)
  const matches = eligible.flatMap(row => {
    const dishes = matchingDishes(groups.get(row.id) ?? [], row, profile, filter)
    return dishes.length ? [{
      ...restaurantCard(row, now), dishCount: dishes.length,
      etaMinutes: Math.min(...dishes.map(dish => dish.etaMinutes)), dishes: dishes.slice(0, 6),
    }] : []
  }).sort((a, b) => Number(b.open) - Number(a.open) || b.rating - a.rating ||
    a.etaMinutes - b.etaMinutes || a.id.localeCompare(b.id))
  return page(matches, filter)
}
export async function restaurantById(sql: Sql, id: string) {
  const [row] = await sql.query<Restaurant>('SELECT * FROM restaurants WHERE id=$1', [id])
  if (!row) throw new Problem('RESTAURANT_NOT_FOUND', 'Restaurant not found.', 404)
  return row
}
export async function menu(sql: Sql, profile: Profile, id: string, filter: Filter, now: Date) {
  const row = await restaurantById(sql, id)
  const dishes = await sql.query<Dish>('SELECT * FROM dishes WHERE restaurant_id=$1', [id])
  return { restaurant: restaurantCard(row, now), ...page(matchingDishes(dishes, row, profile, filter), filter) }
}
