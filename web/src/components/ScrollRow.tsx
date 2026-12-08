import { cn } from '@/lib/utils'

/**
 * Hàng bộ lọc. Điện thoại: một hàng cuộn ngang, tràn sát mép màn hình, mỗi phần tử giữ nguyên bề rộng.
 * Từ sm trở lên: xuống dòng như bình thường.
 */
export function ScrollRow({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        '-mx-4 flex flex-nowrap items-end gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        'sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0',
        '[&>*]:shrink-0',
        className,
      )}
    >
      {children}
    </div>
  )
}
