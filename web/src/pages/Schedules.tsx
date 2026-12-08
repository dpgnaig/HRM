import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CalendarClock, CircleAlert, CircleCheck, Info, LogIn, LogOut, Pencil, Plus, RefreshCw, Trash2, TriangleAlert, type LucideIcon } from 'lucide-react'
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
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { PageHeader } from '@/components/PageHeader'
import { ScheduleDialog } from '@/components/schedules/ScheduleDialog'
import { api, type Schedule, type ScheduleInput, type ScheduleLog } from '@/lib/api'
import { ACTION_LABEL, ALL_DAYS, DAY_SHORT, MAX_SCHEDULES, fmtLogTime, fmtNextRun } from '@/lib/schedules'
import { cn } from '@/lib/utils'

type SchedulesData = { schedules: Schedule[]; history: ScheduleLog[] }

const QUERY_KEY = ['schedules']

const actionStyle = {
  checkin: { icon: LogIn, badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400', bar: 'bg-emerald-500' },
  checkout: { icon: LogOut, badge: 'bg-orange-500/15 text-orange-700 dark:text-orange-400', bar: 'bg-orange-500' },
} as const

const levelIcon: Record<ScheduleLog['level'], { icon: LucideIcon; cls: string; label: string }> = {
  info: { icon: CircleCheck, cls: 'text-emerald-600 dark:text-emerald-400', label: 'Thông tin' },
  warn: { icon: TriangleAlert, cls: 'text-amber-600 dark:text-amber-400', label: 'Cảnh báo' },
  error: { icon: CircleAlert, cls: 'text-destructive', label: 'Lỗi' },
}

function ScheduleCard({ s, pending, onToggle, onEdit, onDelete }: { s: Schedule; pending: boolean; onToggle: (enabled: boolean) => void; onEdit: () => void; onDelete: () => void }) {
  const st = actionStyle[s.action]
  const Icon = st.icon
  const next = s.enabled ? fmtNextRun(s.nextRun) : ''
  return (
    <Card className={cn('relative overflow-hidden', !s.enabled && 'opacity-70')}>
      <span className={cn('absolute inset-y-0 left-0 w-1', st.bar)} aria-hidden />
      <CardContent className="space-y-3 pl-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-4xl leading-none font-bold tracking-tight tabular-nums">{s.time}</div>
            <span className={cn('mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', st.badge)}>
              <Icon className="size-3" /> {ACTION_LABEL[s.action]}
            </span>
          </div>
          <Switch checked={s.enabled} disabled={pending} onCheckedChange={onToggle} aria-label={s.enabled ? 'Tắt lịch' : 'Bật lịch'} />
        </div>

        <div className="flex flex-wrap gap-1" aria-label="Các ngày chạy">
          {ALL_DAYS.map((d) => (
            <span
              key={d}
              className={cn('rounded-md px-1.5 py-0.5 text-xs font-medium', s.days.includes(d) ? 'bg-primary/10 text-primary' : 'text-muted-foreground/50')}
            >
              {DAY_SHORT[d]}
            </span>
          ))}
        </div>

        <div className="space-y-0.5 text-sm">
          {s.jitter > 0 && <div className="text-muted-foreground">Lệch tối đa {s.jitter} phút</div>}
          <div className={cn(next ? 'font-medium' : 'text-muted-foreground')}>
            {s.enabled ? (next ? `Chạy kế tiếp: ${next}` : 'Không có ngày chạy kế tiếp') : 'Đang tắt'}
          </div>
          {s.lastRun && <div className="text-xs text-muted-foreground">Chạy gần nhất: {s.lastRun}</div>}
        </div>

        <div className="flex justify-end gap-1 border-t pt-3">
          <Button variant="ghost" size="sm" onClick={onEdit}>
            <Pencil /> Sửa
          </Button>
          <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={onDelete}>
            <Trash2 /> Xoá
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Rules() {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Info className="size-4" /> Quy tắc chạy
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Tự bỏ qua ngày lễ và ngày nghỉ phép đã được duyệt.</li>
          <li>Bỏ qua nếu hôm đó đã check-in hoặc check-out rồi.</li>
          <li>Chỉ chạy khi hrmgo đang mở và session HRM còn sống.</li>
          <li>Mỗi lần chạy đều nhắn Telegram.</li>
          <li>Không chạy bù nếu bật máy muộn hơn giờ hẹn.</li>
        </ul>
      </CardContent>
    </Card>
  )
}

function History({ items }: { items: ScheduleLog[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Lịch sử chạy gần đây</CardTitle>
        <CardDescription>Tối đa 20 lần gần nhất, mới nhất ở trên.</CardDescription>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có lần chạy nào.</p>
        ) : (
          <ul className="divide-y">
            {items.map((h, i) => {
              const lv = levelIcon[h.level] ?? levelIcon.info
              const LvIcon = lv.icon
              return (
                <li key={`${h.at}-${i}`} className="flex items-start gap-3 py-2 text-sm">
                  <LvIcon className={cn('mt-0.5 size-4 shrink-0', lv.cls)} aria-label={lv.label} />
                  <span className="w-28 shrink-0 text-muted-foreground tabular-nums">{fmtLogTime(h.at)}</span>
                  <span className="min-w-0 flex-1 break-words">{h.message}</span>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export default function Schedules() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: QUERY_KEY, queryFn: api.schedules, refetchInterval: 30_000 })
  const [dialog, setDialog] = useState<{ open: boolean; editing: Schedule | null }>({ open: false, editing: null })
  const [toDelete, setToDelete] = useState<Schedule | null>(null)

  const schedules = q.data?.schedules ?? []
  const full = schedules.length >= MAX_SCHEDULES

  // Bật/tắt: cập nhật lạc quan trong cache, lỗi thì hoàn lại.
  const toggle = useMutation({
    mutationFn: ({ s, enabled }: { s: Schedule; enabled: boolean }) => {
      const input: ScheduleInput = { action: s.action, time: s.time, days: s.days, jitter: s.jitter, enabled }
      return api.updateSchedule(s.id, input)
    },
    onMutate: async ({ s, enabled }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEY })
      const prev = qc.getQueryData<SchedulesData>(QUERY_KEY)
      qc.setQueryData<SchedulesData>(QUERY_KEY, (d) => d && { ...d, schedules: d.schedules.map((x) => (x.id === s.id ? { ...x, enabled } : x)) })
      return { prev }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(QUERY_KEY, ctx.prev)
      toast.error(e.message)
    },
    onSuccess: (_r, { enabled }) => toast.success(enabled ? 'Đã bật lịch hẹn' : 'Đã tắt lịch hẹn'),
    onSettled: () => void qc.invalidateQueries({ queryKey: QUERY_KEY }),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteSchedule(id),
    onSuccess: () => {
      toast.success('Đã xoá lịch hẹn')
      setToDelete(null)
      void qc.invalidateQueries({ queryKey: QUERY_KEY })
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-6">
      <PageHeader description="Lịch tự động check-in/check-out do hrmgo chạy, không cần mở HRM.">
        <Button variant="outline" size="sm" disabled={q.isFetching} onClick={() => void q.refetch()}>
          <RefreshCw className={cn(q.isFetching && 'animate-spin')} /> Làm mới
        </Button>
        <Button size="sm" disabled={full || q.isPending || !!q.error} onClick={() => setDialog({ open: true, editing: null })}>
          <Plus /> Thêm lịch
        </Button>
      </PageHeader>

      {full && (
        <Alert>
          <TriangleAlert />
          <AlertDescription>Đã đạt tối đa {MAX_SCHEDULES} lịch. Xoá bớt một lịch để thêm lịch mới.</AlertDescription>
        </Alert>
      )}

      <Rules />

      {q.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-48 rounded-xl" />
          ))}
        </div>
      ) : q.error ? (
        <Alert variant="destructive">
          <AlertDescription>Không tải được lịch hẹn: {q.error.message}</AlertDescription>
        </Alert>
      ) : schedules.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
              <CalendarClock className="size-7" />
            </span>
            <div>
              <div className="text-lg font-semibold">Chưa có lịch hẹn nào</div>
              <p className="text-sm text-muted-foreground">Thêm lịch để hrmgo tự check-in/check-out đúng giờ cho bạn.</p>
            </div>
            <Button onClick={() => setDialog({ open: true, editing: null })}>
              <Plus /> Thêm lịch đầu tiên
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {schedules.map((s) => (
            <ScheduleCard
              key={s.id}
              s={s}
              pending={toggle.isPending && toggle.variables?.s.id === s.id}
              onToggle={(enabled) => toggle.mutate({ s, enabled })}
              onEdit={() => setDialog({ open: true, editing: s })}
              onDelete={() => setToDelete(s)}
            />
          ))}
        </div>
      )}

      {!q.isPending && !q.error && <History items={q.data?.history ?? []} />}

      <ScheduleDialog open={dialog.open} editing={dialog.editing} onOpenChange={(open) => setDialog((d) => ({ ...d, open }))} />

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && !remove.isPending && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá lịch hẹn?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && `Lịch ${ACTION_LABEL[toDelete.action]} lúc ${toDelete.time} sẽ bị xoá và không chạy nữa.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Huỷ</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={remove.isPending} onClick={() => toDelete && remove.mutate(toDelete.id)}>
              {remove.isPending ? 'Đang xoá…' : 'Xoá'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
