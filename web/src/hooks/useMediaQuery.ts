import { useSyncExternalStore } from 'react'

/** Theo dõi một media query. Trả về true khi đang khớp, cập nhật khi xoay màn hình hoặc đổi cỡ cửa sổ. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** Màn hình điện thoại: dưới breakpoint sm của Tailwind (640px). Ở đây trang chuyển bảng thành thẻ. */
export function useIsMobile(): boolean {
  return useMediaQuery('(max-width: 639px)')
}
