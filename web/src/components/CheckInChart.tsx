import { useState } from 'react'
import { buildPoints, fmtMinutes, toMinutes, type DayPoint } from '@/lib/attendance'
import type { AttendanceRow, HolidayRec, LeaveRec } from '@/lib/api'
import { isWeekend } from '@/lib/format'
import { cn } from '@/lib/utils'

const W = 760
const H = 280
const PAD = { l: 52, r: 16, t: 20, b: 34 }

/**
 * Biểu đồ giờ check-in theo từng ngày trong tháng. Giờ muộn hơn nằm cao hơn; ngày đi muộn tô đỏ;
 * đường nét đứt là giờ vào làm (nếu đã đặt). Không dùng thư viện biểu đồ để giữ bản build nhỏ.
 */
export function CheckInChart({
  rows,
  month,
  workStart,
  leaves,
  holidays,
}: {
  rows: AttendanceRow[]
  month: string // yyyy-mm
  workStart: string
  leaves?: LeaveRec[]
  holidays?: HolidayRec[]
}) {
  const [hover, setHover] = useState<DayPoint | null>(null)
  const [y, m] = month.split('-').map(Number)
  const days = new Date(y, m, 0).getDate()
  const points = buildPoints(rows, { workStart, leaves, holidays }).filter((p) => p.minutes !== null && p.day.startsWith(month))
  const threshold = workStart ? toMinutes(workStart) : null

  if (points.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
        Chưa có dữ liệu check-in trong tháng này.
      </div>
    )
  }

  // Trục dọc: làm tròn ra bội số 30 phút, rộng tối thiểu 2 giờ để biểu đồ không bị dẹt.
  const values = points.map((p) => p.minutes as number).concat(threshold !== null ? [threshold] : [])
  let lo = Math.floor((Math.min(...values) - 15) / 30) * 30
  let hi = Math.ceil((Math.max(...values) + 15) / 30) * 30
  if (hi - lo < 120) {
    const mid = (hi + lo) / 2
    lo = Math.floor((mid - 60) / 30) * 30
    hi = lo + 120
  }
  const plotW = W - PAD.l - PAD.r
  const plotH = H - PAD.t - PAD.b
  const x = (day: number) => PAD.l + ((day - 0.5) / days) * plotW
  const yOf = (min: number) => PAD.t + (1 - (min - lo) / (hi - lo)) * plotH
  const ticks: number[] = []
  for (let t = lo; t <= hi; t += 30) ticks.push(t)
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.dayOfMonth).toFixed(1)},${yOf(p.minutes as number).toFixed(1)}`).join(' ')

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Biểu đồ giờ check-in theo ngày">
        {/* nền ngày cuối tuần */}
        {Array.from({ length: days }, (_, i) => i + 1).map((d) => {
          const iso = `${month}-${String(d).padStart(2, '0')}`
          return isWeekend(iso) ? (
            <rect key={d} x={x(d) - plotW / days / 2} y={PAD.t} width={plotW / days} height={plotH} className="fill-muted/60" />
          ) : null
        })}
        {/* lưới và nhãn giờ */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={yOf(t)} y2={yOf(t)} className="stroke-border" strokeWidth={1} />
            <text x={PAD.l - 8} y={yOf(t) + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">
              {fmtMinutes(t)}
            </text>
          </g>
        ))}
        {/* nhãn ngày */}
        {Array.from({ length: days }, (_, i) => i + 1).map((d) => (
          <text key={d} x={x(d)} y={H - 12} textAnchor="middle" className="fill-muted-foreground text-[10px]">
            {d}
          </text>
        ))}
        {/* giờ vào làm */}
        {threshold !== null && threshold >= lo && threshold <= hi && (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={yOf(threshold)} y2={yOf(threshold)} className="stroke-destructive" strokeDasharray="5 4" strokeWidth={1.5} />
            <text x={W - PAD.r} y={yOf(threshold) - 5} textAnchor="end" className="fill-destructive text-[11px]">
              Giờ vào làm {fmtMinutes(threshold)}
            </text>
          </g>
        )}
        <path d={line} fill="none" className="stroke-primary/50" strokeWidth={2} strokeLinejoin="round" />
        {points.map((p) => (
          <circle
            key={p.day}
            cx={x(p.dayOfMonth)}
            cy={yOf(p.minutes as number)}
            r={hover?.day === p.day ? 6 : 4.5}
            className={cn(p.late ? 'fill-destructive' : p.excused ? 'fill-amber-500' : 'fill-primary', 'cursor-pointer stroke-background')}
            strokeWidth={1.5}
            onMouseEnter={() => setHover(p)}
            onMouseLeave={() => setHover(null)}
          >
            <title>{`${p.day}: ${fmtMinutes(p.minutes as number)}${p.late ? ' (đi muộn)' : p.excused ? ' (được miễn)' : ''}`}</title>
          </circle>
        ))}
      </svg>
      {hover && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs shadow-md"
          style={{ left: `${(x(hover.dayOfMonth) / W) * 100}%`, top: `${(yOf(hover.minutes as number) / H) * 100 - 3}%` }}
        >
          <div className="font-medium">{`${String(hover.dayOfMonth).padStart(2, '0')}/${String(m).padStart(2, '0')}`}</div>
          <div>
            Vào lúc {fmtMinutes(hover.minutes as number)}
            {hover.late && <span className="ml-1 font-medium text-destructive">đi muộn</span>}
            {hover.excused && <span className="ml-1 font-medium text-amber-600">được miễn</span>}
          </div>
          {hover.holiday && <div className="text-muted-foreground">Ngày lễ: {hover.holiday}</div>}
          {hover.leaves.map((s) => (
            <div key={s.leave.start} className="text-muted-foreground">
              Nghỉ phép {s.leave.start.slice(11, 16)}-{s.leave.end.slice(11, 16)} ({s.leave.duration})
            </div>
          ))}
          {hover.status && <div className="text-muted-foreground">{hover.status}</div>}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-primary" /> Đúng giờ
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-destructive" /> Đi muộn
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-amber-500" /> Muộn nhưng được miễn (nghỉ phép, ngày lễ)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-muted" /> Cuối tuần
        </span>
      </div>
    </div>
  )
}