import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Actions, Panel } from '@/components/settings/Panel'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { api } from '@/lib/api'

type Scope = 'logs' | 'attendance' | 'cookie'

const items: { scope: Scope; title: string; done: string; desc: string; confirm: string }[] = [
  {
    scope: 'logs',
    title: 'Xoá logs',
    done: 'Đã xoá logs',
    desc: 'Xoá toàn bộ sự kiện đã ghi (ping, check-in/out, đổi cài đặt).',
    confirm: 'Toàn bộ logs sẽ bị xoá và không khôi phục được.',
  },
  {
    scope: 'attendance',
    title: 'Xoá chấm công đã lưu',
    done: 'Đã xoá chấm công đã lưu',
    desc: 'Xoá bản sao chấm công lưu trong máy. Dữ liệu trên HRM không bị ảnh hưởng và sẽ được lấy lại khi bạn mở trang.',
    confirm: 'Bản sao chấm công trong máy sẽ bị xoá. Dữ liệu trên HRM vẫn còn.',
  },
  {
    scope: 'cookie',
    title: 'Xoá cookie HRM',
    done: 'Đã xoá cookie HRM, bot ngừng ping',
    desc: 'Xoá cookie đã lưu và dừng ping. Cần nhập lại cookie để tiếp tục giữ session.',
    confirm: 'Bot sẽ ngừng ping và không check-in/out được cho đến khi bạn nhập cookie mới.',
  },
]

/** Xoá từng loại dữ liệu, hoặc xoá hết và cài đặt lại từ đầu. */
export function DataSettings({ onReset }: { onReset?: () => void }) {
  const qc = useQueryClient()
  const nav = useNavigate()
  const [pending, setPending] = useState<Scope | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [password, setPassword] = useState('')

  const clear = useMutation({
    mutationFn: (s: Scope) => (s === 'logs' ? api.clearLogs() : s === 'attendance' ? api.clearAttendance() : api.clearCookie()),
    onSuccess: (_, s) => {
      toast.success(items.find((i) => i.scope === s)?.done)
      void qc.invalidateQueries()
    },
    onError: (e) => toast.error(e.message),
  })
  const reset = useMutation({
    mutationFn: () => api.resetAll(password),
    onSuccess: async () => {
      setResetOpen(false)
      onReset?.()
      qc.clear()
      toast.success('Đã xoá toàn bộ dữ liệu. Bắt đầu cài đặt lại.')
      nav('/', { replace: true })
      await qc.invalidateQueries()
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => setPassword(''),
  })
  const target = items.find((i) => i.scope === pending)

  return (
    <div className="space-y-4">
      <Panel title="Xoá từng loại dữ liệu" desc="Mỗi thao tác đều hỏi xác nhận trước khi xoá.">
        <ul className="-mx-1 divide-y">
          {items.map((i) => (
            <li key={i.scope} className="flex flex-wrap items-center justify-between gap-3 px-1 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-60">
                <div className="text-sm font-medium">{i.title}</div>
                <p className="text-sm text-muted-foreground">{i.desc}</p>
              </div>
              <Button variant="outline" disabled={clear.isPending} onClick={() => setPending(i.scope)}>
                Xoá
              </Button>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        tone="danger"
        title="Vùng nguy hiểm"
        desc="Xoá mật khẩu, cookie, cấu hình bot, logs và chấm công đã lưu, rồi quay về màn hình cài đặt lần đầu. Cần nhập mật khẩu để xác nhận."
      >
        <Actions>
          <Button variant="destructive" onClick={() => setResetOpen(true)}>
            Xoá hết và cài đặt lại
          </Button>
        </Actions>
      </Panel>
      <AlertDialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{target?.title}?</AlertDialogTitle>
            <AlertDialogDescription>{target?.confirm}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pending) clear.mutate(pending)
                setPending(null)
              }}
            >
              Xoá
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xoá toàn bộ dữ liệu?</AlertDialogTitle>
            <AlertDialogDescription>
              Mọi thứ sẽ bị xoá và không khôi phục được. Bạn sẽ phải cài đặt lại từ đầu, kể cả mật khẩu, bot Telegram và cookie.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reset-pw">Nhập mật khẩu để xác nhận</Label>
            <Input id="reset-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={!password || reset.isPending}
              onClick={(e) => {
                e.preventDefault() // giữ hộp thoại mở nếu mật khẩu sai
                reset.mutate()
              }}
            >
              Xoá toàn bộ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
