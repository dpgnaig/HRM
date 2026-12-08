import { useCallback, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/components/PageHeader'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SimpleSelect } from '@/components/SimpleSelect'
import { VirtualCardList } from '@/components/VirtualCardList'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { api, type EventRec } from '@/lib/api'
import { EVENT_KINDS, EVENT_LEVELS, kindLabel } from '@/lib/events'
import { fmtDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

const PAGE = 100

const levels = [{ value: 'all', label: 'Mọi mức' }, ...EVENT_LEVELS]
const kinds = [{ value: 'all', label: 'Mọi loại' }, ...EVENT_KINDS]


function LevelBadge({ level }: { level: EventRec['level'] }) {
  if (level === 'error') return <Badge variant="destructive">Lỗi</Badge>
  if (level === 'warn') return <Badge variant="outline" className="border-amber-500 text-amber-600">Cảnh báo</Badge>
  return <Badge variant="secondary">Thông tin</Badge>
}

/** Điện thoại: mỗi sự kiện một thẻ, giờ và mức ở trên, nội dung xuống dòng bên dưới. */
function EventCard({ e }: { e: EventRec }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <LevelBadge level={e.level} />
        <span className="font-medium text-foreground">{kindLabel(e.kind)}</span>
        <span className="ml-auto tabular-nums">{fmtDateTime(e.ts)}</span>
      </div>
      <p className="mt-2 text-sm break-words">{e.message}</p>
    </div>
  )
}

export default function Logs() {
  const mobile = useIsMobile()
  const [level, setLevel] = useState('all')
  const [kind, setKind] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const filter = {
    level: level === 'all' ? undefined : level,
    kind: kind === 'all' ? undefined : kind,
    from: from || undefined,
    to: to || undefined,
  }
  const q = useInfiniteQuery({
    queryKey: ['events', filter],
    queryFn: ({ pageParam }) => api.events({ ...filter, before: pageParam, limit: PAGE }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => (last.events.length === PAGE ? last.events[last.events.length - 1].id : undefined),
    refetchInterval: 15_000, // log mới tự hiện
  })
  const events = q.data?.pages.flatMap((p) => p.events) ?? []
  // Cuộn gần cuối danh sách thẻ thì tự tải trang tiếp theo.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q
  const onNearEnd = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  return (
    <div className="space-y-4">
      <PageHeader description="Sự kiện của hệ thống: ping, check-in/out, thay đổi cài đặt, đăng nhập." />
      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
        <div>
          <div className="mb-1 text-sm text-muted-foreground">Mức</div>
          <SimpleSelect value={level} onChange={setLevel} options={levels} className="w-full sm:w-36" />
        </div>
        <div>
          <div className="mb-1 text-sm text-muted-foreground">Loại</div>
          <SimpleSelect value={kind} onChange={setKind} options={kinds} className="w-full sm:w-44" />
        </div>
        <div>
          <div className="mb-1 text-sm text-muted-foreground">Từ ngày</div>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full sm:w-40" />
        </div>
        <div>
          <div className="mb-1 text-sm text-muted-foreground">Đến ngày</div>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-full sm:w-40" />
        </div>
        <Button variant="outline" className="col-span-2 sm:col-span-1" onClick={() => void q.refetch()} disabled={q.isFetching}>
          <RefreshCw className={cn(q.isFetching && 'animate-spin')} /> Làm mới
        </Button>
      </div>

      <Card>
        <CardContent className="pt-4">
          {q.isPending ? (
            <Skeleton className="h-48" />
          ) : q.error ? (
            <p className="text-sm text-destructive">{q.error.message}</p>
          ) : mobile ? (
            events.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Không có sự kiện nào.</p>
            ) : (
              <VirtualCardList
                items={events}
                getKey={(e) => e.id}
                estimateSize={88}
                render={(e) => <EventCard e={e} />}
                onNearEnd={onNearEnd}
              />
            )
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-44">Thời gian</TableHead>
                  <TableHead>Mức</TableHead>
                  <TableHead>Loại</TableHead>
                  <TableHead>Nội dung</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                      Không có sự kiện nào.
                    </TableCell>
                  </TableRow>
                )}
                {events.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{fmtDateTime(e.ts)}</TableCell>
                    <TableCell>
                      <LevelBadge level={e.level} />
                    </TableCell>
                    <TableCell>{kindLabel(e.kind)}</TableCell>
                    <TableCell className="whitespace-normal break-words">{e.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {q.hasNextPage && (
            <div className="mt-4 text-center">
              <Button variant="outline" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
                {q.isFetchingNextPage ? 'Đang tải…' : 'Tải thêm'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}