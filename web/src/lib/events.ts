/**
 * Loại sự kiện do backend ghi vào nhật ký (cột kind của bảng events). Danh sách này phải khớp với mọi chỗ gọi
 * s.note(level, kind, ...) và AddEvent(...) trong internal/. Test TestEventKindsMatchWeb (internal/app) so sánh hai bên,
 * thêm loại mới ở Go mà quên ở đây thì test sẽ lỗi.
 */
export const EVENT_KINDS = [
  { value: 'check_in', label: 'Check-in' },
  { value: 'check_out', label: 'Check-out' },
  { value: 'cookie', label: 'Cookie' },
  { value: 'keepalive', label: 'Keep-alive' },
  { value: 'redmine', label: 'Redmine' },
  { value: 'settings', label: 'Cài đặt' },
  { value: 'login', label: 'Đăng nhập web' },
  { value: 'system', label: 'Hệ thống' },
]

/** Loại cũ không còn được ghi nữa nhưng có thể còn trong cơ sở dữ liệu. Chỉ dùng để hiển thị nhãn, không có trong bộ lọc. */
const LEGACY_KIND_LABELS: Record<string, string> = {
  register: 'Đăng ký',
  approve: 'Duyệt',
  reject: 'Từ chối/gỡ',
  unregister: 'Huỷ đăng ký',
}

const KIND_LABELS: Record<string, string> = {
  ...LEGACY_KIND_LABELS,
  ...Object.fromEntries(EVENT_KINDS.map((k) => [k.value, k.label])),
}

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}

export const EVENT_LEVELS = [
  { value: 'info', label: 'Thông tin' },
  { value: 'warn', label: 'Cảnh báo' },
  { value: 'error', label: 'Lỗi' },
]
