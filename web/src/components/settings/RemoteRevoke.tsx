import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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

/** Đăng xuất mọi thiết bị khỏi trang từ xa, dùng khi mất điện thoại hoặc nghi lộ link đăng nhập. */
export function RemoteRevoke() {
  const [open, setOpen] = useState(false)
  const revoke = useMutation({
    mutationFn: api.remoteRevoke,
    onSuccess: () => {
      toast.success('Đã đăng xuất mọi thiết bị khỏi trang từ xa')
      setOpen(false)
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <Panel
      title="Đăng xuất mọi thiết bị"
      desc="Huỷ mọi phiên đăng nhập trang từ xa, kể cả phiên đang chờ gia hạn bằng mật khẩu. Dùng khi mất điện thoại hoặc nghi lộ link đăng nhập."
    >
      <Actions>
        <Button type="button" variant="destructive" disabled={revoke.isPending} onClick={() => setOpen(true)}>
          Đăng xuất mọi thiết bị
        </Button>
      </Actions>

      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Đăng xuất mọi thiết bị?</AlertDialogTitle>
            <AlertDialogDescription>
              Mọi trình duyệt đang đăng nhập trang điều khiển từ xa sẽ bị đăng xuất ngay. Muốn vào lại phải lấy link mới bằng /login hoặc mã QR.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Giữ lại</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={revoke.isPending} onClick={() => revoke.mutate()}>
              Đăng xuất
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  )
}
