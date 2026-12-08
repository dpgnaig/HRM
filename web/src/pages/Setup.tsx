import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, PartyPopper } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CookieSettings } from '@/components/settings/CookieSettings'
import { IntervalSettings, fmtSeconds } from '@/components/settings/IntervalSettings'
import { RedmineSettings } from '@/components/settings/RedmineSettings'
import { TelegramSettings } from '@/components/settings/TelegramSettings'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { api, type AppState } from '@/lib/api'
import { APP_NAME } from '@/lib/app'
import { setFinishing } from '@/lib/setup-flow'
import { cn } from '@/lib/utils'

const steps = ['Mật khẩu', 'Redmine', 'Telegram', 'Chu kỳ ping', 'Cookie HRM', 'Hoàn tất']

function Stepper({ step }: { step: number }) {
  return (
    <ol className="mb-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
      {steps.map((label, i) => (
        <li key={label} className={cn('flex items-center gap-2', i === step ? 'font-medium' : 'text-muted-foreground')}>
          <span
            className={cn(
              'flex size-6 items-center justify-center rounded-full border text-xs',
              i < step && 'border-primary bg-primary text-primary-foreground',
              i === step && 'border-primary',
            )}
          >
            {i < step ? <Check className="size-3.5" /> : i + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  )
}

/** Bước 1: tạo mật khẩu. Nếu web mở cho cả mạng, cần thêm mã cài đặt in trong log của server. */
function PasswordStep({ codeRequired, onDone }: { codeRequired: boolean; onDone: () => void }) {
  const qc = useQueryClient()
  const [code, setCode] = useState('')
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const mismatch = again !== '' && pw !== again
  const valid = pw.length >= 8 && pw === again && (!codeRequired || code.trim() !== '')

  const create = useMutation({
    mutationFn: () => api.setupPassword(pw, code.trim()),
    onSuccess: async () => {
      await qc.invalidateQueries()
      onDone()
    },
    onSettled: () => {
      setPw('')
      setAgain('')
    },
  })

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) create.mutate()
      }}
    >
      {codeRequired && (
        <div className="space-y-2">
          <Label htmlFor="code">Mã cài đặt</Label>
          <Input id="code" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
          <p className="text-sm text-muted-foreground">
            Server đang mở cho cả mạng nên cần mã này để chặn người khác cài đặt trước bạn. Xem dòng "MÃ CÀI ĐẶT" trong log của
            server (với systemd: <code>journalctl -u hrmgo</code>).
          </p>
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="pw">Mật khẩu đăng nhập (tối thiểu 8 ký tự)</Label>
        <Input id="pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="pw2">Nhập lại mật khẩu</Label>
        <Input id="pw2" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
        {mismatch && <p className="text-sm text-destructive">Hai mật khẩu chưa khớp.</p>}
      </div>
      {create.error && <p className="text-sm text-destructive">{create.error.message}</p>}
      <Button type="submit" disabled={!valid || create.isPending}>
        {create.isPending ? 'Đang tạo…' : 'Tạo mật khẩu'}
      </Button>
    </form>
  )
}

function Summary({ state }: { state: AppState }) {
  const rows: [string, string, boolean][] = [
    ['Mật khẩu', 'Đã tạo', true],
    ['Redmine', state.redmine.configured ? `${state.redmine.user}, key ${state.redmine.key_hint}` : 'Chưa có API key', state.redmine.configured],
    [
      'Bot Telegram',
      state.bot.configured ? `@${state.bot.username}${state.bot.chat_id ? `, chat ${state.bot.chat_id}` : ', chưa có chat ID'}` : 'Bỏ qua (thêm sau ở Cài đặt)',
      state.bot.configured && !!state.bot.chat_id,
    ],
    ['Chu kỳ ping', fmtSeconds(state.interval_sec), true],
    [
      'Cookie HRM',
      state.has_cookie ? `${state.name} (${state.employee_code}), đang ping tự động` : 'Chưa có, cần thêm ở Cài đặt để bắt đầu ping',
      state.has_cookie,
    ],
  ]
  return (
    <ul className="divide-y rounded-md border text-sm">
      {rows.map(([k, v, ok]) => (
        <li key={k} className="flex items-start justify-between gap-4 px-3 py-2">
          <span className="text-muted-foreground">{k}</span>
          <span className={cn('text-right font-medium', !ok && 'text-amber-600')}>{v}</span>
        </li>
      ))}
    </ul>
  )
}

/** Màn hình cài đặt lần đầu. Hiện khi chưa có mật khẩu, hoặc đã có mật khẩu nhưng chưa bấm Hoàn tất. */
export default function Setup() {
  useDocumentTitle('Cài đặt ban đầu')
  const nav = useNavigate()
  const qc = useQueryClient()
  const info = useQuery({ queryKey: ['setup'], queryFn: api.setupInfo, retry: false })
  const passwordSet = info.data?.password_set ?? false
  const state = useQuery({ queryKey: ['state'], queryFn: api.state, enabled: passwordSet, retry: false })
  const [step, setStep] = useState(passwordSet ? 1 : 0)
  const [done, setDone] = useState(false)

  // Hoàn tất: hiện màn hình thành công vài giây (chưa tải lại trạng thái để Gate không chuyển trang sớm), rồi vào trang chính.
  const finish = useMutation({
    mutationFn: api.finishSetup,
    onSuccess: () => {
      setFinishing(true)
      setDone(true)
    },
    onError: (e) => toast.error(e.message),
  })
  const enter = async () => {
    setFinishing(false)
    await qc.invalidateQueries()
    nav('/', { replace: true })
  }
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => void enter(), 3500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done])

  const titles = [
    ['Tạo mật khẩu', 'Mật khẩu bảo vệ giao diện web, nơi giữ cookie HRM và có nút check-in.'],
    ['API key Redmine', 'Bắt buộc. Dùng để xem task và log time ở Redmine. Bạn đổi được key này sau ở Cài đặt.'],
    ['Bot Telegram', 'Tuỳ chọn. Dùng để ra lệnh từ điện thoại và nhận thông báo khi session hết hạn.'],
    ['Chu kỳ ping', 'Bot ping HRM theo chu kỳ này để giữ session sống.'],
    ['Cookie HRM', 'Có cookie hợp lệ là bot tự ping theo chu kỳ đã chọn.'],
    ['Hoàn tất', 'Kiểm tra lại cấu hình. Mọi mục đều đổi được sau ở trang Cài đặt.'],
  ]

  if (done && state.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-muted/60 to-background p-4">
        <Card className="w-full max-w-md text-center">
          <CardContent className="space-y-5 py-10">
            <div className="mx-auto grid size-16 place-items-center rounded-full bg-green-500/15 text-green-600">
              <PartyPopper className="size-8" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold">Cài đặt thành công</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {state.data.has_cookie ? 'HRM đã bắt đầu ping tự động để giữ session cho bạn.' : 'Bạn có thể thêm cookie HRM ở Cài đặt để bắt đầu ping.'}
              </p>
            </div>
            <div className="text-left">
              <Summary state={state.data} />
            </div>
            <div className="space-y-2">
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full origin-left animate-[grow_3.5s_linear_forwards] rounded-full bg-primary" />
              </div>
              <p className="text-xs text-muted-foreground">Đang chuyển tới trang chính…</p>
            </div>
            <Button onClick={() => void enter()}>Vào ngay</Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-muted/60 to-background p-4">
      <div className="w-full max-w-2xl">
        <h1 className="mb-1 text-center text-2xl font-semibold">Cài đặt {APP_NAME}</h1>
        <p className="mb-6 text-center text-sm text-muted-foreground">Làm lần lượt từng bước, chỉ mất vài phút.</p>
        <Stepper step={step} />
        <Card>
          <CardHeader>
            <CardTitle>
              Bước {step + 1}/{steps.length}: {titles[step][0]}
            </CardTitle>
            <CardDescription>{titles[step][1]}</CardDescription>
          </CardHeader>
          <CardContent>
            {step === 0 && <PasswordStep codeRequired={info.data?.setup_code_required ?? false} onDone={() => setStep(1)} />}
            {step > 0 && !state.data && <p className="text-sm text-muted-foreground">Đang tải…</p>}
            {step === 1 && state.data && <RedmineSettings />}
            {step === 2 && state.data && <TelegramSettings />}
            {step === 3 && state.data && <IntervalSettings />}
            {step === 4 && state.data && <CookieSettings />}
            {step === 5 && state.data && <Summary state={state.data} />}
          </CardContent>
          {step > 0 && (
            <CardFooter className="justify-between">
              <Button variant="outline" disabled={step <= 1} onClick={() => setStep(step - 1)}>
                Quay lại
              </Button>
              {step < 5 ? (
                <Button
                  variant={step === 2 || step === 4 ? 'outline' : 'default'}
                  disabled={step === 1 && !state.data?.redmine.configured}
                  onClick={() => setStep(step + 1)}
                >
                  {step === 2 && !state.data?.bot.configured ? 'Bỏ qua' : step === 4 && !state.data?.has_cookie ? 'Bỏ qua' : 'Tiếp tục'}
                </Button>
              ) : (
                <Button disabled={finish.isPending || !state.data?.redmine.configured} onClick={() => finish.mutate()}>
                  Hoàn tất
                </Button>
              )}
            </CardFooter>
          )}
        </Card>
      </div>
    </div>
  )
}