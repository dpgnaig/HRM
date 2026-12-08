import { categoryStyle } from '@/components/holidays/style'
import { monthCells, type HolidayBlock } from '@/lib/holidays'
import { cn } from '@/lib/utils'

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

/**
 * Cả năm trên một màn hình: 12 lịch tháng, ngày lễ tô màu theo nhóm. Ngày lễ đã qua nhạt đi,
 * hôm nay được gạch chân, ngày bắt đầu đợt nghỉ sắp tới có vòng sáng nhấp nháy.
 */
export function YearCalendar({ year, blocks, today, nextStart }: { year: number; blocks: HolidayBlock[]; today: string; nextStart?: string }) {
  // iso -> đợt nghỉ chứa ngày đó
  const byDay = new Map<string, HolidayBlock>()
  for (const b of blocks) {
    const [y, m, d] = b.start.split('-').map(Number)
    for (let i = 0; i < b.days; i++) byDay.set(new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10), b)
  }
  const nextMonth = nextStart && nextStart.startsWith(String(year)) ? Number(nextStart.slice(5, 7)) : 0

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => {
        const cells = monthCells(year, month)
        const count = cells.filter((c) => c && byDay.has(c.iso)).length
        return (
          <section
            key={month}
            className={cn('rounded-xl border bg-card p-3 transition-shadow', month === nextMonth && 'border-primary/50 shadow-md ring-1 ring-primary/20')}
            aria-label={`Tháng ${month}`}
          >
            <header className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Tháng {month}</h3>
              {count > 0 && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{count} ngày nghỉ</span>}
            </header>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
              {WEEKDAYS.map((w, i) => (
                <div key={w} className={cn('pb-1 font-medium text-muted-foreground', i >= 5 && 'text-muted-foreground/60')}>
                  {w}
                </div>
              ))}
              {cells.map((c, i) => {
                if (!c) return <div key={`b${i}`} />
                const b = byDay.get(c.iso)
                const isNext = !!b && b.start === nextStart && c.iso === nextStart
                return (
                  <div
                    key={c.iso}
                    title={b ? `${c.iso}: ${b.vi}${b.vi !== b.title ? ` (${b.title})` : ''}` : undefined}
                    className={cn(
                      'relative grid aspect-square place-items-center rounded-md text-xs tabular-nums',
                      c.weekend && !b && 'text-muted-foreground/60',
                      b && cn(categoryStyle[b.category].cell, 'font-semibold', c.iso < today && 'opacity-45'),
                      c.iso === today && 'underline decoration-2 underline-offset-2 font-bold',
                      c.iso === today && !b && 'bg-primary/10 text-primary no-underline',
                      isNext && 'z-10 ring-2 ring-foreground ring-offset-2 ring-offset-card',
                    )}
                  >
                    {c.day}
                    {isNext && <span className="absolute -top-1 -right-1 size-2.5 animate-ping rounded-full bg-foreground/70" />}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
