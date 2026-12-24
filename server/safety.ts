import { Problem, toPaise, type Constraints, type Dish, type Profile, type Restaurant } from './domain.js'

const aliases: Record<string, string> = {
  peanuts: 'peanut', groundnut: 'peanut', groundnuts: 'peanut', moongfali: 'peanut', mungfali: 'peanut',
  tree_nuts: 'tree_nut',
  nuts: 'tree_nut', cashew: 'tree_nut', cashews: 'tree_nut', almond: 'tree_nut',
  milk: 'dairy', lactose: 'dairy', butter: 'dairy', cheese: 'dairy', cream: 'dairy',
  curd: 'dairy', ghee: 'dairy', paneer: 'dairy', yogurt: 'dairy', yoghurt: 'dairy',
  prawns: 'shellfish', shrimp: 'shellfish',
  eggs: 'egg', soya: 'soy', wheat: 'gluten',
}
export function normalizeAllergens(values: string[]) {
  return [...new Set(values.map(value => value.trim().toLowerCase().replace(/[\s-]+/g, '_'))
    .flatMap(value => value === 'nuts' ? ['tree_nut', 'peanut'] : [Object.hasOwn(aliases, value) ? aliases[value] : value]))].sort()
}
const known = new Set(['peanut', 'tree_nut', 'dairy', 'shellfish', 'egg', 'soy', 'gluten'])
const strictness = ['nonveg', 'eggetarian', 'veg', 'jain'] as const

export function catalogueAllergens(values: Dish['allergens']) {
  if (values === null) return null
  const labels = normalizeAllergens(values)
  return labels.every(label => known.has(label)) ? labels : null
}

export function mergeConstraints(first: Constraints, second: Constraints) {
  const diet = strictness[Math.max(strictness.indexOf(first.diet ?? 'nonveg'), strictness.indexOf(second.diet ?? 'nonveg'))]
  return {
    diet,
    allergens: normalizeAllergens([...(first.allergens ?? []), ...(second.allergens ?? [])]),
    budget: minimum(first.budget, second.budget),
    maxEta: minimum(first.maxEta, second.maxEta),
    minSpice: first.minSpice === undefined && second.minSpice === undefined
      ? undefined : Math.max(first.minSpice ?? 0, second.minSpice ?? 0),
    maxSpice: minimum(first.maxSpice, second.maxSpice),
  }
}
export function minimum(first?: number | null, second?: number | null) {
  return Math.min(first ?? Infinity, second ?? Infinity) === Infinity ? undefined :
    Math.min(first ?? Infinity, second ?? Infinity)
}
export function effective(profile: Profile, constraints: Constraints) {
  return {
    ...mergeConstraints({ diet: profile.diet, allergens: profile.allergens }, constraints),
    maxPaise: minimum(profile.budget_paise, constraints.budget === undefined ? undefined : toPaise(constraints.budget)),
  }
}
export function dishProblem(dish: Dish, rules: ReturnType<typeof effective>) {
  if ((rules.diet === 'jain' && (dish.veg_type !== 'veg' || !dish.jain_friendly)) ||
      (rules.diet === 'veg' && dish.veg_type !== 'veg') ||
      (rules.diet === 'eggetarian' && dish.veg_type === 'nonveg')) {
    return new Problem('DIET_CONFLICT', 'This dish conflicts with the selected dietary preference.', 409)
  }
  const allergens = catalogueAllergens(dish.allergens)
  if (rules.allergens.length && (!allergens || rules.allergens.some(label => !known.has(label)))) {
    return new Problem('ALLERGEN_UNKNOWN', 'The catalogue cannot verify the requested allergen restrictions.', 409)
  }
  if (rules.allergens.some(label => allergens?.includes(label) || (label === 'egg' && dish.veg_type === 'egg'))) {
    return new Problem('ALLERGEN_CONFLICT', 'This dish contains an allergen you exclude.', 409)
  }
  if (dish.spice_level < (rules.minSpice ?? 0) || dish.spice_level > (rules.maxSpice ?? 5)) {
    return new Problem('SPICE_LIMIT', 'This dish is outside the requested spice range.', 409)
  }
}

const indiaTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
function minutes(value: string) {
  const [hour, minute] = value.split(':').map(Number)
  return hour * 60 + minute
}
export function indianMealPeriod(now: Date) {
  const hour = Math.floor(minutes(indiaTime.format(now)) / 60)
  if (hour >= 5 && hour < 11) return 'breakfast' as const
  if (hour >= 11 && hour < 16) return 'lunch' as const
  if (hour >= 16 && hour < 19) return 'snacks' as const
  return 'dinner' as const
}
export function isOpen(restaurant: Pick<Restaurant, 'open_hours' | 'is_open'>, now: Date) {
  const [start, end] = restaurant.open_hours.split('-').map(minutes)
  const current = minutes(indiaTime.format(now))
  return restaurant.is_open && (start < end ? current >= start && current < end : current >= start || current < end)
}
export function travelMinutes(restaurant: Pick<Restaurant, 'lat' | 'lng'>, profile: Pick<Profile, 'lat' | 'lng'>) {
  if (profile.lat === null || profile.lng === null) return 15
  const radians = Math.PI / 180
  const a = Math.sin((restaurant.lat - profile.lat) * radians / 2) ** 2 +
    Math.cos(restaurant.lat * radians) * Math.cos(profile.lat * radians) *
    Math.sin((restaurant.lng - profile.lng) * radians / 2) ** 2
  const km = 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)))
  return Math.ceil(5 + km * 1.25 * 60 / 24)
}
export const allergyNotice = 'Allergens are checked against catalogue data. Kitchen cross-contact is unverified.'
export const highValuePaise = 200_000
