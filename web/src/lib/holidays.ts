import type { HolidayRec } from '@/lib/api'

/** Nhóm ngày lễ để tô màu: Tết, lễ quốc gia, nghỉ của công ty, còn lại. */
export type Category = 'tet' | 'national' | 'company' | 'other'

/** Một đợt nghỉ: các ngày liên tiếp có cùng tên được gộp (ví dụ 5 ngày Tết). */
export interface HolidayBlock {
  start: string // yyyy-mm-dd
  end: string
  title: string // tên gốc từ HRM
  vi: string // tên hiển thị tiếng Việt
  days: number
  category: Category
}

const DAY_MS = 86_400_000

/** yyyy-mm-dd -> số ngày kể từ 1970 (dùng UTC để không lệch do múi giờ hay giờ mùa hè). */
function dayNum(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
}

/** Số ngày từ today đến date. 0 là hôm nay, âm là đã qua. */
export function daysUntil(date: string, today: string): number {
  return dayNum(date) - dayNum(today)
}

const norm = (s: string) => s.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()

const VI_NAMES: Record<string, string> = {
  'new year': 'Tết Dương lịch',
  'lunar new year': 'Tết Nguyên đán',
  "anniversary of king's death": 'Giỗ Tổ Hùng Vương',
  'reunification day': 'Giải phóng miền Nam',
  'international labour day': 'Quốc tế Lao động',
  'independence day': 'Quốc khánh',
  "company's holiday": 'Nghỉ công ty',
  "company's trip": 'Company trip',
}

export function viName(title: string): string {
  return VI_NAMES[norm(title).toLowerCase()] ?? norm(title)
}

export function categoryOf(title: string): Category {
  const t = norm(title).toLowerCase()
  if (/lunar|tết/.test(t)) return 'tet'
  if (/company/.test(t)) return 'company'
  if (/new year|king|reunification|labou?r|independence|việt nam|viet nam|quốc/.test(t)) return 'national'
  return 'other'
}

/** Gộp các ngày liên tiếp có cùng tên thành một đợt. Bỏ ngày trùng; kết quả sắp theo thời gian. */
export function groupHolidays(list: HolidayRec[]): HolidayBlock[] {
  const sorted = [...list].filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.date)).sort((a, b) => a.date.localeCompare(b.date))
  const blocks: HolidayBlock[] = []
  for (const h of sorted) {
    const title = norm(h.title)
    const last = blocks[blocks.length - 1]
    if (last && last.end === h.date) continue // trùng ngày
    if (last && norm(last.title).toLowerCase() === title.toLowerCase() && daysUntil(h.date, last.end) === 1) {
      last.end = h.date
      last.days += 1
      continue
    }
    blocks.push({ start: h.date, end: h.date, title, vi: viName(title), days: 1, category: categoryOf(title) })
  }
  return blocks
}

export interface Upcoming {
  block: HolidayBlock
  /** Số ngày đến ngày bắt đầu. 0 là bắt đầu hôm nay; âm là đang diễn ra. */
  until: number
  ongoing: boolean
  /** Số ngày còn lại của đợt nếu đang diễn ra (tính cả hôm nay). */
  remaining: number
}

/** Đợt nghỉ gần nhất chưa kết thúc (đang diễn ra hoặc sắp tới). null nếu không còn. */
export function nextHoliday(blocks: HolidayBlock[], today: string): Upcoming | null {
  const block = blocks.find((b) => b.end >= today)
  if (!block) return null
  const until = daysUntil(block.start, today)
  const ongoing = until <= 0
  return { block, until, ongoing, remaining: ongoing ? daysUntil(block.end, today) + 1 : block.days }
}

export interface Cell {
  iso: string
  day: number
  weekend: boolean
}

/** Lưới một tháng (month 1..12), thứ Hai đứng đầu tuần. Phần tử null là ô trống đầu tháng. */
export function monthCells(year: number, month: number): (Cell | null)[] {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const lead = (first.getUTCDay() + 6) % 7 // T2 = 0 ... CN = 6
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: (Cell | null)[] = Array(lead).fill(null)
  for (let d = 1; d <= count; d++) {
    const dow = new Date(Date.UTC(year, month - 1, d)).getUTCDay()
    const p = (n: number) => String(n).padStart(2, '0')
    cells.push({ iso: `${year}-${p(month)}-${p(d)}`, day: d, weekend: dow === 0 || dow === 6 })
  }
  return cells
}

/** Tổng số ngày nghỉ trong một năm, đã qua và còn lại tính đến today. */
export function yearStats(blocks: HolidayBlock[], year: number, today: string) {
  let total = 0
  let passed = 0
  let longest = 0
  for (const b of blocks) {
    if (!b.start.startsWith(String(year))) continue
    total += b.days
    longest = Math.max(longest, b.days)
    for (let i = 0; i < b.days; i++) {
      const d = new Date(Date.UTC(Number(b.start.slice(0, 4)), Number(b.start.slice(5, 7)) - 1, Number(b.start.slice(8, 10)) + i))
      const iso = d.toISOString().slice(0, 10)
      if (iso < today) passed++
    }
  }
  return { total, passed, remaining: total - passed, longest }
}
