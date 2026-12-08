import { ymd } from '@/lib/format'

/** Số giờ chuẩn mỗi ngày: bỏ qua ngày mà tổng giờ sau khi log sẽ vượt mức này. */
export const DAILY_TARGET = 8

/** Số ngày tối đa trong một lần log, khớp giới hạn ở server. */
export const MAX_DAYS = 100

export interface PlanDay {
  date: string // yyyy-mm-dd
  existing: number // giờ đã log trong ngày
  skip: boolean
  reason?: 'full'
}

/** Các ngày từ from đến to (gồm cả hai đầu), tối đa 366 ngày. Bỏ thứ 7, chủ nhật nếu skipWeekends. */
export function daysBetween(from: string, to: string, skipWeekends: boolean): string[] {
  const days: string[] = []
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const cur = new Date(fy, fm - 1, fd)
  const end = new Date(ty, tm - 1, td)
  while (cur <= end && days.length < 366) {
    const dow = cur.getDay()
    if (!skipWeekends || (dow !== 0 && dow !== 6)) days.push(ymd(cur))
    cur.setDate(cur.getDate() + 1)
  }
  return days
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Lập kế hoạch log: mỗi ngày kèm giờ đã log, và có bỏ qua không. */
export function buildPlan(
  from: string,
  to: string,
  perDay: number,
  skipWeekends: boolean,
  skipFull: boolean,
  logged: Record<string, number>,
): PlanDay[] {
  if (!from || !to || from > to) return []
  return daysBetween(from, to, skipWeekends).map((date) => {
    const existing = round2(logged[date] ?? 0)
    const full = skipFull && round2(existing + perDay) > DAILY_TARGET
    return { date, existing, skip: full, reason: full ? 'full' : undefined }
  })
}

/** Cộng giờ của các time entry theo ngày. */
export function sumByDay(entries: { spent_on: string; hours: number }[]): Record<string, number> {
  const sum: Record<string, number> = {}
  for (const e of entries) sum[e.spent_on] = round2((sum[e.spent_on] ?? 0) + e.hours)
  return sum
}
