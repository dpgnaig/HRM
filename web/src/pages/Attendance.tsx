import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/components/PageHeader'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ScrollRow } from '@/components/ScrollRow'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { api, type AttendanceRow } from '@/lib/api'
import { currentMonth, emptyTime, fmtDateTime, fmtDay, isWeekend, monthRange } from '@/lib/format'
import { cn } from '@/lib/utils'

function Stat({ label, value, warn, loading }: { label: string; value: number; warn?: boolean; loading?: boolean }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-sm font-normal text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent className={cn('text-2xl font-semibold', !loading && warn && value > 0 && 'text-destructive')}>{loading ? <Skeleton className="my-1 h-7 w-16" /> : value}</CardContent>
    </Card>
  )
}

/** Điện thoại: mỗi ngày một thẻ thay cho dòng bảng. Tối đa 31 thẻ nên không cần ảo hoá. */
function AttendanceCards({ rows }: { rows: AttendanceRow[] }) {
  if (rows.length === 0) return <p className="py-8 text-center text-sm text-muted-foreground">Không có dữ liệu trong tháng này.</p>
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const noIn = emptyTime(r.in)
        const noOut = emptyTime(r.out)
        const missing = !noIn && noOut
        return (
          <li key={r.day} className={cn('rounded-lg border p-3', isWeekend(r.day) && 'bg-muted/40')}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{fmtDay(r.day)}</span>
              {r.leave && r.leave !== '-' && <Badge variant="secondary">Nghỉ {r.leave}</Badge>}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-xs text-muted-foreground">Giờ vào</div>
                <div className="font-medium tabular-nums">{noIn ? '-' : r.in}</div>
                {r.status_in && <div className="text-xs break-words text-muted-foreground">{r.status_in}</div>}
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  Giờ ra {missing && <Badge variant="destructive">Thiếu</Badge>}
                </div>
                <div className="font-medium tabular-nums">{noOut ? '-' : r.out}</div>
                {r.status_out && <div className="text-xs break-words text-muted-foreground">{r.status_out}</div>}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export default function Attendance() {
  const mobile = useIsMobile()
  const [month, setMonth] = useState(currentMonth())
  const [from, to] = monthRange(month)

  const q = useQuery({
    queryKey: ['attendance', from, to],
    queryFn: () => api.attendance(from, to),
    staleTime: 60_000,
  })

  const rows = q.data?.rows
  const stats = useMemo(() => {
    const r = rows ?? []
    const noIn = r.filter((x) => emptyTime(x.in) && !isWeekend(x.day)).length
    const noOut = r.filter((x) => !emptyTime(x.in) && emptyTime(x.out)).length
    return { days: r.length, noIn, noOut }
  }, [rows])

  return (
    <div className="space-y-4">
      <PageHeader description="Giờ vào/ra từng ngày. Dữ liệu lấy trực tiếp từ HRM, hiện bản đã lưu khi session hết hạn." />
      <ScrollRow>
        <div>
          <div className="mb-1 text-sm text-muted-foreground">Tháng</div>
          <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" />
        </div>
        <Button variant="outline" onClick={() => void q.refetch()} disabled={q.isFetching}>
          <RefreshCw className={cn(q.isFetching && 'animate-spin')} /> Cập nhật từ HRM
        </Button>
      </ScrollRow>

      {q.data?.warning && (
        <Alert>
          <TriangleAlert />
          <AlertDescription>{q.data.warning}</AlertDescription>
        </Alert>
      )}
      {q.error && (
        <Alert variant="destructive">
          <AlertDescription>{q.error.message}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Số ngày có dữ liệu" value={stats.days} loading={q.isPending} />
        <Stat label="Ngày thiếu giờ vào" value={stats.noIn} warn loading={q.isPending} />
        <Stat label="Ngày thiếu giờ ra" value={stats.noOut} warn loading={q.isPending} />
      </div>

      <Card>
        <CardContent className="pt-4">
          {q.isPending ? (
            <Skeleton className="h-48" />
          ) : mobile ? (
            <AttendanceCards rows={rows ?? []} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ngày</TableHead>
                  <TableHead>Giờ vào</TableHead>
                  <TableHead>Trạng thái vào</TableHead>
                  <TableHead>Giờ ra</TableHead>
                  <TableHead>Trạng thái ra</TableHead>
                  <TableHead>Nghỉ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(rows ?? []).length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      Không có dữ liệu trong tháng này.
                    </TableCell>
                  </TableRow>
                )}
                {(rows ?? []).map((r) => {
                  const missing = !emptyTime(r.in) && emptyTime(r.out)
                  return (
                    <TableRow key={r.day} className={cn(isWeekend(r.day) && 'bg-muted/40')}>
                      <TableCell className="font-medium">{fmtDay(r.day)}</TableCell>
                      <TableCell>{emptyTime(r.in) ? '-' : r.in}</TableCell>
                      <TableCell className="whitespace-normal break-words">{r.status_in || '-'}</TableCell>
                      <TableCell>
                        {emptyTime(r.out) ? '-' : r.out}{' '}
                        {missing && <Badge variant="destructive">Thiếu</Badge>}
                      </TableCell>
                      <TableCell className="whitespace-normal break-words">{r.status_out || '-'}</TableCell>
                      <TableCell className="whitespace-normal break-words">{r.leave || '-'}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
          {rows && rows.length > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              Dữ liệu lấy lúc {fmtDateTime(rows[0].fetched_at)}
              {q.data?.stale ? ' (bản đã lưu, không phải trực tiếp từ HRM)' : ''}.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}