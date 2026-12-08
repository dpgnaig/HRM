import { fmtNextRun } from '@/lib/format'
import type { Schedule, ScheduleLog } from '@/lib/types'

/**
 * Số giây của một ngày làm chuẩn (8 giờ). Chưa trừ nghỉ trưa: HRM tính thời gian làm thế nào
 * (workedSec trong snapshot) thì ta dùng đúng như vậy, chỉ so với mốc 8 giờ.
 */
export const WORK_SECONDS = 8 * 3600

const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const p2 = (n: number) => String(n).padStart(2, '0')

/** "Thứ Hai, 08/12/2026". Ưu tiên ngày `today.date` (yyyy-mm-dd), không có thì lấy theo `nowMs` (giờ địa phương). */
export function fmtDateHeading(nowMs: number, dateStr?: string): string {
  const m = dateStr ? /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr) : null
  let d = new Date(nowMs)
  if (m) {
    const parsed = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    if (!Number.isNaN(parsed.getTime())) d = parsed
  }
  if (Number.isNaN(d.getTime())) return dateStr ?? ''
  return `${WEEKDAY[d.getDay()]}, ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`
}

/** Số giây còn thiếu để đủ 8 giờ (không âm). */
export function remainingSec(workedSec: number): number {
  return Math.max(0, WORK_SECONDS - Math.max(0, workedSec))
}

/** Phần trăm hoàn thành 0..100. */
export function progressPercent(workedSec: number): number {
  return Math.min(100, Math.max(0, (workedSec / WORK_SECONDS) * 100))
}

/** Giờ ra dự kiến "HH:MM" (giờ địa phương) = hiện tại + phần còn lại. Đã đủ giờ thì trả về giờ hiện tại. */
export function expectedCheckOut(nowMs: number, workedSec: number): string {
  const d = new Date(nowMs + remainingSec(workedSec) * 1000)
  return `${p2(d.getHours())}:${p2(d.getMinutes())}`
}

export type Balance = { kind: 'enough' | 'over' | 'short'; sec: number }

/** So sánh giờ làm của ngày đã check-out với 8 giờ. Lệch dưới 1 phút (về phía dư) tính là đủ giờ. */
export function dayBalance(workedSec: number): Balance {
  const diff = workedSec - WORK_SECONDS
  if (diff < 0) return { kind: 'short', sec: Math.ceil(-diff / 60) * 60 }
  const sec = Math.floor(diff / 60) * 60
  return sec === 0 ? { kind: 'enough', sec: 0 } : { kind: 'over', sec }
}

/** Lịch đang bật có lần chạy kế tiếp sớm nhất. Không có thì null. */
export function pickNextSchedule(schedules: Schedule[] | undefined): Schedule | null {
  let best: Schedule | null = null
  let bestT = Infinity
  for (const s of schedules ?? []) {
    if (!s.enabled || !s.nextRun) continue
    const t = new Date(s.nextRun).getTime()
    if (Number.isNaN(t)) continue
    if (t < bestT) {
      best = s
      bestT = t
    }
  }
  return best
}

/** Bản ghi kết quả chạy lịch mới nhất theo `at`. */
export function latestLog(history: ScheduleLog[] | undefined): ScheduleLog | null {
  let best: ScheduleLog | null = null
  let bestT = -Infinity
  for (const l of history ?? []) {
    const t = new Date(l.at).getTime()
    if (Number.isNaN(t)) continue
    if (t >= bestT) {
      best = l
      bestT = t
    }
  }
  return best
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

/** "Hôm nay 17:36", "Ngày mai 08:20", ngày khác thì dùng fmtNextRun ("Thứ Hai 08/12 08:25"). */
export function fmtRunWhen(iso: string, nowMs: number): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`
  const now = new Date(nowMs)
  if (sameDay(d, now)) return `Hôm nay ${hm}`
  if (sameDay(d, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))) return `Ngày mai ${hm}`
  return fmtNextRun(iso)
}

export const scheduleActionLabel = (a: Schedule['action']) => (a === 'checkin' ? 'Check-in' : 'Check-out')
