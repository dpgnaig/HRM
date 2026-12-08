import { useMemo, useState } from 'react'
import { CalendarCheck, ChevronLeft, ChevronRight, PartyPopper, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { YearCalendar } from '@/components/holidays/YearCalendar'
import { categoryStyle } from '@/components/holidays/style'
import { PageHeader } from '@/components/PageHeader'
import { useAppState } from '@/hooks/useAppState'
import { useHolidays } from '@/hooks/useLeaveData'
import { fmtDay, ymd } from '@/lib/format'
import { daysUntil, groupHolidays, nextHoliday, yearStats, type HolidayBlock, type Upcoming } from '@/lib/holidays'
import { cn } from '@/lib/utils'

/** "T2 16/02/2026 - T6 20/02/2026", hoặc một ngày nếu đợt nghỉ chỉ có một ngày. */
function range(b: HolidayBlock): string {
  return b.start === b.end ? fmtDay(b.start) : `${fmtDay(b.start)} - ${fmtDay(b.end)}`
}

function Countdown({ up }: { up: Upcoming }) {
  const big = up.ongoing ? up.remaining : up.until
  const text = up.ongoing ? 'ngày nghỉ còn lại' : up.until === 1 ? 'ngày nữa (ngày mai)' : 'ngày nữa'
  return (
    <div className="shrink-0 text-center sm:text-right">
      {up.ongoing && up.until === 0 && up.remaining === up.block.days ? (
        <div className="text-4xl font-bold tracking-tight">Hôm nay</div>
      ) : (
        <div className="text-6xl leading-none font-bold tracking-tight tabular-nums">{big}</div>
      )}
      <div className="mt-1 text-sm text-muted-foreground">{up.ongoing && up.until === 0 && up.remaining === up.block.days ? 'bắt đầu kỳ nghỉ' : text}</div>
    </div>
  )
}

/** Thẻ nổi bật: đợt nghỉ gần nhất kèm đếm ngược, và các đợt kế tiếp. */
function NextHolidayCard({ up, following, today }: { up: Upcoming; following: HolidayBlock[]; today: string }) {
  const st = categoryStyle[up.block.category]
  return (
    <Card className={cn('overflow-hidden bg-gradient-to-br', st.hero)}>
      <CardContent className="space-y-5 py-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <span className={cn('grid size-14 shrink-0 place-items-center rounded-2xl shadow-sm', st.cell)}>
              <PartyPopper className="size-7" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <Sparkles className="size-3.5" /> {up.ongoing ? 'Đang diễn ra' : 'Ngày nghỉ sắp tới'}
              </div>
              <div className="mt-1 text-3xl font-semibold tracking-tight">{up.block.vi}</div>
              {up.block.vi !== up.block.title && <div className="text-sm text-muted-foreground">{up.block.title}</div>}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{range(up.block)}</span>
                <Badge variant="secondary">{up.block.days} ngày</Badge>
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', st.soft)}>{st.label}</span>
              </div>
            </div>
          </div>
          <Countdown up={up} />
        </div>

        {following.length > 0 && (
          <div className="border-t pt-4">
            <div className="mb-2 text-xs font-medium text-muted-foreground">Tiếp theo</div>
            <div className="flex flex-wrap gap-2">
              {following.map((b) => (
                <span key={b.start} className="flex items-center gap-2 rounded-full border bg-background/70 px-3 py-1.5 text-sm">
                  <span className={cn('size-2 rounded-full', categoryStyle[b.category].dot)} />
                  <span className="font-medium">{b.vi}</span>
                  <span className="text-muted-foreground">
                    {fmtDay(b.start)} · {b.days} ngày · sau {daysUntil(b.start, today)} ngày
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function AllDone({ year }: { year: number }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 py-6">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-muted text-muted-foreground">
          <CalendarCheck className="size-7" />
        </span>
        <div>
          <div className="text-lg font-semibold">Đã hết ngày nghỉ lễ của năm {year}</div>
          <p className="text-sm text-muted-foreground">HRM chưa công bố ngày nghỉ lễ nào sau hôm nay. Khi có, trang này sẽ hiện ở đây.</p>
        </div>
      </CardContent>
    </Card>
  )
}

export default function Holidays() {
  const state = useAppState()
  const usable = state.has_cookie && state.session?.state !== 'expired'
  const [today] = useState(() => ymd(new Date()))
  const thisYear = Number(today.slice(0, 4))
  const [year, setYear] = useState(thisYear)
  // Lấy thêm cả năm sau để "sắp tới" vẫn có kết quả khi gần cuối năm.
  const q = useHolidays(usable, `${year}-01-01`, `${year + 1}-12-31`)

  const blocks = useMemo(() => groupHolidays(q.data?.holidays ?? []), [q.data])
  const yearBlocks = useMemo(() => blocks.filter((b) => b.start.startsWith(String(year))), [blocks, year])
  const up = year === thisYear ? nextHoliday(blocks, today) : null
  const following = up ? blocks.filter((b) => b.start > up.block.end).slice(0, 3) : []
  const stats = yearStats(blocks, year, today)
  const loading = usable && q.isPending
  const pct = stats.total > 0 ? Math.round((stats.passed / stats.total) * 100) : 0

  return (
    <div className="space-y-6">
      <PageHeader description="Bức tranh các ngày nghỉ lễ trong năm, lấy trực tiếp từ HRM. Những ngày này không bị tính là đi muộn.">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Năm trước" onClick={() => setYear(year - 1)}>
            <ChevronLeft />
          </Button>
          <span className="min-w-16 text-center font-semibold tabular-nums">{year}</span>
          <Button variant="outline" size="icon" aria-label="Năm sau" disabled={year >= thisYear + 1} onClick={() => setYear(year + 1)}>
            <ChevronRight />
          </Button>
          <Button variant="outline" size="sm" className="ml-1" disabled={year === thisYear} onClick={() => setYear(thisYear)}>
            Năm nay
          </Button>
        </div>
        <Button variant="outline" size="sm" disabled={!usable || q.isFetching} onClick={() => void q.refetch()}>
          <RefreshCw className={cn(q.isFetching && 'animate-spin')} /> Cập nhật từ HRM
        </Button>
      </PageHeader>

      {!usable && (
        <Alert>
          <TriangleAlert />
          <AlertDescription>Cần cookie HRM còn hiệu lực để lấy ngày nghỉ lễ.</AlertDescription>
        </Alert>
      )}
      {usable && q.error && (
        <Alert variant="destructive">
          <AlertDescription>Không lấy được ngày lễ: {q.error.message}</AlertDescription>
        </Alert>
      )}

      {/* Nổi bật: đợt nghỉ sắp tới */}
      {loading ? (
        <Skeleton className="h-44 rounded-xl" />
      ) : up ? (
        <NextHolidayCard up={up} following={following} today={today} />
      ) : year === thisYear && usable && !q.error ? (
        <AllDone year={year} />
      ) : null}

      {/* Số liệu trong năm */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card size="sm">
          <CardHeader>
            <CardDescription>Tổng ngày nghỉ lễ năm {year}</CardDescription>
            {loading ? <Skeleton className="my-1 h-8 w-16" /> : <div className="text-3xl leading-tight font-semibold tabular-nums">{stats.total}</div>}
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">{loading ? '' : `${yearBlocks.length} đợt, dài nhất ${stats.longest} ngày`}</CardContent>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardDescription>Đã qua</CardDescription>
            {loading ? <Skeleton className="my-1 h-8 w-16" /> : <div className="text-3xl leading-tight font-semibold tabular-nums">{stats.passed}</div>}
          </CardHeader>
          <CardContent>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
            </div>
          </CardContent>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardDescription>Còn lại</CardDescription>
            {loading ? <Skeleton className="my-1 h-8 w-16" /> : <div className="text-3xl leading-tight font-semibold tabular-nums">{stats.remaining}</div>}
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">{loading ? '' : `${pct}% đã nghỉ`}</CardContent>
        </Card>
      </div>

      {/* Cả năm trên một màn hình */}
      <section aria-label={`Lịch ngày lễ năm ${year}`} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Cả năm {year}</h2>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {(Object.keys(categoryStyle) as (keyof typeof categoryStyle)[]).map((k) => (
              <li key={k} className="flex items-center gap-1.5">
                <span className={cn('size-2.5 rounded-sm', categoryStyle[k].dot)} /> {categoryStyle[k].label}
              </li>
            ))}
            <li className="flex items-center gap-1.5">
              <span className="font-bold underline decoration-2 underline-offset-2">12</span> Hôm nay
            </li>
          </ul>
        </div>
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 12 }, (_, i) => (
              <Skeleton key={i} className="h-48 rounded-xl" />
            ))}
          </div>
        ) : (
          <YearCalendar year={year} blocks={yearBlocks} today={today} nextStart={up?.block.start} />
        )}
      </section>

      {/* Danh sách theo thời gian */}
      <Card>
        <CardHeader>
          <CardTitle>Các đợt nghỉ trong năm</CardTitle>
          <CardDescription>Đợt đã qua được làm mờ, đợt sắp tới được đánh dấu.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-40" />
          ) : yearBlocks.length === 0 ? (
            <p className="text-sm text-muted-foreground">HRM chưa có ngày nghỉ lễ nào cho năm {year}.</p>
          ) : (
            <ol className="divide-y">
              {yearBlocks.map((b) => {
                const past = b.end < today
                const isNext = up?.block.start === b.start
                const st = categoryStyle[b.category]
                const until = daysUntil(b.start, today)
                return (
                  <li
                    key={b.start}
                    className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 px-2 py-3 text-sm', past && 'opacity-50', isNext && 'rounded-lg bg-primary/5 ring-1 ring-primary/30')}
                  >
                    <span className={cn('h-8 w-1.5 shrink-0 rounded-full', st.dot)} />
                    <div className="min-w-0 flex-1 basis-56">
                      <div className="font-medium">{b.vi}</div>
                      <div className="text-xs text-muted-foreground">
                        {range(b)}
                        {b.vi !== b.title && ` · ${b.title}`}
                      </div>
                    </div>
                    <Badge variant="outline">{b.days} ngày</Badge>
                    <span className="w-28 text-right text-xs text-muted-foreground">
                      {isNext ? <Badge>{up?.ongoing ? 'Đang diễn ra' : 'Sắp tới'}</Badge> : past ? 'Đã qua' : `sau ${until} ngày`}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
