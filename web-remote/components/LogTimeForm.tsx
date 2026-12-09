'use client'

import { useState } from 'react'
import { LoaderCircle, Save, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { fmtHours, suggestHours, type LogDay } from '@/lib/logtime'
import { buildTargets, defaultCategory, defaultTarget } from '@/lib/logtime-targets'
import type { LogTimeInput, RedmineInfo } from '@/lib/types'
import { cn } from '@/lib/utils'

const QUICK = [1, 2, 4, 8]
const FIELD =
  'h-10 w-full min-w-0 rounded-lg border border-input bg-transparent px-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  day: LogDay | undefined
  rm: RedmineInfo
  pending: boolean
  locked: boolean
  error: string
  onSubmit: (input: LogTimeInput) => Promise<boolean>
}

export function LogTimeForm(props: Props) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto">
        {/* Nội dung dựng lại mỗi lần mở nên form luôn bắt đầu từ giá trị mặc định của ngày đang chọn. */}
        {props.day && <FormBody key={props.day.date} {...props} day={props.day} />}
      </SheetContent>
    </Sheet>
  )
}

function FormBody({ day, rm, pending, locked, error, onOpenChange, onSubmit }: Props & { day: LogDay }) {
  const groups = buildTargets(rm)
  const all = [...(groups.paid ? [groups.paid] : []), ...groups.logged, ...groups.assigned]
  const first = defaultTarget(groups, day)
  const suggested = suggestHours(day)
  const [targetKey, setTargetKey] = useState(first?.key ?? '')
  const [hours, setHours] = useState(String(suggested))
  const [category, setCategory] = useState(() => defaultCategory(rm, first))
  const [comments, setComments] = useState('')
  const [err, setErr] = useState('')
  const [tried, setTried] = useState(false)

  const target = all.find((t) => t.key === targetKey)
  const options = rm.category?.options ?? []
  const needCategory = options.length > 0
  const shownError = err || (tried && !pending ? error : '')

  function pickTarget(key: string) {
    setTargetKey(key)
    setCategory(defaultCategory(rm, all.find((t) => t.key === key)))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const h = Number(hours.replace(',', '.'))
    if (!target) {
      setErr('Chọn task hoặc project để log.')
      return
    }
    if (!Number.isFinite(h) || h < 0.25 || h > 24) {
      setErr('Số giờ phải từ 0.25 đến 24.')
      return
    }
    if (needCategory && !category) {
      setErr(`Chọn ${rm.category?.name || 'Activity Category'}.`)
      return
    }
    setErr('')
    const input: LogTimeInput = { projectId: target.projectId, spentOn: day.date, hours: Math.round(h * 100) / 100 }
    if (target.issueId) input.issueId = target.issueId
    if (target.activityId) input.activityId = target.activityId
    if (category) input.category = category
    const c = comments.trim()
    if (c) input.comments = c
    setTried(true)
    if (await onSubmit(input)) onOpenChange(false)
  }

  const quick = QUICK.includes(suggested) ? QUICK : [...QUICK, suggested].sort((a, b) => a - b)

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-4">
      <SheetHeader>
        <SheetTitle>Log time</SheetTitle>
        <SheetDescription className="tabular-nums">
          Ngày {day.date.slice(8, 10)}/{day.date.slice(5, 7)}/{day.date.slice(0, 4)}
          {day.target > 0 && ` · đã log ${fmtHours(day.logged)} / ${fmtHours(day.target)}`}
        </SheetDescription>
      </SheetHeader>

      <div className="grid gap-4 px-4">
        {all.length === 0 ? (
          <Alert>
            <AlertDescription>Không có task nào được giao và chưa biết project Paid leave.</AlertDescription>
          </Alert>
        ) : (
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Log vào</span>
            <select className={FIELD} value={targetKey} onChange={(e) => pickTarget(e.target.value)} required>
              {!target && <option value="">Chọn task…</option>}
              {groups.paid && (
                <optgroup label="Nghỉ phép năm">
                  <option value={groups.paid.key}>{groups.paid.label}</option>
                </optgroup>
              )}
              {groups.logged.length > 0 && (
                <optgroup label="Đã log tháng này">
                  {groups.logged.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </optgroup>
              )}
              {groups.assigned.length > 0 && (
                <optgroup label="Được giao">
                  {groups.assigned.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        )}

        <div className="grid gap-1.5 text-sm">
          <label htmlFor="lt-hours" className="font-medium">
            Số giờ
          </label>
          <input
            id="lt-hours"
            className={cn(FIELD, 'tabular-nums')}
            inputMode="decimal"
            autoComplete="off"
            value={hours}
            onChange={(e) => setHours(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {quick.map((q) => (
              <Button
                key={q}
                type="button"
                size="sm"
                variant={Number(hours.replace(',', '.')) === q ? 'secondary' : 'outline'}
                onClick={() => setHours(String(q))}
              >
                {fmtHours(q)}
                {q === suggested && q !== 8 && <span className="text-xs text-muted-foreground">(còn thiếu)</span>}
              </Button>
            ))}
          </div>
        </div>

        {needCategory && (
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">{rm.category?.name || 'Activity Category'}</span>
            <select className={FIELD} value={category} onChange={(e) => setCategory(e.target.value)} required>
              <option value="">Chọn…</option>
              {options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Ghi chú</span>
          <textarea
            className={cn(FIELD, 'h-auto min-h-16 py-2')}
            rows={2}
            maxLength={255}
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            placeholder="Không bắt buộc"
          />
        </label>

        {shownError && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{shownError}</AlertDescription>
          </Alert>
        )}
      </div>

      <SheetFooter>
        <Button type="submit" size="lg" className="h-11" disabled={locked || all.length === 0}>
          {pending ? <LoaderCircle className="motion-safe:animate-spin" /> : <Save />}
          {pending ? 'Đang gửi…' : 'Lưu'}
        </Button>
      </SheetFooter>
    </form>
  )
}
