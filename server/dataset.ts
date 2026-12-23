import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { diet, dishId, restaurantId } from './domain.js'
import type { Database } from './db.js'

const hours = /^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/
const restaurant = z.strictObject({
  id: restaurantId, name: z.string().min(1), city: z.string().min(1), cuisine: z.string().min(1),
  description: z.string().min(1), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5), open_hours: z.string().regex(hours), is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
})
const label = z.enum(['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'])
const dish = z.strictObject({
  id: dishId, restaurant_id: restaurantId, name: z.string().min(1),
  veg_type: z.enum(['veg', 'egg', 'nonveg']), jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5), allergens: z.array(label),
  price: z.number().positive().max(200_000), prep_minutes: z.number().int().positive(), rating: z.number().min(0).max(5),
})
const intent = z.object({
  id: z.number().int().positive(), text: z.string().min(1),
  profile: z.object({ diet, city: z.string(), allergens: z.array(label), budget: z.number().optional() }),
  expect: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])),
})

export async function readDataset(directory: string) {
  const [rawRestaurants, rawDishes, rawIntents] = await Promise.all(
    ['restaurants.json', 'dishes.json', 'intents.json'].map(async file => JSON.parse(
      await readFile(join(directory, file), 'utf8'),
    )),
  )
  const restaurants = z.array(restaurant).length(120).parse(rawRestaurants)
  const dishes = z.array(dish).length(3000).parse(rawDishes)
  const intents = z.array(intent).length(40).parse(rawIntents)
  const cities = new Set(restaurants.map(row => row.city))
  const restaurantIds = new Set(restaurants.map(row => row.id))
  if (cities.size !== 6 || restaurantIds.size !== restaurants.length ||
      new Set(dishes.map(row => row.id)).size !== dishes.length ||
      new Set(intents.map(row => row.id)).size !== intents.length ||
      intents.some(row => !cities.has(row.profile.city)) ||
      dishes.some(row => !restaurantIds.has(row.restaurant_id) || (row.jain_friendly && row.veg_type !== 'veg'))) {
    throw new Error('The catalogue failed integrity checks.')
  }
  const counts = new Map<string, number>()
  for (const row of dishes) counts.set(row.restaurant_id, (counts.get(row.restaurant_id) ?? 0) + 1)
  if ([...restaurantIds].some(id => counts.get(id) !== 25)) throw new Error('Expected 25 dishes per restaurant.')
  return { restaurants, dishes: dishes.map(({ price, ...row }) => ({ ...row, price_paise: Math.round(price * 100) })), intents }
}

export async function importDataset(db: Database, data: Awaited<ReturnType<typeof readDataset>>) {
  return db.transaction(async sql => {
    await sql.query('SELECT pg_advisory_xact_lock(18605152)')
    await sql.query(`INSERT INTO restaurants
      SELECT * FROM jsonb_populate_recordset(NULL::restaurants, $1::jsonb)
      ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, city=EXCLUDED.city, cuisine=EXCLUDED.cuisine,
      description=EXCLUDED.description, lat=EXCLUDED.lat, lng=EXCLUDED.lng, rating=EXCLUDED.rating,
      open_hours=EXCLUDED.open_hours, is_open=EXCLUDED.is_open, price_band=EXCLUDED.price_band`, [JSON.stringify(data.restaurants)])
    await sql.query(`INSERT INTO dishes
      SELECT * FROM jsonb_populate_recordset(NULL::dishes, $1::jsonb)
      ON CONFLICT (id) DO UPDATE SET restaurant_id=EXCLUDED.restaurant_id, name=EXCLUDED.name,
      veg_type=EXCLUDED.veg_type, jain_friendly=EXCLUDED.jain_friendly, spice_level=EXCLUDED.spice_level,
      allergens=EXCLUDED.allergens, price_paise=EXCLUDED.price_paise, prep_minutes=EXCLUDED.prep_minutes,
      rating=EXCLUDED.rating`, [JSON.stringify(data.dishes)])
    const [counts] = await sql.query<{ restaurants: number; dishes: number; cities: number }>(`SELECT
      (SELECT COUNT(*)::int FROM restaurants) AS restaurants, (SELECT COUNT(*)::int FROM dishes) AS dishes,
      (SELECT COUNT(DISTINCT city)::int FROM restaurants) AS cities`)
    if (counts.restaurants !== 120 || counts.dishes !== 3000 || counts.cities !== 6) throw new Error('Unexpected seeded counts.')
    return { ...counts, sampleIntents: data.intents.length }
  })
}
