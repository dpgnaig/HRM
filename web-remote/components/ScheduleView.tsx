'use client'

import { useState } from 'react'
import { CircleX, Info, LoaderCircle, Plus, Trash2, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useApp } from '@/components/app-context'
import { delay, ENTER, Page } from '@/components/common'
import { ScheduleCard, type Pending } from '@/components/ScheduleCard'
import { ScheduleForm } from '@/components/ScheduleForm'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { fmtDateTime } from '@/lib/format'
import { MAX_SCHEDULES } from '@/lib/schedule'
import type { Schedule, ScheduleInput, ScheduleLog } from '@/lib/types'
import { cn } from '@/lib/utils'

const HISTORY_LIMIT = 10

const LEVEL: Record<ScheduleLog['level'], { icon: LucideIcon; className: string }> = {
  info: { icon: Info, className: 'text-muted-foreground' },
  warn: { icon: TriangleAlert, className: 'text-amber-600 dark:text-amber-400' },
  error: { icon: CircleX, className: 'text-destructive' },
}

function History({ logs }: { logs: ScheduleLog[] }) {
  const items = [...logs].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, HISTORY_LIMIT)
  return (
    <Card className={ENTER} style={delay(3)}>
      <CardHeader>
        <CardTitle>Lịch sử chạy gần đây</CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có lần chạy nào.</p>
        ) : (
          <ul className="-my-1 divide-y">
          {items.map((l, i) => {
            const { icon: Icon, className } = LEVEL[l.level] ?? LEVEL.info
            return (
              <li key={`${l.at}-${i}`} className="flex items-start gap-2.5 py-2.5 text-sm">
                <Icon className={cn('mt-0.5 size-4 shrink-0', className)} />
                <span className="min-w-0 flex-1 break-words">{l.message}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{fmtDateTime(l.at)}</span>
              </li>
            )
          })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

const RULES = [
  'Tự bỏ qua ngày lễ và ngày nghỉ phép đã duyệt.',
  'Bỏ qua nếu hôm đó đã check-in hoặc check-out rồi.',
  'Chỉ chạy khi hrmgo đang mở và session HRM còn sống.',
  'Mỗi lần chạy đều nhắn Telegram.',
  'Không chạy bù khi bật máy muộn.',
]

export function ScheduleView() {
  const { snap, busy, run } = useApp()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Schedule | undefined>()
  const [deleting, setDeleting] = useState<Schedule | null>(null)
  const [pending, setPending] = useState<{ id: string; kind: Exclude<Pending, null> } | null>(null)

  const locked = busy !== null
  const schedules = snap?.schedules
  const full = (schedules?.length ?? 0) >= MAX_SCHEDULES

  function openForm(s?: Schedule) {
    setEditing(s)
    setFormOpen(true)
  }

  const save = (input: ScheduleInput) => run('schedule.save', input)

  async function toggle(s: Schedule) {
    setPending({ id: s.id, kind: 'toggle' })
    await save({ id: s.id, action: s.action, time: s.time, days: s.days, jitter: s.jitter, enabled: !s.enabled })
    setPending(null)
  }

  async function confirmDelete() {
    if (!deleting) return
    const id = deleting.id
    setDeleting(null)
    setPending({ id, kind: 'delete' })
    await run('schedule.delete', { id })
    setPending(null)
  }

  return (
    <Page
      title="Lịch hẹn"
      extra={
        <Button className="h-11" disabled={!schedules || locked || full} onClick={() => openForm()}>
          {busy === 'schedule.save' && !formOpen ? <LoaderCircle className="motion-safe:animate-spin" /> : <Plus />}
          Thêm lịch
        </Button>
      }
    >
      {!snap && (
        <Card className={ENTER} style={delay(1)}>
          <CardContent className="flex gap-2.5 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" />
            <span>Chưa nhận được dữ liệu từ máy. Kiểm tra hrmgo đang chạy và đã bật Điều khiển từ xa.</span>
          </CardContent>
        </Card>
      )}

      {snap && schedules === undefined && (
        <Alert variant="destructive" className={ENTER}>
          <TriangleAlert />
          <AlertDescription>hrmgo chưa hỗ trợ lịch hẹn, hãy cập nhật hrmgo.</AlertDescription>
        </Alert>
      )}

      {schedules && schedules.length === 0 && (
        <Card className={ENTER} style={delay(1)}>
          <CardContent className="text-sm text-muted-foreground">Chưa có lịch nào. Bấm “Thêm lịch” để máy tự check-in/check-out đúng giờ.</CardContent>
        </Card>
      )}

      {schedules?.map((s, i) => (
        <div key={s.id} className={ENTER} style={delay(Math.min(i, 6) + 1)}>
          <ScheduleCard
            schedule={s}
            pending={pending?.id === s.id ? pending.kind : null}
            locked={locked}
            onToggle={(x) => void toggle(x)}
            onEdit={openForm}
            onDelete={setDeleting}
          />
        </div>
      ))}

      {full && <p className="text-xs text-muted-foreground">Đã đủ {MAX_SCHEDULES} lịch. Xoá bớt để thêm lịch mới.</p>}

      {schedules && <History logs={snap?.scheduleHistory ?? []} />}

      <Card className={ENTER} style={delay(4)}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Info className="size-4" />
            Quy tắc chạy lịch
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            {RULES.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <ScheduleForm open={formOpen} schedule={editing} onOpenChange={setFormOpen} onSubmit={save} />

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá lịch {deleting?.time}?</AlertDialogTitle>
            <AlertDialogDescription>
              Lịch {deleting?.action === 'checkout' ? 'check-out' : 'check-in'} lúc {deleting?.time} sẽ bị xoá khỏi máy hrmgo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Huỷ</AlertDialogCancel>
            <Button variant="destructive" className="h-11" onClick={() => void confirmDelete()}>
              <Trash2 />
              Xoá
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  )
}
