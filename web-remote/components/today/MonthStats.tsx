import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { fmtMinutes, monthPoints, summarize } from '@/lib/attendance'
import type { Snapshot } from '@/lib/types'
import { cn } from '@/lib/utils'

function Cell({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className="grid min-w-0 gap-0.5 rounded-lg bg-muted/60 p-2.5">
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <strong className={cn('text-xl leading-tight font-semibold tabular-nums', className)}>{children}</strong>
    </div>
  )
}

/** Thống kê nhanh tháng này từ các dòng chấm công trong snapshot. */
export function MonthStats({ snap, className, style }: { snap: Snapshot; className?: string; style?: React.CSSProperties }) {
  const s = summarize(monthPoints(snap))
  return (
    <Card size="sm" className={className} style={style}>
      <CardHeader>
        <CardTitle>Tháng này</CardTitle>
        <CardDescription>Thống kê từ dữ liệu chấm công</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-3 gap-2">
          <Cell label="Ngày đi làm">{s.worked}</Cell>
          <Cell label="Đi muộn" className={s.late > 0 ? 'text-destructive' : undefined}>
            {s.late}
          </Cell>
          <Cell label="Giờ vào TB">{s.avg === null ? '--:--' : fmtMinutes(s.avg)}</Cell>
        </div>
      </CardContent>
    </Card>
  )
}
