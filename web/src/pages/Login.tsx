import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { api } from '@/lib/api'
import { APP_NAME } from '@/lib/app'

export default function Login() {
  useDocumentTitle('Đăng nhập')
  const nav = useNavigate()
  const qc = useQueryClient()
  const [password, setPassword] = useState('')
  const setup = useQuery({ queryKey: ['setup'], queryFn: api.setupInfo, retry: false })
  const state = useQuery({ queryKey: ['state'], queryFn: api.state, retry: false })
  const login = useMutation({
    mutationFn: () => api.login(password),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['state'] })
      nav('/', { replace: true })
    },
    onSettled: () => setPassword(''),
  })
  if (state.data || (setup.data && !setup.data.password_set)) return <Navigate to="/" replace />

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-muted/60 to-background p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <div className="mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
            <Lock className="size-6" />
          </div>
          <h1 className="text-xl font-semibold">{APP_NAME}</h1>
          <p className="text-sm font-medium">Nhập mật khẩu để mở</p>
          <CardDescription>Dùng mật khẩu bạn đã tạo lúc cài đặt.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (password) login.mutate()
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="password">Mật khẩu</Label>
              <Input
                id="password"
                type="password"
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {login.error && <p className="text-sm text-destructive">{login.error.message}</p>}
            <Button type="submit" className="w-full" disabled={!password || login.isPending}>
              {login.isPending ? 'Đang mở…' : 'Mở'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}