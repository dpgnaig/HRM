'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CalendarClock, CalendarDays, CircleUser, House, Timer, type LucideIcon } from 'lucide-react'
import { NAV_H } from '@/components/common'
import { cn } from '@/lib/utils'

export const TABS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/', label: 'Hôm nay', icon: House },
  { href: '/month', label: 'Tháng', icon: CalendarDays },
  { href: '/logtime', label: 'Log time', icon: Timer },
  { href: '/schedule', label: 'Lịch hẹn', icon: CalendarClock },
  { href: '/account', label: 'Tài khoản', icon: CircleUser },
]

export function tabIndex(pathname: string): number {
  return TABS.findIndex((t) => (t.href === '/' ? pathname === '/' : pathname === t.href || pathname.startsWith(t.href + '/')))
}

export function BottomNav() {
  const pathname = usePathname()
  const active = tabIndex(pathname)
  return (
    <nav
      aria-label="Điều hướng chính"
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/80"
    >
      <div className="relative mx-auto grid max-w-xl grid-cols-5" style={{ height: NAV_H }}>
        {active >= 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 h-full w-1/5 transition-transform duration-300 ease-out motion-reduce:transition-none"
            style={{ transform: `translateX(${active * 100}%)` }}
          >
            <span className="mx-auto block h-1 w-10 rounded-b-full bg-primary" />
          </span>
        )}
        {TABS.map((t, i) => {
          const on = i === active
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={on ? 'page' : undefined}
              className={cn(
                'flex min-h-11 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-medium outline-none transition-colors focus-visible:bg-accent focus-visible:text-accent-foreground motion-reduce:transition-none',
                on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <t.icon className={cn('size-5 transition-transform duration-300 motion-reduce:transition-none', on && 'scale-110')} />
              {t.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
