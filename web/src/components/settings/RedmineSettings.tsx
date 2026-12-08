import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import { Actions, Panel } from '@/components/settings/Panel'
import { api } from '@/lib/api'
import { useAppState } from '@/hooks/useAppState'

/** API key và địa chỉ Redmine, dùng để xem task và log time. Dùng ở màn hình cài đặt và trang Cài đặt. */
export function RedmineSettings() {
  const { redmine } = useAppState()
  const qc = useQueryClient()
  const [url, setUrl] = useState(redmine.url)
  const [key, setKey] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)

  const urlChanged = url.trim().replace(/\/+$/, '') !== redmine.url
  // Giữ key đã lưu chỉ khi địa chỉ không đổi; đổi địa chỉ thì phải nhập lại key (không gửi key cũ sang máy chủ khác).
  const needKey = !redmine.configured || urlChanged
  const canSave = url.trim() !== '' && (key.trim() !== '' || !needKey)
  const dirty = key.trim() !== '' || urlChanged

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['state'] })
    void qc.invalidateQueries({ queryKey: ['rm'] })
  }

  const save = useMutation({
    mutationFn: () => api.saveRedmine(url.trim(), key.trim()),
    onSuccess: (r) => {
      toast.success(`Đã lưu API key Redmine cho ${r.user}`)
      setKey('') // không giữ key trong bộ nhớ trang sau khi lưu
      refresh()
    },
    onError: (e) => toast.error(e.message),
  })
  const clear = useMutation({
    mutationFn: api.clearRedmine,
    onSuccess: () => {
      toast.success('Đã gỡ cấu hình Redmine')
      setKey('')
      refresh()
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (canSave && dirty) save.mutate()
      }}
    >
      <Panel title="Trạng thái hiện tại">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {redmine.configured ? <Badge variant="secondary">Đã cấu hình</Badge> : <Badge variant="outline">Chưa có API key</Badge>}
          {redmine.configured && (
            <span className="text-muted-foreground">
              {redmine.user} · {redmine.key_hint}
            </span>
          )}
        </div>
      </Panel>

      <Panel title="Kết nối Redmine" desc="API key được kiểm tra với Redmine trước khi lưu và được mã hoá khi lưu.">
        <div className="space-y-2">
          <Label htmlFor="rm-url">Địa chỉ Redmine</Label>
          <Input id="rm-url" inputMode="url" autoComplete="off" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="rm-key">API key</Label>
          <Input
            id="rm-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={redmine.configured && !urlChanged ? `${redmine.key_hint} (đã lưu, nhập để thay)` : 'dán API key'}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          {redmine.configured && urlChanged && <p className="text-xs text-amber-600">Đổi địa chỉ thì cần nhập lại API key.</p>}
        </div>
        <Actions className="justify-between">
          {redmine.configured ? (
            <Button type="button" variant="destructive" onClick={() => setConfirmClear(true)}>
              Gỡ key
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" disabled={!canSave || !dirty || save.isPending}>
            {save.isPending ? 'Đang kiểm tra…' : redmine.configured ? 'Đổi key' : 'Lưu key'}
          </Button>
        </Actions>
      </Panel>

      <Panel title="Cách lấy API key">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Đăng nhập Redmine, mở My account (góc trên bên phải).</li>
          <li>
            Ở cột bên phải, mục <span className="font-medium text-foreground">API access key</span>, bấm Show.
          </li>
          <li>Copy key rồi dán vào ô trên.</li>
        </ol>
      </Panel>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Gỡ API key Redmine?</AlertDialogTitle>
            <AlertDialogDescription>Trang Log time sẽ không dùng được cho đến khi bạn nhập API key mới.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Giữ lại</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => clear.mutate()}>
              Gỡ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}
