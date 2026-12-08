import type { LucideIcon } from 'lucide-react'
import { fmtAgo, type Freshness } from '@/lib/format'
import { cn } from '@/lib/utils'

export const ENTER = 'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-500 motion-safe:fill-mode-backwards'
export const delay = (i: number) => ({ animationDelay: `${i * 70}ms` })

/** Chiều cao thanh điều hướng đáy (chưa tính vùng an toàn). */
export const NAV_H = '3.5rem'

export function statusText(has: boolean, fresh: Freshness, age: number): string {
  if (!has) return 'Chưa có dữ liệu từ máy'
  if (fresh === 'online') return `Máy trực tuyến · ${fmtAgo(age)}`
  if (fresh === 'waking') return `Đang chờ máy phản hồi · dữ liệu ${fmtAgo(age)}`
  return `Máy ngoại tuyến · dữ liệu ${fmtAgo(age)}`
}

export function StatusPill({ fresh, text }: { fresh: Freshness; text: string }) {
  const color = { online: 'bg-emerald-500', waking: 'bg-amber-500', offline: 'bg-destructive' }[fresh]
  return (
    <p className="mt-1 flex items-center gap-2 text-[0.8rem] text-muted-foreground">
      <span className="relative flex size-2 shrink-0">
        {fresh !== 'offline' && <span className={cn('absolute inline-flex size-full rounded-full opacity-60 motion-safe:animate-ping', color)} />}
        <span className={cn('relative inline-flex size-2 rounded-full', color)} />
      </span>
      <span className="truncate">{text}</span>
    </p>
  )
}

export function Stat({ icon: Icon, label, className, children }: { icon: LucideIcon; label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('grid content-start gap-1 rounded-xl bg-muted/60 p-3', className)}>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </span>
      {children}
    </div>
  )
}

export function StatValue({ children }: { children: React.ReactNode }) {
  return <strong className="text-2xl leading-tight font-semibold tabular-nums">{children}</strong>
}

/** Trang chủ đề: tiêu đề + nội dung, chừa chỗ cho thanh điều hướng đáy. */
export function Page({ title, extra, children, className }: { title: string; extra?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('grid gap-3.5', className)}>
      <header className={cn('flex min-h-11 items-center justify-between gap-3', ENTER)}>
        <h1 className="truncate text-xl font-semibold">{title}</h1>
        {extra}
      </header>
      {children}
    </div>
  )
}
