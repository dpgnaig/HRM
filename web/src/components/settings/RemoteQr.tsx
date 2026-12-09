import { useEffect, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { encode } from 'uqr'
import { Button } from '@/components/ui/button'
import { Actions, Panel } from '@/components/settings/Panel'
import { api } from '@/lib/api'

const QUIET = 4 // vùng trắng quanh mã (ô), theo chuẩn QR

/** Vẽ mã QR bằng SVG: nền trắng, mỗi ô đen là một hình vuông. Luôn đen trên trắng để máy quét đọc được cả ở chế độ tối. */
function QrSvg({ text }: { text: string }) {
  const { d, size } = useMemo(() => {
    const qr = encode(text, { ecc: 'M' })
    let d = ''
    qr.data.forEach((row, y) =>
      row.forEach((on, x) => {
        if (on) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`
      }),
    )
    return { d, size: qr.size + QUIET * 2 }
  }, [text])
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="size-56 rounded-md"
      shapeRendering="crispEdges"
      role="img"
      aria-label="Mã QR đăng nhập trang điều khiển từ xa"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  )
}

/** Tạo link đăng nhập dùng một lần và hiện thành mã QR để quét bằng điện thoại, không cần qua Telegram. */
export function RemoteQr({ disabled }: { disabled: boolean }) {
  const [link, setLink] = useState<{ url: string; until: number } | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!link) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [link])

  const left = link ? Math.max(0, Math.ceil((link.until - now) / 1000)) : 0
  const shown = link && left > 0 ? link : null

  const create = useMutation({
    mutationFn: api.remoteLoginLink,
    onSuccess: (r) => {
      const t = Date.now()
      setNow(t)
      setLink({ url: r.url, until: t + r.expires_in * 1000 })
    },
    onError: (e) => toast.error(e.message),
  })

  async function copy() {
    if (!shown) return
    try {
      await navigator.clipboard.writeText(shown.url)
      toast.success('Đã chép link')
    } catch {
      // navigator.clipboard chỉ có trên HTTPS hoặc localhost.
      toast.error('Trình duyệt không cho chép link ở đây. Hãy quét mã QR')
    }
  }

  return (
    <Panel title="Đăng nhập bằng mã QR" desc="Tạo link đăng nhập dùng một lần (hết hạn sau 3 phút) rồi quét bằng điện thoại, không cần qua Telegram.">
      {shown && (
        <div className="flex flex-col items-center gap-2">
          <div className="rounded-lg bg-white p-2 shadow-sm">
            <QrSvg text={shown.url} />
          </div>
          <p className="text-sm text-muted-foreground">Hết hạn sau {left}s · chỉ dùng được một lần</p>
          <p className="text-center text-xs text-muted-foreground">
            Đừng chụp mã này gửi cho người khác: ai quét được trước là đăng nhập được.
          </p>
        </div>
      )}
      <Actions>
        {shown && (
          <>
            <Button type="button" variant="ghost" onClick={() => setLink(null)}>
              Ẩn
            </Button>
            <Button type="button" variant="outline" onClick={copy}>
              Chép link
            </Button>
          </>
        )}
        <Button type="button" disabled={disabled || create.isPending} onClick={() => create.mutate()}>
          {create.isPending ? 'Đang tạo…' : shown ? 'Tạo mã mới' : 'Tạo mã QR'}
        </Button>
      </Actions>
      {disabled && <p className="text-xs text-muted-foreground">Lưu thay đổi ở trên trước khi tạo mã.</p>}
    </Panel>
  )
}
