// Định dạng dữ liệu khớp internal/remote/snapshot.go (SchemaVersion = 1).

export const SCHEMA_VERSION = 1

export const ACTIONS = ['checkin', 'checkout', 'refresh', 'schedule.save', 'schedule.delete'] as const
export type Action = (typeof ACTIONS)[number]

export interface Late {
  known: boolean
  late: boolean
  minutes: number
  excused: boolean
}

export interface Today {
  date: string
  checkIn: string
  checkOut: string
  canCheckIn: boolean
  canCheckOut: boolean
  workStart: string
  late: Late
  workedSec: number
  note?: string
  statusIn?: string
  statusOut?: string
}

export interface SessionInfo {
  state: 'alive' | 'expired' | 'none'
  since?: string
  lastOk?: string
  expiredAt?: string
  lastError?: string
  interval?: string
}

export interface Row {
  date: string
  in: string
  out: string
  statusIn?: string
  statusOut?: string
  leave?: string
}

/** Lịch tự động check-in/out do hrmgo chạy. days: 1 = thứ Hai ... 7 = Chủ nhật. */
export type ScheduleAction = 'checkin' | 'checkout'

export interface Schedule {
  id: string
  action: ScheduleAction
  time: string // HH:MM
  days: number[]
  jitter: number // phút lệch ngẫu nhiên tối đa, 0 đến 30
  enabled: boolean
  lastRun?: string // YYYY-MM-DD
  nextRun?: string // ISO, rỗng khi tắt
}

/** Nội dung gửi kèm lệnh schedule.save. Không có id nghĩa là tạo mới. */
export interface ScheduleInput {
  id?: string
  action: ScheduleAction
  time: string
  days: number[]
  jitter: number
  enabled: boolean
}

export interface ScheduleLog {
  at: string
  level: 'info' | 'warn' | 'error'
  message: string
}

/** Đơn nghỉ phép. Chỉ đơn có status Approved mới làm đổi mốc đi muộn. Không gửi lý do và người duyệt. */
export interface LeaveRec {
  start: string // YYYY-MM-DD HH:MM[:SS]
  end: string
  type: string
  duration: string
  status: string
}

export interface HolidayRec {
  date: string // YYYY-MM-DD
  title: string
}

/** Thời tiết do /api/weather trả về (Vercel gọi Open-Meteo, không qua hrmgo). */
export interface WeatherHour {
  time: string // giờ địa phương của nơi đó, dạng YYYY-MM-DDTHH:MM
  temp: number
  rain: number // xác suất mưa, %
  code: number // mã thời tiết WMO
}

export interface Weather {
  place: string
  /** query: toạ độ do trình duyệt gửi; ip: ước lượng theo IP (Vercel); env: biến WEATHER_LAT/LON; default: Hà Nội. */
  source: 'query' | 'ip' | 'env' | 'default'
  temp: number
  feelsLike: number
  humidity: number
  windKmh: number
  code: number
  tempMax: number
  tempMin: number
  rainChance: number
  hours: WeatherHour[] // các giờ kế tiếp, tối đa 8
  updatedAt: string // ISO
}

export interface Snapshot {
  v: number
  at: string
  ok: boolean
  error?: string
  name?: string
  today?: Today
  session: SessionInfo
  /**
   * leaves và holidays phủ từ 31 ngày trước rom đến 	o (đơn nghỉ bắt đầu tháng trước vẫn có thể kéo sang tháng này).
   * Vắng mặt nghĩa là hrmgo bản cũ hoặc không hỏi được HRM: khi đó chỉ dùng row.leave như trước.
   */
  month: { from: string; to: string; rows: Row[]; leaves?: LeaveRec[]; holidays?: HolidayRec[] }
  /** Có từ hrmgo bản có lịch; bản cũ không gửi. */
  schedules?: Schedule[]
  scheduleHistory?: ScheduleLog[]
}

/** Lệnh nằm trong hàng đợi, agent (hrmgo) lấy ra thực hiện. `at` là Unix mili giây. */
export interface Command {
  id: string
  action: Action
  at: number
  payload?: ScheduleInput | { id: string }
}

/** Kết quả lệnh: pending khi agent chưa xử lý. */
export interface CommandResult {
  state: 'pending' | 'ok' | 'error'
  message: string
  at: number
}

export interface StateResponse {
  snapshot: Snapshot | null
  now: number
}
