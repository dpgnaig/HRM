const dtf = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium' })
const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '-' : dtf.format(d)
}

/** Khoảng thời gian từ iso đến nay, ví dụ "2 giờ 5 phút". */
export function fmtSince(iso: string | null | undefined): string {
  if (!iso) return '-'
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d} ngày ${h} giờ`
  if (h > 0) return `${h} giờ ${m} phút`
  if (m > 0) return `${m} phút`
  return `${s} giây`
}

/** "2026-11-02" -> "T2 02/11/2026". Không đọc được thì trả lại nguyên văn. */
export function fmtDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return day
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return `${wd[d.getDay()]} ${m[3]}/${m[2]}/${m[1]}`
}

export function isWeekend(day: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return false
  const w = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay()
  return w === 0 || w === 6
}

export function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** "2026-11" -> [ "2026-11-01", "2026-11-30" ] */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number)
  return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))]
}

/** Cộng n ngày (có thể âm) vào ngày yyyy-mm-dd. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return ymd(new Date(y, m - 1, d + n))
}

export function currentMonth(): string {
  return ymd(new Date()).slice(0, 7)
}

export function emptyTime(s: string): boolean {
  return s === '' || s === '-'
}