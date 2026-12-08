'use client'

import { createContext, useContext } from 'react'
import type { Action, Snapshot } from '@/lib/types'

export interface AppState {
  snap: Snapshot | null
  loaded: boolean
  /** Giờ máy chủ trừ giờ trình duyệt (mili giây). */
  skew: number
  /** Đồng hồ trình duyệt, cập nhật mỗi giây. */
  tick: number
  /** tick + skew: giờ máy chủ hiện tại. */
  now: number
  /** Tuổi của snapshot (giây), Infinity khi chưa có. */
  age: number
  netError: string
  /** Thông báo lỗi của lệnh gần nhất (rỗng khi lệnh đang chạy hoặc đã thành công). */
  lastError: string
  /** Tên lệnh đang chạy, null khi rảnh. */
  busy: Action | null
  /** Gửi lệnh, chờ kết quả. Trả về true khi agent báo thành công. */
  run: (action: Action, payload?: unknown) => Promise<boolean>
  /** Hỏi lại trạng thái ngay (không qua hrmgo). */
  refresh: () => Promise<void>
  logout: () => Promise<void>
}

export const AppContext = createContext<AppState | null>(null)

export function useApp(): AppState {
  const v = useContext(AppContext)
  if (!v) throw new Error('useApp phải nằm trong AppShell')
  return v
}
