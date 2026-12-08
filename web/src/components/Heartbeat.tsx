import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { HeartPulse } from 'lucide-react'
import type { AppState } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useSettings } from '@/lib/settings-context'
import { cn } from '@/lib/utils'

/** "2026-12-07T15:17:45+07:00" -> "15:17:45". */
function clock(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('vi-VN', { hour12: false })
}

/** 83 -> "1:23", 3700 -> "1:01:40". */
function mmss(sec: number): string {
  const s = Math.max(0, Math.ceil(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

// Đường điện tâm đồ: phẳng, một nhịp, rồi phẳng. viewBox 64x24.
const BEAT = 'M0 12 H16 L20 12 L24 4 L29 20 L34 7 L37 12 H64'
const FLAT = 'M0 12 H64'

/** Đồng hồ 1 giây, chỉ chạy khi enabled để không đánh thức React khi không cần. */
function useNow(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!enabled) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [enabled])
  return now
}

/**
 * Nhịp tim của phiên HRM, đặt ở header. Cùng kiểu viên thuốc với SystemMonitor: nền trung tính, chỉ icon
 * và đường ECG đổi màu theo trạng thái (xanh đang ping, đỏ hết hạn, vàng chưa có cookie).
 * Đang ping thì đếm ngược tới lần ping tiếp theo. Bấm khi không ổn để mở Cài đặt, mục Cookie.
 */
export function Heartbeat({ state, className }: { state: AppState; className?: string }) {
  const { open } = useSettings()
  const qc = useQueryClient()
  const expired = state.session?.state === 'expired'
  const kind = !state.has_cookie ? 'none' : expired ? 'expired' : 'alive'
  const last = state.session?.last_ok
  const nextMs = state.session?.next_ping ? new Date(state.session.next_ping).getTime() : NaN
  const counting = kind === 'alive' && !Number.isNaN(nextMs)
  const now = useNow(counting)
  const remaining = counting ? (nextMs - now) / 1000 : NaN
  const overdue = counting && remaining <= 0
  const total = state.interval_sec > 0 ? state.interval_sec : NaN
  const progress = counting && !overdue && total > 0 ? Math.min(100, Math.max(0, (1 - remaining / total) * 100)) : overdue ? 100 : 0

  // Quá giờ ping thì lấy lại trạng thái để có mốc mới và giờ ping thành công. Lặp lại mỗi 3 giây tới khi server cập nhật.
  useEffect(() => {
    if (!overdue) return
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: ['state'] }), 3000)
    return () => clearInterval(t)
  }, [overdue, qc])

  const view = {
    alive: {
      title: 'Đang ping',
      sub: counting ? (overdue ? 'đang ping...' : `lần tới sau ${mmss(remaining)}`) : `mỗi ${state.session?.interval ?? ''}`,
      tone: '',
      icon: 'text-green-600',
      stroke: 'stroke-green-500',
    },
    expired: { title: 'Session hết hạn', sub: 'bấm để đổi cookie', tone: 'border-red-500/40 bg-red-500/10 text-red-700', icon: 'text-red-600', stroke: 'stroke-red-500' },
    none: { title: 'Chưa có cookie', sub: 'bấm để thêm cookie', tone: 'border-amber-500/40 bg-amber-500/10 text-amber-700', icon: 'text-amber-600', stroke: 'stroke-amber-500' },
  }[kind]

  return (
    <button
      type="button"
      onClick={() => kind !== 'alive' && open('cookie')}
      title={kind === 'alive' ? `Ping gần nhất: ${last ? fmtDateTime(last) : 'chưa có'}${counting ? `, ping tiếp theo lúc ${clock(state.session?.next_ping)}` : ''}` : view.title}
      aria-label={`${view.title}, ${view.sub}`}
      className={cn(
        'relative flex items-center gap-2.5 overflow-hidden rounded-full border bg-card py-1.5 pr-4 pl-3',
        view.tone,
        kind === 'alive' && 'cursor-default',
        className,
      )}
    >
      {/* key đổi theo lần ping gần nhất nên trái tim đập lại (animate.css heartBeat) mỗi khi có ping mới */}
      <HeartPulse key={kind === 'alive' ? (last ?? 'start') : kind} className={cn('size-5 shrink-0', view.icon, kind === 'alive' && 'animated heartBeat')} aria-hidden />

      <svg viewBox="0 0 64 24" className="hidden h-6 w-12 shrink-0 sm:block" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {kind === 'alive' ? (
          <>
            <path d={BEAT} pathLength={100} className={cn(view.stroke, 'opacity-25')} />
            <path d={BEAT} pathLength={100} className={cn(view.stroke, 'ecg-run')} />
          </>
        ) : (
          <path d={FLAT} pathLength={100} className={view.stroke} strokeDasharray={kind === 'none' ? '4 5' : undefined} />
        )}
      </svg>

      <span className="hidden text-left leading-tight md:block">
        <span className="block text-xs font-semibold">{view.title}</span>
        <span className={cn('block text-[11px] tabular-nums', kind === 'alive' ? 'text-muted-foreground' : 'opacity-80')}>{view.sub}</span>
      </span>
      {/* Mobile không đủ chỗ cho chữ nên chỉ hiện số đếm ngược */}
      {counting && !overdue && <span className="text-xs font-medium tabular-nums md:hidden">{mmss(remaining)}</span>}

      {counting && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-muted" aria-hidden><span className="block h-full bg-green-500 transition-[width] duration-1000 ease-linear" style={{ width: `${progress}%` }} /></span>}
    </button>
  )
}
