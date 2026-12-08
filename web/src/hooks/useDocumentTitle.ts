import { useEffect } from 'react'
import { APP_NAME } from '@/lib/app'

/** Đặt tiêu đề tab trình duyệt dạng "Tên trang · Tên ứng dụng". */
export function useDocumentTitle(page: string) {
  useEffect(() => {
    document.title = page ? `${page} · ${APP_NAME}` : APP_NAME
  }, [page])
}
