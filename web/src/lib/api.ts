export class ApiError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    // Header tuỳ biến bắt buộc với request ghi dữ liệu (chống CSRF ở backend).
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'hrmgo' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let data: { error?: string; code?: string } | null = null
  try {
    data = await res.json()
  } catch {
    /* phản hồi không phải JSON */
  }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? res.statusText, data?.code)
  return data as T
}

const get = <T>(path: string) => req<T>('GET', path)
const send = <T>(method: string, path: string, body?: unknown) => req<T>(method, path, body ?? {})

export interface SetupInfo {
  password_set: boolean
  setup_done: boolean
  setup_code_required: boolean
}

export interface Session {
  state: 'alive' | 'expired'
  since: string
  last_ok: string | null
  next_ping: string | null
  last_error: string
  expired_at: string | null
  interval: string
}

export interface BotState {
  configured: boolean
  username: string
  token_hint: string
  chat_id: string
  running: boolean
}

export interface RedmineState {
  configured: boolean
  url: string
  user: string
  key_hint: string
}

export interface RemoteState {
  url: string
  enabled: boolean
  has_secret: boolean
  secret_hint: string
  connected: boolean
  active: boolean
  last_sync: string | null
  last_snapshot: string | null
  last_error: string
}

export interface AppState {
  password_set: boolean
  setup_done: boolean
  bot: BotState
  redmine: RedmineState
  remote: RemoteState
  interval_sec: number
  work_start: string
  has_cookie: boolean
  name: string
  employee_code: string
  session: Session | null
}

export interface Status {
  check_in_time: string
  can_check_in: boolean
  can_check_out: boolean
  summary: string
}

export interface ActionResult {
  before: Status
  after: Status
  confirmed: boolean
}

export interface AttendanceRow {
  day: string
  date: string
  in: string
  status_in: string
  out: string
  status_out: string
  leave: string
  fetched_at: string
}

export interface AttendanceResponse {
  rows: AttendanceRow[]
  stale: boolean
  warning?: string
}

export interface LeaveRec {
  start: string // yyyy-mm-dd hh:mm:ss
  end: string
  type: string
  approver: string
  reason: string
  duration: string
  status: string
  created_at: string
}

export interface HolidayRec {
  date: string // yyyy-mm-dd
  title: string
}

/** Các kiểu dưới đây khớp với REST API của Redmine (chỉ các trường giao diện dùng). */
export interface Named {
  id: number
  name: string
}

export interface RmProject extends Named {
  identifier: string
  parent?: Named
}

export interface RmStatus extends Named {
  is_closed: boolean
}

export interface RmActivity extends Named {
  is_default?: boolean
  active?: boolean
}

export interface RmIssue {
  id: number
  subject: string
  project: Named
  tracker: Named
  status: Named
  assigned_to?: Named
  estimated_hours?: number | null
  spent_hours?: number | null
  updated_on: string
}

export interface RmCustomFieldValue {
  id: number
  name: string
  value: unknown
}

export interface RmTimeEntry {
  id: number
  hours: number
  spent_on: string
  comments?: string
  issue?: { id: number }
  project?: Named
  activity?: Named
  custom_fields?: RmCustomFieldValue[]
}

/** Các trường sửa được của một time entry. Task và project giữ nguyên. */
export interface TimeEntryEdit {
  spent_on: string
  hours: number
  activity_id: number
  activity_category: string
  comments: string
}

export interface SystemInfo {
  cpu_percent: number
  mem_total: number
  mem_used: number
  mem_percent: number
  battery: { percent: number; charging: boolean; plugged_in: boolean } | null
}

export interface WeatherToday {
  temp: number
  feels_like: number
  humidity: number
  wind_kmh: number
  code: number
  temp_max: number
  temp_min: number
  rain_chance: number
}

export interface RmCategoryField {
  id: number
  name: string
  options: string[]
}

/** Đặt issue_id, hoặc project_id để log thẳng vào project không có task. */
export interface NewTimeEntry {
  issue_id?: number
  project_id?: number
  spent_on: string
  hours: number
  activity_id: number
  activity_category: string
  comments?: string
}

export interface BulkResult {
  spent_on: string
  ok: boolean
  id?: number
  error?: string
}

export interface EventRec {
  id: number
  ts: string
  level: 'info' | 'warn' | 'error'
  kind: string
  message: string
}

export interface EventFilter {
  level?: string
  kind?: string
  from?: string
  to?: string
  before?: number
  limit?: number
}

export interface ChatInfo {
  id: string
  type: string
  name: string
}

export type ScheduleAction = 'checkin' | 'checkout'

export interface Schedule {
  id: string
  action: ScheduleAction
  time: string // HH:MM
  days: number[] // 1 = thứ Hai ... 7 = Chủ nhật
  jitter: number // phút lệch ngẫu nhiên tối đa sau giờ hẹn, 0..30
  enabled: boolean
  lastRun?: string // yyyy-mm-dd
  nextRun?: string // ISO, rỗng khi tắt hoặc không có ngày kế
}

export interface ScheduleInput {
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

function qs(params: Record<string, string | number | undefined>) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p.set(k, String(v))
  const s = p.toString()
  return s ? '?' + s : ''
}

export const api = {
  // Không cần đăng nhập
  setupInfo: () => get<SetupInfo>('/setup'),
  setupPassword: (password: string, setup_code: string) => send<{ ok: true }>('POST', '/setup/password', { password, setup_code }),
  login: (password: string) => send<{ ok: true }>('POST', '/login', { password }),

  // Cần đăng nhập
  state: () => get<AppState>('/state'),
  finishSetup: () => send<{ ok: true }>('POST', '/setup/finish'),
  changePassword: (current: string, next: string) => send<{ ok: true }>('PUT', '/password', { current, new: next }),

  telegramVerify: (token: string) => send<{ username: string }>('POST', '/telegram/verify', { token }),
  /** Chờ tối đa waitSeconds để có tin nhắn mới nếu chưa thấy chat nào. */
  telegramChats: (waitSeconds: number, token?: string) =>
    send<{ chats: ChatInfo[] }>('POST', '/telegram/chats', { token: token ?? '', wait_seconds: waitSeconds }),
  telegramTest: () => send<{ ok: true }>('POST', '/telegram/test'),
  saveTelegram: (v: { token?: string; chat_id?: string }) => send<{ ok: true }>('PUT', '/settings/telegram', v),
  clearTelegram: () => send<{ ok: true }>('DELETE', '/settings/telegram'),
  saveWorkStart: (time: string) => send<{ ok: true }>('PUT', '/settings/work-start', { time }),
  saveInterval: (seconds: number) => send<{ ok: true }>('PUT', '/settings/interval', { seconds }),
  setCookie: (cookie: string) => send<{ ok: true; name: string; employee_code: string }>('PUT', '/cookie', { cookie }),

  clearLogs: () => send<{ ok: true }>('DELETE', '/data/logs'),
  clearAttendance: () => send<{ ok: true }>('DELETE', '/data/attendance'),
  clearCookie: () => send<{ ok: true }>('DELETE', '/data/cookie'),
  resetAll: (password: string) => send<{ ok: true }>('POST', '/data/reset', { password }),

  status: () => get<Status>('/status'),
  session: () => get<Session>('/session'),
  checkIn: () => send<ActionResult>('POST', '/check_in'),
  checkOut: () => send<ActionResult>('POST', '/check_out'),
  attendance: (from: string, to: string) => get<AttendanceResponse>('/attendance' + qs({ from, to })),
  leaves: (from: string, to: string) => get<{ leaves: LeaveRec[] }>('/leaves' + qs({ from, to })),
  holidays: (from: string, to: string) => get<{ holidays: HolidayRec[] }>('/holidays' + qs({ from, to })),
  saveRedmine: (url: string, key: string) => send<{ ok: true; user: string }>('PUT', '/settings/redmine', { url, key }),
  clearRedmine: () => send<{ ok: true }>('DELETE', '/settings/redmine'),
  saveRemote: (url: string, secret: string, enabled: boolean) => send<{ ok: true }>('PUT', '/settings/remote', { url, secret, enabled }),
  clearRemote: () => send<{ ok: true }>('DELETE', '/settings/remote'),
  testRemote: () => send<{ ok: true }>('POST', '/remote/test'),
  /** Link đăng nhập trang từ xa dùng một lần, để hiện thành mã QR. expires_in tính bằng giây. */
  remoteLoginLink: () => send<{ url: string; expires_in: number }>('POST', '/remote/login-link'),
  /** Đăng xuất mọi thiết bị khỏi trang từ xa; muốn vào lại phải lấy link /login mới. */
  remoteRevoke: () => send<{ ok: true }>('POST', '/remote/revoke'),
  rmProjects: () => get<{ projects: RmProject[] }>('/redmine/projects'),
  rmStatuses: () => get<{ statuses: RmStatus[] }>('/redmine/statuses'),
  rmProjectActivities: (projectId: number) => get<{ activities: RmActivity[] }>(`/redmine/projects/${projectId}/activities`),
  rmIssues: (q: { project_id?: string; status_id: string; assigned_to?: string }) => get<{ issues: RmIssue[] }>('/redmine/issues' + qs({ ...q })),
  rmTimeEntries: (from: string, to: string) => get<{ time_entries: RmTimeEntry[] }>('/redmine/time_entries' + qs({ from, to })),
  system: () => get<SystemInfo>('/system'),
  weather: (lat: number, lon: number) => get<WeatherToday>('/weather' + qs({ lat: String(lat), lon: String(lon) })),
  rmCategory: () => get<{ field: RmCategoryField | null }>('/redmine/activity_category'),
  rmLogTime: (e: NewTimeEntry) => send<{ ok: true; id: number }>('POST', '/redmine/time_entries', e),
  rmLogTimeBulk: (entries: NewTimeEntry[]) => send<{ results: BulkResult[] }>('POST', '/redmine/time_entries/bulk', { entries }),
  rmUpdateTimeEntry: (id: number, e: TimeEntryEdit) => send<{ ok: true }>('PUT', `/redmine/time_entries/${id}`, e),
  rmDeleteTimeEntry: (id: number) => send<{ ok: true }>('DELETE', `/redmine/time_entries/${id}`),
  schedules: () => get<{ schedules: Schedule[]; history: ScheduleLog[] }>('/schedules'),
  createSchedule: (s: ScheduleInput) => send<{ schedule: Schedule }>('POST', '/schedules', s),
  updateSchedule: (id: string, s: ScheduleInput) => send<{ schedule: Schedule }>('PUT', `/schedules/${encodeURIComponent(id)}`, s),
  deleteSchedule: (id: string) => send<{ ok: true }>('DELETE', `/schedules/${encodeURIComponent(id)}`),
  events: (f: EventFilter) => get<{ events: EventRec[] }>('/events' + qs({ ...f })),
}