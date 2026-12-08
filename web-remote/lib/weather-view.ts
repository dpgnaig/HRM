import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Sun, type LucideIcon } from 'lucide-react'

/** Mã thời tiết WMO (Open-Meteo) -> nhãn tiếng Việt và icon. */
export function weatherView(code: number): { label: string; icon: LucideIcon } {
  if (code === 0) return { label: 'Trời quang', icon: Sun }
  if (code <= 2) return { label: 'Ít mây', icon: CloudSun }
  if (code === 3) return { label: 'Nhiều mây', icon: Cloud }
  if (code === 45 || code === 48) return { label: 'Sương mù', icon: CloudFog }
  if (code >= 51 && code <= 57) return { label: 'Mưa phùn', icon: CloudDrizzle }
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: 'Mưa', icon: CloudRain }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Tuyết', icon: CloudSnow }
  if (code >= 95) return { label: 'Dông', icon: CloudLightning }
  return { label: 'Nhiều mây', icon: Cloud }
}

/** "2026-05-01T14:00" -> "14h" (hoặc "14:00" khi style = 'colon'). Không đọc được thì chuỗi rỗng. */
export function fmtHour(time: string, style: 'h' | 'colon' = 'h'): string {
  const m = /T(\d{2}):(\d{2})/.exec(time)
  if (!m) return ''
  return style === 'colon' ? `${m[1]}:${m[2]}` : `${Number(m[1])}h`
}

/** Mức xác suất mưa: high >= 60%, mid 30-59%, còn lại none. */
export function rainTone(rain: number): 'high' | 'mid' | 'none' {
  if (rain >= 60) return 'high'
  if (rain >= 30) return 'mid'
  return 'none'
}

export const COORD_KEY = 'hrm.weather.coord'

export interface Coord {
  lat: number
  lon: number
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const round2 = (n: number) => Math.round(n * 100) / 100

/** Đọc toạ độ đã lưu. Thiếu, hỏng hoặc ngoài phạm vi thì null. */
export function readCoord(storage: StorageLike | null | undefined): Coord | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(COORD_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as { lat?: unknown; lon?: unknown }
    if (typeof v?.lat !== 'number' || typeof v?.lon !== 'number') return null
    if (!Number.isFinite(v.lat) || !Number.isFinite(v.lon) || Math.abs(v.lat) > 90 || Math.abs(v.lon) > 180) return null
    return { lat: v.lat, lon: v.lon }
  } catch {
    return null
  }
}

/** Lưu toạ độ làm tròn 2 chữ số và trả lại giá trị đã làm tròn. Storage lỗi thì vẫn trả giá trị. */
export function writeCoord(storage: StorageLike | null | undefined, lat: number, lon: number): Coord {
  const c = { lat: round2(lat), lon: round2(lon) }
  try {
    storage?.setItem(COORD_KEY, JSON.stringify(c))
  } catch {
    /* bỏ qua: chế độ riêng tư hoặc đầy bộ nhớ */
  }
  return c
}

export function clearCoord(storage: StorageLike | null | undefined): void {
  try {
    storage?.removeItem(COORD_KEY)
  } catch {
    /* bỏ qua */
  }
}
