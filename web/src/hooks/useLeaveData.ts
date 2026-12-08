import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

/**
 * Đơn nghỉ phép trong khoảng [from, to] (yyyy-mm-dd), lấy từ HRM. Đổi khoảng ngày thì lấy lại.
 * Chỉ gọi khi có session; lỗi (ví dụ HRM đổi giao diện) không chặn trang, khi đó logic đi muộn
 * quay về chỉ dùng chấm công.
 */
export function useLeaves(enabled: boolean, from: string, to: string) {
  return useQuery({ queryKey: ['leaves', from, to], queryFn: () => api.leaves(from, to), enabled, staleTime: 5 * 60_000, retry: false })
}

/** Ngày nghỉ lễ trong khoảng [from, to] (yyyy-mm-dd), lấy từ HRM. */
export function useHolidays(enabled: boolean, from: string, to: string) {
  return useQuery({ queryKey: ['holidays', from, to], queryFn: () => api.holidays(from, to), enabled, staleTime: 60 * 60_000, retry: false })
}

/** Cả đơn nghỉ và ngày lễ cùng một khoảng, dùng để xác định ngày đi muộn. */
export function useLeaveData(enabled: boolean, from: string, to: string) {
  return { leaves: useLeaves(enabled, from, to), holidays: useHolidays(enabled, from, to) }
}
