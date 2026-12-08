import { Skeleton } from '@/components/ui/skeleton'

export function PageSkeleton() {
  return (
    <div className="grid gap-3.5" aria-busy="true" aria-label="Đang tải">
      <Skeleton className="h-14 w-2/3" />
      <Skeleton className="h-64" />
      <Skeleton className="h-24" />
      <Skeleton className="h-48" />
    </div>
  )
}
