import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Actions, Panel } from '@/components/settings/Panel'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAppState } from '@/hooks/useAppState'

const presets = [
  { label: '30 giây', seconds: 30 },
  { label: '1 phút', seconds: 60 },
  { label: '2 phút', seconds: 120 },
  { label: '5 phút', seconds: 300 },
  { label: '10 phút', seconds: 600 },
]

/** "90" -> "1 phút 30 giây" */
export function fmtSeconds(sec: number): string {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return [h && `${h} giờ`, m && `${m} phút`, s && `${s} giây`].filter(Boolean).join(' ') || '0 giây'
}

/** Chu kỳ ping giữ session. Áp dụng ngay, không cần khởi động lại. */
export function IntervalSettings() {
  const state = useAppState()
  const qc = useQueryClient()
  const [value, setValue] = useState(String(state.interval_sec))
  const n = Number(value)
  const valid = Number.isInteger(n) && n >= 10 && n <= 86400

  const save = useMutation({
    mutationFn: () => api.saveInterval(n),
    onSuccess: () => {
      toast.success(`Đã đặt chu kỳ ping: ${fmtSeconds(n)}`)
      void qc.invalidateQueries({ queryKey: ['state'] })
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-muted-foreground">Đang áp dụng</span>
          <span className="text-2xl font-semibold">{fmtSeconds(state.interval_sec)}</span>
        </div>
        <p className="text-sm text-muted-foreground">
          Session HRM hết hạn nếu không có request trong vài phút. Chu kỳ ngắn hơn thời gian đó thì session mới được giữ.
        </p>
      </Panel>

      <Panel title="Chọn nhanh">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {presets.map((p) => (
            <Button
              key={p.seconds}
              type="button"
              variant={n === p.seconds ? 'default' : 'outline'}
              className={cn('w-full')}
              onClick={() => setValue(String(p.seconds))}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </Panel>

      <Panel title="Tuỳ chỉnh" desc="Tối thiểu 10 giây, tối đa 86400 giây (24 giờ).">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-2">
            <Label htmlFor="interval">Số giây</Label>
            <Input id="interval" inputMode="numeric" className="w-36" value={value} onChange={(e) => setValue(e.target.value.trim())} />
          </div>
          <Actions>
            <Button disabled={!valid || save.isPending || n === state.interval_sec} onClick={() => save.mutate()}>
              Lưu chu kỳ
            </Button>
          </Actions>
        </div>
        {!valid && <p className="text-sm text-destructive">Nhập số nguyên từ 10 đến 86400.</p>}
      </Panel>
    </div>
  )
}
