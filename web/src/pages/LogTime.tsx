import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, ClipboardList, Clock, RefreshCw, Search, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { LogTimeDialog, type LogTarget } from '@/components/LogTimeDialog'
import { PageHeader } from '@/components/PageHeader'
import { SimpleSelect } from '@/components/SimpleSelect'
import { useAppState } from '@/hooks/useAppState'
import { ApiError, api, type Named, type RmIssue } from '@/lib/api'
import { ymd } from '@/lib/format'
import { DAILY_TARGET, sumByDay } from '@/lib/logtime'
import { useSettings } from '@/lib/settings-context'
import { cn } from '@/lib/utils'

/** Lỗi khi gọi Redmine. Chưa có key hoặc key bị từ chối thì có nút mở Cài đặt. */
function RedmineError({ error }: { error: Error }) {
  const { open } = useSettings()
  const authIssue = error instanceof ApiError && (error.code === 'redmine_auth' || error.code === 'no_redmine')
  return (
    <Alert variant="destructive">
      <TriangleAlert />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>{error.message}</span>
        {authIssue && (
          <Button size="sm" variant="outline" onClick={() => open('redmine')}>
            Đổi API key
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

function NotConfigured() {
  const { open } = useSettings()
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-primary/10 text-primary">
          <ClipboardList className="size-7" />
        </span>
        <div>
          <h2 className="text-lg font-semibold">Chưa có API key Redmine</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">Nhập API key (My account, API access key) để xem task và log time ngay tại đây.</p>
        </div>
        <Button onClick={() => open('redmine')}>Nhập API key</Button>
      </CardContent>
    </Card>
  )
}

/** Giờ đã log hôm nay so với mức chuẩn trong ngày. */
function TodayBar({ today }: { today: string }) {
  const q = useQuery({ queryKey: ['rm', 'time_entries', today, today], queryFn: () => api.rmTimeEntries(today, today), staleTime: 30_000, retry: false })
  const done = sumByDay(q.data?.time_entries ?? [])[today] ?? 0
  const pct = Math.min(100, Math.round((done / DAILY_TARGET) * 100))
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <Clock className="size-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span className="font-medium">Hôm nay</span>
          <span className="tabular-nums text-muted-foreground">
            {q.isPending ? '...' : q.error ? 'Không tải được' : `${done}h / ${DAILY_TARGET}h`}
          </span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className={cn('h-full rounded-full transition-all', done >= DAILY_TARGET ? 'bg-green-600' : 'bg-primary')} style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  )
}

function Board() {
  const state = useAppState()
  const [today] = useState(() => ymd(new Date()))
  const [projectId, setProjectId] = useState('all')
  const [statusId, setStatusId] = useState('open')
  const [mineOnly, setMineOnly] = useState(true)
  const [search, setSearch] = useState('')
  const [target, setTarget] = useState<LogTarget | null>(null)
  // Project được người dùng chủ động mở hoặc đóng. Chưa chạm vào thì theo mặc định (xem isOpen).
  const [toggled, setToggled] = useState<Record<number, boolean>>({})

  const projects = useQuery({ queryKey: ['rm', 'projects'], queryFn: api.rmProjects, staleTime: 10 * 60_000, retry: false })
  const statuses = useQuery({ queryKey: ['rm', 'statuses'], queryFn: api.rmStatuses, staleTime: 10 * 60_000, retry: false })
  const issues = useQuery({
    queryKey: ['rm', 'issues', projectId, statusId, mineOnly ? 'me' : 'all'],
    queryFn: () => api.rmIssues({ project_id: projectId === 'all' ? undefined : projectId, status_id: statusId, assigned_to: mineOnly ? 'me' : undefined }),
    staleTime: 60_000,
    retry: false,
  })

  const projectList = useMemo(() => [...(projects.data?.projects ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [projects.data])
  const picked = projectList.find((p) => String(p.id) === projectId)

  // Gom theo project sau khi lọc theo chữ.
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
    // Chọn một project thì luôn hiện nó, để log được vào project đó khi không có task.
    if (picked && !q && !issues.isPending && !map.has(picked.id)) map.set(picked.id, { project: picked, issues: [] })
    return [...map.values()].sort((a, b) => a.project.name.localeCompare(b.project.name))
  }, [issues.data, issues.isPending, search, picked])

  const total = grouped.reduce((n, g) => n + g.issues.length, 0)
  const loading = issues.isPending
  const firstError = [issues.error, projects.error, statuses.error].find((e): e is Error => !!e)
  // Ít project hoặc đang tìm kiếm thì mở sẵn; nhiều project thì thu gọn cho dễ quét.
  const defaultOpen = grouped.length <= 3 || search.trim() !== ''
  const isOpen = (id: number) => toggled[id] ?? defaultOpen
  const allOpen = grouped.length > 0 && grouped.every((g) => isOpen(g.project.id))
  const setAll = (open: boolean) => setToggled(Object.fromEntries(grouped.map((g) => [g.project.id, open])))

  const projectOptions = [
    { value: 'all', label: 'Tất cả project' },
    ...projectList.map((p) => ({ value: String(p.id), label: p.parent ? `${p.parent.name} > ${p.name}` : p.name })),
  ]
  const statusOptions = [
    { value: 'open', label: 'Đang mở' },
    { value: 'closed', label: 'Đã đóng' },
    { value: '*', label: 'Tất cả trạng thái' },
    ...(statuses.data?.statuses ?? []).map((s) => ({ value: String(s.id), label: s.name })),
  ]

  return (
    <div className="space-y-4">
      <PageHeader description={`${state.redmine.user || 'Redmine'} · ${state.redmine.url}. Chọn một task để log time.`}>
        <Button variant="outline" size="sm" disabled={issues.isFetching} onClick={() => void issues.refetch()}>
          <RefreshCw className={cn(issues.isFetching && 'animate-spin')} /> Tải lại
        </Button>
      </PageHeader>

      {firstError && <RedmineError error={firstError} />}

      <TodayBar today={today} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Tìm task" className="pl-8" placeholder="Tìm theo ID hoặc tiêu đề" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="w-full sm:w-56">
          {projects.isPending ? <Skeleton className="h-9" /> : <SimpleSelect value={projectId} onChange={setProjectId} options={projectOptions} />}
        </div>
        <div className="w-full sm:w-40">
          {statuses.isPending ? <Skeleton className="h-9" /> : <SimpleSelect value={statusId} onChange={setStatusId} options={statusOptions} />}
        </div>
        <Button variant={mineOnly ? 'default' : 'outline'} aria-pressed={mineOnly} onClick={() => setMineOnly((v) => !v)}>
          Của tôi
        </Button>
      </div>

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{loading ? 'Đang tải task.' : issues.error ? '' : `${total} task trong ${grouped.length} project`}</span>
        {grouped.length > 1 && (
          <Button variant="ghost" size="sm" onClick={() => setAll(!allOpen)}>
            {allOpen ? 'Thu gọn tất cả' : 'Mở tất cả'}
          </Button>
        )}
      </div>

      <div className="space-y-2">
        {loading && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-12 rounded-xl" />)}
        {!loading &&
          grouped.map((g) => (
            <ProjectGroup
              key={g.project.id}
              project={g.project}
              issues={g.issues}
              baseUrl={state.redmine.url}
              open={isOpen(g.project.id)}
              showAssignee={!mineOnly}
              onToggle={() => setToggled((t) => ({ ...t, [g.project.id]: !isOpen(g.project.id) }))}
              onSelect={setTarget}
            />
          ))}
        {!loading && !issues.error && grouped.length === 0 && (
          <div className="rounded-xl border bg-card py-10 text-center text-sm text-muted-foreground">Không có task nào.</div>
        )}
      </div>

      <LogTimeDialog target={target} onClose={() => setTarget(null)} />
    </div>
  )
}

function ProjectGroup({
  project,
  issues,
  baseUrl,
  open,
  showAssignee,
  onToggle,
  onSelect,
}: {
  project: Named
  issues: RmIssue[]
  baseUrl: string
  open: boolean
  showAssignee: boolean
  onToggle: () => void
  onSelect: (t: LogTarget) => void
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center gap-2 bg-muted/40 px-3 py-2">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open} onClick={onToggle}>
          <ChevronRight className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')} />
          <span className="truncate font-medium">{project.name}</span>
          <Badge variant="secondary">{issues.length}</Badge>
        </button>
        <Button size="sm" variant="ghost" title="Log time thẳng vào project, không cần task" onClick={() => onSelect({ project })}>
          Log vào project
        </Button>
      </div>
      {open && (
        <ul className="divide-y">
          {issues.length === 0 && <li className="px-4 py-3 text-sm text-muted-foreground">Không có task. Dùng "Log vào project" để log time.</li>}
          {issues.map((i) => (
            <li key={i.id}>
              <div
                role="button"
                tabIndex={0}
                className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                onClick={() => onSelect({ issue: i })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelect({ issue: i })
                  }
                }}
              >
                <a
                  href={`${baseUrl}/issues/${i.id}`}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="w-14 shrink-0 text-primary tabular-nums underline-offset-2 hover:underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  #{i.id}
                </a>
                <div className="min-w-0 flex-1">
                  <div className="truncate" title={i.subject}>
                    {i.subject}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {i.tracker.name}
                    {showAssignee && ` · ${i.assigned_to?.name ?? 'Chưa giao'}`}
                  </div>
                </div>
                <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">
                  {i.status.name}
                </Badge>
                <span className="w-20 shrink-0 text-right text-xs text-muted-foreground tabular-nums" title="Giờ đã dùng / ước tính">
                  {i.spent_hours ?? 0}
                  {i.estimated_hours != null && ` / ${i.estimated_hours}`}h
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function LogTime() {
  const state = useAppState()
  return state.redmine.configured ? (
    <Board />
  ) : (
    <div className="space-y-4">
      <PageHeader description="Xem task và log time lên Redmine." />
      <NotConfigured />
    </div>
  )
}
