import type { HolidayRec, LeaveRec, Row, Snapshot } from '@/lib/types'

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

/** Giờ rỗng hoặc "-" nghĩa là chưa check-in. */
function emptyTime(t: string): boolean {
  const s = t.trim()
  return s === '' || /^[-–—]+$/.test(s) || /^-+:?-*$/.test(s)
}

/** Ghi chú nghỉ phép của HRM đã chuẩn hoá: "-", "0", "0.0"... nghĩa là không nghỉ, trả về rỗng. */
export function leaveText(s: string | null | undefined): string {
  const t = (s ?? '').trim()
  if (t === '' || /^[-–—]+$/.test(t) || /^0+(?:[.,]0+)?$/.test(t)) return ''
  return t
}

/** Trạng thái HRM đáng hiển thị. Bỏ giá trị rỗng/"-" và các nhãn thường lệ như NORMAL, LEAVE. */
export function shownStatus(s: string | null | undefined): string {
  const t = (s ?? '').trim()
  if (t === '' || /^[-–—]+$/.test(t)) return ''
  if (/^(normal|leave|binh thuong|nghi phep)$/.test(plain(t))) return ''
  return t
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
  minutes: number // giờ check-in
  raw: string
  out: string // giờ ra, có thể rỗng
  late: boolean
  /** Lẽ ra bị tính đi muộn nhưng được miễn nhờ nghỉ phép đã duyệt hoặc ngày lễ. */
  excused: boolean
  /** Các đơn nghỉ đã duyệt rơi vào ngày này (chỉ có khi snapshot gửi danh sách đơn). */
  leaves: LeaveSpan[]
  /** Tên ngày lễ, rỗng nếu không phải ngày lễ. */
  holiday: string
  /** Ghi chú nghỉ phép của dòng chấm công (chỉ để hiển thị khi đã có danh sách đơn). */
  leave: string
  status: string
}

export interface Context {
  workStart: string
  /** undefined: hrmgo bản cũ, dùng row.leave để dự phòng. Mảng (kể cả rỗng): dùng thuật toán đầy đủ. */
  leaves?: LeaveRec[]
  holidays?: HolidayRec[]
}

/**
 * Chuyển các dòng chấm công thành điểm dữ liệu, cùng thuật toán với app `web`.
 *
 * Có workStart: ngày muộn khi giờ vào (làm tròn xuống phút) lớn hơn mốc hiệu lực. Đơn nghỉ đã duyệt bao trùm giờ vào làm
 * dời mốc đến lúc nghỉ xong; nghỉ nguyên ngày thì không bao giờ muộn. Khi mốc đã dời, trạng thái muộn của HRM không còn
 * được dùng vì HRM không biết đơn nghỉ. Đơn chưa duyệt (Request/Rejected) không được tính.
 * Không có workStart: muộn theo trạng thái HRM, trừ khi có đơn nghỉ bắt đầu trước 12:00.
 * Ngày lễ không bao giờ muộn; nếu lẽ ra muộn thì ghi excused.
 *
 * Dự phòng khi `leaves` là undefined: ngày có row.leave thì không muộn, nếu đáng lẽ muộn thì ghi excused.
 * Dòng giờ vào rỗng, "-" hoặc không đọc được thì bỏ khỏi biểu đồ.
 */
export function buildPoints(rows: Row[], ctx: Context | string): DayPoint[] {
  const c: Context = typeof ctx === 'string' ? { workStart: ctx } : ctx
  const start = c.workStart ? toMinutes(c.workStart) : null
  const legacy = c.leaves === undefined
  const spans = leaveSpansByDay(c.leaves ?? [])
  const holidays = new Map((c.holidays ?? []).map((h) => [h.date, h.title]))
  const out: DayPoint[] = []
  for (const r of rows) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(r.date)
    if (!m || emptyTime(r.in)) continue
    const minutes = toMinutes(r.in)
    if (minutes === null) continue
    const day = r.date.slice(0, 10)
    const floor = Math.floor(minutes)
    const status = r.statusIn ?? ''
    const byStatus = isLateStatus(status)
    const rowLeave = leaveText(r.leave)
    const daySpans = spans.get(day) ?? []
    const holiday = holidays.get(day) ?? ''

    let late: boolean
    let wouldBeLate: boolean
    if (legacy) {
      wouldBeLate = (start !== null && floor > start) || byStatus
      late = wouldBeLate && rowLeave === ''
    } else if (start !== null) {
      // Mốc hiệu lực: nếu một đơn nghỉ bao trùm giờ vào làm thì mốc là lúc nghỉ xong.
      let effective = start
      for (const s of daySpans) if (s.from <= start && s.to > start) effective = Math.max(effective, s.to)
      const moved = effective > start
      late = floor > effective || (!moved && byStatus)
      wouldBeLate = floor > start || byStatus
    } else {
      const covered = daySpans.some((s) => s.from < 12 * 60)
      late = byStatus && !covered
      wouldBeLate = byStatus
    }
    const excused = wouldBeLate && (!late || holiday !== '')
    if (holiday) late = false
    out.push({
      day,
      dayOfMonth: Number(m[3]),
      minutes,
      raw: r.in,
      out: emptyTime(r.out) ? '' : r.out,
      late,
      excused,
      leaves: daySpans,
      holiday,
      leave: rowLeave,
      status,
    })
  }
  return out.sort((a, b) => a.day.localeCompare(b.day))
}

/** Điểm dữ liệu của tháng trong snapshot. Mọi nơi thống kê/vẽ biểu đồ nên dùng hàm này để nhất quán. */
export function monthPoints(snap: Snapshot | null | undefined): DayPoint[] {
  if (!snap) return []
  return buildPoints(snap.month.rows, {
    workStart: snap.today?.workStart ?? '',
    leaves: snap.month.leaves,
    holidays: snap.month.holidays,
  })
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
  const avg = points.length ? points.reduce((s, p) => s + p.minutes, 0) / points.length : null
  const sorted = [...points].sort((a, b) => a.minutes - b.minutes)
  return {
    worked: points.length,
    late: points.filter((p) => p.late).length,
    excused: points.filter((p) => p.excused).length,
    avg,
    earliest: sorted[0] ?? null,
    latest: sorted[sorted.length - 1] ?? null,
  }
}
