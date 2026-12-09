import {
  ACTIONS,
  SCHEMA_VERSION,
  type Action,
  type LogTimeInput,
  type RedmineInfo,
  type RmEntry,
  type RmTask,
  type ScheduleInput,
  type Snapshot,
  type SystemInfo,
} from '@/lib/types'

export const ID_RE = /^[a-f0-9]{32}$/
export const SCHEDULE_ID_RE = /^[a-f0-9]{8,32}$/
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
export const TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/

export function isAction(v: unknown): v is Action {
  return typeof v === 'string' && (ACTIONS as readonly string[]).includes(v)
}

/** Kiểm tra tối thiểu snapshot do agent gửi: đúng phiên bản, có thời điểm hợp lệ, kích thước vừa phải. */
export function parseSnapshot(v: unknown): Snapshot | null {
  if (!v || typeof v !== 'object') return null
  const s = v as Partial<Snapshot>
  if (s.v !== SCHEMA_VERSION || typeof s.at !== 'string' || Number.isNaN(Date.parse(s.at))) return null
  if (typeof s.ok !== 'boolean' || !s.session || typeof s.session !== 'object') return null
  if (!s.month || !Array.isArray(s.month.rows) || s.month.rows.length > 62) return null
  if (s.month.leaves !== undefined && (!Array.isArray(s.month.leaves) || s.month.leaves.length > 200)) return null
  if (s.month.holidays !== undefined && (!Array.isArray(s.month.holidays) || s.month.holidays.length > 100)) return null
  if (s.schedules !== undefined && (!Array.isArray(s.schedules) || s.schedules.length > 20)) return null
  if (s.scheduleHistory !== undefined && (!Array.isArray(s.scheduleHistory) || s.scheduleHistory.length > 50)) return null
  // system và redmine chỉ là phần thêm: sai định dạng thì bỏ riêng phần đó, không từ chối cả snapshot.
  const out = { ...s } as Snapshot
  const system = parseSystem(s.system)
  const redmine = parseRedmine(s.redmine)
  if (system) out.system = system
  else delete out.system
  if (redmine) out.redmine = redmine
  else delete out.redmine
  return out
}

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const str = (x: unknown): x is string => typeof x === 'string'
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const isNamed = (x: unknown) => isObj(x) && num(x.id) && str(x.name)

function parseSystem(v: unknown): SystemInfo | undefined {
  if (!isObj(v)) return undefined
  if (!num(v.cpu) || !num(v.memUsed) || !num(v.memTotal) || !num(v.memPercent)) return undefined
  const b = v.battery
  const battery = isObj(b) && num(b.percent) ? { percent: b.percent, charging: b.charging === true, pluggedIn: b.pluggedIn === true } : undefined
  return {
    cpu: v.cpu,
    memUsed: v.memUsed,
    memTotal: v.memTotal,
    memPercent: v.memPercent,
    ...(battery ? { battery } : {}),
    at: str(v.at) ? v.at : '',
  }
}

/** Go gửi null cho mảng rỗng nên coi null như []. Phần tử sai định dạng bị bỏ. */
function parseRedmine(v: unknown): RedmineInfo | undefined {
  if (!isObj(v) || !str(v.from) || !str(v.to)) return undefined
  const entries: unknown = v.entries ?? []
  const tasks: unknown = v.tasks ?? []
  if (!Array.isArray(entries) || entries.length > 1000 || !Array.isArray(tasks) || tasks.length > 300) return undefined
  const goodEntries = entries.filter(
    (e: unknown) => isObj(e) && num(e.id) && num(e.hours) && str(e.spentOn) && isNamed(e.project) && isNamed(e.activity),
  ) as RmEntry[]
  const goodTasks = tasks.filter((t: unknown) => isObj(t) && num(t.id) && isNamed(t.project)) as RmTask[]
  const c = v.category
  const category =
    isObj(c) && str(c.name) && Array.isArray(c.options) && c.options.length <= 100 && c.options.every(str)
      ? { name: c.name, options: c.options as string[] }
      : undefined
  const pl = v.paidLeave
  return {
    ...(str(v.user) ? { user: v.user } : {}),
    from: v.from,
    to: v.to,
    entries: goodEntries,
    tasks: goodTasks,
    ...(category ? { category } : {}),
    ...(isNamed(pl) ? { paidLeave: pl as { id: number; name: string } } : {}),
    ...(str(v.error) && v.error ? { error: v.error.slice(0, 300) } : {}),
  }
}

export interface AgentResult {
  id: string
  ok: boolean
  message: string
}

/** Lọc kết quả lệnh do agent gửi: bỏ phần tử sai định dạng, cắt ngắn thông báo. */
export function parseResults(v: unknown): AgentResult[] {
  if (!Array.isArray(v)) return []
  const out: AgentResult[] = []
  for (const r of v.slice(0, 10)) {
    if (!r || typeof r !== 'object') continue
    const { id, ok, message } = r as Record<string, unknown>
    if (typeof id !== 'string' || !ID_RE.test(id) || typeof ok !== 'boolean') continue
    out.push({ id, ok, message: typeof message === 'string' ? message.slice(0, 300) : '' })
  }
  return out
}

/** Kiểm tra nội dung lịch do trang gửi lên. Chỉ giữ đúng các trường cho phép. */
export function parseScheduleInput(v: unknown): ScheduleInput | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o.action !== 'checkin' && o.action !== 'checkout') return null
  if (typeof o.time !== 'string' || !TIME_RE.test(o.time)) return null
  if (!Array.isArray(o.days) || o.days.length < 1 || o.days.length > 7) return null
  const days = [...new Set(o.days)]
  if (!days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) return null
  if (typeof o.jitter !== 'number' || !Number.isInteger(o.jitter) || o.jitter < 0 || o.jitter > 30) return null
  if (typeof o.enabled !== 'boolean') return null
  if (o.id !== undefined && (typeof o.id !== 'string' || !SCHEDULE_ID_RE.test(o.id))) return null
  return { ...(o.id ? { id: o.id } : {}), action: o.action, time: o.time, days: (days as number[]).sort((a, b) => a - b), jitter: o.jitter, enabled: o.enabled }
}

export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

const MAX_ID = 2_147_483_647
const isId = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0 && x <= MAX_ID

/** Mã time entry Redmine trong lệnh logtime.delete. */
export function isEntryId(x: unknown): x is number {
  return isId(x)
}

/**
 * Kiểm tra nội dung lệnh logtime do trang gửi lên. Chỉ giữ các trường cho phép, cắt khoảng trắng thừa.
 * Giờ từ 0.25 đến 24, làm tròn 2 chữ số. hrmgo kiểm tra lại (ngày trong tháng, project, category).
 */
export function parseLogTime(v: unknown): LogTimeInput | null {
  if (!isObj(v)) return null
  if (v.issueId !== undefined && v.issueId !== 0 && !isId(v.issueId)) return null
  if (!isId(v.projectId)) return null
  if (!str(v.spentOn) || !DATE_RE.test(v.spentOn)) return null
  if (!num(v.hours) || v.hours < 0.25 || v.hours > 24) return null
  if (v.activityId !== undefined && v.activityId !== 0 && !isId(v.activityId)) return null
  if (v.category !== undefined && (!str(v.category) || v.category.length > 100)) return null
  if (v.comments !== undefined && (!str(v.comments) || v.comments.length > 1000)) return null
  const category = str(v.category) ? v.category.trim() : ''
  const comments = str(v.comments) ? v.comments.trim() : ''
  return {
    ...(isId(v.issueId) ? { issueId: v.issueId } : {}),
    projectId: v.projectId,
    spentOn: v.spentOn,
    hours: Math.round(v.hours * 100) / 100,
    ...(isId(v.activityId) ? { activityId: v.activityId } : {}),
    ...(category ? { category } : {}),
    ...(comments ? { comments } : {}),
  }
}
