import { useEffect, useRef } from 'react'
import { Clock, Database, KeyRound, ListChecks, Lock, Radio, Send, Timer, type LucideIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { CookieSettings } from '@/components/settings/CookieSettings'
import { DataSettings } from '@/components/settings/DataSettings'
import { IntervalSettings } from '@/components/settings/IntervalSettings'
import { PasswordSettings } from '@/components/settings/PasswordSettings'
import { RedmineSettings } from '@/components/settings/RedmineSettings'
import { RemoteSettings } from '@/components/settings/RemoteSettings'
import { TelegramSettings } from '@/components/settings/TelegramSettings'
import { WorkStartSettings } from '@/components/settings/WorkStartSettings'
import { APP_NAME } from '@/lib/app'
import type { SettingsTab } from '@/lib/settings-context'
import { cn } from '@/lib/utils'

const tabs: { id: SettingsTab; label: string; short: string; desc: string; icon: LucideIcon; body: React.ReactNode }[] = [
  { id: 'cookie', label: 'Cookie HRM', short: 'Cookie', desc: 'Đổi cookie khi session hết hạn mà ping không giữ được.', icon: KeyRound, body: <CookieSettings /> },
  { id: 'interval', label: 'Chu kỳ ping', short: 'Chu kỳ ping', desc: 'Khoảng thời gian giữa hai lần ping để giữ session HRM.', icon: Timer, body: <IntervalSettings /> },
  { id: 'workstart', label: 'Giờ vào làm', short: 'Giờ vào làm', desc: 'Mốc để đếm ngày đi muộn trên biểu đồ.', icon: Clock, body: <WorkStartSettings /> },
  { id: 'telegram', label: 'Bot Telegram', short: 'Telegram', desc: 'Ra lệnh và nhận thông báo qua Telegram.', icon: Send, body: <TelegramSettings /> },
  { id: 'redmine', label: 'Redmine', short: 'Redmine', desc: 'API key Redmine để xem task và log time.', icon: ListChecks, body: <RedmineSettings /> },
  { id: 'remote', label: 'Điều khiển từ xa', short: 'Từ xa', desc: 'Check-in/out và xem trạng thái từ trang web trên Vercel, đăng nhập qua Telegram.', icon: Radio, body: <RemoteSettings /> },
  { id: 'password', label: 'Mật khẩu', short: 'Mật khẩu', desc: 'Mật khẩu mở giao diện web.', icon: Lock, body: <PasswordSettings /> },
  { id: 'data', label: 'Dữ liệu', short: 'Dữ liệu', desc: 'Xoá logs, chấm công, cookie hoặc đặt lại toàn bộ.', icon: Database, body: <DataSettings /> },
]

/** Hộp thoại Cài đặt giữa màn hình. Máy tính: menu dọc bên trái, nội dung bên phải. Điện thoại: thanh tab ngang cuộn được phía trên nội dung. */
export function SettingsDialog({
  open,
  tab,
  onTab,
  onOpenChange,
}: {
  open: boolean
  tab: SettingsTab
  onTab: (t: SettingsTab) => void
  onOpenChange: (o: boolean) => void
}) {
  const current = tabs.find((t) => t.id === tab) ?? tabs[0]
  const activeRef = useRef<HTMLButtonElement>(null)

  // Đưa tab đang chọn vào vùng nhìn thấy của thanh cuộn ngang (không cuộn trang).
  useEffect(() => {
    if (open) activeRef.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [open, current.id])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-4xl">
        {/* min-w-0: phần tử con của DialogContent (grid) mặc định không co nhỏ hơn nội dung, làm thanh tab rộng hơn màn hình */}
        <div className="flex h-[min(86vh,700px)] w-full min-w-0 flex-col">
          <div className="shrink-0 px-5 pt-5 pr-14 pb-3 sm:border-b sm:px-6">
            <DialogTitle className="text-lg font-semibold">Cài đặt</DialogTitle>
            <DialogDescription>Quản lý {APP_NAME} của bạn</DialogDescription>
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col sm:flex-row">

          {/* Menu: điện thoại là thanh tab ngang, từ sm là cột dọc bên trái. */}

          <nav aria-label="Mục cài đặt" className="shrink-0 border-b sm:w-60 sm:overflow-y-auto sm:border-r sm:border-b-0 sm:bg-muted/30">
            <div className="flex gap-1 overflow-x-auto overscroll-x-contain px-4 pb-2 [scrollbar-width:thin] sm:flex-col sm:overflow-visible sm:p-3">
              {tabs.map(({ id, short, label, icon: Icon }) => {
                const active = id === current.id
                return (
                  <button
                    key={id}
                    ref={active ? activeRef : undefined}
                    type="button"
                    onClick={() => onTab(id)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap sm:w-full sm:gap-3 sm:py-2.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
                      active && 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground',
                      id === 'data' && !active && 'text-destructive hover:text-destructive',
                    )}
                  >
                    <Icon className="size-4" />
                    <span className="sm:hidden">{short}</span>
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                )
              })}
            </div>
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto bg-muted/20 px-5 py-5 sm:px-8 sm:py-6">
            <div className="mx-auto max-w-2xl space-y-4">
              <p className="text-sm text-muted-foreground">{current.desc}</p>
              {current.body}
            </div>
          </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}