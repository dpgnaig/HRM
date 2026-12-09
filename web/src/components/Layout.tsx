import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { CalendarClock, CalendarDays, CalendarHeart, ClipboardList, Clock, LayoutDashboard, Menu, PanelLeftClose, PanelLeftOpen, Palmtree, ScrollText, Settings, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SessionBanner } from '@/components/SessionBanner'
import { Heartbeat } from '@/components/Heartbeat'
import { SystemMonitor } from '@/components/SystemMonitor'
import { SettingsDialog } from '@/components/SettingsDialog'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { APP_NAME, APP_TAGLINE } from '@/lib/app'
import { SettingsContext, type SettingsTab } from '@/lib/settings-context'
import type { AppState } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
  /** Tiêu đề ở header cố định, mặc định là label. */
  title?: string
}

const COLLAPSE_KEY = 'hrmgo.sidebar.collapsed'

const groups: { label: string; items: NavItem[] }[] = [
  {
    label: 'Chấm công HRM',
    items: [
      { to: '/', label: 'Tổng quan', icon: LayoutDashboard, end: true },
      { to: '/attendance', label: 'Chấm công', icon: CalendarDays },
      { to: '/leaves', label: 'Nghỉ phép', icon: Palmtree },
      { to: '/holidays', label: 'Ngày lễ', icon: CalendarHeart },
      { to: '/schedules', label: 'Lịch hẹn', icon: CalendarClock },
    ],
  },
  { label: 'Redmine', items: [{ to: '/logtime', label: 'Log time', title: 'Log time Redmine', icon: ClipboardList }] },
  { label: 'Hệ thống', items: [{ to: '/logs', label: 'Logs', icon: ScrollText }] },
]

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'HR'
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/** Nhóm và tiêu đề của trang đang mở, lấy từ cùng danh sách điều hướng ở thanh bên. */
function pageInfo(pathname: string): { group: string; title: string } {
  for (const g of groups) {
    const item = g.items.find((i) => i.to === pathname)
    if (item) return { group: g.label, title: item.title ?? item.label }
  }
  return { group: '', title: APP_NAME }
}

function UserChip({ state }: { state: AppState }) {
  if (!state.name) return null
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{initials(state.name)}</span>
      <div className="hidden min-w-0 text-sm leading-tight sm:block">
        <div className="truncate font-medium">{state.name}</div>
        <div className="truncate text-xs text-muted-foreground">{state.employee_code}</div>
      </div>
    </div>
  )
}

function Brand({ compact }: { compact?: boolean }) {
  return (
    <NavLink to="/" className="flex items-center gap-2.5 font-semibold" title={compact ? APP_NAME : undefined} aria-label={APP_NAME}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
        <Clock className="size-5" />
      </span>
      {!compact && (
        <span className="leading-tight">
          {APP_NAME}
          <span className="block text-[11px] font-normal text-muted-foreground">{APP_TAGLINE}</span>
        </span>
      )}
    </NavLink>
  )
}

/**
 * Nội dung thanh bên: logo, các nhóm điều hướng, rồi nút Cài đặt và nút thu gọn ở đáy.
 * collapsed chỉ hiện icon (tên mục nằm trong tooltip); onToggle có mặt thì hiện nút thu gọn/mở rộng.
 */
function SidebarBody({
  collapsed = false,
  onToggle,
  onNavigate,
  onSettings,
}: {
  collapsed?: boolean
  onToggle?: () => void
  onNavigate?: () => void
  onSettings: () => void
}) {
  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex h-16 shrink-0 items-center', collapsed ? 'justify-center' : 'px-4')}>
        <Brand compact={collapsed} />
      </div>

      <nav aria-label="Điều hướng chính" className={cn('min-h-0 flex-1 overflow-x-hidden overflow-y-auto py-2', collapsed ? 'space-y-2 px-3' : 'space-y-5 px-3')}>
        {groups.map((g, gi) => (
          <div key={g.label}>
            {collapsed ? (
              gi > 0 && <div className="mx-2 mb-2 border-t" />
            ) : (
              <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{g.label}</div>
            )}
            <div className="space-y-0.5">
              {g.items.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={onNavigate}
                  title={collapsed ? label : undefined}
                  aria-label={label}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center rounded-lg py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
                      collapsed ? 'justify-center px-0' : 'gap-3 px-3',
                      isActive && 'bg-primary/10 font-medium text-primary hover:bg-primary/10 hover:text-primary',
                    )
                  }
                >
                  <Icon className="size-4 shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className={cn('shrink-0 border-t p-3', collapsed ? 'flex flex-col items-center gap-2' : 'space-y-3')}>
        <Button
          variant="outline"
          size={collapsed ? 'icon' : 'default'}
          className={collapsed ? undefined : 'w-full justify-start'}
          title={collapsed ? 'Cài đặt' : undefined}
          aria-label="Cài đặt"
          onClick={onSettings}
        >
          <Settings /> {!collapsed && 'Cài đặt'}
        </Button>
        {onToggle && (
          <Button
            variant="ghost"
            size={collapsed ? 'icon' : 'default'}
            className={collapsed ? undefined : 'w-full justify-start text-muted-foreground'}
            title={collapsed ? 'Mở rộng thanh bên' : undefined}
            aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            aria-expanded={!collapsed}
            onClick={onToggle}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />} {!collapsed && 'Thu gọn'}
          </Button>
        )}
      </div>
    </div>
  )
}
/**
 * Khung trang: thanh điều hướng bên trái (cố định ở màn hình rộng, dạng ngăn kéo ở mobile), nội dung ở giữa, chân trang.
 * Cài đặt mở dạng hộp thoại.
 */
export function Layout({ state }: { state: AppState }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<SettingsTab>('cookie')
  const [drawer, setDrawer] = useState(false)
  // Thanh bên thu gọn (chỉ icon) ở màn hình rộng, nhớ lựa chọn trên trình duyệt.
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1')
  const { pathname } = useLocation()
  const { group, title } = pageInfo(pathname)
  useDocumentTitle(title)

  const toggleSidebar = () => {
    const next = !collapsed
    localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0')
    setCollapsed(next)
  }

  const openSettings = (t: SettingsTab = 'cookie') => {
    setTab(t)
    setDrawer(false)
    setOpen(true)
  }

  // Esc đóng ngăn kéo; khoá cuộn trang phía sau khi ngăn kéo mở.
  useEffect(() => {
    if (!drawer) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false)
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [drawer])

  return (
    <SettingsContext.Provider value={{ open: (t) => openSettings(t) }}>
      <div className="min-h-screen bg-gradient-to-b from-muted/60 via-background to-background">
        {/* Màn hình rộng: thanh bên cố định */}
        <aside
          className={cn(
            'fixed inset-y-0 left-0 z-40 hidden border-r bg-background transition-[width] duration-200 motion-reduce:transition-none lg:block',
            collapsed ? 'w-[4.5rem]' : 'w-64',
          )}
        >
          <SidebarBody collapsed={collapsed} onToggle={toggleSidebar} onSettings={() => openSettings()} />
        </aside>

        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button type="button" aria-label="Đóng menu" className="animated fadeIn faster absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} />
            <aside className="animated slideInLeft faster absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r bg-background shadow-xl" role="dialog" aria-modal="true" aria-label="Menu">
              <Button variant="ghost" size="icon" className="absolute top-3 right-3" aria-label="Đóng menu" onClick={() => setDrawer(false)}>
                <X />
              </Button>
              <SidebarBody onNavigate={() => setDrawer(false)} onSettings={() => openSettings()} />
            </aside>
          </div>
        )}

        <div className={cn('flex min-h-screen flex-col transition-[padding] duration-200 motion-reduce:transition-none', collapsed ? 'lg:pl-[4.5rem]' : 'lg:pl-64')}>
          {/* Header cố định: tiêu đề trang bên trái, thông tin người dùng bên phải. Mobile có thêm nút mở menu. */}
          <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70">
            <Button variant="outline" size="icon" className="lg:hidden" aria-label="Mở menu" aria-expanded={drawer} onClick={() => setDrawer(true)}>
              <Menu />
            </Button>
            <div className="min-w-0 flex-1 leading-tight">
              {group && <div className="truncate text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{group}</div>}
              <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
            </div>
            <SystemMonitor />
            <Heartbeat state={state} />
            <UserChip state={state} />
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">
            <SessionBanner state={state} />
            {/* Chuyển trang: mỗi route là một phần tử mới (key) nên hiệu ứng fadeIn của animate.css chạy lại khi đổi trang. */}
            <div key={pathname} className="animated fadeIn faster">
              <Outlet />
            </div>
          </main>

          <footer className="border-t bg-background/60">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-muted-foreground">
              <span>{APP_NAME} · giữ session HRM bằng ping định kỳ</span>
              <span>
                {state.session?.last_ok ? `Ping gần nhất: ${fmtDateTime(state.session.last_ok)}` : 'Chưa có ping nào'}
                {state.bot.running ? ' · Bot Telegram đang chạy' : ''}
              </span>
            </div>
          </footer>
        </div>

        <SettingsDialog open={open} tab={tab} onTab={setTab} onOpenChange={setOpen} />
      </div>
    </SettingsContext.Provider>
  )
}
