import { ACTIONS, SCHEMA_VERSION, type Action, type ScheduleInput, type Snapshot } from '@/lib/types'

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
  return s as Snapshot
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
