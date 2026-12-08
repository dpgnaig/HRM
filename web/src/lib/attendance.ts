import type { AttendanceRow, HolidayRec, LeaveRec } from '@/lib/api'
import { emptyTime } from '@/lib/format'

/** "08:41:22" hoặc "08:41" -> phút trong ngày (có phần lẻ). Không đọc được thì null. */
export function toMinutes(t: string): number | null {
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(t)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min + Number(m[3] ?? 0) / 60
}

/** 521 -> "08:41" */
export function fmtMinutes(m: number): string {
  const total = Math.round(m)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(Math.floor(total / 60) % 24)}:${p(total % 60)}`
}

/** Bỏ dấu tiếng Việt và đưa về chữ thường để so khớp trạng thái của HRM. */
function plain(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}

/** Trạng thái vào của HRM có nói là đi muộn không ("Late", "Đi muộn", "Trễ"...). */
export function isLateStatus(status: string): boolean {
  return /\b(late|muon|tre)\b/.test(plain(status))
}

export function isApproved(l: LeaveRec): boolean {
  return l.status.trim().toLowerCase() === 'approved'
}

/** Khoảng nghỉ phép trong một ngày, tính bằng phút từ 00:00. Nghỉ nguyên ngày là [0, 1440]. */
export interface LeaveSpan {
  from: number
  to: number
  leave: LeaveRec
}

const DAY_MIN = 24 * 60

/** Rải các đơn nghỉ đã duyệt thành khoảng theo từng ngày (yyyy-mm-dd). Đơn nhiều ngày được chia cho từng ngày. */
export function leaveSpansByDay(leaves: LeaveRec[]): Map<string, LeaveSpan[]> {
  const out = new Map<string, LeaveSpan[]>()
  for (const l of leaves) {
    if (!isApproved(l)) continue
    const sd = l.start.slice(0, 10)
    const ed = l.end.slice(0, 10)
    const sm = toMinutes(l.start.slice(11))
    const em = toMinutes(l.end.slice(11))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sd) || !/^\d{4}-\d{2}-\d{2}$/.test(ed) || sm === null || em === null || sd > ed) continue
    const cur = new Date(Number(sd.slice(0, 4)), Number(sd.slice(5, 7)) - 1, Number(sd.slice(8, 10)))
    for (let i = 0; i < 400; i++, cur.setDate(cur.getDate() + 1)) {
      const day = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`
      if (day > ed) break
      const span = { from: day === sd ? sm : 0, to: day === ed ? em : DAY_MIN, leave: l }
      out.set(day, [...(out.get(day) ?? []), span])
    }
  }
  return out
}

export interface DayPoint {
  day: string // yyyy-mm-dd
  dayOfMonth: number
  minutes: number | null // giờ check-in, null nếu không có
  raw: string
  late: boolean
  /** Lẽ ra bị tính đi muộn nhưng được miễn nhờ nghỉ phép đã duyệt hoặc ngày lễ. */
  excused: boolean
  /** Các đơn nghỉ đã duyệt rơi vào ngày này. */
  leaves: LeaveSpan[]
  holiday: string
  status: string
}

export interface Context {
  workStart: string
  leaves?: LeaveRec[]
  holidays?: HolidayRec[]
}

/**
 * Chuyển các dòng chấm công thành điểm dữ liệu.
 *
 * Giờ vào làm (workStart "HH:MM") mà trống thì chỉ dùng trạng thái muộn của HRM. Nếu có, ngày đi muộn khi giờ vào lớn hơn mốc (so theo phút).
 * Đơn nghỉ phép đã duyệt dời mốc đó: nghỉ từ trước giờ vào làm đến lúc E thì mốc thành E, nghỉ nguyên ngày thì không bao giờ muộn.
 * Khi mốc đã được dời, trạng thái muộn của HRM không còn được dùng vì HRM không biết đơn nghỉ.
 * Ngày lễ không bao giờ bị tính là đi muộn.
 */
export function buildPoints(rows: AttendanceRow[], ctx: Context | string): DayPoint[] {
  const c: Context = typeof ctx === 'string' ? { workStart: ctx } : ctx
  const start = c.workStart ? toMinutes(c.workStart) : null
  const spans = leaveSpansByDay(c.leaves ?? [])
  const holidays = new Map((c.holidays ?? []).map((h) => [h.date, h.title]))
  const out: DayPoint[] = []
  for (const r of rows) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(r.day)
    if (!m) continue // ngày không đọc được thì không vẽ được lên biểu đồ
    const minutes = emptyTime(r.in) ? null : toMinutes(r.in)
    const floor = minutes === null ? null : Math.floor(minutes)
    const byStatus = isLateStatus(r.status_in)
    const daySpans = spans.get(r.day) ?? []
    const holiday = holidays.get(r.day) ?? ''

    let late: boolean
    let wouldBeLate: boolean
    if (start !== null) {
      // Mốc hiệu lực: nếu một đơn nghỉ bao trùm giờ vào làm thì mốc là lúc nghỉ xong.
      let effective = start
      for (const s of daySpans) if (s.from <= start && s.to > start) effective = Math.max(effective, s.to)
      const moved = effective > start
      const byTime = floor !== null && floor > effective
      late = byTime || (!moved && byStatus)
      wouldBeLate = (floor !== null && floor > start) || byStatus
    } else {
      // Không có mốc giờ: đơn nghỉ bắt đầu trước 12:00 coi như giải thích cho trạng thái muộn của HRM.
      const covered = daySpans.some((s) => s.from < 12 * 60)
      late = byStatus && !covered
      wouldBeLate = byStatus
    }
    const excused = wouldBeLate && (!late || holiday !== '')
    if (holiday) late = false
    out.push({ day: r.day, dayOfMonth: Number(m[3]), minutes, raw: r.in, late, excused, leaves: daySpans, holiday, status: r.status_in })
  }
  return out.sort((a, b) => a.day.localeCompare(b.day))
}

export interface Summary {
  worked: number
  late: number
  excused: number
  avg: number | null
  earliest: DayPoint | null
  latest: DayPoint | null
}

export function summarize(points: DayPoint[]): Summary {
  const withTime = points.filter((p) => p.minutes !== null)
  const avg = withTime.length ? withTime.reduce((s, p) => s + (p.minutes as number), 0) / withTime.length : null
  const sorted = [...withTime].sort((a, b) => (a.minutes as number) - (b.minutes as number))
  return {
    worked: withTime.length,
    late: points.filter((p) => p.late).length,
    excused: points.filter((p) => p.excused).length,
    avg,
    earliest: sorted[0] ?? null,
    latest: sorted[sorted.length - 1] ?? null,
  }
}
