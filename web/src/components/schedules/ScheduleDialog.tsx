import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { api, type Schedule, type ScheduleAction, type ScheduleInput } from '@/lib/api'
import { ACTION_LABEL, DAY_SHORT, MAX_JITTER, WEEKDAYS, ALL_DAYS } from '@/lib/schedules'
import { cn } from '@/lib/utils'

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

function sameDays(a: number[], b: number[]): boolean {
  return a.length === b.length && b.every((d) => a.includes(d))
}

function ScheduleForm({ editing, onDone }: { editing: Schedule | null; onDone: () => void }) {
  const qc = useQueryClient()
  const [action, setAction] = useState<ScheduleAction>(editing?.action ?? 'checkin')
  const [time, setTime] = useState(editing?.time ?? '08:30')
  const [days, setDays] = useState<number[]>(editing?.days ?? WEEKDAYS)
  const [jitter, setJitter] = useState(editing?.jitter ?? 0)
  const [enabled, setEnabled] = useState(editing?.enabled ?? true)

  const timeOk = TIME_RE.test(time)
  const daysOk = days.length > 0
  const valid = timeOk && daysOk

  const save = useMutation({
    mutationFn: (input: ScheduleInput) => (editing ? api.updateSchedule(editing.id, input) : api.createSchedule(input)),
    onSuccess: () => {
      toast.success(editing ? 'Đã cập nhật lịch hẹn' : 'Đã thêm lịch hẹn')
      void qc.invalidateQueries({ queryKey: ['schedules'] })
      onDone()
    },
    onError: (e) => toast.error(e.message),
  })

  const toggleDay = (d: number) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort((a, b) => a - b)))

  const submit = () => {
    if (!valid) return
    save.mutate({ action, time, days: [...days].sort((a, b) => a - b), jitter, enabled })
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <DialogHeader>
        <DialogTitle>{editing ? 'Sửa lịch hẹn' : 'Thêm lịch hẹn'}</DialogTitle>
        <DialogDescription>hrmgo sẽ tự check-in/check-out vào giờ hẹn nếu đang mở và session HRM còn sống.</DialogDescription>
      </DialogHeader>

      <div className="space-y-2">
        <Label>Hành động</Label>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Hành động">
          {(['checkin', 'checkout'] as const).map((a) => (
            <Button key={a} type="button" role="radio" aria-checked={action === a} variant={action === a ? 'default' : 'outline'} onClick={() => setAction(a)}>
              {ACTION_LABEL[a]}
            </Button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="schedule-time">Giờ</Label>
        <Input id="schedule-time" type="time" className="w-36" value={time} aria-invalid={!timeOk} onChange={(e) => setTime(e.target.value)} />
        {!timeOk && <p className="text-sm text-destructive">Nhập giờ hợp lệ, ví dụ 08:30.</p>}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>Các ngày trong tuần</Label>
          <div className="flex gap-1">
            <Button type="button" size="xs" variant={sameDays(days, WEEKDAYS) ? 'secondary' : 'outline'} onClick={() => setDays(WEEKDAYS)}>
              Ngày làm việc
            </Button>
            <Button type="button" size="xs" variant={sameDays(days, ALL_DAYS) ? 'secondary' : 'outline'} onClick={() => setDays(ALL_DAYS)}>
              Mọi ngày
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {ALL_DAYS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days.includes(d)}
              onClick={() => toggleDay(d)}
              className={cn(
                'h-9 rounded-lg border text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                days.includes(d) ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background text-muted-foreground hover:bg-muted dark:bg-input/30',
              )}
            >
              {DAY_SHORT[d]}
            </button>
          ))}
        </div>
        {!daysOk && <p className="text-sm text-destructive">Chọn ít nhất một ngày trong tuần.</p>}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="schedule-jitter">Lệch ngẫu nhiên</Label>
          <span className="text-sm text-muted-foreground tabular-nums">{jitter === 0 ? 'Tắt' : `tối đa ${jitter} phút`}</span>
        </div>
        <input
          id="schedule-jitter"
          type="range"
          min={0}
          max={MAX_JITTER}
          step={1}
          value={jitter}
          onChange={(e) => setJitter(Number(e.target.value))}
          className="w-full accent-primary"
        />
        <p className="text-xs text-muted-foreground">Giờ chạy thật lệch ngẫu nhiên từ 0 đến số phút này sau giờ hẹn. 0 là chạy đúng giờ.</p>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
        <Label htmlFor="schedule-enabled">Bật lịch này</Label>
        <Switch id="schedule-enabled" checked={enabled} onCheckedChange={setEnabled} />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Huỷ
        </Button>
        <Button type="submit" disabled={!valid || save.isPending}>
          {save.isPending ? 'Đang lưu…' : 'Lưu'}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Hộp thoại thêm lịch (editing = null) hoặc sửa lịch có sẵn. Form được dựng lại mỗi lần mở nên luôn bắt đầu từ giá trị mới. */
export function ScheduleDialog({ open, editing, onOpenChange }: { open: boolean; editing: Schedule | null; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <ScheduleForm editing={editing} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
