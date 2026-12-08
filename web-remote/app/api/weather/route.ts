import { isLoggedIn } from '@/lib/auth'
import { fail, json } from '@/lib/guard'
import type { Weather } from '@/lib/types'
import { forecastUrl, parseForecast, pickPlace } from '@/lib/weather'

/**
 * Dự báo thời tiết cho trang Hôm nay. Vercel gọi Open-Meteo (miễn phí, không cần khoá) chứ không qua hrmgo,
 * vì máy chạy hrmgo ở công ty còn bạn có thể đang ở nơi khác. Cần đăng nhập để không ai dùng được làm proxy.
 * Kết quả được Next cache 15 phút theo URL (toạ độ đã làm tròn nên dùng chung được).
 */
export async function GET(req: Request) {
  try {
    if (!(await isLoggedIn())) return json({ error: 'Cần đăng nhập' }, 401)
    const url = new URL(req.url)
    const place = pickPlace({ lat: url.searchParams.get('lat'), lon: url.searchParams.get('lon') }, req.headers, process.env)
    if ('error' in place) return json({ error: place.error }, 400)

    let res: Response
    try {
      res = await fetch(forecastUrl(place.lat, place.lon), { next: { revalidate: 900 }, signal: AbortSignal.timeout(8000) })
    } catch {
      return json({ error: 'Không gọi được dịch vụ thời tiết' }, 502)
    }
    if (!res.ok) return json({ error: `Dịch vụ thời tiết trả về ${res.status}` }, 502)
    const w: Weather | null = parseForecast(await res.json().catch(() => null), place.name, place.source)
    if (!w) return json({ error: 'Dữ liệu thời tiết không đọc được' }, 502)
    return json(w)
  } catch (e) {
    return fail(e)
  }
}