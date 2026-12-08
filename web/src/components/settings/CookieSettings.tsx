import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Actions, Panel } from '@/components/settings/Panel'
import { api } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useAppState } from '@/hooks/useAppState'

/** Đặt hoặc đổi cookie HRM. Có cookie hợp lệ là bot tự ping theo chu kỳ đã cấu hình. */
export function CookieSettings() {
  const state = useAppState()
  const qc = useQueryClient()
  const [value, setValue] = useState('')
  const expired = state.session?.state === 'expired'

  const save = useMutation({
    mutationFn: () => api.setCookie(value),
    onSuccess: (r) => {
      toast.success(`Đã lưu cookie cho ${r.name} (${r.employee_code}), bắt đầu ping`)
      void qc.invalidateQueries()
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => setValue(''), // không giữ cookie trong bộ nhớ trang sau khi gọi
  })

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) save.mutate()
      }}
    >
      <Panel title="Trạng thái hiện tại">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {!state.has_cookie ? (
            <Badge variant="outline">Chưa có cookie</Badge>
          ) : expired ? (
            <Badge variant="destructive">Hết hạn lúc {fmtDateTime(state.session?.expired_at)}</Badge>
          ) : (
            <Badge variant="secondary">Đang ping</Badge>
          )}
          {state.has_cookie && state.name && (
            <span className="text-muted-foreground">
              {state.name}
              {state.employee_code ? ` (${state.employee_code})` : ''}
            </span>
          )}
        </div>
      </Panel>

      <Panel title="Cookie mới" desc="Dán cookie vào đây. Cookie được kiểm tra với HRM trước khi lưu và được mã hoá khi lưu.">
        <div className="space-y-2">
          <Label htmlFor="cookie" className="sr-only">
            Cookie HRM
          </Label>
          <Textarea
            id="cookie"
            rows={4}
            spellCheck={false}
            autoComplete="off"
            placeholder="HRM-EXTREMEVN=...; csrfToken=..."
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="font-mono text-xs"
          />
        </div>
        <Actions>
          <Button type="submit" disabled={!value.trim() || save.isPending}>
            {save.isPending ? 'Đang kiểm tra…' : 'Lưu cookie'}
          </Button>
        </Actions>
      </Panel>

      <Panel title="Cách lấy cookie">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Đăng nhập hrm.extremevn.vn bằng Google.</li>
          <li>Mở DevTools (F12), vào Application, rồi Cookies.</li>
          <li>
            Copy giá trị <code className="rounded bg-muted px-1">HRM-EXTREMEVN</code> và <code className="rounded bg-muted px-1">csrfToken</code>.
          </li>
          <li>
            Ghép thành một dòng: <code className="rounded bg-muted px-1">HRM-EXTREMEVN=...; csrfToken=...</code>
          </li>
        </ol>
      </Panel>
    </form>
  )
}
