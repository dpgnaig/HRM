import type { Weather, WeatherHour } from '@/lib/types'

const BASE = 'https://api.open-meteo.com/v1/forecast'
export const HOURS_AHEAD = 8

/** Hà Nội, dùng khi không có toạ độ nào khác. */
export const DEFAULT_PLACE = { lat: 21.03, lon: 105.85, name: 'Hà Nội' }

export function validCoord(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
}

/** Làm tròn 2 chữ số (khoảng 1 km): đủ cho thời tiết, không gửi vị trí quá chính xác ra ngoài và dùng chung cache. */
export const round2 = (n: number) => Math.round(n * 100) / 100
const round1 = (n: number) => Math.round(n * 10) / 10

export function forecastUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m',
    hourly: 'temperature_2m,precipitation_probability,weather_code',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: '2',
  })
  return `${BASE}?${q}`
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Đọc phản hồi Open-Meteo. Thiếu trường bắt buộc thì trả null. */
export function parseForecast(raw: unknown, place: string, source: Weather['source'], now = new Date()): Weather | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as {
    current?: Record<string, unknown>
    hourly?: { time?: unknown; temperature_2m?: unknown; precipitation_probability?: unknown; weather_code?: unknown }
    daily?: { temperature_2m_max?: unknown; temperature_2m_min?: unknown; precipitation_probability_max?: unknown }
  }
  const c = r.current
  const temp = num(c?.temperature_2m)
  const code = num(c?.weather_code)
  const max = Array.isArray(r.daily?.temperature_2m_max) ? num(r.daily.temperature_2m_max[0]) : null
  const min = Array.isArray(r.daily?.temperature_2m_min) ? num(r.daily.temperature_2m_min[0]) : null
  if (!c || temp === null || code === null || max === null || min === null) return null

  const h = r.hourly
  const hours: WeatherHour[] = []
  if (h && Array.isArray(h.time) && Array.isArray(h.temperature_2m)) {
    const nowLocal = typeof c.time === 'string' ? c.time.slice(0, 13) : '' // YYYY-MM-DDTHH
    for (let i = 0; i < h.time.length && hours.length < HOURS_AHEAD; i++) {
      const t = h.time[i]
      const tp = num(h.temperature_2m[i])
      if (typeof t !== 'string' || tp === null || (nowLocal && t.slice(0, 13) < nowLocal)) continue
      const rain = Array.isArray(h.precipitation_probability) ? num(h.precipitation_probability[i]) : null
      const wc = Array.isArray(h.weather_code) ? num(h.weather_code[i]) : null
      hours.push({ time: t.slice(0, 16), temp: round1(tp), rain: Math.round(rain ?? 0), code: wc ?? code })
    }
  }
  const rainDay = Array.isArray(r.daily?.precipitation_probability_max) ? num(r.daily.precipitation_probability_max[0]) : null
  return {
    place,
    source,
    temp: round1(temp),
    feelsLike: round1(num(c.apparent_temperature) ?? temp),
    humidity: Math.round(num(c.relative_humidity_2m) ?? 0),
    windKmh: round1(num(c.wind_speed_10m) ?? 0),
    code,
    tempMax: round1(max),
    tempMin: round1(min),
    rainChance: Math.round(rainDay ?? 0),
    hours,
    updatedAt: now.toISOString(),
  }
}

/** Chọn nơi lấy thời tiết: toạ độ trình duyệt gửi, rồi ước lượng theo IP của Vercel, rồi biến môi trường, cuối cùng là Hà Nội. */
export function pickPlace(
  query: { lat: string | null; lon: string | null },
  headers: Headers,
  env: Record<string, string | undefined>,
): { lat: number; lon: number; name: string; source: Weather['source'] } | { error: string } {
  if (query.lat !== null || query.lon !== null) {
    const lat = Number(query.lat)
    const lon = Number(query.lon)
    if (query.lat === null || query.lon === null || query.lat === '' || query.lon === '' || !validCoord(lat, lon)) {
      return { error: 'lat và lon phải là toạ độ hợp lệ' }
    }
    return { lat: round2(lat), lon: round2(lon), name: 'Vị trí của bạn', source: 'query' }
  }
  const ipLat = Number(headers.get('x-vercel-ip-latitude'))
  const ipLon = Number(headers.get('x-vercel-ip-longitude'))
  if (headers.get('x-vercel-ip-latitude') && headers.get('x-vercel-ip-longitude') && validCoord(ipLat, ipLon)) {
    let city = ''
    try {
      city = decodeURIComponent(headers.get('x-vercel-ip-city') ?? '')
    } catch {
      // tên thành phố hỏng thì bỏ
    }
    return { lat: round2(ipLat), lon: round2(ipLon), name: city.slice(0, 60) || 'Gần bạn', source: 'ip' }
  }
  const envLat = Number(env.WEATHER_LAT)
  const envLon = Number(env.WEATHER_LON)
  if (env.WEATHER_LAT && env.WEATHER_LON && validCoord(envLat, envLon)) {
    return { lat: round2(envLat), lon: round2(envLon), name: (env.WEATHER_PLACE ?? '').slice(0, 60) || 'Mặc định', source: 'env' }
  }
  return { ...DEFAULT_PLACE, source: 'default' }
}