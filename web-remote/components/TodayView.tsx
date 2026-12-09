'use client'

import { useState } from 'react'
import { Info, LoaderCircle, LogIn, LogOut, RefreshCw, TriangleAlert } from 'lucide-react'
import { useApp } from '@/components/app-context'
import { delay, ENTER, NAV_H, Page, statusText, StatusPill } from '@/components/common'
import { MonthStats } from '@/components/today/MonthStats'
import { NextSchedule } from '@/components/today/NextSchedule'
import { SystemCard } from '@/components/today/SystemCard'
import { WeatherCard } from '@/components/today/WeatherCard'
import { WorkProgress } from '@/components/today/WorkProgress'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { isLateStatus, shownStatus } from '@/lib/attendance'
import { fmtLate, freshness } from '@/lib/format'
import { fmtDateHeading } from '@/lib/today'
import { cn } from '@/lib/utils'

type ConfirmAction = 'checkin' | 'checkout'
const ACTION_LABEL: Record<ConfirmAction, string> = { checkin: 'check-in', checkout: 'check-out' }

function TimeCell({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1.5 rounded-lg bg-muted/60 p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <strong className="text-2xl leading-tight font-semibold tabular-nums">{value || '--:--'}</strong>
      {children && <div className="flex flex-wrap gap-1">{children}</div>}
    </div>
  )
}

export function TodayView() {
  const { snap, now, age, busy, netError, run } = useApp()
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>('checkin')
  const [confirmOpen, setConfirmOpen] = useState(false)

  const fresh = snap ? freshness(age) : 'offline'
  const t = snap?.today
  const worked = t && t.checkIn ? t.workedSec + (t.checkOut ? 0 : Math.floor(age)) : 0
  const locked = busy !== null
  // Trạng thái HRM chỉ hiện khi có ý nghĩa; nhãn muộn đã thể hiện bằng badge riêng thì không lặp lại.
  const rawIn = shownStatus(t?.statusIn)
  const statusIn = rawIn && !(t?.late.known && t.checkIn && isLateStatus(rawIn)) ? rawIn : ''
  const statusOut = shownStatus(t?.statusOut)

  function ask(action: ConfirmAction) {
    setConfirmAction(action)
    setConfirmOpen(true)
  }

  return (
    <>
      <Page
        title={snap?.name || 'HRM từ xa'}
        className={cn(t && 'pb-24')}
        extra={
          <Button variant="outline" size="icon-lg" aria-label="Làm mới từ HRM" disabled={locked} onClick={() => void run('refresh')}>
            <RefreshCw className={cn(busy === 'refresh' && 'motion-safe:animate-spin')} />
          </Button>
        }
      >
        <StatusPill fresh={fresh} text={statusText(!!snap, fresh, age)} />

        {netError && (
          <Alert variant="destructive" className={ENTER}>
            <TriangleAlert />
            <AlertDescription>{netError}</AlertDescription>
          </Alert>
        )}
        {snap && !snap.ok && (
          <Alert variant="destructive" className={ENTER}>
            <TriangleAlert />
            <AlertDescription>{snap.error || 'Máy chạy hrmgo báo lỗi'}</AlertDescription>
          </Alert>
        )}

        {!snap && (
          <Alert className={ENTER} style={delay(1)}>
            <Info />
            <AlertDescription>
              Chưa nhận được dữ liệu. Kiểm tra hrmgo đang chạy và đã bật Cài đặt &gt; Điều khiển từ xa. Dữ liệu đầu tiên đến trong vòng 20 giây sau khi máy phát hiện bạn mở trang.
            </AlertDescription>
          </Alert>
        )}

        {t && (
          <Card className={ENTER} style={delay(1)}>
            <CardHeader>
              <CardTitle>Hôm nay</CardTitle>
              <CardDescription>{fmtDateHeading(now, t.date)}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <div className="grid grid-cols-2 gap-2.5">
                <TimeCell label="Vào" value={t.checkIn}>
                  {t.late.known && t.checkIn && (
                    <Badge
                      variant={t.late.late ? 'destructive' : 'outline'}
                      className={cn(!t.late.late && 'text-emerald-600 dark:text-emerald-400')}
                    >
                      {t.late.late ? `Muộn ${fmtLate(t.late.minutes)}` : 'Đúng giờ'}
                    </Badge>
                  )}
                  {statusIn && <Badge variant="outline">{statusIn}</Badge>}
                </TimeCell>
                <TimeCell label="Ra" value={t.checkOut}>
                  {t.checkIn && !t.checkOut && <Badge variant="secondary">Chưa check-out</Badge>}
                  {statusOut && <Badge variant="outline">{statusOut}</Badge>}
                </TimeCell>
              </div>
              {t.workStart && <p className="text-xs text-muted-foreground">Giờ vào làm {t.workStart}</p>}
              {t.note && <p className="text-sm text-muted-foreground">{t.note}</p>}
              {t.checkIn && <WorkProgress workedSec={worked} checkedOut={!!t.checkOut} nowMs={now} />}
            </CardContent>
          </Card>
        )}

        {snap && <WeatherCard className={ENTER} style={delay(2)} />}
        {snap?.system && <SystemCard info={snap.system} className={ENTER} style={delay(2)} />}
        {snap && <NextSchedule schedules={snap.schedules} history={snap.scheduleHistory} nowMs={now} className={ENTER} style={delay(3)} />}
        {snap && <MonthStats snap={snap} className={ENTER} style={delay(4)} />}
      </Page>

      {t && (
        <div className="fixed inset-x-0 z-20 border-t bg-background/90 backdrop-blur-md" style={{ bottom: `calc(${NAV_H} + env(safe-area-inset-bottom))` }}>
          <div className="mx-auto grid max-w-xl grid-cols-2 gap-2.5 px-3.5 py-3">
            <Button size="lg" className="h-11 text-base" disabled={locked || !snap?.ok || !t.canCheckIn} onClick={() => ask('checkin')}>
              {busy === 'checkin' ? <LoaderCircle className="motion-safe:animate-spin" /> : <LogIn />}
              {busy === 'checkin' ? 'Đang gọi…' : 'Check-in'}
            </Button>
            <Button size="lg" variant="destructive" className="h-11 text-base" disabled={locked || !snap?.ok || !t.canCheckOut} onClick={() => ask('checkout')}>
              {busy === 'checkout' ? <LoaderCircle className="motion-safe:animate-spin" /> : <LogOut />}
              {busy === 'checkout' ? 'Đang gọi…' : 'Check-out'}
            </Button>
          </div>
        </div>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận {ACTION_LABEL[confirmAction]}?</AlertDialogTitle>
            <AlertDialogDescription>Lệnh sẽ được gọi tới máy chạy hrmgo và thực hiện ngay bây giờ.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Huỷ</AlertDialogCancel>
            <AlertDialogAction className="h-10" variant={confirmAction === 'checkout' ? 'destructive' : 'default'} onClick={() => void run(confirmAction)}>
              {confirmAction === 'checkout' ? <LogOut /> : <LogIn />}
              {ACTION_LABEL[confirmAction]}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
