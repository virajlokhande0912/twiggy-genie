import { z } from 'zod'

export const diets = ['veg', 'jain', 'eggetarian', 'nonveg'] as const
export const diet = z.enum(diets)
export const allergenList = z.array(z.string().trim().min(1).max(40)).max(20)
export const money = z.number().min(0.01).max(200_000).multipleOf(0.01)
export const toPaise = (rupees: number) => Math.round(rupees * 100)
export const restaurantId = z.string().regex(/^R\d{3}$/)
export const dishId = z.string().regex(/^D\d{4}$/)
export const uuid = z.uuid()
export const profileInput = z.strictObject({
  name: z.string().trim().min(1).max(80), city: z.string().trim().min(1).max(40),
  address: z.string().trim().min(5).max(250),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  diet, allergens: allergenList.default([]), budget: money.nullable().optional(),
}).refine(v => (v.lat == null) === (v.lng == null), { message: 'Supply both latitude and longitude.' })
export const evaluatorInput = z.strictObject({
  city: profileInput.shape.city, diet, allergens: allergenList.default([]), budget: money.optional(),
})
export const constraintsInput = z.strictObject({
  diet: diet.optional(), allergens: allergenList.optional(), budget: money.optional(),
  maxEta: z.number().int().min(1).max(180).optional(),
  minSpice: z.number().int().min(0).max(5).optional(), maxSpice: z.number().int().min(0).max(5).optional(),
})
export const filterInput = constraintsInput.extend({
  query: z.string().trim().max(120).optional(), city: profileInput.shape.city.optional(),
  cuisine: z.string().trim().max(60).optional(),
  mealPeriod: z.enum(['now', 'breakfast', 'lunch', 'snacks', 'dinner']).optional(),
  jain: z.boolean().optional(), minPrice: money.optional(), maxPrice: money.optional(),
  minRating: z.number().min(0).max(5).optional(), openOnly: z.boolean().default(true),
  page: z.number().int().min(1).max(100).default(1),
  limit: z.number().int().min(1).max(20).default(6),
})
export const quantity = z.number().int().min(1).max(20)
export const cartInput = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('add'), dishId, quantity: quantity.default(1) }),
  z.strictObject({ operation: z.literal('set'), dishId, quantity }),
  z.strictObject({ operation: z.literal('remove'), dishId }),
  z.strictObject({ operation: z.literal('replace'), dishId, replacementId: dishId, quantity: quantity.optional(), lessSpicy: z.boolean().optional() }),
  z.strictObject({ operation: z.literal('set_items'), items: z.array(z.strictObject({ dishId, quantity })).min(1).max(20) }),
  z.strictObject({ operation: z.literal('clear'), resetPreferences: z.boolean().optional() }),
  z.strictObject({ operation: z.literal('constraints'), constraints: constraintsInput, revise: z.boolean().optional() }),
])
export type Constraints = z.infer<typeof constraintsInput>
export type Filter = z.infer<typeof filterInput>
export type Edit = z.infer<typeof cartInput>
export type Profile = {
  id: string; name: string; city: string; address: string; lat: number | null; lng: number | null
  diet: z.infer<typeof diet>; allergens: string[]; budget_paise: number | null; profile_version: number
}
export type Restaurant = {
  id: string; name: string; city: string; cuisine: string; description: string; lat: number; lng: number
  rating: string | number; open_hours: string; is_open: boolean; price_band: number
}
export type Dish = {
  id: string; restaurant_id: string; name: string; veg_type: 'veg' | 'egg' | 'nonveg'
  jain_friendly: boolean; spice_level: number; allergens: string[] | null; price_paise: number
  prep_minutes: number; rating: string | number
}
export type CartLine = { dishId: string; quantity: number }
export class Problem extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message)
  }
}
export function problem(error: unknown) {
  if (error instanceof Problem) return error
  if (error instanceof z.ZodError) return new Problem('INVALID_INPUT', error.issues[0]?.message ?? 'Invalid input.')
  return new Problem('INTERNAL_ERROR', 'The service could not complete the request.', 500)
}
