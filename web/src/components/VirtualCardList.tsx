import { useLayoutEffect, useRef, useState } from 'react'
import { useWindowVirtualizer } from '@tanstack/react-virtual'

/**
 * Danh sách thẻ dài, chỉ dựng các thẻ đang nằm trong màn hình. Trang cuộn theo cửa sổ (không có khung cuộn riêng),
 * chiều cao từng thẻ được đo thật nên thẻ có nội dung xuống dòng vẫn đúng.
 * onNearEnd được gọi khi người dùng cuộn gần cuối, dùng để tải thêm.
 */
export function VirtualCardList<T>({
  items,
  getKey,
  render,
  estimateSize = 96,
  gap = 8,
  onNearEnd,
}: {
  items: T[]
  getKey: (item: T) => string | number
  render: (item: T) => React.ReactNode
  estimateSize?: number
  gap?: number
  onNearEnd?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [margin, setMargin] = useState(0)

  // Vị trí của danh sách so với đầu trang, để cuộn cửa sổ ánh xạ đúng sang chỉ số thẻ.
  useLayoutEffect(() => {
    const update = () => {
      if (ref.current) setMargin(Math.round(ref.current.getBoundingClientRect().top + window.scrollY))
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [items.length])

  const v = useWindowVirtualizer({
    count: items.length,
    estimateSize: () => estimateSize + gap,
    overscan: 8,
    scrollMargin: margin,
    getItemKey: (i) => getKey(items[i]),
  })
  const virtual = v.getVirtualItems()

  const last = virtual[virtual.length - 1]
  const near = onNearEnd !== undefined && last !== undefined && last.index >= items.length - 5
  useLayoutEffect(() => {
    if (near) onNearEnd()
  }, [near, items.length, onNearEnd])

  return (
    <div ref={ref}>
      <div className="relative w-full" style={{ height: v.getTotalSize() }}>
        {virtual.map((row) => (
          <div
            key={row.key}
            data-index={row.index}
            ref={v.measureElement}
            className="absolute top-0 left-0 w-full"
            style={{ transform: `translateY(${row.start - v.options.scrollMargin}px)`, paddingBottom: gap }}
          >
            {render(items[row.index])}
          </div>
        ))}
      </div>
    </div>
  )
}
