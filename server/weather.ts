import { z } from 'zod'
import type { Sql } from './db.js'

const observation = z.object({
  current: z.object({ temperature_2m: z.number(), weather_code: z.number().int(), time: z.iso.datetime({ local: true }) }),
})
type Weather = { temperature: number; observedAt: string; kind: 'rain' | 'cool' | 'warm' | 'mild'; queries: string[] }
const cache = new Map<string, { until: number; data: Promise<Weather | null> }>()

export async function cityWeather(sql: Sql, city: string, fetchWeather = fetch) {
  const existing = cache.get(city)
  if (existing && existing.until > Date.now()) return existing.data
  const data = load(sql, city, fetchWeather)
  cache.set(city, { data, until: Date.now() + 5 * 60_000 })
  return data
}
async function load(sql: Sql, city: string, fetchWeather: typeof fetch): Promise<Weather | null> {
  try {
    const [location] = await sql.query<{ lat: number; lng: number }>('SELECT AVG(lat) AS lat,AVG(lng) AS lng FROM restaurants WHERE city=$1', [city])
    if (location?.lat == null || location.lng == null) return null
    const url = new URL('https://api.open-meteo.com/v1/forecast')
    url.search = new URLSearchParams({
      latitude: location.lat.toFixed(2), longitude: location.lng.toFixed(2),
      current: 'temperature_2m,weather_code', timezone: 'UTC',
    }).toString()
    const response = await fetchWeather(url, { signal: AbortSignal.timeout(4000) })
    if (!response.ok) return null
    const { current } = observation.parse(await response.json())
    const stamp = Date.parse(current.time.endsWith('Z') ? current.time : current.time + 'Z')
    if (Math.abs(Date.now() - stamp) > 2 * 60 * 60_000) return null
    const temperature = current.temperature_2m
    const code = current.weather_code
    const rainy = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95
    const kind = rainy ? 'rain' : temperature < 20 ? 'cool' : temperature >= 28 ? 'warm' : 'mild'
    const queries = kind === 'rain' || kind === 'cool' ? ['soup', 'sambar', 'khichdi', 'dal']
      : kind === 'warm' ? ['lassi', 'chaas', 'salad', 'idli'] : ['idli', 'salad', 'khichdi']
    return { temperature, observedAt: new Date(stamp).toISOString(), kind, queries }
  } catch { return null }
}
