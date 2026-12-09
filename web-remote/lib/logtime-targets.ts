// Chọn đích log time (task hoặc project Paid leave) và giá trị mặc định cho form log time.
import { isPaidLeaveProject, type LogDay } from '@/lib/logtime'
import type { RedmineInfo, RmTask } from '@/lib/types'

/** Đích log time: một task, hoặc thẳng project Paid leave. */
export interface Target {
  key: string
  label: string
  projectId: number
  issueId?: number
  activityId?: number
  paid: boolean
}

export interface TargetGroups {
  paid?: Target
  logged: Target[]
  assigned: Target[]
}

/** Entry mới nhất trước (theo ngày, rồi theo id). */
function newestFirst(rm: RedmineInfo) {
  return [...rm.entries].sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.id - a.id)
}

function toTarget(t: RmTask): Target {
  return {
    key: `issue:${t.id}`,
    label: `#${t.id}${t.subject ? ` ${t.subject}` : ''}`,
    projectId: t.project.id,
    issueId: t.id,
    activityId: t.activityId,
    paid: false,
  }
}

/** Gom đích log: Paid leave trước, rồi task đã log trong tháng (mới nhất trước), rồi task được giao còn lại. */
export function buildTargets(rm: RedmineInfo): TargetGroups {
  const paid: Target | undefined = rm.paidLeave
    ? { key: 'paid', label: rm.paidLeave.name || 'Paid leave', projectId: rm.paidLeave.id, paid: true }
    : undefined
  const recent: number[] = []
  for (const e of newestFirst(rm)) {
    if (e.issueId && !recent.includes(e.issueId)) recent.push(e.issueId)
  }
  const byId = new Map(rm.tasks.map((t) => [t.id, t]))
  const logged = recent.flatMap((id) => {
    const t = byId.get(id)
    return t ? [toTarget(t)] : []
  })
  const assigned = rm.tasks.filter((t) => !recent.includes(t.id)).map(toTarget)
  return { paid, logged, assigned }
}

/** Đích mặc định: Paid leave nếu ngày còn thiếu giờ phép năm, không thì task log gần nhất, rồi task đầu tiên. */
export function defaultTarget(g: TargetGroups, day: LogDay): Target | undefined {
  if (day.paidMissing > 0 && g.paid) return g.paid
  return g.logged[0] ?? g.assigned[0] ?? g.paid
}

/** Category mặc định: Paid leave chọn option có chữ "leave"/"nghỉ"; task dùng category đã dùng gần nhất. */
export function defaultCategory(rm: RedmineInfo, t: Target | undefined): string {
  const opts = rm.category?.options ?? []
  if (!opts.length || !t) return ''
  if (t.paid) return opts.find((o) => /leave|nghỉ|nghi/i.test(o)) ?? ''
  const sorted = newestFirst(rm)
  const usable = (c?: string) => !!c && opts.includes(c)
  const same = sorted.find((e) => e.issueId === t.issueId && usable(e.category))
  const any = sorted.find((e) => usable(e.category) && !isPaidLeaveProject(e.project.name))
  return same?.category ?? any?.category ?? ''
}
