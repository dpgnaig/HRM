import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Pencil, Plus, RefreshCw, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/components/PageHeader'
import { RedmineError } from '@/components/RedmineError'
import { useAppState } from '@/hooks/useAppState'
import { useLeaveData } from '@/hooks/useLeaveData'
import { api } from '@/lib/api'
import { addDays, currentMonth, fmtDay, monthRange } from '@/lib/format'
import { DAILY_TARGET } from '@/lib/logtime'
import { buildMonth, isAnnualLeave, type DayKind, type MonthDay, type MonthEntry } from '@/lib/logtime-month'
import { cn } from '@/lib/utils'

const KIND: Record<DayKind, { label: string; cell: string }> = {
  missing: { label: 'Chưa log', cell: 'border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300' },
  partial: { label: 'Thiếu giờ', cell: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300' },
  leaveMissing: {
    label: 'Phép năm chưa log',
    cell: 'border-2 border-dashed border-orange-400 bg-orange-50 text-orange-800 dark:border-orange-700 dark:bg-orange-950/40 dark:text-orange-300',
  },
  full: { label: 'Đủ giờ', cell: 'border-green-300 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300' },
  over: { label: 'Quá giờ', cell: 'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-300' },
  leave: { label: 'Nghỉ phép', cell: 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300' },
  holiday: { label: 'Ngày lễ', cell: 'border-pink-300 bg-pink-50 text-pink-800 dark:border-pink-900 dark:bg-pink-950/40 dark:text-pink-300' },
  today: { label: 'Hôm nay, chưa đủ', cell: 'border-primary/50 bg-primary/5' },
  weekend: { label: 'Cuối tuần', cell: 'border-transparent bg-muted/40 text-muted-foreground' },
  future: { label: 'Chưa tới', cell: 'text-muted-foreground' },
}

const LEGEND: DayKind[] = ['missing', 'partial', 'leaveMissing', 'full', 'over', 'leave', 'holiday', 'today']
const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

const pad = (n: number) => String(n).padStart(2, '0')
const hm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`

function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

function cellText(d: MonthDay): string {
  if (d.weekend || d.holiday) return d.logged > 0 ? `${d.logged}h` : d.holiday ? 'Lễ' : ''
  if (d.kind === 'future') return d.logged > 0 ? `${d.logged}/${d.target}h` : d.annualHours > 0 ? 'Phép' : ''
  if (d.kind === 'leave') return 'Nghỉ'
  if (d.kind === 'leaveMissing') return `Phép ${d.paidLogged}/${d.annualHours}h`
  return `${d.logged}/${d.target}h`
}

/** Gợi ý khi log cho một ngày: ưu tiên phần giờ làm còn thiếu, chỉ còn Annual Leave thì log Paid leave. */
function suggest(d: MonthDay): { hours: string; paid: boolean } {
  const off = d.weekend || d.holiday !== ''
  if (d.paidMissing > 0 && d.workRemaining === 0) return { hours: String(d.paidMissing), paid: true }
  return { hours: d.workRemaining > 0 ? String(d.workRemaining) : off || d.logged === 0 ? String(DAILY_TARGET) : '1', paid: false }
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: 'bad' | 'good' }) {
  return (
    <div className="rounded-xl border bg-card px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('text-2xl font-semibold tabular-nums', tone === 'bad' && 'text-red-600', tone === 'good' && 'text-green-600')}>{value}</div>
      <div className="truncate text-xs text-muted-foreground" title={hint}>
        {hint}
      </div>
    </div>
  )
}

function DayDetail({
  day,
  baseUrl,
  onLog,
  onEdit,
}: {
  day: MonthDay
  baseUrl: string
  onLog: (date: string, hours: string, paid: boolean) => void
  onEdit: (e: MonthEntry) => void
}) {
  const off = day.weekend || day.holiday !== ''
  const future = day.kind === 'future'
  const showWork = day.workRemaining > 0 && !future
  const fallback = suggest(day)
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-semibold">{fmtDay(day.date)}</div>
            <div className="text-xs text-muted-foreground">
              {KIND[day.kind].label}
              {day.holiday && ` · ${day.holiday}`}
            </div>
          </div>
          <div className="text-right tabular-nums">
            <div className="text-lg font-semibold">{day.logged}h</div>
            {!off && <div className="text-xs text-muted-foreground">cần {day.target}h</div>}
          </div>
        </div>

        {day.leaves.length > 0 && (
          <ul
            className={cn(
              'space-y-1 rounded-md px-3 py-2 text-xs',
              day.paidMissing > 0 && !off
                ? 'border border-dashed border-orange-400 bg-orange-50 text-orange-900 dark:border-orange-700 dark:bg-orange-950/40 dark:text-orange-200'
                : 'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300',
            )}
          >
            {day.leaves.map((s, i) => (
              <li key={i}>
                Nghỉ {s.from === 0 && s.to >= 1440 ? 'cả ngày' : `${hm(s.from)}-${hm(Math.min(s.to, 1439))}`}
                {s.leave.type && ` · ${s.leave.type}`}
                {isAnnualLeave(s.leave) && ' (log vào Paid leave)'}
              </li>
            ))}
            {!off && day.leaveHours > 0 && (
              <li className="font-medium">
                Trừ {day.leaveHours}h khỏi mức {DAILY_TARGET}h
              </li>
            )}
            {!off && day.annualHours > 0 && (
              <li className="font-medium">
                Annual Leave {day.annualHours}h: đã log {day.paidLogged}h vào Paid leave
                {day.paidMissing > 0 ? `, còn thiếu ${day.paidMissing}h` : ', đủ'}
              </li>
            )}
          </ul>
        )}

        {day.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có time entry nào.</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {day.entries.map((e) => (
              <li key={e.id} className="flex gap-3 px-3 py-2">
                <span className="w-12 shrink-0 font-medium tabular-nums">{e.hours}h</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate">
                    {e.issue ? (
                      <a href={`${baseUrl}/issues/${e.issue.id}`} target="_blank" rel="noreferrer noopener" className="text-primary underline-offset-2 hover:underline">
                        #{e.issue.id}
                      </a>
                    ) : null}
                    {e.issue && e.project ? ' · ' : ''}
                    {e.project?.name}
                    {!e.issue && !e.project && `Entry #${e.id}`}
                  </div>
                  {(e.activity || e.comments) && (
                    <div className="truncate text-xs text-muted-foreground" title={e.comments}>
                      {e.activity?.name}
                      {e.activity && e.comments ? ' · ' : ''}
                      {e.comments}
                    </div>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="-my-1 size-7 shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label={`Sửa time entry #${e.id}`}
                  title="Sửa hoặc xoá"
                  onClick={() => onEdit(e)}
                >
                  <Pencil className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="space-y-2">
          {day.paidMissing > 0 && (
            <Button className="w-full bg-orange-600 text-white hover:bg-orange-700" onClick={() => onLog(day.date, String(day.paidMissing), true)}>
              <Plus /> Log {day.paidMissing}h Paid leave
            </Button>
          )}
          {showWork && (
            <Button className="w-full" onClick={() => onLog(day.date, String(day.workRemaining), false)}>
              <Plus /> Log {day.workRemaining}h còn thiếu
            </Button>
          )}
          {day.paidMissing === 0 && !showWork && (
            <Button className="w-full" variant="outline" onClick={() => onLog(day.date, fallback.hours, false)}>
              <Plus /> Log time ngày này
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/**
 * Lịch tháng: giờ đã log trên Redmine mỗi ngày so với mức chuẩn, đã trừ nghỉ phép, bỏ qua cuối tuần và ngày lễ.
 * Annual Leave không được trừ mà phải log vào project Paid leave; ngày chưa log đủ được tô riêng.
 */
export function MonthCheck({
  month,
  today,
  selected,
  onMonth,
  onSelect,
  onLogDay,
  onEditEntry,
}: {
  month: string // yyyy-mm
  today: string // yyyy-mm-dd
  selected: string | null
  onMonth: (m: string) => void
  onSelect: (day: string) => void
  /** paid: log Annual Leave, hộp chọn task sẽ ưu tiên project Paid leave. */
  onLogDay: (date: string, hours: string, paid: boolean) => void
  /** Mở hộp sửa (hoặc xoá) một time entry trong ngày đang xem. */
  onEditEntry: (e: MonthEntry) => void
}) {
  const state = useAppState()
  const usable = state.has_cookie && state.session?.state !== 'expired'
  const [from, to] = monthRange(month)

  const q = useQuery({ queryKey: ['rm', 'time_entries', from, to], queryFn: () => api.rmTimeEntries(from, to), staleTime: 30_000, retry: false })
  // Lấy rộng thêm 31 ngày phía trước để không sót đơn nghỉ nhiều ngày bắt đầu từ tháng trước.
  const { leaves, holidays } = useLeaveData(usable, addDays(from, -31), to)
  const leaveList = leaves.data?.leaves
  const holidayList = holidays.data?.holidays

  const { days, summary } = useMemo(
    () => buildMonth(month, today, q.data?.time_entries ?? [], { workStart: state.work_start, leaves: leaveList, holidays: holidayList }),
    [month, today, q.data, state.work_start, leaveList, holidayList],
  )

  const loading = q.isPending || (usable && (leaves.isPending || holidays.isPending))
  const day = selected ? days.find((d) => d.date === selected) : undefined
  const focus = day ?? days.find((d) => d.date === today)
  const [y, m] = month.split('-').map(Number)
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const isCurrent = month >= currentMonth()
  const hrmWarn = !usable
    ? 'Chưa có phiên HRM nên chưa trừ nghỉ phép và ngày lễ, mọi ngày thường đều tính 8h.'
    : leaves.error || holidays.error
      ? 'Không tải được nghỉ phép hoặc ngày lễ từ HRM, đang tính như ngày làm việc bình thường.'
      : ''

  const refresh = () => {
    void q.refetch()
    if (usable) {
      void leaves.refetch()
      void holidays.refetch()
    }
  }

  const logFocus = () => {
    if (!focus) return
    const s = suggest(focus)
    onLogDay(focus.date, s.hours, s.paid)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        description={`Giờ đã log trên Redmine từng ngày so với ${DAILY_TARGET}h chuẩn. Nghỉ phép đã duyệt được trừ, riêng Annual Leave phải log vào project Paid leave. Cuối tuần và ngày lễ không tính.`}
      >
        <Button variant="outline" size="sm" disabled={q.isFetching} onClick={refresh}>
          <RefreshCw className={cn(q.isFetching && 'animate-spin')} /> Tải lại
        </Button>
        <Button size="sm" disabled={!focus || loading} title={focus ? `Log time cho ${fmtDay(focus.date)}` : 'Chọn một ngày'} onClick={logFocus}>
          <Plus /> Log time
        </Button>
      </PageHeader>

      {q.error && <RedmineError error={q.error} />}
      {hrmWarn && (
        <Alert>
          <TriangleAlert />
          <AlertDescription>{hrmWarn}</AlertDescription>
        </Alert>
      )}

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Tháng trước" onClick={() => onMonth(shiftMonth(month, -1))}>
            <ChevronLeft />
          </Button>
          <span className="min-w-32 text-center font-semibold tabular-nums">
            Tháng {m}/{y}
          </span>
          <Button variant="outline" size="icon" aria-label="Tháng sau" disabled={isCurrent} onClick={() => onMonth(shiftMonth(month, 1))}>
            <ChevronRight />
          </Button>
        </div>
        {!isCurrent && (
          <Button variant="ghost" size="sm" onClick={() => onMonth(currentMonth())}>
            Tháng này
          </Button>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-20 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-96 rounded-xl" />
        </div>
      ) : (
        !q.error && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Tile label="Đã log" value={`${summary.logged}h`} hint="Cả tháng" />
              <Tile label="Cần log" value={`${summary.required}h`} hint={`${summary.workdays} ngày làm việc tính đến ${isCurrent ? 'hôm nay' : 'cuối tháng'}`} />
              <Tile label="Ngày đủ giờ" value={String(summary.fullDays)} hint="Gồm ngày nghỉ phép nguyên ngày" tone={summary.missingDays.length === 0 && summary.workdays > 0 ? 'good' : undefined} />
              <Tile
                label="Còn thiếu"
                value={`${summary.missingHours}h`}
                hint={
                  summary.missingDays.length
                    ? `${summary.missingDays.length} ngày chưa đủ${summary.paidMissingDays.length ? `, ${summary.paidMissingDays.length} ngày phép năm` : ''}`
                    : 'Không thiếu ngày nào'
                }
                tone={summary.missingHours > 0 ? 'bad' : 'good'}
              />
            </div>

            {summary.paidMissingDays.length > 0 && (
              <Alert className="border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
                <TriangleAlert />
                <AlertDescription className="text-inherit">
                  {summary.paidMissingDays.length} ngày Annual Leave chưa log đủ vào project Paid leave, thiếu {summary.paidMissingHours}h.
                </AlertDescription>
              </Alert>
            )}

            {summary.missingDays.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-sm">
                <span className="mr-1 text-muted-foreground">Ngày thiếu:</span>
                {summary.missingDays.map((d) => (
                  <Button
                    key={d.date}
                    size="sm"
                    variant={d.date === selected ? 'default' : 'outline'}
                    className={cn('h-7 px-2 text-xs', d.paidMissing > 0 && d.date !== selected && 'border-orange-400 text-orange-700 dark:text-orange-300')}
                    onClick={() => onSelect(d.date)}
                  >
                    {fmtDay(d.date).slice(0, 8)} · thiếu {d.remaining}h{d.paidMissing > 0 && ' (phép)'}
                  </Button>
                ))}
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <Card>
                <CardContent className="space-y-2 py-4">
                  <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
                    {WEEKDAYS.map((w) => (
                      <div key={w}>{w}</div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {Array.from({ length: lead }, (_, i) => (
                      <div key={`b${i}`} />
                    ))}
                    {days.map((d) => {
                      const off = d.weekend || d.holiday !== ''
                      return (
                        <button
                          key={d.date}
                          type="button"
                          aria-pressed={d.date === selected}
                          title={`${fmtDay(d.date)}: ${KIND[d.kind].label}${d.holiday ? ` (${d.holiday})` : ''}${d.paidMissing > 0 ? `, Paid leave thiếu ${d.paidMissing}h` : ''}`}
                          onClick={() => onSelect(d.date)}
                          className={cn(
                            'flex min-h-16 flex-col rounded-lg border p-1.5 text-left text-xs transition-shadow hover:ring-2 hover:ring-primary/30 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none',
                            KIND[d.kind].cell,
                            d.date === selected && 'ring-2 ring-primary',
                          )}
                        >
                          <span className="flex items-center justify-between">
                            <span className={cn('text-sm tabular-nums', d.date === today && 'font-bold underline underline-offset-2')}>{d.dayOfMonth}</span>
                            {d.leaves.length > 0 && !off && (
                              <span className={cn('size-1.5 rounded-full', d.paidMissing > 0 ? 'bg-orange-500' : 'bg-sky-500')} aria-label={d.paidMissing > 0 ? 'Phép năm chưa log' : 'Có nghỉ phép'} />
                            )}
                          </span>
                          <span className="mt-auto truncate tabular-nums">{cellText(d)}</span>
                        </button>
                      )
                    })}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 pt-2 text-xs text-muted-foreground">
                    {LEGEND.map((k) => (
                      <span key={k} className="flex items-center gap-1.5">
                        <span className={cn('size-3 rounded border', KIND[k].cell)} />
                        {KIND[k].label}
                      </span>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {day ? (
                <DayDetail day={day} baseUrl={state.redmine.url} onLog={onLogDay} onEdit={onEditEntry} />
              ) : (
                <div className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">Chọn một ngày để xem chi tiết.</div>
              )}
            </div>
          </>
        )
      )}
    </div>
  )
}
