import type { ScheduleAction } from '@/lib/api'

export const MAX_SCHEDULES = 10
export const MAX_JITTER = 30

export const ACTION_LABEL: Record<ScheduleAction, string> = { checkin: 'Check-in', checkout: 'Check-out' }

/** 1 = thứ Hai ... 7 = Chủ nhật. */
export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7]
export const WEEKDAYS = [1, 2, 3, 4, 5]
export const DAY_SHORT: Record<number, string> = { 1: 'T2', 2: 'T3', 3: 'T4', 4: 'T5', 5: 'T6', 6: 'T7', 7: 'CN' }

const DAY_LONG = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']

/** "2026-12-08T08:25:00+07:00" -> "Thứ Ba 08/12 08:25". Rỗng hoặc sai định dạng thì trả chuỗi rỗng. */
export function fmtNextRun(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${DAY_LONG[d.getDay()]} ${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** ISO -> "08/12 08:30:15", dùng cho lịch sử chạy. */
export function fmtLogTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
