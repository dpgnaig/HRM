import { Fragment, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/PageHeader'
import { useAppState } from '@/hooks/useAppState'
import { useLeaves } from '@/hooks/useLeaveData'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { isApproved } from '@/lib/attendance'
import { fmtDay, ymd } from '@/lib/format'
import type { LeaveRec } from '@/lib/api'
import { cn } from '@/lib/utils'

/** "Nguyen Van Lam (lam.nv@x.vn)" -> "Nguyen Van Lam". Email đầy đủ nằm trong tooltip. */
function approverName(s: string): string {
  return s.replace(/\s*\([^)]*@[^)]*\)\s*$/, '').trim() || '-'
}

/** "4 hours" -> 4. Không đọc được thì 0. */
function hours(duration: string): number {
  const m = /(\d+(?:\.\d+)?)/.exec(duration)
  return m ? Number(m[1]) : 0
}

function statusVariant(s: string): 'secondary' | 'destructive' | 'outline' {
  const v = s.trim().toLowerCase()
  return v === 'approved' ? 'secondary' : v === 'rejected' ? 'destructive' : 'outline'
}

/** Tháng (1-12) của đơn, tính theo ngày bắt đầu. */
function monthOf(start: string): number {
  return Number(start.slice(5, 7))
}

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

/** Điện thoại: mỗi đơn nghỉ một thẻ. */
function LeaveCard({ l }: { l: LeaveRec }) {
  const sameDay = l.end.slice(0, 10) === l.start.slice(0, 10)
  return (
    <div className="rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="font-medium">
          {fmtDay(l.start.slice(0, 10))}
          {!sameDay && <> - {fmtDay(l.end.slice(0, 10))}</>}
        </div>
        <Badge variant={statusVariant(l.status)}>{l.status || '-'}</Badge>
      </div>
      <div className="mt-1 text-sm tabular-nums">
        {l.start.slice(11, 16)}-{l.end.slice(11, 16)} <span className="text-muted-foreground">({l.duration})</span>
        <span className="text-muted-foreground"> · {l.type}</span>
      </div>
      {l.reason && <p className="mt-1.5 text-sm break-words">{l.reason}</p>}
      <div className="mt-1.5 text-xs text-muted-foreground" title={l.approver}>
        Người duyệt: {approverName(l.approver)}
      </div>
    </div>
  )
}

export default function Leaves() {
  const mobile = useIsMobile()
  const state = useAppState()
  const usable = state.has_cookie && state.session?.state !== 'expired'
  const [today] = useState(() => ymd(new Date()))
  const thisYear = Number(today.slice(0, 4))
  const thisMonth = Number(today.slice(5, 7))
  const [yearNum, setYearNum] = useState(thisYear)
  // 0 = cả năm, 1-12 = một tháng.
  const [month, setMonth] = useState(thisMonth)
  const year = String(yearNum)
  // HRM mặc định chỉ trả đơn của tháng hiện tại, nên luôn lấy theo khoảng ngày của năm đang xem.
  const leaves = useLeaves(usable, `${year}-01-01`, `${year}-12-31`)

  const yearList = useMemo(
    () => [...(leaves.data?.leaves ?? [])].filter((l) => l.start.startsWith(year)).sort((a, b) => b.start.localeCompare(a.start)),
    [leaves.data, year],
  )

  // Số đơn và giờ nghỉ đã duyệt theo từng tháng, dùng cho nhãn trên bộ chọn tháng.
  const perMonth = useMemo(() => {
    const r = new Map<number, { count: number; hours: number }>()
    for (const l of yearList) {
      if (!isApproved(l)) continue
      const m = monthOf(l.start)
      const cur = r.get(m) ?? { count: 0, hours: 0 }
      cur.count += 1
      cur.hours += hours(l.duration)
      r.set(m, cur)
    }
    return r
  }, [yearList])

  const list = useMemo(() => (month === 0 ? yearList : yearList.filter((l) => monthOf(l.start) === month)), [yearList, month])

  const stats = useMemo(() => {
    const mine = list.filter(isApproved)
    return { approved: mine.length, hours: mine.reduce((s, l) => s + hours(l.duration), 0), total: list.length }
  }, [list])

  const yearTotal = useMemo(() => {
    let count = 0
    let hrs = 0
    for (const v of perMonth.values()) {
      count += v.count
      hrs += v.hours
    }
    return { count, hours: hrs }
  }, [perMonth])

  const scope = month === 0 ? `năm ${year}` : `tháng ${month}/${year}`
  const loading = usable && leaves.isPending

  // Khi xem cả năm, nhóm theo tháng (mới nhất trên cùng) để không bị gộp thành một danh sách dài.
  const groups = useMemo(() => {
    const m = new Map<number, typeof list>()
    for (const l of list) {
      const k = monthOf(l.start)
      m.set(k, [...(m.get(k) ?? []), l])
    }
    return [...m.entries()].sort((a, b) => b[0] - a[0])
  }, [list])

  return (
    <div className="space-y-4">
      <PageHeader description="Đơn nghỉ của bạn, lấy trực tiếp từ HRM. Đơn đã duyệt được dùng để không tính đi muộn trên biểu đồ.">
        <Button variant="outline" size="sm" disabled={!usable || leaves.isFetching} onClick={() => void leaves.refetch()}>
          <RefreshCw className={cn(leaves.isFetching && 'animate-spin')} /> Cập nhật từ HRM
        </Button>
      </PageHeader>

      <div className="space-y-3 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Năm trước" onClick={() => setYearNum(yearNum - 1)}>
            <ChevronLeft />
          </Button>
          <span className="min-w-16 text-center font-semibold tabular-nums">{year}</span>
          <Button variant="outline" size="icon" aria-label="Năm sau" disabled={yearNum >= thisYear + 1} onClick={() => setYearNum(yearNum + 1)}>
            <ChevronRight />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="ml-1"
            disabled={yearNum === thisYear && month === thisMonth}
            onClick={() => {
              setYearNum(thisYear)
              setMonth(thisMonth)
            }}
          >
            Tháng này
          </Button>
        </div>

        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-7 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-[repeat(13,minmax(0,1fr))] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Chọn tháng">
          <Button variant={month === 0 ? 'default' : 'outline'} size="sm" className="h-auto min-w-16 shrink-0 flex-col gap-0 py-1 sm:min-w-0" onClick={() => setMonth(0)}>
            <span>Cả năm</span>
            <span className="text-[11px] font-normal opacity-70">{yearTotal.count} đơn</span>
          </Button>
          {MONTHS.map((m) => {
            const v = perMonth.get(m)
            return (
              <Button
                key={m}
                variant={month === m ? 'default' : 'outline'}
                size="sm"
                className="h-auto min-w-16 shrink-0 flex-col gap-0 py-1 sm:min-w-0"
                onClick={() => setMonth(m)}
              >
                <span>T{m}</span>
                <span className="text-[11px] font-normal opacity-70">{v ? `${v.hours}h` : '-'}</span>
              </Button>
            )
          })}
        </div>
      </div>

      {!usable && (
        <Alert>
          <TriangleAlert />
          <AlertDescription>Cần cookie HRM còn hiệu lực để lấy đơn nghỉ và ngày lễ.</AlertDescription>
        </Alert>
      )}
      {usable && leaves.error && (
        <Alert variant="destructive">
          <AlertDescription>Không lấy được đơn nghỉ: {leaves.error.message}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Card size="sm">
          <CardHeader>
            <CardDescription>Đơn đã duyệt, {scope}</CardDescription>
            <div className="text-3xl leading-tight font-semibold tabular-nums">{loading ? <Skeleton className="my-1 h-8 w-16" /> : stats.approved}</div>
          </CardHeader>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardDescription>Giờ nghỉ đã duyệt, {scope}</CardDescription>
            <div className="text-3xl leading-tight font-semibold tabular-nums">{loading ? <Skeleton className="my-1 h-8 w-16" /> : stats.hours}</div>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Đơn nghỉ phép</CardTitle>
          <CardDescription>
            {scope.charAt(0).toUpperCase() + scope.slice(1)}, {stats.total} đơn, mới nhất ở trên.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-32" />
          ) : mobile ? (
            <div className="space-y-4">
              {list.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Không có đơn nghỉ nào trong {scope}.</p>}
              {groups.map(([m, items]) => (
                <section key={m} className="space-y-2">
                  {month === 0 && (
                    <h3 className="text-sm font-medium">
                      Tháng {m}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {perMonth.get(m)?.count ?? 0} đơn đã duyệt, {perMonth.get(m)?.hours ?? 0}h
                      </span>
                    </h3>
                  )}
                  {items.map((l) => (
                    <LeaveCard key={l.start + l.created_at} l={l} />
                  ))}
                </section>
              ))}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ngày</TableHead>
                  <TableHead>Giờ</TableHead>
                  <TableHead>Loại</TableHead>
                  <TableHead>Lý do</TableHead>
                  <TableHead>Người duyệt</TableHead>
                  <TableHead className="text-right">Trạng thái</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      Không có đơn nghỉ nào trong {scope}.
                    </TableCell>
                  </TableRow>
                )}
                {groups.map(([m, items]) => (
                  <Fragment key={m}>
                    {month === 0 && (
                      <TableRow className="bg-muted/50 hover:bg-muted/50">
                        <TableCell colSpan={6} className="font-medium">
                          Tháng {m}
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            {perMonth.get(m)?.count ?? 0} đơn đã duyệt, {perMonth.get(m)?.hours ?? 0}h
                          </span>
                        </TableCell>
                      </TableRow>
                    )}
                    {items.map((l) => (
                      <TableRow key={l.start + l.created_at}>
                        <TableCell className="font-medium whitespace-nowrap">
                          {fmtDay(l.start.slice(0, 10))}
                          {l.end.slice(0, 10) !== l.start.slice(0, 10) && <> - {fmtDay(l.end.slice(0, 10))}</>}
                        </TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums">
                          {l.start.slice(11, 16)}-{l.end.slice(11, 16)} <span className="text-muted-foreground">({l.duration})</span>
                        </TableCell>
                        <TableCell className="whitespace-normal">{l.type}</TableCell>
                        <TableCell className="whitespace-normal break-words">{l.reason || '-'}</TableCell>
                        <TableCell className="whitespace-normal text-muted-foreground" title={l.approver}>
                          {approverName(l.approver)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant={statusVariant(l.status)}>{l.status || '-'}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
