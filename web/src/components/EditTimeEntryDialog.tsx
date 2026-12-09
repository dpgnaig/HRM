import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LoaderCircle, Trash2, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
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
import { SimpleSelect } from '@/components/SimpleSelect'
import { api } from '@/lib/api'
import { fmtDay } from '@/lib/format'
import { DAILY_TARGET, sumByDay } from '@/lib/logtime'
import type { MonthEntry } from '@/lib/logtime-month'
import { cn } from '@/lib/utils'

const HOUR_PRESETS = ['1', '2', '4', '6', '8']
const round2 = (n: number) => Math.round(n * 100) / 100

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  )
}

/** Giá trị chuỗi của custom field id trong time entry, rỗng nếu không có. */
function fieldValue(entry: MonthEntry, id: number | undefined): string {
  if (id === undefined) return ''
  const v = entry.custom_fields?.find((f) => f.id === id)?.value
  return typeof v === 'string' ? v : ''
}

function EditForm({ entry, onClose, onSaved }: { entry: MonthEntry; onClose: () => void; onSaved?: (date: string) => void }) {
  const qc = useQueryClient()
  const projectId = entry.project?.id ?? 0
  const oldActivity = entry.activity
  const oldComments = entry.comments ?? ''

  const [date, setDate] = useState(entry.spent_on)
  const [hours, setHours] = useState(String(entry.hours))
  const [pickedActivity, setPickedActivity] = useState(oldActivity ? String(oldActivity.id) : '')
  const [pickedCategory, setPickedCategory] = useState<string | null>(null)
  const [comments, setComments] = useState(oldComments)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const acts = useQuery({
    queryKey: ['rm', 'activities', projectId],
    queryFn: () => api.rmProjectActivities(projectId),
    enabled: projectId > 0,
    staleTime: 10 * 60_000,
  })
  const cat = useQuery({ queryKey: ['rm', 'category'], queryFn: api.rmCategory, staleTime: 10 * 60_000 })

  const activities = (acts.data?.activities ?? []).filter((a) => a.active !== false)
  // Activity cũ không còn bật cho project thì dùng activity mặc định.
  const activityId = activities.some((a) => String(a.id) === pickedActivity) ? pickedActivity : String(activities.find((a) => a.is_default)?.id ?? '')
  const activityGone = !!oldActivity && acts.isSuccess && !activities.some((a) => a.id === oldActivity.id)

  const field = cat.data?.field ?? null
  const oldCategory = fieldValue(entry, field?.id)
  const rawCategory = pickedCategory ?? oldCategory
  const category = field && (field.options.length === 0 || field.options.includes(rawCategory)) ? rawCategory : ''

  const perDay = Number(hours)
  const day = useQuery({
    queryKey: ['rm', 'time_entries', date, date],
    queryFn: () => api.rmTimeEntries(date, date),
    enabled: date !== '',
    staleTime: 30_000,
  })
  // Tổng của ngày cũ đã gồm entry này: trừ ra rồi cộng số giờ mới.
  const dayLogged = sumByDay(day.data?.time_entries ?? [])[date] ?? 0
  const after = round2(dayLogged - (date === entry.spent_on ? entry.hours : 0) + (perDay > 0 ? perDay : 0))
  const overTarget = day.isSuccess && perDay > 0 && after > DAILY_TARGET

  const dirty =
    date !== entry.spent_on ||
    perDay !== entry.hours ||
    activityId !== (oldActivity ? String(oldActivity.id) : '') ||
    (field !== null && category !== oldCategory) ||
    comments !== oldComments

  const ready = (projectId === 0 || !acts.isPending) && !cat.isPending
  const problem = !ready
    ? 'Đang tải.'
    : !activityId
      ? 'Chọn Activity'
      : field && !category
        ? `Chọn ${field.name}`
        : date === ''
          ? 'Chọn ngày'
          : !(perDay > 0 && perDay <= 24)
            ? 'Số giờ phải trong khoảng (0, 24]'
            : ''

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['rm', 'time_entries'] })
    void qc.invalidateQueries({ queryKey: ['rm', 'issues'] })
  }

  const save = useMutation({
    mutationFn: () =>
      api.rmUpdateTimeEntry(entry.id, { spent_on: date, hours: perDay, activity_id: Number(activityId), activity_category: category, comments }),
    onSuccess: () => {
      invalidate()
      toast.success(`Đã sửa time entry #${entry.id}: ${perDay}h ngày ${date}`)
      onSaved?.(date)
      onClose()
    },
    onError: (e) => toast.error(e.message),
  })

  const remove = useMutation({
    mutationFn: () => api.rmDeleteTimeEntry(entry.id),
    onSuccess: () => {
      invalidate()
      toast.success(`Đã xoá time entry #${entry.id}`)
      onClose()
    },
    onError: (e) => toast.error(e.message),
  })

  const busy = save.isPending || remove.isPending
  const where = `${entry.issue ? `#${entry.issue.id} · ` : ''}${entry.project?.name ?? 'Không rõ project'}`

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug">Sửa time entry #{entry.id}</DialogTitle>
        <DialogDescription>
          {where} · {fmtDay(entry.spent_on)} · {entry.hours}h
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-5">
        <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          Task và project không đổi được ở đây. Muốn chuyển sang task khác thì xoá entry này rồi log lại.
        </p>

        <Section title="Thời gian">
          <div className="space-y-1.5">
            <Label htmlFor="rm-edit-date">Ngày</Label>
            <Input id="rm-edit-date" className="w-44" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              {date ? fmtDay(date) : ''}
              {day.isFetching ? ' · đang tải giờ đã log' : day.isSuccess && perDay > 0 ? ` · sau khi sửa ngày này có ${after}h` : ''}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rm-edit-hours">Số giờ</Label>
            <div className="flex flex-wrap items-center gap-1.5">
              {HOUR_PRESETS.map((h) => (
                <Button key={h} type="button" size="sm" variant={hours === h ? 'default' : 'outline'} onClick={() => setHours(h)}>
                  {h}h
                </Button>
              ))}
              <Input
                id="rm-edit-hours"
                aria-label="Số giờ khác"
                className="w-24"
                type="number"
                step="0.25"
                min="0.25"
                max="24"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </div>
          </div>

          {overTarget && (
            <p className="flex items-center gap-1.5 text-xs text-amber-600">
              <TriangleAlert className="size-3.5" /> Ngày này sẽ có {after}h, vượt {DAILY_TARGET}h.
            </p>
          )}
        </Section>

        <Section title="Chi tiết">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>
                Activity <span className="text-destructive">*</span>
              </Label>
              {projectId > 0 && acts.isPending ? (
                <Skeleton className="h-9" />
              ) : acts.error ? (
                <p className="text-sm text-destructive">{acts.error.message}</p>
              ) : (
                <SimpleSelect
                  value={activityId}
                  onChange={setPickedActivity}
                  options={activities.map((a) => ({ value: String(a.id), label: a.name }))}
                  placeholder={activities.length ? 'Chọn activity' : 'Project chưa có activity'}
                />
              )}
              {activityGone && (
                <p className="text-xs text-amber-600">Activity cũ “{oldActivity?.name}” không còn bật cho project này, đã chọn activity mặc định.</p>
              )}
            </div>
            {(cat.isPending || field) && (
              <div className="space-y-1.5">
                <Label>
                  {field?.name ?? 'Category'} <span className="text-destructive">*</span>
                </Label>
                {cat.isPending ? (
                  <Skeleton className="h-9" />
                ) : (
                  field && (
                    <SimpleSelect
                      value={category}
                      onChange={setPickedCategory}
                      options={field.options.map((o) => ({ value: o, label: o }))}
                      placeholder="Chọn category"
                    />
                  )
                )}
              </div>
            )}
          </div>
          {cat.error && <p className="text-sm text-destructive">Không tải được category: {cat.error.message}</p>}

          <div className="space-y-1.5">
            <Label htmlFor="rm-edit-comments">Comment</Label>
            <Input id="rm-edit-comments" maxLength={1024} value={comments} onChange={(e) => setComments(e.target.value)} />
          </div>
        </Section>
      </div>

      <DialogFooter className="items-center gap-2 sm:justify-between">
        <Button variant="ghost" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => setConfirmDelete(true)}>
          {remove.isPending ? <LoaderCircle className="animate-spin" /> : <Trash2 />} Xoá
        </Button>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className={cn('text-xs', problem ? 'text-destructive' : 'text-muted-foreground')}>{problem || (dirty ? '' : 'Chưa có thay đổi')}</span>
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
          <Button disabled={problem !== '' || !dirty || busy} onClick={() => save.mutate()}>
            {save.isPending && <LoaderCircle className="animate-spin" />}
            {save.isPending ? 'Đang lưu.' : 'Lưu'}
          </Button>
        </div>
      </DialogFooter>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá time entry #{entry.id}?</AlertDialogTitle>
            <AlertDialogDescription>
              {entry.hours}h ngày {fmtDay(entry.spent_on)} cho {where}. Entry bị xoá thẳng trên Redmine, không hoàn tác được.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                setConfirmDelete(false)
                remove.mutate()
              }}
            >
              Xoá
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/**
 * Hộp thoại sửa một time entry: ngày, giờ, activity, category, comment; có nút xoá (hỏi lại trước khi xoá).
 * entry null là đóng. onSaved nhận ngày mới của entry sau khi lưu thành công.
 */
export function EditTimeEntryDialog({ entry, onClose, onSaved }: { entry: MonthEntry | null; onClose: () => void; onSaved?: (date: string) => void }) {
  return (
    <Dialog open={entry !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] gap-4 overflow-y-auto sm:max-w-xl">
        {entry && <EditForm key={entry.id} entry={entry} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  )
}
