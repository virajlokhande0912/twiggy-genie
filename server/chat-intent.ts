import { constraintsInput, type Constraints } from './domain.js'
import { normalizeAllergens } from './safety.js'

export function approvalIntent(text: string) {
  const value = text.toLowerCase().trim().replace(/[.!।]+$/, '').replace(/[, ]+/g, ' ')
  if (/^(?:no|no thanks|no thank you|decline|don't place (?:it|(?:my|the) order)|nahin?|नहीं|mat karo)$/.test(value)) return 'decline'
  if (/^(?:yes cancel(?: (?:my|the))? (?:order|it)|(?:haan?|han) cancel kar do)$/.test(value)) return 'cancel'
  if (/^(?:(?:yes )?(?:place|confirm)(?: (?:my|the))? order|yes place it|(?:haan?|han) order kar do|(?:हाँ|हां) ऑर्डर कर दो)$/.test(value)) return 'place'
  if (/^(?:yes(?: please| confirm it)?|confirm|approve|go ahead|(?:haan?|han)(?: confirm kar do)?|हाँ|हां)$/.test(value)) return 'approve'
  if (/^(?:i approve the high-value total|approve high value(?: total)?|haan high value total approve hai)$/.test(value)) return 'high'
  if (requestedQuantity(value) !== undefined ||
      /(?:^|\b)(?:add|make|remove|clear|reset|start over|swap|replace|change|switch|instead|increase|decrease|mild|less spicy|budget|deliver|minutes|bana do|hata do|preview|review|checkout)(?:\b|$)/i.test(value)) return 'edit'
  return 'ambiguous'
}

export const clearCartIntent = (text: string) =>
  /^(?:please )?(?:clear|empty|reset)(?: my| the)? cart(?: and start (?:over|a new request))?[.!]?$/i.test(text.trim())

export function requestedRestaurant(text: string) {
  return text.match(/\bfrom\s+(?:the\s+)?([\p{L}][\p{L}'’-]*(?:[ \t]+[\p{L}][\p{L}'’-]*){0,5}[ \t]+\d{1,3})\b/iu)?.[1]
}

export function requestedQuantity(text: string) {
  const input = text.trim().replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x966))
  const match = input.match(/^(?:make (?:it|that)|quantity to)\s+(one|two|three|four|five|\d{1,2})[.!]?$|^(ek|do|teen|char|paanch|एक|दो|तीन|चार|पाँच|\d{1,2})\s+(?:kar do|bana do|कर दो|बना दो)[.!।]?$/i)
  const number = match?.[1] ?? match?.[2]
  if (!number) return undefined
  const words: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, ek: 1, do: 2, teen: 3, char: 4, paanch: 5,
    एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5,
  }
  return words[number.toLowerCase()] ?? Number(number)
}

export function orderPortions(text: string) {
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 }
  const match = text.match(/\bfor\s+(one|two|three|four|five|\d{1,2})\s*(?:people|servings)?[.!]?$/i) ??
    text.match(/^\s*(?:please\s+)?order\s+(one|two|three|four|five|\d{1,2})\s+\p{L}/iu)
  const value = match ? words[match[1].toLowerCase()] ?? Number(match[1]) : undefined
  return value !== undefined && value >= 1 && value <= 20 ? value : undefined
}

export function extractConstraints(text: string): Constraints | null {
  const value = text.replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x966))
  const amount = /\b(?:under|at most|up to|budget(?: of| to| is)?|below|within|max(?:imum)?)\s*(₹|rs\.?\s*)?\s*(\d[\d,]{0,7}(?:\.\d+)?)(?![\d,]|\.\d)/gi
  const matches = [...value.matchAll(amount)]
  const max = matches.find(match => match[1] || !/^\s*(?:(?:minutes?|mins?|hours?|km|minut)\b|मिनट)/i.test(value.slice(match.index! + match[0].length)))
  const localBudget = value.match(/(?:₹\s*)?(\d[\d,]{0,7}(?:\.\d+)?)\s*(?:rupees?|rupay[ae]?|rs\.?)?\s*(?:ke\s+andar\b|के अंदर)/i)
  const budget = (max?.[2] ?? localBudget?.[1])?.replaceAll(',', '')
  const eta = value.match(/\b(?:in|within|under|eta(?: to)?|delivery(?: in| time to)?)\s+(\d{1,3})\s*(?:(?:minutes?|mins?|minut)\b|मिनट)/i)
    ?? value.match(/(\d{1,3})\s*(?:minutes?|mins?|minut)\s*(?:mein|me|ke andar)\b|(\d{1,3})\s*मिनट\s*में/i)
  const diet = /\bjain\b|जैन/i.test(value) ? 'jain' : /\beggetarian\b/i.test(value) ? 'eggetarian' :
    /(?<!non[-\s])\b(?:vegetarian|veg|shakahari)\b|शाकाहारी/i.test(value) ? 'veg' : undefined
  const mild = /\b(?:mild|not spicy|zyada teekha nahi|kam teekha)\b|कम तीखा/i.test(value)
  const spicy = /\b(?:spicy|teekha|tikha)\b|तीखा/i.test(value) && !/\b(?:less spicy|kam teekha)\b/i.test(value)
  const allergens: string[] = []
  for (const label of ['peanuts?', 'groundnuts?', 'moongfali', 'mungfali', 'tree[ -]nuts?', 'dairy', 'milk', 'eggs?', 'shellfish', 'soy', 'gluten']) {
    if (new RegExp(`(?:\\bno\\s+|\\bwithout\\s+|\\ballergic to\\s+|\\bavoid\\s+)(?:[^.!?;]{0,40}\\b)?(${label})\\b|\\b(${label})[- ]free\\b|\\b(${label})\\s+(?:bilkul\\s+)?(?:nahi|nahin|mat)\\b`, 'i').test(value)) {
      allergens.push(label.replace('?', '').replace('[ -]', '_'))
    }
  }
  for (const allergy of value.matchAll(/\b(?:allergic to|allergy to)\s+([a-z][a-z ,&-]{0,55}?)(?=[.!?;]|\s+(?:please|under|within|but|for lunch|for dinner|so I|I want)\b|$)/gi)) {
    for (const ingredient of allergy[1].split(/\s+and\s+|,|&/i)) {
      const label = ingredient.trim()
      if (/^[a-z-]+(?:\s+[a-z-]+)?$/i.test(label)) allergens.push(label)
    }
  }
  if (/मूंगफली\s*(?:नहीं|मत)/.test(value)) allergens.push('peanut')
  const parsed = constraintsInput.parse({
    budget: budget ? Number(budget) : undefined, maxEta: eta ? Number(eta[1] ?? eta[2]) : undefined,
    diet, allergens: normalizeAllergens(allergens), minSpice: spicy && !mild ? 3 : undefined, maxSpice: mild ? 2 : undefined,
  })
  return budget || eta || diet || allergens.length || spicy || mild ? parsed : null
}
