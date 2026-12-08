import Link from 'next/link'
import { CalendarClock, ChevronRight, CircleX, Info, TriangleAlert } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { fmtAgo } from '@/lib/format'
import { fmtRunWhen, latestLog, pickNextSchedule, scheduleActionLabel } from '@/lib/today'
import type { Schedule, ScheduleLog } from '@/lib/types'
import { cn } from '@/lib/utils'

const LEVEL_ICON = {
  info: { Icon: Info, cls: 'text-muted-foreground' },
  warn: { Icon: TriangleAlert, cls: 'text-amber-600 dark:text-amber-400' },
  error: { Icon: CircleX, cls: 'text-destructive' },
} as const

/** Lịch hẹn kế tiếp và kết quả lần chạy gần nhất. Ẩn hẳn khi hrmgo bản cũ không gửi `schedules`. */
export function NextSchedule({
  schedules,
  history,
  nowMs,
  className,
  style,
}: {
  schedules?: Schedule[]
  history?: ScheduleLog[]
  nowMs: number
  className?: string
  style?: React.CSSProperties
}) {
  if (!schedules) return null
  const next = pickNextSchedule(schedules)
  const log = latestLog(history)
  const level = log ? LEVEL_ICON[log.level] ?? LEVEL_ICON.info : null
  const logAge = log ? Math.max(0, (nowMs - new Date(log.at).getTime()) / 1000) : 0

  return (
    <Card size="sm" className={className} style={style}>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          <CalendarClock className="size-4 text-muted-foreground" />
          Lịch hẹn kế tiếp
        </CardTitle>
        <CardAction>
          <Link href="/schedule" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'h-8')}>
            {next ? 'Xem' : 'Tạo lịch'}
            <ChevronRight />
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-2">
        {next && next.nextRun ? (
          <p className="text-sm">
            <span className="font-medium">
              {scheduleActionLabel(next.action)} {next.time}
            </span>
            <span className="text-muted-foreground"> · {fmtRunWhen(next.nextRun, nowMs)}</span>
          </p>
        ) : (
          <CardDescription>Chưa có lịch hẹn nào đang bật.</CardDescription>
        )}
        {log && level && (
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <level.Icon className={cn('mt-0.5 size-3.5 shrink-0', level.cls)} />
            <span className="min-w-0 break-words">
              {log.message} · {fmtAgo(logAge)}
            </span>
          </p>
        )}
      </CardContent>
    </Card>
  )
}
