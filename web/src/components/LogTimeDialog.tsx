import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LoaderCircle, TriangleAlert } from 'lucide-react'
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
import { api, type BulkResult, type Named, type NewTimeEntry, type RmIssue } from '@/lib/api'
import { addDays, fmtDay, ymd } from '@/lib/format'
import { buildPlan, DAILY_TARGET, MAX_DAYS, sumByDay } from '@/lib/logtime'
import { cn } from '@/lib/utils'

/** Nơi ghi time entry: một task, hoặc thẳng vào project khi project không có task. */
export type LogTarget = { issue: RmIssue; project?: undefined } | { project: Named; issue?: undefined }

/** Giá trị điền sẵn khi mở hộp thoại, ví dụ từ lịch tháng: ngày cần log và số giờ còn thiếu. */
export interface LogPreset {
  date: string // yyyy-mm-dd
  hours: string
}

const CATEGORY_KEY = 'hrmgo.redmine.category'
const HOUR_PRESETS = ['1', '2', '4', '6', '8']

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}

/** Nhóm nút chọn một giá trị, dùng cho chế độ ngày và giờ nhanh. */
function Chips<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map((o) => (
        <Button key={o.value} type="button" size="sm" variant={value === o.value ? 'default' : 'outline'} onClick={() => onChange(o.value)}>
          {o.label}
        </Button>
      ))}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  )
}

function LogForm({ target, preset, onClose, onLogged }: { target: LogTarget; preset?: LogPreset | null; onClose: () => void; onLogged?: () => void }) {
  const qc = useQueryClient()
  const [today] = useState(() => ymd(new Date()))
  const projectId = target.issue ? target.issue.project.id : target.project.id
  const label = target.issue ? `#${target.issue.id}` : target.project.name

  const [pickedActivity, setPickedActivity] = useState('')
  const [pickedCategory, setPickedCategory] = useState(() => localStorage.getItem(CATEGORY_KEY) ?? '')
  const [comments, setComments] = useState('')
  const [mode, setMode] = useState<'one' | 'range'>('one')
  const [from, setFrom] = useState(() => preset?.date ?? today)
  const [rangeTo, setRangeTo] = useState(() => preset?.date ?? today)
  const [hours, setHours] = useState(() => preset?.hours ?? '8')
  const [skipWeekends, setSkipWeekends] = useState(true)
  const [skipFull, setSkipFull] = useState(true)
  const [showDays, setShowDays] = useState(false)
  const [results, setResults] = useState<BulkResult[]>([])
  const [confirm, setConfirm] = useState(false)

  const single = mode === 'one'
  const to = single ? from : rangeTo

  const acts = useQuery({ queryKey: ['rm', 'activities', projectId], queryFn: () => api.rmProjectActivities(projectId), staleTime: 10 * 60_000 })
  const cat = useQuery({ queryKey: ['rm', 'category'], queryFn: api.rmCategory, staleTime: 10 * 60_000 })

  const activities = (acts.data?.activities ?? []).filter((a) => a.active !== false)
  // Activity đã chọn mà không còn hợp lệ (đổi project) thì dùng activity mặc định.
  const activityId = activities.some((a) => String(a.id) === pickedActivity) ? pickedActivity : String(activities.find((a) => a.is_default)?.id ?? '')
  const field = cat.data?.field ?? null
  const category = field && field.options.includes(pickedCategory) ? pickedCategory : ''

  const perDay = Number(hours)
  const rangeOk = from !== '' && to !== '' && from <= to
  const entries = useQuery({
    queryKey: ['rm', 'time_entries', from, to],
    queryFn: () => api.rmTimeEntries(from, to),
    enabled: rangeOk,
    staleTime: 30_000,
  })
  const logged = sumByDay(entries.data?.time_entries ?? [])
  // Một ngày: người dùng chọn rõ ngày đó nên không tự bỏ qua, chỉ cảnh báo.
  const plan = rangeOk ? buildPlan(from, to, perDay, single ? false : skipWeekends, single ? false : skipFull, logged) : []
  const days = plan.filter((p) => !p.skip)
  const total = Math.round(days.length * perDay * 100) / 100
  const skipped = plan.length - days.length
  const dayLogged = logged[from] ?? 0
  const overTarget = single && rangeOk && perDay > 0 && dayLogged + perDay > DAILY_TARGET

  const ready = !acts.isPending && !cat.isPending
  const problem = !ready
    ? 'Đang tải.'
    : !activityId
      ? 'Chọn Activity'
      : field && !category
        ? `Chọn ${field.name}`
        : !(perDay > 0 && perDay <= 24)
          ? 'Số giờ phải trong khoảng (0, 24]'
          : !rangeOk
            ? 'Khoảng ngày không hợp lệ'
            : days.length === 0
              ? 'Không có ngày nào để log'
              : days.length > MAX_DAYS
                ? `Tối đa ${MAX_DAYS} ngày mỗi lần`
                : ''

  const submit = useMutation({
    mutationFn: async (): Promise<BulkResult[]> => {
      const base = {
        ...(target.issue ? { issue_id: target.issue.id } : { project_id: target.project.id }),
        activity_id: Number(activityId),
        activity_category: category,
        comments,
        hours: perDay,
      }
      const list: NewTimeEntry[] = days.map((d) => ({ ...base, spent_on: d.date }))
      if (list.length === 1) {
        const r = await api.rmLogTime(list[0])
        return [{ spent_on: list[0].spent_on, ok: true, id: r.id }]
      }
      return (await api.rmLogTimeBulk(list)).results
    },
    onSuccess: (res) => {
      setResults(res)
      setShowDays(true)
      const ok = res.filter((r) => r.ok).length
      void qc.invalidateQueries({ queryKey: ['rm', 'time_entries'] })
      void qc.invalidateQueries({ queryKey: ['rm', 'issues'] })
      if (ok === res.length) {
        toast.success(res.length === 1 ? `Đã log ${perDay}h cho ${label} ngày ${res[0].spent_on}` : `Đã log ${ok} ngày cho ${label}`)
        onLogged?.()
        onClose()
      } else {
        toast.warning(`Thành công ${ok}/${res.length} ngày, xem chi tiết trong danh sách`)
      }
    },
    onError: (e) => toast.error(e.message),
  })

  const start = () => (days.length > 1 ? setConfirm(true) : submit.mutate())

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug">{target.issue ? `#${target.issue.id} ${target.issue.subject}` : target.project.name}</DialogTitle>
        <DialogDescription>
          {target.issue ? (
            <>
              {target.issue.project.name} · {target.issue.status.name}
              {target.issue.spent_hours != null && ` · đã dùng ${target.issue.spent_hours}h`}
              {target.issue.estimated_hours != null && ` / ước tính ${target.issue.estimated_hours}h`}
            </>
          ) : (
            'Log time trực tiếp vào project (không có task)'
          )}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-5">
        <Section title="Thời gian">
          <Chips
            label="Chế độ ngày"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'one', label: 'Một ngày' },
              { value: 'range', label: 'Nhiều ngày' },
            ]}
          />

          {single ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Input aria-label="Ngày" className="w-44" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                <Button type="button" size="sm" variant={from === today ? 'default' : 'outline'} onClick={() => setFrom(today)}>
                  Hôm nay
                </Button>
                <Button type="button" size="sm" variant={from === addDays(today, -1) ? 'default' : 'outline'} onClick={() => setFrom(addDays(today, -1))}>
                  Hôm qua
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {from ? fmtDay(from) : ''}
                {entries.isFetching ? ' · đang tải giờ đã log' : rangeOk && !entries.error ? ` · đã log ${dayLogged}h` : ''}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="rm-from">Từ ngày</Label>
                  <Input id="rm-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rm-to">Đến ngày</Label>
                  <Input id="rm-to" type="date" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} />
                </div>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                <Check checked={skipWeekends} onChange={setSkipWeekends}>
                  Bỏ qua thứ 7, chủ nhật
                </Check>
                <Check checked={skipFull} onChange={setSkipFull}>
                  Bỏ qua ngày đã đủ {DAILY_TARGET}h
                </Check>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="rm-hours">{single ? 'Số giờ' : 'Giờ mỗi ngày'}</Label>
            <div className="flex flex-wrap items-center gap-1.5">
              {HOUR_PRESETS.map((h) => (
                <Button key={h} type="button" size="sm" variant={hours === h ? 'default' : 'outline'} onClick={() => setHours(h)}>
                  {h}h
                </Button>
              ))}
              <Input id="rm-hours" aria-label="Số giờ khác" className="w-24" type="number" step="0.25" min="0.25" max="24" value={hours} onChange={(e) => setHours(e.target.value)} />
            </div>
          </div>

          {overTarget && (
            <p className="flex items-center gap-1.5 text-xs text-amber-600">
              <TriangleAlert className="size-3.5" /> Ngày này sẽ có {Math.round((dayLogged + perDay) * 100) / 100}h, vượt {DAILY_TARGET}h.
            </p>
          )}
        </Section>

        <Section title="Chi tiết">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>
                Activity <span className="text-destructive">*</span>
              </Label>
              {acts.isPending ? (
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
                      onChange={(v) => {
                        setPickedCategory(v)
                        localStorage.setItem(CATEGORY_KEY, v)
                      }}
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
            <Label htmlFor="rm-comments">Comment</Label>
            <Input id="rm-comments" maxLength={1024} value={comments} onChange={(e) => setComments(e.target.value)} />
          </div>
        </Section>

        {!single && (
          <div className="rounded-md border">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
              aria-expanded={showDays}
              onClick={() => setShowDays((v) => !v)}
            >
              <span>
                {rangeOk ? (
                  <>
                    <span className="font-medium">{days.length} ngày</span>, {total}h
                    {skipped > 0 && <span className="text-muted-foreground">, bỏ qua {skipped}</span>}
                  </>
                ) : (
                  'Khoảng ngày không hợp lệ'
                )}
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {entries.isFetching && <LoaderCircle className="size-3 animate-spin" />}
                {showDays ? 'Ẩn chi tiết' : 'Xem từng ngày'}
                <ChevronDown className={cn('size-4 transition-transform', showDays && 'rotate-180')} />
              </span>
            </button>
            {showDays && (
              <div className="max-h-48 overflow-auto border-t text-sm">
                {entries.isPending && rangeOk && <Skeleton className="m-2 h-16" />}
                {entries.error && <p className="p-3 text-destructive">Không tải được giờ đã log: {entries.error.message}</p>}
                {rangeOk && plan.length === 0 && !entries.isPending && <p className="p-3 text-muted-foreground">Không có ngày làm việc nào trong khoảng này.</p>}
                {plan.map((p) => {
                  const r = results.find((x) => x.spent_on === p.date)
                  return (
                    <div key={p.date} className={cn('flex items-center justify-between gap-3 border-b px-3 py-1.5 last:border-0', p.skip && 'text-muted-foreground line-through')}>
                      <span>{fmtDay(p.date)}</span>
                      <span className="flex items-center gap-3">
                        <span className="tabular-nums">đã log {p.existing}h</span>
                        {r && (
                          <span className={cn('font-medium', r.ok ? 'text-green-600' : 'text-destructive')} title={r.error}>
                            {r.ok ? 'OK' : 'Lỗi'}
                          </span>
                        )}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {results.some((r) => !r.ok) && (
          <ul className="space-y-0.5 text-xs text-destructive">
            {results
              .filter((r) => !r.ok)
              .map((r) => (
                <li key={r.spent_on}>
                  {r.spent_on}: {r.error}
                </li>
              ))}
          </ul>
        )}
      </div>

      <DialogFooter className="items-center gap-2 sm:justify-between">
        <span className={cn('text-xs', problem ? 'text-destructive' : 'text-muted-foreground')}>
          {problem || (single ? `Log ${perDay}h cho ${label}` : `Log ${perDay}h x ${days.length} ngày = ${total}h`)}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
          <Button disabled={problem !== '' || submit.isPending} onClick={start}>
            {submit.isPending && <LoaderCircle className="animate-spin" />}
            {submit.isPending ? 'Đang gửi.' : days.length > 1 ? `Log ${days.length} ngày` : 'Log time'}
          </Button>
        </div>
      </DialogFooter>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Log {perDay}h x {days.length} ngày?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Tổng {total}h cho {label}, từ {fmtDay(days[0]?.date ?? from)} đến {fmtDay(days[days.length - 1]?.date ?? to)}. Time entry được tạo thẳng trên Redmine.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirm(false)
                submit.mutate()
              }}
            >
              Log time
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/**
 * Hộp thoại log time cho một task hoặc một project. target null là đóng.
 * preset điền sẵn ngày và số giờ. onLogged chạy khi log thành công toàn bộ, trước khi đóng.
 */
export function LogTimeDialog({
  target,
  preset,
  onClose,
  onLogged,
}: {
  target: LogTarget | null
  preset?: LogPreset | null
  onClose: () => void
  onLogged?: () => void
}) {
  const key = target ? `${target.issue ? `i${target.issue.id}` : `p${target.project.id}`}-${preset?.date ?? ''}-${preset?.hours ?? ''}` : ''
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] gap-4 overflow-y-auto sm:max-w-xl">
        {target && <LogForm key={key} target={target} preset={preset} onClose={onClose} onLogged={onLogged} />}
      </DialogContent>
    </Dialog>
  )
}
