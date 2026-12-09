'use client'

import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { Info, LogOut, Monitor, Moon, Palette, ShieldCheck, Sun, Wifi } from 'lucide-react'
import { useApp } from '@/components/app-context'
import { delay, ENTER, Page, statusText, StatusPill } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { fmtAgo, fmtDateTime, freshness } from '@/lib/format'
import { cn } from '@/lib/utils'

const SESSION_LABEL = { alive: 'Còn sống', expired: 'Hết hạn', none: 'Chưa có cookie' } as const

const THEMES = [
  { value: 'system', label: 'Hệ thống', icon: Monitor },
  { value: 'light', label: 'Sáng', icon: Sun },
  { value: 'dark', label: 'Tối', icon: Moon },
] as const

function ThemeCard() {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  // Chỉ đọc theme sau khi mount để HTML phía máy chủ và client khớp nhau (tránh lỗi hydration).
  useEffect(() => setMounted(true), [])

  return (
    <Card className={ENTER} style={delay(3)}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Palette className="size-4" />
          Giao diện
        </CardTitle>
        <CardDescription>Chọn chế độ sáng, tối hoặc theo hệ thống.</CardDescription>
      </CardHeader>
      <CardContent>
        {mounted ? (
          <Tabs value={theme ?? 'system'} onValueChange={(v) => setTheme(String(v))}>
            <TabsList className="grid h-11! w-full grid-cols-3" aria-label="Chế độ giao diện">
              {THEMES.map((t) => (
                <TabsTrigger key={t.value} value={t.value} className="h-full">
                  <t.icon />
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        ) : (
          <Skeleton className="h-11 w-full" />
        )}
      </CardContent>
    </Card>
  )
}

export function AccountView() {
  const { snap, age, now, logout } = useApp()
  const fresh = snap ? freshness(age) : 'offline'
  const alive = snap?.session.state === 'alive'

  return (
    <Page title={snap?.name || 'Tài khoản'}>
      <Card className={ENTER} style={delay(1)}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4" />
            Session HRM
          </CardTitle>
          {snap && (
            <CardAction>
              <Badge
                variant={alive ? 'secondary' : 'destructive'}
                className={cn(alive && 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400')}
              >
                {SESSION_LABEL[snap.session.state]}
              </Badge>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="grid gap-1 text-xs text-muted-foreground">
          {!snap && <p>Chưa có dữ liệu từ máy.</p>}
          {snap?.session.lastOk && <p>Ping OK gần nhất {fmtAgo((now - Date.parse(snap.session.lastOk)) / 1000)}</p>}
          {snap?.session.lastError && <p>Lỗi gần nhất: {snap.session.lastError}</p>}
          {snap && !snap.session.lastOk && !snap.session.lastError && <p>Chưa có thông tin ping.</p>}
        </CardContent>
      </Card>

      <Card className={ENTER} style={delay(2)}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wifi className="size-4" />
            Kết nối máy hrmgo
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-1">
          <StatusPill fresh={fresh} text={statusText(!!snap, fresh, age)} />
          {snap && <p className="text-xs text-muted-foreground">Dữ liệu cập nhật lúc {fmtDateTime(snap.at)}</p>}
        </CardContent>
      </Card>

      <ThemeCard />

      <Button variant="outline" className={cn('h-11 text-destructive hover:text-destructive', ENTER)} style={delay(4)} onClick={() => void logout()}>
        <LogOut />
        Đăng xuất
      </Button>

      <p className="flex gap-2 px-1 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        <span>HRM từ xa. Lệnh đi qua máy chạy hrmgo nên có thể trễ tới 20 giây. Đăng nhập tự gia hạn mỗi khi bạn mở trang. Bỏ không mở quá 30 ngày thì trang hỏi mật khẩu hrmgo, quá 60 ngày thì gửi /login cho bot Telegram.</span>
      </p>
    </Page>
  )
}
