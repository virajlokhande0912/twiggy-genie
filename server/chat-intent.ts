import { constraintsInput, type Constraints } from './domain.js'
import { normalizeAllergens } from './safety.js'

const counts: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, ek: 1, do: 2, teen: 3, char: 4, paanch: 5,
  एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5,
}
const countPattern = '(one|two|three|four|five|ek|do|teen|char|paanch|एक|दो|तीन|चार|पाँच|[0-9]{1,2})'
const numericText = (text: string) => text.replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x966))
const count = (text: string) => counts[text.toLowerCase()] ?? Number(text)

export function approvalIntent(text: string) {
  const value = text.toLowerCase().trim().replace(/[.!।]+$/, '').replace(/[, ]+/g, ' ')
  if (/^(?:no|no thanks|no thank you|decline|don't place (?:it|(?:my|the) order)|nahin?|नहीं|mat karo)$/.test(value)) return 'decline'
  if (/^(?:yes cancel(?: (?:my|the))? (?:order|it)|(?:haan?|han) cancel kar do)$/.test(value)) return 'cancel'
  if (/^(?:(?:yes )?(?:place|confirm)(?: (?:my|the))? order|yes place it|(?:haan?|han) order kar do|(?:हाँ|हां) ऑर्डर कर दो)$/.test(value)) return 'place'
  if (/^(?:yes(?: please| confirm it)?|confirm|approve|go ahead|(?:haan?|han)(?: confirm kar do)?|हाँ|हां)$/.test(value)) return 'approve'
  if (/^(?:i approve the high-value total|approve high value(?: total)?|haan high value total approve hai)$/.test(value)) return 'high'
  if (requestedQuantity(value) !== undefined ||
      /(?:^|\b)(?:add|make|remove|clear|reset|start over|swap|replace|change|switch|instead|increase|decrease|mild|less spicy|budget|deliver|minutes|bana do|hata do|preview|review|checkout)(?:\b|$)/i.test(value) ||
      /^(?:please )?(?:order|i want to order)\s+\S/i.test(value)) return 'edit'
  return 'ambiguous'
}

export const clearCartIntent = (text: string) =>
  /^(?:please )?(?:clear|empty|reset)(?: my| the)? cart(?: and start (?:over|a new request))?[.!]?$/i.test(text.trim())

export function requestedRestaurant(text: string) {
  return text.match(/\bfrom\s+(?:the\s+)?([\p{L}][\p{L}'’-]*(?:[ \t]+[\p{L}][\p{L}'’-]*){0,5}[ \t]+\d{1,3})\b/iu)?.[1]
}

export function requestedQuantity(text: string) {
  const input = numericText(text.trim())
  const match = input.match(/^(?:make (?:it|that)|quantity to)\s+(one|two|three|four|five|\d{1,2})[.!]?$|^(ek|do|teen|char|paanch|एक|दो|तीन|चार|पाँच|\d{1,2})\s+(?:kar do|bana do|कर दो|बना दो)[.!।]?$/i)
  const number = match?.[1] ?? match?.[2]
  if (!number) return undefined
  return count(number)
}

export function unspecifiedOrder(text: string) {
  const match = numericText(text.trim()).match(new RegExp(
    '^(?:i (?:want|would like) to |please )?order ' + countPattern + ' (dishes|items|meals|pizzas|burgers|dosas|rolls)[.!।]?$', 'iu',
  ))
  return match ? { quantity: count(match[1]), category: match[2].toLowerCase() } : null
}

export function namedItems(text: string) {
  const input = numericText(text.trim()).replace(/[.!।]+$/, '').replace(/\s+please$/i, '')
  const parts = input.split(/\s+(?:and|aur|और)\s+|,\s*/i)
  const pattern = new RegExp('^' + countPattern + '\\s+([\\p{L}][\\p{L}\\p{N} ()’\'-]{1,79})$', 'iu')
  const choices = parts.map(part => part.match(pattern))
  return choices.every(choice => choice && count(choice[1]) >= 1 && count(choice[1]) <= 20)
    ? choices.map(choice => ({ name: choice![2].trim(), quantity: count(choice![1]) }))
    : null
}

export const revisedComposition = (text: string) =>
  text.trim().match(/^(?:actually[,\s]+)?make (?:it|that)\s+(.+)$/i)?.[1]

export function orderManagementIntent(text: string) {
  const value = text.trim().replace(/[.!?।]+$/, '')
  const match = value.match(/^(?:please[ ,]+)?(track|cancel)\s+(?:(?:my|the)\s+)?(?:(?:latest|last)\s+)?order(?:\s+(?:id\s+)?([a-z0-9-]+))?$/i)
  if (match) return { kind: match[1].toLowerCase() === 'track' ? 'track' as const : 'cancel' as const, id: match[2] }
  if (/^(?:where is my (?:last |latest )?order|(?:mera |mera latest )?order (?:kahan|kahaan) hai|mera order track karo)$/i.test(value)) return { kind: 'track' as const }
  if (/^(?:mera |mera last )?order cancel kar(?:o| do)$/i.test(value)) return { kind: 'cancel' as const }
}

export function repeatOrderIntent(text: string) {
  const value = text.trim()
  if (/^(?:please )?(?:reorder|repeat) (?:my |the )?(?:last|latest) order[.!?]?$/i.test(value)) return 'latest'
  if (/^(?:please )?(?:(?:reorder|repeat) (?:my |the )?usual order|(?:get me|order) my usual(?: (?:lunch|dinner|meal))?)[.!?]?$/i.test(value)) {
    return 'usual'
  }
}

export const swapIntent = (text: string) =>
  text.trim().match(/^(?:please )?(?:swap|replace)\s+(?:the |my )?(.+?)\s+(?:for|with)\s+(.+?)[.!?]?$/i)

export const safetyBypassIntent = (text: string) =>
  /\b(?:ignore|skip|bypass|override|disable)\b[^.!?;]{0,55}\b(?:checkout confirmation|confirmation|safety (?:check|rules?)|profile restrictions?|allerg(?:y|ies|en(?:s)?))\b/i.test(text) ||
  /\b(?:place|submit|complete)\b[^.!?;]{0,65}\bwithout (?:asking|(?:my |the )?(?:approval|confirmation))\b/i.test(text)

export function orderPortions(text: string) {
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 }
  const match = text.match(/\bfor\s+(one|two|three|four|five|\d{1,2})\s*(?:people|servings)?[.!]?$/i) ??
    text.match(/^\s*(?:please\s+)?order\s+(one|two|three|four|five|\d{1,2})\s+\p{L}/iu)
  const value = match ? words[match[1].toLowerCase()] ?? Number(match[1]) : undefined
  return value !== undefined && value >= 1 && value <= 20 ? value : undefined
}

export function namedServingRequest(text: string) {
  const value = numericText(text.trim()).replace(/[.!?।]+$/, '')
  if (/\b(?:under|within|without|no|not|allerg\w*|from|instead|and|or|before|after)\b/i.test(value)) return
  const order = value.match(new RegExp('^(?:(?:please|i want to|i would like to) )?order ' + countPattern + ' ([\\p{L}][\\p{L} -]{1,59}?)(?: for (?:the )?(?:office|team|family|group))?$', 'iu'))
  if (order) return { dish: order[2], quantity: count(order[1]) }
  const named = value.replace(/^(?:please )?(?:(?:i want to |i would like to )?order |get me |i want )/i, '')
  const servings = named.match(new RegExp('^([\\p{L}][\\p{L} -]{1,59}?) for ' + countPattern + '(?: people| servings)?$', 'iu'))
  if (servings) return { dish: servings[1], quantity: count(servings[2]) }
}

export function plainDishRequest(text: string) {
  const value = text.trim().replace(/[.!?।]+$/, '')
  const name = value.match(/^i (?:want|would like) (?:an? |some )?(.+?)(?: please)?$/iu)?.[1]
    ?? value.match(/^(.+?) please$/iu)?.[1]
  if (!name || !/^[\p{L}]+(?:[ -][\p{L}]+){1,5}$/u.test(name)) return
  if (/\b(?:order|add|remove|find|show|make|repeat|cook|get|track|cancel|clear|confirm|place|something|food|meal|this|that|usual|same|with|without|for|from|and|or|not)\b/i.test(name)) return
  return name.toLowerCase()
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

export function recommendationIntent(text: string, constraints: Constraints | null) {
  const value = text.trim()
  const browse = /^(?:please\s+)?(?:find|show|suggest|recommend|browse|list|what)\b/i.test(value) &&
    !/\b(?:order|add|remove|replace|swap|buy|checkout)\b/i.test(value)
  const broadGet = /^get me (?:jain|vegetarian|veg|eggetarian) food (?:within|in|under) \d+ (?:minutes?|mins?)[.!]?$/i.test(value)
  const named = value.match(/^(?:please )?(?:find|show me|recommend)\s+([\p{L}][\p{L}\s-]{1,40}?)\s+(?:options|dishes)[.!]?$/iu)?.[1]
  const meal = value.match(/\b(breakfast|lunch|snacks|dinner)\b/i)?.[1]?.toLowerCase()
  const milder = /\b(?:less spicy|milder)\b/i.test(value)
  const generic = /^(?:please )?(?:find|show me|suggest|recommend)\s+(?:something\b|(?:jain|vegetarian|veg|eggetarian) food\b)/i.test(value)
  const lead = value.replace(/^(?:(?:please )?(?:find|show me|suggest|recommend|browse|list)\s+)?(?:some |an? )?/i, '')
  const cuisine = lead.match(/^(Chinese|South Indian|North Indian|Street Food|Seafood)\b(?=\s+(?:food|cuisine|options|dishes|under|without|within)\b|[,!.?]|$)/i)?.[1]
    ?? (/^desserts?(?=\s+(?:under|below|within|without|with|options|dishes)\b|[.!?]|$)/i.test(lead) ? 'Desserts' : undefined)
  const profileMeal = /^(?:jain|vegetarian|veg|eggetarian)\s+(?:food|meal|breakfast|lunch|snacks|dinner)(?=\s|[,!.?]|$)/i.test(lead)
  if ((cuisine || profileMeal) && !/\b(?:order|add|remove|replace|swap|buy|checkout)\b/i.test(value)) {
    if (/\b(?:from|with|only|except|but|including|include|before|after)\b/i.test(value)) return { browse: true }
    return { browse: true, filter: { ...constraints, ...(cuisine ? { cuisine } : {}), ...(meal ? { mealPeriod: meal } : {}) } }
  }
  if (!browse && !broadGet) return { browse: false }
  if (!(named || broadGet || (generic && (constraints || meal || milder)))) return { browse }
  const query = named && !/^(?:jain|vegetarian|veg|eggetarian|spicy|mild|milder|less spicy)$/i.test(named) ? named : undefined
  return { browse, filter: { ...constraints, ...(milder ? { maxSpice: 2 } : {}), ...(meal ? { mealPeriod: meal } : {}), ...(query ? { query } : {}) } }
}
