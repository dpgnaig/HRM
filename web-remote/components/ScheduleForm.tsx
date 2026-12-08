'use client'

import { useState } from 'react'
import { LoaderCircle, LogIn, LogOut, TriangleAlert } from 'lucide-react'
import { useApp } from '@/components/app-context'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { ALL_DAYS, DAY_LABELS, MAX_JITTER, sameDays, validateScheduleForm, WEEKDAYS } from '@/lib/schedule'
import type { Schedule, ScheduleAction, ScheduleInput } from '@/lib/types'
import { cn } from '@/lib/utils'

interface Props {
  open: boolean
  /** Lịch đang sửa, undefined khi thêm mới. */
  schedule?: Schedule
  onOpenChange: (open: boolean) => void
  /** Gửi lịch; trả về true khi máy báo thành công (sheet sẽ đóng). */
  onSubmit: (input: ScheduleInput) => Promise<boolean>
}

function FormBody({ schedule, onCancel, onSubmit }: Pick<Props, 'schedule' | 'onSubmit'> & { onCancel: () => void }) {
  const { lastError } = useApp()
  const [action, setAction] = useState<ScheduleAction>(schedule?.action ?? 'checkin')
  const [time, setTime] = useState(schedule?.time ?? '08:30')
  const [days, setDays] = useState<number[]>(schedule?.days ?? WEEKDAYS)
  const [jitter, setJitter] = useState(schedule?.jitter ?? 5)
  const [enabled, setEnabled] = useState(schedule?.enabled ?? true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [failed, setFailed] = useState(false)

  const toggleDay = (d: number) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort((a, b) => a - b)))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const err = validateScheduleForm({ time, days, jitter })
    setError(err)
    setFailed(false)
    if (err) return
    setSubmitting(true)
    const ok = await onSubmit({ ...(schedule ? { id: schedule.id } : {}), action, time, days: [...days].sort((a, b) => a - b), jitter, enabled })
    setSubmitting(false)
    if (!ok) setFailed(true)
  }

  const shownError = error || (failed ? lastError || 'Không lưu được lịch.' : '')

  return (
    <form onSubmit={submit} className="grid gap-4 overflow-y-auto" noValidate>
      <SheetHeader>
        <SheetTitle>{schedule ? 'Sửa lịch hẹn' : 'Thêm lịch hẹn'}</SheetTitle>
        <SheetDescription>Máy hrmgo sẽ tự check-in hoặc check-out vào giờ này.</SheetDescription>
      </SheetHeader>

      <div className="grid gap-4 px-4">
        <fieldset className="grid gap-1.5" disabled={submitting}>
          <legend className="mb-1.5 text-sm font-medium">Hành động</legend>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Hành động">
            {(['checkin', 'checkout'] as const).map((a) => {
              const on = action === a
              const Icon = a === 'checkin' ? LogIn : LogOut
              return (
                <Button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  variant={on ? 'default' : 'outline'}
                  className="h-11"
                  onClick={() => setAction(a)}
                >
                  <Icon />
                  {a === 'checkin' ? 'Check-in' : 'Check-out'}
                </Button>
              )
            })}
          </div>
        </fieldset>

        <div className="grid gap-1.5">
          <Label htmlFor="sch-time">Giờ</Label>
          <input
            id="sch-time"
            type="time"
            required
            value={time}
            disabled={submitting}
            onChange={(e) => setTime(e.target.value)}
            className="h-12 rounded-lg border border-input bg-transparent px-3 text-2xl font-semibold tabular-nums outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
          />
        </div>

        <fieldset className="grid gap-2" disabled={submitting}>
          <legend className="mb-1.5 flex w-full items-center justify-between text-sm font-medium">
            Các ngày trong tuần
            <span className="flex gap-1.5">
              <Button type="button" size="sm" variant={sameDays(days, WEEKDAYS) ? 'default' : 'secondary'} onClick={() => setDays(WEEKDAYS)}>
                T2-T6
              </Button>
              <Button type="button" size="sm" variant={sameDays(days, ALL_DAYS) ? 'default' : 'secondary'} onClick={() => setDays(ALL_DAYS)}>
                Mọi ngày
              </Button>
            </span>
          </legend>
          <div className="grid grid-cols-7 gap-1.5">
            {DAY_LABELS.map((label, i) => {
              const on = days.includes(i + 1)
              return (
                <Button
                  key={label}
                  type="button"
                  aria-pressed={on}
                  variant={on ? 'default' : 'outline'}
                  className={cn('h-11 px-0', !on && 'text-muted-foreground')}
                  onClick={() => toggleDay(i + 1)}
                >
                  {label}
                </Button>
              )
            })}
          </div>
        </fieldset>

        <div className="grid gap-1.5">
          <Label htmlFor="sch-jitter" className="justify-between">
            Lệch ngẫu nhiên
            <span className="text-muted-foreground tabular-nums">{jitter === 0 ? 'Đúng giờ' : `tối đa ${jitter} phút`}</span>
          </Label>
          <input
            id="sch-jitter"
            type="range"
            min={0}
            max={MAX_JITTER}
            step={1}
            value={jitter}
            disabled={submitting}
            onChange={(e) => setJitter(Number(e.target.value))}
            className="h-11 w-full accent-primary"
          />
        </div>

        <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">
          Bật lịch này
          <Switch checked={enabled} disabled={submitting} onCheckedChange={setEnabled} />
        </label>

        {shownError && (
          <Alert variant="destructive" aria-live="polite">
            <TriangleAlert />
            <AlertDescription>{shownError}</AlertDescription>
          </Alert>
        )}
        {submitting && <p className="text-center text-xs text-muted-foreground">Đang chờ máy hrmgo xử lý, lần đầu có thể mất tới 20 giây…</p>}
      </div>

      <SheetFooter>
        <Button type="button" variant="outline" className="h-11" disabled={submitting} onClick={onCancel}>
          Huỷ
        </Button>
        <Button type="submit" className="h-11" disabled={submitting}>
          {submitting && <LoaderCircle className="motion-safe:animate-spin" />}
          {submitting ? 'Đang gửi…' : 'Lưu'}
        </Button>
      </SheetFooter>
    </form>
  )
}

export function ScheduleForm({ open, schedule, onOpenChange, onSubmit }: Props) {
  const [submitting, setSubmitting] = useState(false)
  async function handle(input: ScheduleInput) {
    setSubmitting(true)
    const ok = await onSubmit(input)
    setSubmitting(false)
    if (ok) onOpenChange(false)
    return ok
  }
  return (
    <Sheet open={open} onOpenChange={(o) => (submitting && !o ? undefined : onOpenChange(o))}>
      <SheetContent side="bottom" className="mx-auto max-h-[92dvh] max-w-xl rounded-t-2xl pb-[env(safe-area-inset-bottom)]">
        <FormBody schedule={schedule} onSubmit={handle} onCancel={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  )
}
