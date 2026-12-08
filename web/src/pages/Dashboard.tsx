import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, CircleAlert, LoaderCircle, LogIn, LogOut, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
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
import { CheckInChart } from '@/components/CheckInChart'
import { WeatherChip } from '@/components/WeatherChip'
import { PageHeader } from '@/components/PageHeader'
import { useAppState } from '@/hooks/useAppState'
import { useLeaveData } from '@/hooks/useLeaveData'
import { ApiError, api } from '@/lib/api'
import { buildPoints, fmtMinutes, summarize } from '@/lib/attendance'
import { addDays, currentMonth, fmtDay, monthRange, ymd } from '@/lib/format'
import { useSettings } from '@/lib/settings-context'
import { cn } from '@/lib/utils'

type Action = 'checkin' | 'checkout'

function greeting(): string {
  const h = new Date().getHours()
  return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function Stat({ label, value, hint, tone, loading }: { label: string; value: string; hint?: string; tone?: 'bad'; loading?: boolean }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        {loading ? (
          <Skeleton className="my-1 h-8 w-24" />
        ) : (
          <div className={cn('text-3xl leading-tight font-semibold tabular-nums', tone === 'bad' && 'text-destructive')}>{value}</div>
        )}
      </CardHeader>
      {hint && <CardContent className="text-xs text-muted-foreground">{hint}</CardContent>}
    </Card>
  )
}

export default function Dashboard() {
  const state = useAppState()
  const qc = useQueryClient()
  const { open } = useSettings()
  const [confirm, setConfirm] = useState<{ action: Action; at: string } | null>(null)
  const [today] = useState(() => new Date().toLocaleDateString('vi-VN', { dateStyle: 'full' }))
  const [month, setMonth] = useState(currentMonth())
  const usable = state.has_cookie && state.session?.state !== 'expired'
  const [from, to] = monthRange(month)

  const status = useQuery({ queryKey: ['status'], queryFn: api.status, enabled: usable, staleTime: 30_000 })
  const att = useQuery({ queryKey: ['attendance', from, to], queryFn: () => api.attendance(from, to), staleTime: 60_000 })

  const onErr = (e: Error) => {
    toast.error(e.message)
    if (e instanceof ApiError && e.code === 'hrm_session_expired') void qc.invalidateQueries({ queryKey: ['state'] })
  }
  const act = useMutation({
    mutationFn: (a: Action) => (a === 'checkin' ? api.checkIn() : api.checkOut()),
    onSuccess: (r, a) => {
      const name = a === 'checkin' ? 'Check-in' : 'Check-out'
      if (r.confirmed) toast.success(`${name} thành công`)
      else toast.warning(`Đã gửi ${name} nhưng nút vẫn đang mở, hãy kiểm tra lại`)
      qc.setQueryData(['status'], r.after)
      void qc.invalidateQueries({ queryKey: ['events'] })
      void qc.invalidateQueries({ queryKey: ['attendance'] })
    },
    onError: onErr,
  })
  const check = useMutation({
    mutationFn: () => api.session(),
    onSuccess: () => toast.success('Session vẫn đang hoạt động'),
    onError: onErr,
    onSettled: () => void qc.invalidateQueries({ queryKey: ['state'] }),
  })

  // Đơn nghỉ và ngày lễ theo tháng đang xem. Lấy rộng thêm 31 ngày phía trước để không sót đơn nghỉ nhiều ngày bắt đầu từ tháng trước.
  const { leaves, holidays } = useLeaveData(usable, addDays(from, -31), to)
  const leaveList = leaves.data?.leaves
  const holidayList = holidays.data?.holidays
  // Phần "Sắp tới" luôn nhìn về phía trước từ hôm nay, không phụ thuộc tháng đang xem.
  const [todayIso] = useState(() => ymd(new Date()))
  const ahead = useLeaveData(usable, todayIso, addDays(todayIso, 180))
  const points = useMemo(
    () => buildPoints(att.data?.rows ?? [], { workStart: state.work_start, leaves: leaveList, holidays: holidayList }),
    [att.data, state.work_start, leaveList, holidayList],
  )
  const sum = useMemo(() => summarize(points), [points])
  const lateDays = points.filter((p) => p.late)
  // Chờ cả đơn nghỉ và ngày lễ của tháng này để không nháy đỏ rồi mới chuyển vàng.
  const loading = att.isPending || (usable && (leaves.isPending || holidays.isPending))
  const aheadLeaves = ahead.leaves.data?.leaves
  const aheadHolidays = ahead.holidays.data?.holidays
  const upcoming = useMemo(() => {
    const hs = (aheadHolidays ?? []).filter((h) => h.date >= todayIso).slice(0, 20)
    const ls = (aheadLeaves ?? [])
      .filter((l) => l.status.toLowerCase() === 'approved' && l.end.slice(0, 10) >= todayIso)
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, 20)
    return { hs, ls }
  }, [aheadHolidays, aheadLeaves, todayIso])
  const st = status.data
  const ask = (action: Action) => setConfirm({ action, at: new Date().toLocaleTimeString('vi-VN') })
  const [y, m] = month.split('-')

  return (
    <div>
      <PageHeader description={today}>
        <Button variant="outline" size="sm" disabled={!state.has_cookie || check.isPending} onClick={() => check.mutate()}>
          <RefreshCw className={cn(check.isPending && 'animate-spin')} /> Kiểm tra session
        </Button>
      </PageHeader>

      {/* Khối chào và thao tác nhanh. Mobile: xếp dọc, nút chiếm đủ chiều rộng. Từ sm: một hàng ngang. */}
      <Card className="relative mb-6 overflow-hidden bg-gradient-to-r from-primary/10 via-background to-background">
        <CardContent className="flex flex-col gap-4 py-5 sm:py-6">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pr-10 sm:pr-0">
            <span className="text-sm text-muted-foreground">{greeting()}</span>
            <WeatherChip />
          </div>
          <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-6">
          <div className="min-w-0">
            <div className="text-2xl font-semibold">{state.name || 'bạn'}</div>
            <div className="mt-3 text-sm">
              {!usable ? (
                <Badge variant="outline">Cần cookie HRM để chấm công</Badge>
              ) : status.isPending ? (
                <Skeleton className="h-6 w-40" />
              ) : status.error ? (
                <span className="text-destructive">{status.error.message}</span>
              ) : (
                st && (
                  <div className="divide-y rounded-lg border bg-background/70 px-3 sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:divide-y-0 sm:border-0 sm:bg-transparent sm:px-0">
                    <div className="flex items-center justify-between gap-3 py-2 sm:py-0">
                      <span className="text-muted-foreground sm:hidden">Trạng thái</span>
                      <Badge variant={st.can_check_in ? 'outline' : 'secondary'}>{st.summary}</Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-2 sm:py-0">
                      <span className="text-muted-foreground">
                        Giờ check-in<span className="hidden sm:inline">:</span>
                      </span>
                      <span className="font-medium tabular-nums">{st.check_in_time || 'chưa có'}</span>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
            <Button size="lg" className="w-full sm:w-auto" disabled={!usable || !st?.can_check_in || act.isPending} onClick={() => ask('checkin')}>
              {act.isPending && act.variables === 'checkin' ? <LoaderCircle className="animate-spin" /> : <LogIn />} Check-in
            </Button>
            <Button size="lg" variant="secondary" className="w-full sm:w-auto" disabled={!usable || !st?.can_check_out || act.isPending} onClick={() => ask('checkout')}>
              {act.isPending && act.variables === 'checkout' ? <LoaderCircle className="animate-spin" /> : <LogOut />} Check-out
            </Button>
            <Button size="lg" variant="ghost" className="hidden sm:inline-flex" disabled={!usable || status.isFetching} onClick={() => void status.refetch()} aria-label="Làm mới trạng thái">
              <RefreshCw className={cn(status.isFetching && 'animate-spin')} />
            </Button>
          </div>
          </div>
          {/* Mobile: nút làm mới nằm ở góc trên phải của thẻ */}
          <Button
            size="icon"
            variant="ghost"
            className="absolute top-3 right-3 sm:hidden"
            disabled={!usable || status.isFetching}
            onClick={() => void status.refetch()}
            aria-label="Làm mới trạng thái"
          >
            <RefreshCw className={cn(status.isFetching && 'animate-spin')} />
          </Button>
        </CardContent>
      </Card>
      {/* Chọn tháng */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          Giờ vào làm tháng {m}/{y}
          {(att.isFetching || leaves.isFetching || holidays.isFetching) && (
            <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-label="Đang tải dữ liệu" />
          )}
        </h2>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Tháng trước" onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="sm" disabled={month === currentMonth()} onClick={() => setMonth(currentMonth())}>
            Tháng này
          </Button>
          <Button variant="outline" size="icon" aria-label="Tháng sau" disabled={month >= currentMonth()} onClick={() => setMonth(shiftMonth(month, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </div>

      {att.data?.warning && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          {att.data.warning}
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Ngày đi làm" value={String(sum.worked)} loading={loading} hint="Số ngày có giờ check-in" />
        <Stat
          label="Ngày đi muộn"
          value={String(sum.late)}
          loading={loading}
          tone={sum.late > 0 ? 'bad' : undefined}
          hint={
            (state.work_start ? `Sau ${state.work_start} hoặc HRM ghi muộn` : 'Theo trạng thái HRM, chưa đặt giờ vào làm') +
            (sum.excused > 0 ? `. ${sum.excused} ngày được miễn do nghỉ phép/ngày lễ` : '')
          }
        />
        <Stat label="Giờ vào trung bình" value={sum.avg !== null ? fmtMinutes(sum.avg) : '-'} loading={loading} />
        <Stat
          label="Sớm nhất / muộn nhất"
          loading={loading}
          value={sum.earliest && sum.latest ? `${fmtMinutes(sum.earliest.minutes as number)} / ${fmtMinutes(sum.latest.minutes as number)}` : '-'}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Biểu đồ giờ check-in</CardTitle>
            <CardDescription>
              Mỗi chấm là một ngày. Chấm cao hơn nghĩa là vào muộn hơn.
              {!state.work_start && (
                <>
                  {' '}
                  <button type="button" className="underline" onClick={() => open('workstart')}>
                    Đặt giờ vào làm
                  </button>{' '}
                  để đếm ngày đi muộn theo mốc của bạn.
                </>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 items-center">
            {loading ? <Skeleton className="h-64 w-full" /> : <div className="w-full"><CheckInChart rows={att.data?.rows ?? []} month={month} workStart={state.work_start} leaves={leaveList} holidays={holidayList} /></div>}
          </CardContent>
        </Card>

        {/* Cột phải: lấy chiều cao từ thẻ biểu đồ (lg: absolute nên không làm giãn hàng lưới), hai thẻ chia đều, danh sách tự cuộn khi dài. */}
        <div className="relative lg:min-h-[30rem]">
          <div className="flex flex-col gap-4 lg:absolute lg:inset-0">
            <Card className="max-h-80 min-h-0 lg:max-h-none lg:flex-1">
              <CardHeader className="shrink-0">
                <CardTitle>Các ngày đi muộn</CardTitle>
                <CardDescription>{loading ? 'Đang tải…' : lateDays.length === 0 ? 'Không có ngày nào trong tháng này.' : `${lateDays.length} ngày trong tháng`}</CardDescription>
              </CardHeader>
              {loading && (
                <CardContent className="space-y-2">
                  <Skeleton className="h-8" />
                  <Skeleton className="h-8" />
                  <Skeleton className="h-8" />
                </CardContent>
              )}
              {!loading && lateDays.length > 0 && (
                <CardContent className="min-h-0 flex-1 overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ngày</TableHead>
                        <TableHead className="text-right">Giờ vào</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lateDays.map((p) => (
                        <TableRow key={p.day}>
                          <TableCell>{fmtDay(p.day)}</TableCell>
                          <TableCell className="text-right font-medium text-destructive tabular-nums">{p.minutes !== null ? fmtMinutes(p.minutes) : p.raw}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              )}
            </Card>

            <Card className="max-h-80 min-h-0 lg:max-h-none lg:flex-1">
              <CardHeader className="shrink-0">
                <CardTitle>Sắp tới</CardTitle>
                <CardDescription>Ngày nghỉ lễ và nghỉ phép đã duyệt.</CardDescription>
              </CardHeader>
              <CardContent className="min-h-0 flex-1 space-y-2 overflow-y-auto text-sm">
                {!usable && <p className="text-muted-foreground">Cần cookie HRM để xem.</p>}
                {usable && (ahead.leaves.isPending || ahead.holidays.isPending) && <Skeleton className="h-16" />}
                {usable && ahead.holidays.error && <p className="text-destructive">Không lấy được ngày lễ: {ahead.holidays.error.message}</p>}
                {usable && ahead.leaves.error && <p className="text-destructive">Không lấy được đơn nghỉ: {ahead.leaves.error.message}</p>}
                {upcoming.ls.map((l) => (
                  <div key={l.start} className="flex items-center justify-between gap-2">
                    <span>
                      {fmtDay(l.start.slice(0, 10))} <span className="text-muted-foreground">{l.start.slice(11, 16)}-{l.end.slice(11, 16)}</span>
                    </span>
                    <Badge variant="secondary">Nghỉ phép {l.duration}</Badge>
                  </div>
                ))}
                {upcoming.hs.map((h) => (
                  <div key={h.date + h.title} className="flex items-center justify-between gap-2">
                    <span>{fmtDay(h.date)}</span>
                    <Badge variant="outline">{h.title}</Badge>
                  </div>
                ))}
                {usable && !ahead.leaves.isPending && !ahead.holidays.isPending && upcoming.ls.length === 0 && upcoming.hs.length === 0 && (
                  <p className="text-muted-foreground">Chưa có ngày nghỉ nào sắp tới.</p>
                )}
              </CardContent>
              <div className="mt-auto flex shrink-0 items-center justify-between gap-3 border-t px-(--card-spacing) pt-3 text-xs">
                <Link to="/holidays" className="underline">
                  Ngày lễ cả năm
                </Link>
                <Link to="/leaves" className="underline">
                  Đơn nghỉ phép
                </Link>
              </div>
            </Card>
          </div>
        </div>
      </div>
      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.action === 'checkin' ? 'Check-in' : 'Check-out'} bây giờ?</AlertDialogTitle>
            <AlertDialogDescription>Thao tác gửi thẳng lên HRM lúc {confirm?.at} và không hoàn tác được từ đây.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirm) act.mutate(confirm.action)
                setConfirm(null)
              }}
            >
              Xác nhận
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
