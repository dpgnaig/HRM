'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, LoaderCircle, Send, ShieldCheck, TriangleAlert } from 'lucide-react'
import { api } from '@/components/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

/** Mã đăng nhập nằm ở phần # của link (/login#<mã>) nên không gửi tới máy chủ khi mở link và bản xem trước link của Telegram không dùng hết mã. */
const COOLDOWN_SEC = 30 // đủ lâu để link kịp tới, đủ ngắn để bấm lại nếu cần

export function LoginForm() {
  const router = useRouter()
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [sent, setSent] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval>>(undefined)

  useEffect(() => () => clearInterval(timer.current), [])

  useEffect(() => {
    const t = decodeURIComponent(window.location.hash.slice(1))
    if (t) {
      setToken(t)
      history.replaceState(null, '', '/login') // bỏ mã khỏi thanh địa chỉ và lịch sử
    }
  }, [])

  /** Nhờ hrmgo gửi link đăng nhập vào Telegram. Link không bao giờ hiện trên trang này. */
  async function ask() {
    setAsking(true)
    setError('')
    try {
      await api.requestLogin()
      setSent(true)
      setCooldown(COOLDOWN_SEC)
      clearInterval(timer.current)
      timer.current = setInterval(() => setCooldown((c) => (c <= 1 ? (clearInterval(timer.current), 0) : c - 1)), 1000)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi không xác định')
    } finally {
      setAsking(false)
    }
  }

  async function submit() {
    setBusy(true)
    setError('')
    try {
      await api.login(token)
      router.replace('/')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi không xác định')
      setBusy(false)
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-[max(1rem,env(safe-area-inset-top))]">
      <Card className="w-full max-w-sm motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:slide-in-from-bottom-4 motion-safe:duration-500">
        <CardHeader className="justify-items-center text-center">
          <span className="mb-1 grid size-12 place-items-center rounded-xl bg-muted text-foreground">
            <ShieldCheck className="size-6" />
          </span>
          <CardTitle className="text-xl">HRM từ xa</CardTitle>
          <CardDescription>
            {token
              ? 'Bấm để đăng nhập. Link chỉ dùng được một lần.'
              : 'Bấm nút dưới đây, link đăng nhập (dùng một lần, hết hạn sau 3 phút) sẽ được gửi vào Telegram của bạn.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {token ? (
            <Button className="h-11 w-full" disabled={busy} onClick={submit}>
              {busy && <LoaderCircle className="motion-safe:animate-spin" />}
              {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
            </Button>
          ) : (
            <>
              <Button className="h-11 w-full" disabled={asking || cooldown > 0} onClick={ask}>
                {asking ? <LoaderCircle className="motion-safe:animate-spin" /> : <Send />}
                {asking ? 'Đang gửi yêu cầu…' : cooldown > 0 ? `Gửi lại sau ${cooldown}s` : sent ? 'Gửi lại link' : 'Gửi link qua Telegram'}
              </Button>
              {sent && (
                <Alert className="border-emerald-500/40 bg-emerald-500/10 text-emerald-800 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 dark:text-emerald-300">
                  <CircleCheck />
                  <AlertDescription className="text-emerald-800 dark:text-emerald-300">
                    Đã gửi yêu cầu. Mở Telegram, link sẽ tới trong khoảng 20 giây (tối đa vài chục giây nếu máy chạy hrmgo đang rảnh).
                  </AlertDescription>
                </Alert>
              )}
              <p className="text-center text-xs text-muted-foreground">
                Hoặc gửi <code className="rounded-md bg-muted px-1.5 py-0.5 text-[0.9em] text-foreground">/login</code> cho bot Telegram.
              </p>
            </>
          )}
          {error && (
            <Alert variant="destructive" className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2">
              <TriangleAlert />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </main>
  )
}