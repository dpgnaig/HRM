import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, Search, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { LogTarget } from '@/components/LogTimeDialog'
import { RedmineError } from '@/components/RedmineError'
import { SimpleSelect } from '@/components/SimpleSelect'
import { useAppState } from '@/hooks/useAppState'
import { api, type Named, type RmIssue } from '@/lib/api'
import { fmtDay } from '@/lib/format'
import { isPaidLeaveProject } from '@/lib/logtime-month'
import { cn } from '@/lib/utils'

/** Yêu cầu log từ lịch tháng: ngày, số giờ điền sẵn, và có phải log Annual Leave vào Paid leave không. */
export interface LogRequest {
  date: string // yyyy-mm-dd
  hours: string
  paid: boolean
}

function IssueRow({ issue, baseUrl, showAssignee, onPick }: { issue: RmIssue; baseUrl: string; showAssignee: boolean; onPick: (t: LogTarget) => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
      onClick={() => onPick({ issue })}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onPick({ issue })
        }
      }}
    >
      <a
        href={`${baseUrl}/issues/${issue.id}`}
        target="_blank"
        rel="noreferrer noopener"
        className="w-14 shrink-0 text-primary tabular-nums underline-offset-2 hover:underline"
        onClick={(e) => e.stopPropagation()}
      >
        #{issue.id}
      </a>
      <div className="min-w-0 flex-1">
        <div className="truncate" title={issue.subject}>
          {issue.subject}
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {issue.tracker.name} · {issue.status.name}
          {showAssignee && ` · ${issue.assigned_to?.name ?? 'Chưa giao'}`}
        </div>
      </div>
      <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums" title="Giờ đã dùng / ước tính">
        {issue.spent_hours ?? 0}
        {issue.estimated_hours != null && ` / ${issue.estimated_hours}`}h
      </span>
    </div>
  )
}

function Picker({ req, onPick }: { req: LogRequest; onPick: (t: LogTarget) => void }) {
  const state = useAppState()
  // null: chưa chọn, dùng mặc định (ngày Annual Leave thì lọc theo project Paid leave).
  const [pickedProject, setPickedProject] = useState<string | null>(null)
  // Task Paid leave thường không giao cho từng người nên ngày nghỉ phép mặc định xem tất cả.
  const [mineOnly, setMineOnly] = useState(!req.paid)
  const [search, setSearch] = useState('')

  const projects = useQuery({ queryKey: ['rm', 'projects'], queryFn: api.rmProjects, staleTime: 10 * 60_000, retry: false })
  const projectList = useMemo(() => [...(projects.data?.projects ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [projects.data])
  const paidProject = projectList.find((p) => isPaidLeaveProject(p.name))
  const projectId = pickedProject ?? (req.paid && paidProject ? String(paidProject.id) : 'all')
  const picked = projectList.find((p) => String(p.id) === projectId)

  const issues = useQuery({
    queryKey: ['rm', 'issues', projectId, 'open', mineOnly ? 'me' : 'all'],
    queryFn: () => api.rmIssues({ project_id: projectId === 'all' ? undefined : projectId, status_id: 'open', assigned_to: mineOnly ? 'me' : undefined }),
    // Ngày nghỉ phép: chờ danh sách project để lọc đúng Paid leave ngay từ đầu.
    enabled: !req.paid || !projects.isPending,
    staleTime: 60_000,
    retry: false,
  })

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase()
    const all = issues.data?.issues ?? []
    const list = q ? all.filter((i) => i.subject.toLowerCase().includes(q) || String(i.id).includes(q)) : all
    const map = new Map<number, { project: Named; issues: RmIssue[] }>()
    for (const i of list) {
      const g = map.get(i.project.id) ?? { project: i.project, issues: [] }
      g.issues.push(i)
      map.set(i.project.id, g)
    }
    // Project đang chọn luôn hiện, để log thẳng vào project khi không có task.
    if (picked && !q && !map.has(picked.id)) map.set(picked.id, { project: picked, issues: [] })
    // Project Paid leave lên đầu.
    const rank = (p: Named) => (isPaidLeaveProject(p.name) ? 0 : 1)
    return [...map.values()].sort((a, b) => rank(a.project) - rank(b.project) || a.project.name.localeCompare(b.project.name))
  }, [issues.data, search, picked])

  const loading = issues.isPending
  const firstError = [issues.error, projects.error].find((e): e is Error => !!e)
  const projectOptions = [
    { value: 'all', label: 'Tất cả project' },
    ...projectList.map((p) => ({ value: String(p.id), label: p.parent ? `${p.parent.name} > ${p.name}` : p.name })),
  ]

  return (
    <>
      <DialogHeader>
        <DialogTitle>Chọn task hoặc dự án</DialogTitle>
        <DialogDescription>
          Log {req.hours}h cho {fmtDay(req.date)}. Chọn một task, hoặc "Log vào project" nếu project không có task.
        </DialogDescription>
      </DialogHeader>

      {req.paid &&
        (projects.isPending ? (
          <Skeleton className="h-14" />
        ) : paidProject ? (
          <Alert className="border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
            <CalendarCheck />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-inherit">
              <span>
                Ngày này có Annual Leave, cần log {req.hours}h vào <span className="font-semibold">{paidProject.name}</span>.
              </span>
              <Button size="sm" onClick={() => onPick({ project: paidProject })}>
                Log vào {paidProject.name}
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <Alert>
            <TriangleAlert />
            <AlertDescription>Ngày này có Annual Leave nhưng không thấy project Paid leave trong các project của bạn. Chọn project hoặc task phù hợp bên dưới.</AlertDescription>
          </Alert>
        ))}

      {firstError && <RedmineError error={firstError} />}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Tìm task" className="pl-8" placeholder="Tìm theo ID hoặc tiêu đề" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="w-full sm:w-52">
          {projects.isPending ? <Skeleton className="h-9" /> : <SimpleSelect value={projectId} onChange={setPickedProject} options={projectOptions} />}
        </div>
        <Button variant={mineOnly ? 'default' : 'outline'} aria-pressed={mineOnly} onClick={() => setMineOnly((v) => !v)}>
          Của tôi
        </Button>
      </div>

      <div className="max-h-[50vh] space-y-2 overflow-y-auto">
        {loading && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-12 rounded-lg" />)}
        {!loading &&
          grouped.map((g) => {
            const paid = isPaidLeaveProject(g.project.name)
            return (
              <div key={g.project.id} className={cn('overflow-hidden rounded-lg border', req.paid && paid && 'border-orange-300 dark:border-orange-900')}>
                <div className="flex items-center gap-2 bg-muted/40 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{g.project.name}</span>
                  <Badge variant="secondary">{g.issues.length}</Badge>
                  <Button size="sm" variant={req.paid && paid ? 'default' : 'ghost'} title="Log time thẳng vào project, không cần task" onClick={() => onPick({ project: g.project })}>
                    Log vào project
                  </Button>
                </div>
                <div className="divide-y">
                  {g.issues.map((i) => (
                    <IssueRow key={i.id} issue={i} baseUrl={state.redmine.url} showAssignee={!mineOnly} onPick={onPick} />
                  ))}
                </div>
              </div>
            )
          })}
        {!loading && !issues.error && grouped.length === 0 && (
          <div className="rounded-lg border py-8 text-center text-sm text-muted-foreground">Không có task nào. Chọn một project để log thẳng vào project.</div>
        )}
      </div>
    </>
  )
}

/** Hộp thoại chọn task hoặc project trước khi log time. req null là đóng. */
export function TaskPickerDialog({ req, onClose, onPick }: { req: LogRequest | null; onClose: () => void; onPick: (t: LogTarget) => void }) {
  return (
    <Dialog open={req !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] gap-4 overflow-y-auto sm:max-w-2xl">
        {req && <Picker key={`${req.date}-${req.hours}-${req.paid}`} req={req} onPick={onPick} />}
      </DialogContent>
    </Dialog>
  )
}
