import type { ScheduleInput } from '@/lib/types'

export const MAX_SCHEDULES = 10
export const MAX_JITTER = 30

/** Thứ 1 = thứ Hai ... 7 = Chủ nhật. */
export const DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const
export const WEEKDAYS = [1, 2, 3, 4, 5]
export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7]

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

/** Trả về thông báo lỗi tiếng Việt, hoặc chuỗi rỗng khi hợp lệ. */
export function validateScheduleForm(f: Pick<ScheduleInput, 'time' | 'days' | 'jitter'>): string {
  if (!TIME_RE.test(f.time)) return 'Hãy nhập giờ hợp lệ (HH:MM).'
  if (f.days.length === 0) return 'Chọn ít nhất một ngày trong tuần.'
  if (!Number.isInteger(f.jitter) || f.jitter < 0 || f.jitter > MAX_JITTER) return `Độ lệch phải từ 0 đến ${MAX_JITTER} phút.`
  return ''
}

export function sameDays(a: number[], b: number[]): boolean {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join()
}
