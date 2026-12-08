'use client'

import { Clock, LoaderCircle, LogIn, LogOut, Pencil, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { fmtNextRun } from '@/lib/format'
import { DAY_LABELS } from '@/lib/schedule'
import type { Schedule } from '@/lib/types'
import { cn } from '@/lib/utils'

export type Pending = 'toggle' | 'delete' | null

export function ActionBadge({ action }: { action: Schedule['action'] }) {
  const out = action === 'checkout'
  const Icon = out ? LogOut : LogIn
  return (
    <Badge
      variant="secondary"
      className={out ? 'bg-orange-500/15 text-orange-700 dark:text-orange-400' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'}
    >
      <Icon />
      {out ? 'Check-out' : 'Check-in'}
    </Badge>
  )
}
interface Props {
  schedule: Schedule
  pending: Pending
  /** Có lệnh khác đang chạy: khoá mọi thao tác. */
  locked: boolean
  onToggle: (s: Schedule) => void
  onEdit: (s: Schedule) => void
  onDelete: (s: Schedule) => void
}

export function ScheduleCard({ schedule: s, pending, locked, onToggle, onEdit, onDelete }: Props) {
  return (
    <Card className={cn(!s.enabled && 'opacity-80')} aria-busy={pending !== null}>
      <CardHeader>
        <CardTitle className={cn('text-4xl leading-none font-semibold tabular-nums', !s.enabled && 'text-muted-foreground')}>{s.time}</CardTitle>
        <CardAction>
          <ActionBadge action={s.action} />
        </CardAction>
      </CardHeader>

      <CardContent className="grid gap-3">
        <ul className="flex flex-wrap gap-1.5" aria-label="Các ngày chạy">
          {DAY_LABELS.map((label, i) => {
            const on = s.days.includes(i + 1)
            return (
              <li
                key={label}
                className={cn(
                  'flex h-7 min-w-9 items-center justify-center rounded-full px-2 text-xs font-medium',
                  on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground/60',
                )}
              >
                {label}
              </li>
            )
          })}
        </ul>

        <div className="grid gap-0.5 text-sm">
          {s.jitter > 0 && <p className="text-xs text-muted-foreground">Lệch ngẫu nhiên tối đa {s.jitter} phút</p>}
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <Clock className="size-3.5 shrink-0" />
            {s.enabled && s.nextRun ? <span>Chạy kế tiếp: {fmtNextRun(s.nextRun)}</span> : <span>Đang tắt</span>}
          </p>
        </div>
      </CardContent>

      <CardFooter className="justify-between gap-2">
        <label className="flex min-h-11 items-center gap-2.5 text-sm">
          {pending === 'toggle' ? <LoaderCircle className="size-4 text-muted-foreground motion-safe:animate-spin" /> : null}
          <Switch
            checked={s.enabled}
            disabled={locked || pending !== null}
            onCheckedChange={() => onToggle(s)}
            aria-label={s.enabled ? 'Tắt lịch' : 'Bật lịch'}
          />
          <span className="text-muted-foreground">{pending === 'toggle' ? 'Đang chờ máy…' : s.enabled ? 'Đang bật' : 'Đang tắt'}</span>
        </label>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon" className="size-11" aria-label="Sửa lịch" disabled={locked} onClick={() => onEdit(s)}>
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Xoá lịch" disabled={locked} onClick={() => onDelete(s)} className="size-11 text-destructive hover:text-destructive">
            {pending === 'delete' ? <LoaderCircle className="motion-safe:animate-spin" /> : <Trash2 />}
          </Button>
        </div>
      </CardFooter>
    </Card>
  )
}