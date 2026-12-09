'use client'

import { useMemo, useState } from 'react'
import { Info, LoaderCircle, Plus, Timer, Trash2, TriangleAlert } from 'lucide-react'
import { useApp } from '@/components/app-context'
import { delay, ENTER, Page } from '@/components/common'
import { LogTimeForm } from '@/components/LogTimeForm'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { buildMonth, fmtHours, ymd, type DayKind, type LogDay, type LogSummary } from '@/lib/logtime'
import type { LogTimeInput, RedmineInfo, RmEntry } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Bảng màu theo loại ngày trên lịch. */
const KIND: Record<DayKind, { label: string; cell: string }> = {
  future: { label: 'Chưa tới', cell: 'bg-muted/30 text-muted-foreground' },
  today: { label: 'Hôm nay', cell: 'bg-muted/70' },
  weekend: { label: 'Cuối tuần', cell: 'text-muted-foreground/60' },
  holiday: { label: 'Ngày lễ', cell: 'bg-violet-500/15 text-violet-700 dark:text-violet-300' },
  leave: { label: 'Nghỉ phép', cell: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  leaveMissing: { label: 'Thiếu Paid leave', cell: 'bg-orange-500/20 text-orange-700 dark:text-orange-300' },
  full: { label: 'Đủ giờ', cell: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  over: { label: 'Quá giờ', cell: 'bg-teal-500/20 text-teal-700 dark:text-teal-300' },
  partial: { label: 'Thiếu một phần', cell: 'bg-amber-500/20 text-amber-700 dark:text-amber-300' },
  missing: { label: 'Chưa log', cell: 'bg-red-500/15 text-red-700 dark:text-red-300' },
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

function toDate(date: string): Date {
  return new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)))
}

/** Số ô trống trước ngày đầu tháng (tuần bắt đầu thứ Hai). */
function leadingBlanks(date: string): number {
  return (toDate(date).getDay() + 6) % 7
}

function fmtLongDay(date: string): string {
  return toDate(date).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })
}

function SummaryCard({ s, style }: { s: LogSummary; style?: React.CSSProperties }) {
  const pct = s.required > 0 ? Math.min(100, (s.logged / s.required) * 100) : 100
  return (
    <Card size="sm" className={ENTER} style={style}>
      <CardHeader>
        <CardTitle>Tháng này</CardTitle>
        <CardDescription>
          {s.workdays} ngày làm việc tính đến hôm nay, {s.fullDays} ngày đủ giờ
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="flex items-baseline gap-2">
          <strong className="text-3xl leading-none font-semibold tabular-nums">{fmtHours(s.logged)}</strong>
          <span className="text-sm text-muted-foreground tabular-nums">/ {fmtHours(s.required)} cần log</span>
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Tiến độ log time"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
        >
          <div
            className={cn('h-full rounded-full transition-[width] duration-500', s.missingHours > 0 ? 'bg-amber-500' : 'bg-emerald-500')}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {s.missingDays.length > 0 ? (
            <Badge variant="destructive">
              Thiếu {fmtHours(s.missingHours)} ở {s.missingDays.length} ngày
            </Badge>
          ) : (
            <Badge variant="outline" className="text-emerald-600 dark:text-emerald-400">
              Đã log đủ
            </Badge>
          )}
          {s.paidMissingDays.length > 0 && (
            <Badge className="bg-orange-500/15 text-orange-700 dark:text-orange-300">
              Paid leave thiếu {fmtHours(s.paidMissingHours)} ({s.paidMissingDays.length} ngày)
            </Badge>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function CalendarCard({
  days,
  today,
  selected,
  onSelect,
  style,
}: {
  days: LogDay[]
  today: string
  selected: string
  onSelect: (date: string) => void
  style?: React.CSSProperties
}) {
  const blanks = days.length ? leadingBlanks(days[0].date) : 0
  const kinds = [...new Set(days.map((d) => d.kind))].filter((k) => k !== 'weekend' && k !== 'future')
  return (
    <Card size="sm" className={ENTER} style={style}>
      <CardHeader>
        <CardTitle>Lịch log time</CardTitle>
        <CardDescription>Chạm vào một ngày để xem và log time.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((w) => (
            <span key={w} className="py-1 text-[0.7rem] font-medium text-muted-foreground">
              {w}
            </span>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <span key={`b${i}`} aria-hidden />
          ))}
          {days.map((d) => {
            const k = KIND[d.kind]
            return (
              <button
                key={d.date}
                type="button"
                onClick={() => onSelect(d.date)}
                aria-label={`${fmtLongDay(d.date)}: ${k.label}${d.logged > 0 ? `, đã log ${fmtHours(d.logged)}` : ''}`}
                aria-pressed={selected === d.date}
                className={cn(
                  'grid aspect-square min-h-10 content-center justify-items-center rounded-lg text-sm tabular-nums outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50',
                  k.cell,
                  d.date === today && 'ring-2 ring-primary/60',
                  selected === d.date && 'outline-2 outline-offset-1 outline-foreground',
                )}
              >
                <span className="leading-none font-medium">{d.dayOfMonth}</span>
                <span className="mt-0.5 h-3 text-[0.6rem] leading-none opacity-80">{d.logged > 0 ? fmtHours(d.logged) : ''}</span>
              </button>
            )
          })}
        </div>
        {kinds.length > 0 && (
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-label="Chú thích màu">
            {kinds.map((kd) => (
              <li key={kd} className="flex items-center gap-1.5">
                <span className={cn('size-2.5 rounded-sm', KIND[kd].cell)} aria-hidden />
                {KIND[kd].label}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function DayCard({
  day,
  rm,
  locked,
  deleting,
  onLog,
  onDelete,
  style,
}: {
  day: LogDay
  rm: RedmineInfo
  locked: boolean
  deleting: number | null
  onLog: () => void
  onDelete: (e: RmEntry) => void
  style?: React.CSSProperties
}) {
  const subjects = new Map(rm.tasks.map((t) => [t.id, t.subject ?? '']))
  const k = KIND[day.kind]
  return (
    <Card size="sm" className={ENTER} style={style}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 first-letter:uppercase">
          {fmtLongDay(day.date)}
          <Badge variant="secondary" className={k.cell}>
            {k.label}
          </Badge>
        </CardTitle>
        <CardDescription className="tabular-nums">
          {day.target > 0 ? `Đã log ${fmtHours(day.logged)} / ${fmtHours(day.target)}` : day.logged > 0 ? `Đã log ${fmtHours(day.logged)}` : 'Không cần log'}
          {day.remaining > 0 && `, còn thiếu ${fmtHours(day.remaining)}`}
        </CardDescription>
        <CardAction>
          <Button size="sm" disabled={locked} onClick={onLog}>
            <Plus /> Log time
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-2">
        {day.holiday && <p className="text-sm text-violet-700 dark:text-violet-300">Ngày lễ: {day.holiday}</p>}
        {day.leaves.map((s, i) => (
          <p key={i} className="text-sm text-sky-700 dark:text-sky-300">
            {s.leave.type || 'Nghỉ phép'} {s.leave.start.slice(11, 16)}-{s.leave.end.slice(11, 16)}
            {s.leave.duration ? ` (${s.leave.duration})` : ''}
          </p>
        ))}
        {day.paidMissing > 0 && (
          <p className="text-sm text-orange-700 dark:text-orange-300">
            Cần log thêm {fmtHours(day.paidMissing)} vào {rm.paidLeave?.name || 'Paid leave'}.
          </p>
        )}
        {day.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có time entry nào.</p>
        ) : (
          <ul className="-my-1 divide-y">
            {day.entries.map((e) => {
              const subject = e.issueId ? subjects.get(e.issueId) : ''
              const pending = deleting === e.id
              return (
                <li key={e.id} className="flex items-start gap-3 py-2.5">
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate text-sm font-medium">
                      {e.issueId ? `#${e.issueId}${subject ? ` ${subject}` : ''}` : e.project.name}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[e.issueId ? e.project.name : '', e.activity.name, e.category].filter(Boolean).join(' · ')}
                    </span>
                    {e.comments && <span className="line-clamp-2 text-xs text-muted-foreground">{e.comments}</span>}
                  </div>
                  <strong className="shrink-0 text-sm font-semibold tabular-nums">{fmtHours(e.hours)}</strong>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Xoá time entry ${fmtHours(e.hours)}`}
                    disabled={locked}
                    onClick={() => onDelete(e)}
                  >
                    {pending ? <LoaderCircle className="motion-safe:animate-spin" /> : <Trash2 />}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export function LogTimeView() {
  const { snap, now, busy, lastError, run } = useApp()
  const rm = snap?.redmine
  const today = (snap?.today?.date ?? '').slice(0, 10) || ymd(new Date(now))
  const workStart = snap?.today?.workStart ?? ''
  const leaves = snap?.month.leaves
  const holidays = snap?.month.holidays

  const month = useMemo(
    () => (rm ? buildMonth(rm.from, rm.to, today, rm.entries, { workStart, leaves, holidays }) : null),
    [rm, today, workStart, leaves, holidays],
  )
  const [picked, setPicked] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [confirm, setConfirm] = useState<RmEntry | null>(null)
  const [deleting, setDeleting] = useState<number | null>(null)

  const days = month?.days ?? []
  const day = days.find((d) => d.date === picked) ?? days.find((d) => d.date === today) ?? days[days.length - 1]
  const locked = busy !== null

  async function save(input: LogTimeInput): Promise<boolean> {
    return run('logtime', input)
  }

  async function remove() {
    const e = confirm
    setConfirm(null)
    if (!e) return
    setDeleting(e.id)
    try {
      await run('logtime.delete', { id: e.id })
    } finally {
      setDeleting(null)
    }
  }

  return (
    <>
      <Page title="Log time">
        {!snap && (
          <Alert className={ENTER}>
            <Info />
            <AlertDescription>Chưa nhận được dữ liệu từ máy chạy hrmgo.</AlertDescription>
          </Alert>
        )}
        {snap && !rm && (
          <Alert className={ENTER}>
            <Info />
            <AlertDescription>
              Chưa có dữ liệu Redmine. Cần hrmgo bản mới và đã nhập Redmine API key trong Cài đặt của hrmgo.
            </AlertDescription>
          </Alert>
        )}
        {rm?.error && (
          <Alert variant="destructive" className={ENTER}>
            <TriangleAlert />
            <AlertDescription>Không hỏi được Redmine: {rm.error}</AlertDescription>
          </Alert>
        )}

        {rm && month && (
          <>
            {rm.user && (
              <p className={cn(ENTER, 'flex items-center gap-1.5 text-sm text-muted-foreground')} style={delay(1)}>
                <Timer className="size-4" aria-hidden /> Redmine: {rm.user}
              </p>
            )}
            <SummaryCard s={month.summary} style={delay(1)} />
            <CalendarCard days={days} today={today} selected={day?.date ?? ''} onSelect={setPicked} style={delay(2)} />
            {day && (
              <DayCard
                day={day}
                rm={rm}
                locked={locked}
                deleting={deleting}
                onLog={() => setFormOpen(true)}
                onDelete={setConfirm}
                style={delay(3)}
              />
            )}
          </>
        )}
      </Page>

      {rm && (
        <LogTimeForm
          open={formOpen}
          onOpenChange={setFormOpen}
          day={day}
          rm={rm}
          pending={busy === 'logtime'}
          locked={locked}
          error={lastError}
          onSubmit={save}
        />
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá time entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm
                ? `${fmtHours(confirm.hours)} ngày ${confirm.spentOn} (${confirm.issueId ? `#${confirm.issueId}` : confirm.project.name}) sẽ bị xoá khỏi Redmine.`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Huỷ</AlertDialogCancel>
            <AlertDialogAction className="h-10" variant="destructive" onClick={() => void remove()}>
              <Trash2 /> Xoá
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
