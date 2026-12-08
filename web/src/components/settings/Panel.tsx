import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Khối nội dung dùng chung trong các tab Cài đặt: tiêu đề nhỏ, mô tả, rồi phần thân. */
export function Panel({
  title,
  desc,
  step,
  tone = 'default',
  className,
  children,
}: {
  title?: ReactNode
  desc?: ReactNode
  step?: number
  tone?: 'default' | 'danger'
  className?: string
  children?: ReactNode
}) {
  return (
    <section
      className={cn(
        'space-y-4 rounded-xl border bg-card p-4 sm:p-5',
        tone === 'danger' && 'border-destructive/30 bg-destructive/5',
        className,
      )}
    >
      {(title || desc) && (
        <header className="flex items-start gap-3">
          {step !== undefined && (
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
              {step}
            </span>
          )}
          <div className="min-w-0 space-y-1">
            {title && <h3 className={cn('text-sm leading-6 font-semibold', tone === 'danger' && 'text-destructive')}>{title}</h3>}
            {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
          </div>
        </header>
      )}
      {children}
    </section>
  )
}

/** Hàng nút hành động, căn phải trên màn hình rộng. */
export function Actions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center justify-end gap-2', className)}>{children}</div>
}
