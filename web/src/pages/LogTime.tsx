import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ClipboardList } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EditTimeEntryDialog } from '@/components/EditTimeEntryDialog'
import { LogTimeDialog, type LogTarget } from '@/components/LogTimeDialog'
import { MonthCheck } from '@/components/MonthCheck'
import { PageHeader } from '@/components/PageHeader'
import { TaskPickerDialog, type LogRequest } from '@/components/TaskPickerDialog'
import { useAppState } from '@/hooks/useAppState'
import { currentMonth, ymd } from '@/lib/format'
import type { MonthEntry } from '@/lib/logtime-month'
import { useSettings } from '@/lib/settings-context'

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
          <p className="mt-1 max-w-md text-sm text-muted-foreground">Nhập API key (My account, API access key) để kiểm tra và log time ngay tại đây.</p>
        </div>
        <Button onClick={() => open('redmine')}>Nhập API key</Button>
      </CardContent>
    </Card>
  )
}

const isDay = (s: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)

/**
 * Trang Log time: lịch kiểm tra giờ đã log theo tháng. ?month=yyyy-mm&day=yyyy-mm-dd lưu trên URL để reload vẫn giữ.
 * Log time đi qua hai bước: chọn task hoặc project, rồi điền chi tiết.
 */
export default function LogTime() {
  const state = useAppState()
  const [params, setParams] = useSearchParams()
  const [today] = useState(() => ymd(new Date()))
  const [req, setReq] = useState<LogRequest | null>(null)
  const [target, setTarget] = useState<LogTarget | null>(null)
  const [editing, setEditing] = useState<MonthEntry | null>(null)

  const rawMonth = params.get('month') ?? ''
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth) && rawMonth <= currentMonth() ? rawMonth : today.slice(0, 7)
  const rawDay = params.get('day') ?? ''
  const selected = isDay(rawDay) && rawDay.startsWith(month) ? rawDay : today.startsWith(month) ? today : null

  /** Đổi tham số trên URL, thay mục hiện tại trong lịch sử. Bỏ các tham số cũ của chế độ danh sách task. */
  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const k of ['view', 'date', 'hours']) next.delete(k)
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  if (!state.redmine.configured) {
    return (
      <div className="space-y-4">
        <PageHeader description="Kiểm tra và log time lên Redmine." />
        <NotConfigured />
      </div>
    )
  }

  const closeAll = () => {
    setTarget(null)
    setReq(null)
  }

  return (
    <>
      <MonthCheck
        month={month}
        today={today}
        selected={selected}
        onMonth={(m) => update({ month: m === today.slice(0, 7) ? null : m, day: null })}
        onSelect={(d) => update({ day: d })}
        onLogDay={(date, hours, paid) => {
          setTarget(null)
          setReq({ date, hours, paid })
        }}
        onEditEntry={setEditing}
      />

      {/* Sửa hoặc xoá một time entry. Đổi ngày thì lịch chuyển tới ngày mới. */}
      <EditTimeEntryDialog
        entry={editing}
        onClose={() => setEditing(null)}
        onSaved={(date) => {
          const m = date.slice(0, 7)
          update({ month: m === today.slice(0, 7) ? null : m, day: date })
        }}
      />

      {/* Bước 1: chọn task hoặc project. Ẩn khi đã chọn xong. */}
      <TaskPickerDialog req={target ? null : req} onClose={closeAll} onPick={setTarget} />

      {/* Bước 2: đóng hộp này thì quay về bước chọn task; log xong thì đóng cả hai và chọn ngày vừa log. */}
      <LogTimeDialog
        target={target}
        preset={req}
        onClose={() => setTarget(null)}
        onLogged={() => {
          if (req) {
            const m = req.date.slice(0, 7)
            update({ month: m === today.slice(0, 7) ? null : m, day: req.date })
          }
          closeAll()
        }}
      />
    </>
  )
}
