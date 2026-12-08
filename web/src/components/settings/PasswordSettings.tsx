import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Actions, Panel } from '@/components/settings/Panel'
import { api } from '@/lib/api'

export function PasswordSettings() {
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const mismatch = again !== '' && next !== again
  const valid = cur !== '' && next.length >= 8 && next === again

  const change = useMutation({
    mutationFn: () => api.changePassword(cur, next),
    onSuccess: () => {
      toast.success('Đã đổi mật khẩu. Các phiên đăng nhập khác bị đăng xuất.')
      setCur('')
      setNext('')
      setAgain('')
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) change.mutate()
      }}
    >
      <Panel title="Đổi mật khẩu" desc="Sau khi đổi, các thiết bị khác phải đăng nhập lại.">
        <div className="space-y-2">
          <Label htmlFor="cur">Mật khẩu hiện tại</Label>
          <Input id="cur" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="next">Mật khẩu mới</Label>
            <Input id="next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
            <p className="text-xs text-muted-foreground">Tối thiểu 8 ký tự.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="again">Nhập lại mật khẩu mới</Label>
            <Input id="again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
            {mismatch && <p className="text-xs text-destructive">Hai mật khẩu chưa khớp.</p>}
          </div>
        </div>
        <Actions>
          <Button type="submit" disabled={!valid || change.isPending}>
            Đổi mật khẩu
          </Button>
        </Actions>
      </Panel>
    </form>
  )
}
