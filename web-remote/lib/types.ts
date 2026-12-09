// Định dạng dữ liệu khớp internal/remote/snapshot.go (SchemaVersion = 1).

export const SCHEMA_VERSION = 1

export const ACTIONS = ['checkin', 'checkout', 'refresh', 'schedule.save', 'schedule.delete', 'logtime', 'logtime.delete'] as const
export type Action = (typeof ACTIONS)[number]

/**
 * Lệnh gia hạn đăng nhập bằng mật khẩu hrmgo. Cố ý không nằm trong ACTIONS: chỉ /api/auth/renew được đưa lệnh này
 * vào hàng đợi, /api/command từ chối nó.
 */
export const RENEW_ACTION = 'auth.renew'

/** Mật khẩu đã niêm phong (lib/seal.ts): nonce 12 byte và bản mã kèm tag, đều base64url không đệm. */
export interface Sealed {
  n: string
  c: string
}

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

/** Pin của máy chạy hrmgo (không có với máy bàn). */
export interface Battery {
  percent: number
  charging: boolean
  pluggedIn: boolean
}

/** Tài nguyên máy chạy hrmgo, khớp SystemJSON trong internal/remote/extras.go. */
export interface SystemInfo {
  cpu: number // %
  memUsed: number // byte
  memTotal: number // byte
  memPercent: number
  battery?: Battery
  at: string // ISO
}

export interface RmNamed {
  id: number
  name: string
}

/** Time entry Redmine của chính người dùng trong tháng. */
export interface RmEntry {
  id: number
  hours: number
  spentOn: string // YYYY-MM-DD
  comments?: string
  issueId?: number
  project: RmNamed
  activity: RmNamed
  category?: string
}

/** Task đang giao cho người dùng. */
export interface RmTask {
  id: number
  subject?: string
  project: RmNamed
  status?: string
  activityId?: number
}

/** Custom field Activity_Category của time entry. */
export interface RmCategory {
  name: string
  options: string[]
}

/** Dữ liệu Redmine trong snapshot, khớp RedmineJSON. Có error khi hrmgo không hỏi được Redmine. */
export interface RedmineInfo {
  user?: string
  from: string
  to: string
  entries: RmEntry[]
  tasks: RmTask[]
  category?: RmCategory
  /** Project nhận giờ nghỉ phép năm. */
  paidLeave?: RmNamed
  error?: string
}

/** Nội dung lệnh logtime, khớp logTimePayload. Không có issueId nghĩa là log thẳng vào project (vd. Paid leave). */
export interface LogTimeInput {
  issueId?: number
  projectId: number
  spentOn: string // YYYY-MM-DD
  hours: number
  activityId?: number
  category?: string
  comments?: string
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
   * leaves và holidays phủ từ 31 ngày trước `from` đến `to` (đơn nghỉ bắt đầu tháng trước vẫn có thể kéo sang tháng này).
   * Vắng mặt nghĩa là hrmgo bản cũ hoặc không hỏi được HRM: khi đó chỉ dùng row.leave như trước.
   */
  month: { from: string; to: string; rows: Row[]; leaves?: LeaveRec[]; holidays?: HolidayRec[] }
  /** Có từ hrmgo bản có lịch; bản cũ không gửi. */
  schedules?: Schedule[]
  scheduleHistory?: ScheduleLog[]
  /** Có từ hrmgo bản có màn hình giám sát; bản cũ không gửi. */
  system?: SystemInfo
  /** Chỉ có khi hrmgo đã cấu hình Redmine. */
  redmine?: RedmineInfo
}

/** Lệnh nằm trong hàng đợi, agent (hrmgo) lấy ra thực hiện. `at` là Unix mili giây. */
export interface Command {
  id: string
  action: Action | typeof RENEW_ACTION
  at: number
  /** schedule.save: ScheduleInput; schedule.delete: { id: string }; logtime: LogTimeInput; logtime.delete: { id: number }; auth.renew: Sealed. */
  payload?: ScheduleInput | { id: string } | LogTimeInput | { id: number } | Sealed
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
