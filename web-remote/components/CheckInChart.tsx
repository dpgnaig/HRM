'use client'

import { fmtMinutes, toMinutes, type DayPoint } from '@/lib/attendance'
import { cn } from '@/lib/utils'

// viewBox hẹp để khi hiển thị trên màn hình khoảng 360px, chữ vẫn gần cỡ thật (>= 10px).
const W = 360
const H = 230
const PAD = { l: 40, r: 10, t: 16, b: 26 }

const p2 = (n: number) => String(n).padStart(2, '0')

export function dotTone(p: DayPoint): 'late' | 'excused' | 'ok' {
  return p.late ? 'late' : p.excused ? 'excused' : 'ok'
}

/**
 * Biểu đồ giờ check-in theo ngày trong tháng (SVG thuần). Giờ muộn hơn nằm cao hơn; ngày muộn tô đỏ,
 * ngày được miễn tô vàng, đường nét đứt đỏ là giờ vào làm. Chạm vào chấm để chọn, chi tiết hiện ở khung bên dưới.
 */
export function CheckInChart({
  points,
  from,
  workStart,
  selected,
  onSelect,
}: {
  points: DayPoint[]
  /** Ngày bất kỳ trong tháng cần vẽ (YYYY-MM-DD), thường là snap.month.from. */
  from: string
  workStart: string
  /** Ngày đang chọn (YYYY-MM-DD). */
  selected: string | null
  onSelect: (day: string) => void
}) {
  const mm = /^(\d{4})-(\d{2})/.exec(from)
  const y = mm ? Number(mm[1]) : new Date().getFullYear()
  const m = mm ? Number(mm[2]) : new Date().getMonth() + 1
  const month = `${y}-${p2(m)}`
  const days = new Date(y, m, 0).getDate()
  const pts = points.filter((p) => p.day.startsWith(month))
  const threshold = workStart ? toMinutes(workStart) : null

  if (pts.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center rounded-lg border border-dashed px-4 text-center text-sm text-muted-foreground">
        Chưa có dữ liệu check-in trong tháng này.
      </div>
    )
  }

  // Trục dọc: làm tròn ra bội số 30 phút, rộng tối thiểu 2 giờ để biểu đồ không bị dẹt.
  const values = pts.map((p) => p.minutes).concat(threshold !== null ? [threshold] : [])
  let lo = Math.floor((Math.min(...values) - 15) / 30) * 30
  let hi = Math.ceil((Math.max(...values) + 15) / 30) * 30
  if (hi - lo < 120) {
    const mid = (hi + lo) / 2
    lo = Math.floor((mid - 60) / 30) * 30
    hi = lo + 120
  }
  const plotW = W - PAD.l - PAD.r
  const plotH = H - PAD.t - PAD.b
  const colW = plotW / days
  const x = (day: number) => PAD.l + (day - 0.5) * colW
  const yOf = (min: number) => PAD.t + (1 - (min - lo) / (hi - lo)) * plotH
  const ticks: number[] = []
  for (let t = lo; t <= hi; t += 30) ticks.push(t)
  // Mốc 30 phút trên điện thoại hơi dày; khi quá nhiều vạch thì chỉ in nhãn mỗi giờ.
  const labelEvery = ticks.length > 7 ? 2 : 1
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.dayOfMonth).toFixed(1)},${yOf(p.minutes).toFixed(1)}`).join(' ')
  const dayLabels = Array.from({ length: days }, (_, i) => i + 1).filter((d) => d === 1 || d % 5 === 0)
  const sel = pts.find((p) => p.day === selected) ?? null
  const label = (p: DayPoint) =>
    `${p2(p.dayOfMonth)}/${p2(m)} vào lúc ${fmtMinutes(p.minutes)}${p.late ? ', đi muộn' : p.excused ? ', được miễn' : ''}`

  return (
    <div className="grid gap-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full select-none" role="group" aria-label="Biểu đồ giờ check-in theo ngày">
        {/* nền ngày cuối tuần */}
        {Array.from({ length: days }, (_, i) => i + 1).map((d) => {
          const wd = new Date(y, m - 1, d).getDay()
          return wd === 0 || wd === 6 ? (
            <rect key={d} x={x(d) - colW / 2} y={PAD.t} width={colW} height={plotH} className="fill-muted" />
          ) : null
        })}
        {/* lưới và nhãn giờ */}
        {ticks.map((t, i) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={yOf(t)} y2={yOf(t)} className="stroke-border" strokeWidth={1} />
            {i % labelEvery === 0 && (
              <text x={PAD.l - 5} y={yOf(t) + 3.5} textAnchor="end" className="fill-muted-foreground text-[10px]">
                {fmtMinutes(t)}
              </text>
            )}
          </g>
        ))}
        {/* nhãn ngày: 1, 5, 10, ... */}
        {dayLabels.map((d) => (
          <text key={d} x={x(d)} y={H - 8} textAnchor="middle" className="fill-muted-foreground text-[10px]">
            {d}
          </text>
        ))}
        {/* giờ vào làm */}
        {threshold !== null && threshold >= lo && threshold <= hi && (
          <g>
            <line x1={PAD.l} x2={W - PAD.r} y1={yOf(threshold)} y2={yOf(threshold)} className="stroke-destructive" strokeDasharray="5 4" strokeWidth={1.5} />
            <text x={W - PAD.r - 2} y={yOf(threshold) - 4} textAnchor="end" className="fill-destructive text-[10px]">
              Vào làm {fmtMinutes(threshold)}
            </text>
          </g>
        )}
        {/* đường nối được vẽ dần */}
        <path d={line} pathLength={1} fill="none" className="chart-line stroke-muted-foreground/60" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {/* vòng đánh dấu ngày chọn, trượt mượt sang chấm mới */}
        {sel && (
          <circle
            cx={x(sel.dayOfMonth)}
            cy={yOf(sel.minutes)}
            r={9}
            fill="none"
            strokeWidth={2}
            className="stroke-foreground/70"
            style={{ transition: 'cx 250ms ease, cy 250ms ease' }}
          />
        )}
        {/* chấm hiện lần lượt */}
        {pts.map((p, i) => {
          const tone = dotTone(p)
          return (
            <circle
              key={p.day}
              cx={x(p.dayOfMonth)}
              cy={yOf(p.minutes)}
              r={sel?.day === p.day ? 6 : 4}
              strokeWidth={1.5}
              className={cn(
                'chart-dot stroke-card',
                tone === 'late' ? 'fill-destructive' : tone === 'excused' ? 'fill-amber-500' : 'fill-primary',
              )}
              style={{ animationDelay: `${300 + Math.min(i, 31) * 25}ms`, transition: 'r 200ms ease' }}
            />
          )
        })}
        {/* vùng chạm lớn, trong suốt, nằm trên cùng */}
        {pts.map((p) => (
          <circle
            key={`hit-${p.day}`}
            cx={x(p.dayOfMonth)}
            cy={yOf(p.minutes)}
            r={14}
            fill="transparent"
            role="button"
            tabIndex={0}
            aria-label={label(p)}
            aria-pressed={sel?.day === p.day}
            className="cursor-pointer outline-none focus-visible:stroke-ring focus-visible:stroke-2"
            onClick={() => onSelect(p.day)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(p.day)
              }
            }}
          />
        ))}
      </svg>

      <div
        key={sel?.day ?? 'none'}
        className="min-h-14 rounded-xl bg-muted/60 px-3 py-2 text-sm motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200"
        aria-live="polite"
      >
        {sel ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong className="tabular-nums">{`${p2(sel.dayOfMonth)}/${p2(m)}`}</strong>
            <span className="tabular-nums">
              Vào {fmtMinutes(sel.minutes)} · Ra {sel.out ? sel.out.slice(0, 5) : '--:--'}
            </span>
            {sel.late && <span className="font-medium text-destructive">Đi muộn</span>}
            {sel.excused && <span className="font-medium text-amber-600 dark:text-amber-400">Được miễn</span>}
            {sel.holiday && <span className="text-muted-foreground">Ngày lễ: {sel.holiday}</span>}
            {sel.leaves.map((s, i) => (
              <span key={i} className="text-muted-foreground">
                Nghỉ phép {s.leave.start.slice(11, 16)}-{s.leave.end.slice(11, 16)}
                {s.leave.duration ? ` (${s.leave.duration})` : ''}
              </span>
            ))}
            {sel.leaves.length === 0 && sel.leave && <span className="text-muted-foreground">Nghỉ phép: {sel.leave}</span>}
          </div>
        ) : (
          <span className="text-muted-foreground">Chạm vào một chấm để xem chi tiết ngày.</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-primary" /> Đúng giờ
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-destructive" /> Đi muộn
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-amber-500" /> Được miễn (nghỉ phép, ngày lễ)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-muted ring-1 ring-border" /> Cuối tuần
        </span>
      </div>
    </div>
  )
}
