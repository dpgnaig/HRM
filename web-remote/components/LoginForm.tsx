'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, KeyRound, LoaderCircle, Send, ShieldCheck, TriangleAlert } from 'lucide-react'
import { api } from '@/components/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

/** Mã đăng nhập nằm ở phần # của link (/login#<mã>) nên không gửi tới máy chủ khi mở link và bản xem trước link của Telegram không dùng hết mã. */
const COOLDOWN_SEC = 30 // đủ lâu để link kịp tới, đủ ngắn để bấm lại nếu cần
const POLL_MS = 1500
const POLL_MAX_MS = 60_000

/** token: mở từ link /login#<mã>; renew: phiên hết hạn nhưng gia hạn được bằng mật khẩu hrmgo; link: xin link qua Telegram. */
type Mode = 'loading' | 'token' | 'renew' | 'link'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Lỗi không xác định')

export function LoginForm() {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>('loading')
  const [token, setToken] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [sent, setSent] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval>>(undefined)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      clearInterval(timer.current)
    }
  }, [])

  useEffect(() => {
    const t = decodeURIComponent(window.location.hash.slice(1))
    if (t) {
      setToken(t)
      setMode('token')
      history.replaceState(null, '', '/login') // bỏ mã khỏi thanh địa chỉ và lịch sử
      return
    }
    let off = false
    // Đã lấy mã từ link thì giữ nguyên (effect có thể chạy lại khi phần # đã bị xoá).
    const pick = (next: Mode) => setMode((m) => (m === 'token' ? m : next))
    api.session().then(
      (s) => {
        if (off) return
        if (s.state === 'valid') router.replace('/')
        else pick(s.state === 'renewable' ? 'renew' : 'link')
      },
      () => {
        if (!off) pick('link')
      },
    )
    return () => {
      off = true
    }
  }, [router])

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
      setError(msg(e))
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
      setError(msg(e))
      setBusy(false)
    }
  }

  /** Gửi mật khẩu (server niêm phong trước khi đưa vào hàng đợi) rồi chờ hrmgo kiểm tra, tối đa một phút. */
  async function renew() {
    setBusy(true)
    setError('')
    try {
      await api.renew(password)
      setPassword('')
      const until = Date.now() + POLL_MAX_MS
      while (Date.now() < until) {
        await sleep(POLL_MS)
        if (!alive.current) return
        const r = await api.renewStatus()
        if (r.state === 'ok') {
          router.replace('/')
          return
        }
        if (r.state === 'error') throw new Error(r.message || 'Gia hạn thất bại')
      }
      throw new Error('hrmgo chưa trả lời. Kiểm tra máy chạy hrmgo còn bật và đã bật điều khiển từ xa, rồi thử lại')
    } catch (e) {
      if (!alive.current) return
      setError(msg(e))
      setBusy(false)
    }
  }

  const desc =
    mode === 'token'
      ? 'Bấm để đăng nhập. Link chỉ dùng được một lần.'
      : mode === 'renew'
        ? 'Phiên đăng nhập đã hết hạn. Nhập mật khẩu hrmgo (mật khẩu giao diện web) để gia hạn thêm 30 ngày.'
        : 'Bấm nút dưới đây, link đăng nhập (dùng một lần, hết hạn sau 3 phút) sẽ được gửi vào Telegram của bạn.'

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-[max(1rem,env(safe-area-inset-top))]">
      <Card className="w-full max-w-sm motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:slide-in-from-bottom-4 motion-safe:duration-500">
        <CardHeader className="justify-items-center text-center">
          <span className="mb-1 grid size-12 place-items-center rounded-xl bg-muted text-foreground">
            {mode === 'renew' ? <KeyRound className="size-6" /> : <ShieldCheck className="size-6" />}
          </span>
          <CardTitle className="text-xl">HRM từ xa</CardTitle>
          {mode !== 'loading' && <CardDescription>{desc}</CardDescription>}
        </CardHeader>
        <CardContent className="grid gap-4">
          {mode === 'loading' && (
            <div className="grid place-items-center py-4 text-muted-foreground">
              <LoaderCircle className="size-5 motion-safe:animate-spin" aria-label="Đang kiểm tra phiên đăng nhập" />
            </div>
          )}
          {mode === 'token' && (
            <Button className="h-11 w-full" disabled={busy} onClick={submit}>
              {busy && <LoaderCircle className="motion-safe:animate-spin" />}
              {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
            </Button>
          )}
          {mode === 'renew' && (
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                if (!busy && password !== '') void renew()
              }}
            >
              <label htmlFor="renew-password" className="text-sm font-medium">
                Mật khẩu hrmgo
              </label>
              <input
                id="renew-password"
                type="password"
                autoComplete="current-password"
                autoFocus
                disabled={busy}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11 w-full rounded-lg border border-input bg-transparent px-3 text-base outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
              />
              <Button type="submit" className="h-11 w-full" disabled={busy || password === ''}>
                {busy ? <LoaderCircle className="motion-safe:animate-spin" /> : <KeyRound />}
                {busy ? 'Đang chờ hrmgo kiểm tra…' : 'Gia hạn đăng nhập'}
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                Mật khẩu được mã hoá trước khi gửi tới hrmgo. Hoặc{' '}
                <button
                  type="button"
                  className="underline underline-offset-2 hover:text-foreground"
                  disabled={busy}
                  onClick={() => {
                    setError('')
                    setMode('link')
                  }}
                >
                  đăng nhập bằng link Telegram
                </button>
                .
              </p>
            </form>
          )}
          {mode === 'link' && (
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
                Hoặc gửi <code className="rounded-md bg-muted px-1.5 py-0.5 text-[0.9em] text-foreground">/login</code> cho bot Telegram,
                hoặc quét mã QR trong cài đặt hrmgo.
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
