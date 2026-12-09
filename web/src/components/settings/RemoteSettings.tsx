import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Actions, Panel } from '@/components/settings/Panel'
import { RemoteQr } from '@/components/settings/RemoteQr'
import { RemoteRevoke } from '@/components/settings/RemoteRevoke'
import { api } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useAppState } from '@/hooks/useAppState'

/**
 * Điều khiển từ xa: hrmgo chủ động gọi RA trang Next.js trên Vercel (HTTPS), nên không cần mở cổng hay tunnel.
 * Trang đó giữ lệnh chờ và ảnh chụp trạng thái; đăng nhập trang bằng lệnh /login của bot Telegram.
 */
export function RemoteSettings() {
  const state = useAppState()
  const qc = useQueryClient()
  const [url, setUrl] = useState(state.remote.url)
  const [secret, setSecret] = useState('')
  const [enabled, setEnabled] = useState(state.remote.enabled)

  // Làm mới tình trạng kết nối khi đang mở tab này.
  useQuery({
    queryKey: ['state'],
    queryFn: api.state,
    refetchInterval: 5000,
  })

  const r = state.remote
  const urlChanged = url.trim().replace(/\/+$/, '') !== r.url
  const needSecret = !r.has_secret
  const dirty = urlChanged || secret.trim() !== '' || enabled !== r.enabled
  const canSave = url.trim() !== '' && (secret.trim() !== '' || !needSecret)
  const refresh = () => void qc.invalidateQueries({ queryKey: ['state'] })

  const save = useMutation({
    mutationFn: () => api.saveRemote(url.trim(), secret.trim(), enabled),
    onSuccess: () => {
      toast.success(enabled ? 'Đã lưu và bật điều khiển từ xa' : 'Đã lưu cấu hình (đang tắt)')
      setSecret('')
      refresh()
    },
    onError: (e) => toast.error(e.message),
  })
  const test = useMutation({
    mutationFn: api.testRemote,
    onSuccess: () => toast.success('Kết nối được: địa chỉ và mã bí mật đều đúng'),
    onError: (e) => toast.error(e.message),
  })
  const clear = useMutation({
    mutationFn: api.clearRemote,
    onSuccess: () => {
      toast.success('Đã gỡ cấu hình điều khiển từ xa')
      setUrl('')
      setSecret('')
      setEnabled(false)
      refresh()
    },
    onError: (e) => toast.error(e.message),
  })

  const badge = !r.enabled ? (
    <Badge variant="outline">Đang tắt</Badge>
  ) : r.connected ? (
    <Badge variant="secondary">Đã kết nối{r.active ? ' · có người đang mở trang' : ''}</Badge>
  ) : (
    <Badge variant="destructive">Chưa kết nối</Badge>
  )

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (canSave && dirty) save.mutate()
      }}
    >
      <Panel title="Tình trạng">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {badge}
          {r.last_sync && <span className="text-muted-foreground">Đồng bộ lần cuối {fmtDateTime(r.last_sync)}</span>}
        </div>
        {r.enabled && r.last_error && <p className="text-sm text-destructive">{r.last_error}</p>}
      </Panel>

      <Panel
        title="Trang điều khiển từ xa"
        desc="Địa chỉ trang Next.js đã deploy lên Vercel và mã bí mật dùng chung (AGENT_SECRET trên Vercel)."
      >
        <div className="space-y-2">
          <Label htmlFor="remote-url">Địa chỉ trang</Label>
          <Input
            id="remote-url"
            inputMode="url"
            placeholder="https://ten-project.vercel.app"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="remote-secret">Mã bí mật (AGENT_SECRET)</Label>
          <Input
            id="remote-secret"
            type="password"
            autoComplete="off"
            placeholder={r.has_secret ? `Đã lưu (${r.secret_hint}). Để trống để giữ nguyên` : 'Dán AGENT_SECRET'}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Bật điều khiển từ xa
        </label>
        <Actions>
          {r.url && (
            <Button type="button" variant="ghost" disabled={clear.isPending} onClick={() => clear.mutate()}>
              Gỡ cấu hình
            </Button>
          )}
          <Button type="button" variant="outline" disabled={!r.has_secret || dirty || test.isPending} onClick={() => test.mutate()}>
            Kiểm tra kết nối
          </Button>
          <Button type="submit" disabled={!canSave || !dirty || save.isPending}>
            Lưu
          </Button>
        </Actions>
      </Panel>

      {r.enabled && r.has_secret && <RemoteQr disabled={dirty} />}

      {r.has_secret && <RemoteRevoke />}

      <Panel title="Cách dùng">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Lưu cấu hình ở trên và bật.</li>
          <li>
            Gửi <code>/login</code> cho bot Telegram, hoặc bấm Tạo mã QR ở trên rồi quét bằng điện thoại, để nhận link đăng nhập dùng một lần
            (hết hạn sau 3 phút).
          </li>
          <li>Mở link trên điện thoại hoặc máy khác, bấm Đăng nhập. Trang cho phép check-in, check-out và xem trạng thái.</li>
          <li>
            Đăng nhập tự gia hạn 30 ngày mỗi lần mở trang. Bỏ không mở quá 30 ngày thì trong 30 ngày tiếp theo trang chỉ hỏi mật khẩu hrmgo (mật khẩu giao diện này) để gia hạn;
            quá thời hạn đó phải lấy link mới.
          </li>
          <li>
            Mất điện thoại hoặc nghi lộ link đăng nhập: bấm Đăng xuất mọi thiết bị ở trên hoặc gửi <code>/logout_all</code> cho bot. Mọi phiên bị huỷ, kể cả
            phiên đang chờ gia hạn bằng mật khẩu.
          </li>
          <li>Máy chạy hrmgo cần bật và đang giữ session HRM. Trang không mở thì hrmgo hỏi lệnh mỗi 20 giây, đang mở thì mỗi 2 giây.</li>
        </ol>
      </Panel>
    </form>
  )
}
