import type { HolidayRec, LeaveRec, RmCustomFieldValue } from '@/lib/api'
import { leaveSpansByDay, type LeaveSpan } from '@/lib/attendance'
import { isWeekend, monthRange } from '@/lib/format'
import { DAILY_TARGET, daysBetween } from '@/lib/logtime'

/** Time entry trong tháng. Các trường phụ chỉ có nếu server trả về. */
export interface MonthEntry {
  id: number
  hours: number
  spent_on: string
  comments?: string
  issue?: { id: number }
  project?: { id: number; name: string }
  activity?: { id: number; name: string }
  custom_fields?: RmCustomFieldValue[]
}

/**
 * Loại ngày:
 * - future: ngày làm việc chưa tới
 * - today: hôm nay, chưa đủ giờ (chưa tính là thiếu)
 * - weekend / holiday: không cần log
 * - leave: nghỉ nguyên ngày, đã xong (nghỉ loại khác, hoặc Annual Leave đã log đủ vào Paid leave)
 * - leaveMissing: có Annual Leave nhưng chưa log đủ vào project Paid leave
 * - full: đủ giờ, over: log quá giờ chuẩn
 * - partial: có log nhưng thiếu, missing: không log gì
 */
export type DayKind = 'future' | 'today' | 'weekend' | 'holiday' | 'leave' | 'leaveMissing' | 'full' | 'over' | 'partial' | 'missing'

export interface MonthDay {
  date: string
  dayOfMonth: number
  weekend: boolean
  holiday: string
  leaves: LeaveSpan[]
  /** Số giờ nghỉ (không phải Annual Leave) rơi vào giờ làm việc, được trừ khỏi mức chuẩn. */
  leaveHours: number
  /** Số giờ Annual Leave trong giờ làm việc. Phần này vẫn phải log, vào project Paid leave. */
  annualHours: number
  /** Số giờ cần log trong ngày (đã trừ nghỉ không phải Annual Leave). 0 với cuối tuần, ngày lễ. */
  target: number
  logged: number
  /** Số giờ đã log vào project Paid leave. */
  paidLogged: number
  /** Số giờ Annual Leave chưa log vào Paid leave. */
  paidMissing: number
  /** Tổng giờ còn thiếu, gồm cả paidMissing. */
  remaining: number
  /** Phần còn thiếu ngoài Paid leave, tức giờ làm việc. */
  workRemaining: number
  entries: MonthEntry[]
  kind: DayKind
}

export interface MonthSummary {
  /** Số ngày làm việc tính đến hôm nay. */
  workdays: number
  /** Tổng giờ cần log tính đến hôm nay. */
  required: number
  /** Tổng giờ đã log trong cả tháng. */
  logged: number
  fullDays: number
  /** Tổng giờ còn thiếu của các ngày đã qua. */
  missingHours: number
  missingDays: MonthDay[]
  /** Các ngày đã qua có Annual Leave chưa log đủ vào Paid leave. */
  paidMissingDays: MonthDay[]
  paidMissingHours: number
}

const round2 = (n: number) => Math.round(n * 100) / 100
const quarter = (n: number) => Math.round(n * 4) / 4

/** Đơn nghỉ phép năm. Loại nghỉ này không được trừ giờ mà phải log time vào project Paid leave. */
export const isAnnualLeave = (l: LeaveRec) => /annual|phép năm/i.test(l.type)

/** Project nhận time entry ngày nghỉ phép năm, ví dụ "Paid leave", "HR - Paid Leave". Không khớp "Unpaid leave". */
export const isPaidLeaveProject = (name: string) => /\bpaid[\s_-]*leave/i.test(name)

function parseHM(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(s.trim())
  if (!m) return null
  const h = Number(m[1])
  const mi = Number(m[2])
  return h < 24 && mi < 60 ? h * 60 + mi : null
}

const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c))

const LUNCH_FROM = 12 * 60
const LUNCH_TO = 13 * 60

/**
 * Giờ nghỉ phép trong khung làm việc. Khung giả định: từ workStart (mặc định 08:00) kéo dài 8 giờ làm,
 * cộng 1 giờ nghỉ trưa 12:00-13:00 nếu nằm trong khung. Kết quả tối đa DAILY_TARGET, làm tròn 0.25 giờ.
 */
export function leaveHours(spans: LeaveSpan[], workStart: string): number {
  if (spans.length === 0) return 0
  const ws = parseHM(workStart) ?? 8 * 60
  let we = ws + DAILY_TARGET * 60
  if (overlap(ws, we, LUNCH_FROM, LUNCH_TO) > 0) we += LUNCH_TO - LUNCH_FROM
  // Gộp các khoảng để không tính trùng.
  const sorted = [...spans].sort((a, b) => a.from - b.from)
  const merged: [number, number][] = []
  for (const s of sorted) {
    const last = merged[merged.length - 1]
    if (last && s.from <= last[1]) last[1] = Math.max(last[1], s.to)
    else merged.push([s.from, s.to])
  }
  let min = 0
  for (const [f, t] of merged) min += overlap(f, t, ws, we) - overlap(f, t, Math.max(ws, LUNCH_FROM), Math.min(we, LUNCH_TO))
  return Math.min(DAILY_TARGET, quarter(Math.max(0, min) / 60))
}

export function buildMonth(
  month: string,
  today: string,
  entries: MonthEntry[],
  ctx: { workStart: string; leaves?: LeaveRec[]; holidays?: HolidayRec[] },
): { days: MonthDay[]; summary: MonthSummary } {
  const [from, to] = monthRange(month)
  const byDay = new Map<string, MonthEntry[]>()
  for (const e of entries) byDay.set(e.spent_on, [...(byDay.get(e.spent_on) ?? []), e])
  const holidays = new Map((ctx.holidays ?? []).map((h) => [h.date, h.title]))
  const spans = leaveSpansByDay(ctx.leaves ?? [])

  const days = daysBetween(from, to, false).map((date): MonthDay => {
    const list = byDay.get(date) ?? []
    const logged = round2(list.reduce((n, e) => n + e.hours, 0))
    const paidLogged = round2(list.filter((e) => e.project && isPaidLeaveProject(e.project.name)).reduce((n, e) => n + e.hours, 0))
    const weekend = isWeekend(date)
    const holiday = holidays.get(date) ?? ''
    const leaves = spans.get(date) ?? []
    const off = weekend || holiday !== ''
    // Nghỉ loại khác được trừ khỏi mức chuẩn. Annual Leave thì không trừ, phải log vào Paid leave.
    const lh = off ? 0 : leaveHours(leaves.filter((s) => !isAnnualLeave(s.leave)), ctx.workStart)
    const allLh = off ? 0 : leaveHours(leaves, ctx.workStart)
    const target = off ? 0 : round2(DAILY_TARGET - lh)
    const annualHours = round2(Math.min(target, Math.max(0, allLh - lh)))
    const paidMissing = round2(Math.max(0, annualHours - paidLogged))
    const remaining = round2(Math.max(0, target - logged, paidMissing))
    const workRemaining = round2(Math.max(0, remaining - paidMissing))
    let kind: DayKind
    if (holiday && !weekend) kind = 'holiday'
    else if (weekend) kind = 'weekend'
    else if (date > today) kind = 'future'
    else if (target === 0) kind = logged > 0 ? 'over' : 'leave'
    else if (remaining === 0) kind = logged > target ? 'over' : annualHours >= target ? 'leave' : 'full'
    else if (date === today) kind = 'today'
    else if (paidMissing > 0) kind = 'leaveMissing'
    else kind = logged > 0 ? 'partial' : 'missing'
    return {
      date,
      dayOfMonth: Number(date.slice(8, 10)),
      weekend,
      holiday,
      leaves,
      leaveHours: lh,
      annualHours,
      target,
      logged,
      paidLogged,
      paidMissing,
      remaining,
      workRemaining,
      entries: list,
      kind,
    }
  })

  const counted = days.filter((d) => !d.weekend && !d.holiday && d.date <= today)
  const missingDays = days.filter((d) => d.kind === 'missing' || d.kind === 'partial' || d.kind === 'leaveMissing')
  const paidMissingDays = missingDays.filter((d) => d.paidMissing > 0)
  const summary: MonthSummary = {
    workdays: counted.length,
    required: round2(counted.reduce((n, d) => n + d.target, 0)),
    logged: round2(entries.reduce((n, e) => n + e.hours, 0)),
    fullDays: days.filter((d) => d.kind === 'full' || d.kind === 'over' || d.kind === 'leave').length,
    missingHours: round2(missingDays.reduce((n, d) => n + d.remaining, 0)),
    missingDays,
    paidMissingDays,
    paidMissingHours: round2(paidMissingDays.reduce((n, d) => n + d.paidMissing, 0)),
  }
  return { days, summary }
}
