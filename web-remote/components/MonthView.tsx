'use client'

import { useMemo, useState } from 'react'
import { CalendarDays, ChartNoAxesCombined, Info } from 'lucide-react'
import { useApp } from '@/components/app-context'
import { CheckInChart } from '@/components/CheckInChart'
import { delay, ENTER, Page } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { fmtMinutes, isLateStatus, leaveText, monthPoints, summarize } from '@/lib/attendance'
import { fmtDay } from '@/lib/format'
import { cn } from '@/lib/utils'

function Tile({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <Card size="sm" className="min-w-0">
      <CardContent className="grid content-start gap-1">
        <span className="truncate text-xs text-muted-foreground">{label}</span>
        <strong className={cn('text-base leading-tight font-semibold tabular-nums', className)}>{children}</strong>
      </CardContent>
    </Card>
  )
}
export function MonthView() {
  const { snap } = useApp()
  const rows = snap?.month.rows ?? []
  const workStart = snap?.today?.workStart ?? ''
  const points = useMemo(() => monthPoints(snap), [snap])
  const sum = useMemo(() => summarize(points), [points])
  const [picked, setPicked] = useState<string | null>(null)
  // Mặc định chọn ngày gần nhất có dữ liệu; nếu ngày đã chọn không còn thì quay về mặc định.
  const selected = picked && points.some((p) => p.day === picked) ? picked : (points[points.length - 1]?.day ?? null)

  return (
    <Page title="Tháng này">
      {rows.length === 0 ? (
        <Card className={ENTER} style={delay(1)}>
          <CardContent className="flex gap-2.5 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" />
            <span>{snap ? 'Tháng này chưa có ngày chấm công nào.' : 'Chưa nhận được dữ liệu từ máy.'}</span>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className={cn('grid grid-cols-3 gap-2', ENTER)} style={delay(1)}>
            <Tile label="Ngày đi muộn" className={sum.late > 0 ? 'text-destructive' : undefined}>
              {sum.late}
            </Tile>
            <Tile label="Giờ vào TB">{sum.avg !== null ? fmtMinutes(sum.avg) : '--:--'}</Tile>
            <Tile label="Sớm / muộn nhất" className="text-sm">
              {sum.earliest && sum.latest ? `${fmtMinutes(sum.earliest.minutes)} / ${fmtMinutes(sum.latest.minutes)}` : '--:--'}
            </Tile>
          </div>

          <Card className={ENTER} style={delay(2)}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ChartNoAxesCombined className="size-4" />
                Biểu đồ giờ check-in
              </CardTitle>
              <CardDescription>Mỗi chấm là một ngày. Chấm cao hơn nghĩa là vào muộn hơn.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {!workStart && <p className="text-xs text-amber-700 dark:text-amber-400">Chưa đặt giờ vào làm, ngày muộn tính theo trạng thái HRM.</p>}
              <CheckInChart points={points} from={snap?.month.from ?? ''} workStart={workStart} selected={selected} onSelect={setPicked} />
            </CardContent>
          </Card>

          <Card className={ENTER} style={delay(3)}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarDays className="size-4" />
                Chấm công
              </CardTitle>
              <CardAction>
                <Badge variant="secondary">{rows.length} ngày</Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
            <ul className="-my-1 divide-y">
              {[...rows].reverse().map((r, i) => {
                const p = points.find((x) => x.day === r.date.slice(0, 10))
                const onLeave = p ? p.leaves.length > 0 || p.leave !== '' : leaveText(r.leave) !== ''
                const late = p ? p.late : isLateStatus(r.statusIn ?? '') && !onLeave
                const content = (
                  <>
                    <span className="w-12 shrink-0 text-left text-sm text-muted-foreground tabular-nums">{fmtDay(r.date)}</span>
                    <span className="flex-1 text-left text-sm tabular-nums">
                      {r.in || '--:--'} → {r.out || '--:--'}
                    </span>
                    {late && <Badge variant="destructive">Muộn</Badge>}
                    {onLeave && <Badge variant="secondary" className="bg-sky-500/15 text-sky-700 dark:text-sky-400">Nghỉ phép</Badge>}
                  </>
                )
                return (
                  <li key={r.date} className={ENTER} style={delay(Math.min(i, 8) + 4)}>
                    {p ? (
                      <button
                        type="button"
                        onClick={() => setPicked(p.day)}
                        aria-label={`Chọn ngày ${fmtDay(r.date)} trên biểu đồ`}
                        className={cn(
                          'flex w-full items-center gap-3 py-2.5 transition-colors active:bg-muted/60',
                          selected === p.day && 'font-medium',
                        )}
                      >
                        {content}
                      </button>
                    ) : (
                      <div className="flex items-center gap-3 py-2.5">{content}</div>
                    )}
                  </li>
                )
              })}
            </ul>
            </CardContent>
          </Card>
        </>
      )}
    </Page>
  )
}
