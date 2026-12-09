'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { api, ApiError } from '@/components/api'
import { AppContext, type AppState } from '@/components/app-context'
import { BottomNav } from '@/components/BottomNav'
import { PageSkeleton } from '@/components/PageSkeleton'
import type { Action, Snapshot } from '@/lib/types'

const POLL_MS = 4000
const RESULT_POLL_MS = 1500
const RESULT_TIMEOUT_MS = 60_000

const LABEL: Record<Action, string> = {
  checkin: 'check-in',
  checkout: 'check-out',
  refresh: 'làm mới',
  'schedule.save': 'lưu lịch hẹn',
  'schedule.delete': 'xoá lịch hẹn',
  logtime: 'log time',
  'logtime.delete': 'xoá time entry',
}

/** Giữ trạng thái dùng chung cho mọi tab: polling snapshot, đồng hồ, gửi lệnh. Layout không bị dựng lại khi đổi tab. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [skew, setSkew] = useState(0)
  const [tick, setTick] = useState(() => Date.now())
  const [busy, setBusy] = useState<Action | null>(null)
  const [netError, setNetError] = useState('')
  const [lastError, setLastError] = useState('')
  const busyRef = useRef(false)
  const pollTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const lateTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const refresh = useCallback(async () => {
    try {
      const r = await api.state()
      setSnap(r.snapshot)
      setSkew(r.now - Date.now())
      setNetError('')
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        router.replace('/login')
        return
      }
      setNetError(e instanceof Error ? e.message : 'Lỗi không xác định')
    } finally {
      setLoaded(true)
    }
  }, [router])

  // Hỏi trạng thái định kỳ, dừng khi tab trình duyệt bị ẩn (đỡ tốn lệnh Redis và không báo "có người xem" khi không ai xem).
  useEffect(() => {
    let stop = false
    const loop = async () => {
      if (stop) return
      if (document.visibilityState === 'visible') await refresh()
      if (!stop) pollTimer.current = setTimeout(loop, POLL_MS)
    }
    void loop()
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        clearTimeout(pollTimer.current)
        void loop()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stop = true
      clearTimeout(pollTimer.current)
      clearTimeout(lateTimer.current)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const run = useCallback(
    async (action: Action, payload?: unknown): Promise<boolean> => {
      if (busyRef.current) return false
      busyRef.current = true
      setBusy(action)
      setLastError('')
      const tid = toast.loading('Đã gửi lệnh, đang chờ máy chạy hrmgo xử lý…')
      let ok = false
      try {
        const { id } = await api.command(action, payload)
        const deadline = Date.now() + RESULT_TIMEOUT_MS
        for (;;) {
          await new Promise((r) => setTimeout(r, RESULT_POLL_MS))
          const r = await api.result(id)
          if (r.state !== 'pending') {
            ok = r.state === 'ok'
            if (ok) toast.success(r.message || `Đã ${LABEL[action]}`, { id: tid })
            else {
              const text = r.message || `Không ${LABEL[action]} được`
              setLastError(text)
              toast.error(text, { id: tid })
            }
            break
          }
          if (Date.now() > deadline) {
            const text = 'Máy chưa phản hồi. Kiểm tra hrmgo đang chạy và còn mạng.'
            setLastError(text)
            toast.error(text, { id: tid })
            break
          }
        }
        // agent gửi ảnh chụp mới ngay sau khi chạy lệnh: hỏi ngay một lần, rồi thêm lần nữa cho chắc
        void refresh()
        clearTimeout(lateTimer.current)
        lateTimer.current = setTimeout(() => void refresh(), 3000)
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          toast.dismiss(tid)
          router.replace('/login')
        } else {
          const text = e instanceof Error ? e.message : 'Lỗi không xác định'
          setLastError(text)
          toast.error(text, { id: tid })
        }
      } finally {
        busyRef.current = false
        setBusy(null)
      }
      return ok
    },
    [refresh, router],
  )

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined)
    router.replace('/login')
  }, [router])

  const value = useMemo<AppState>(() => {
    const now = tick + skew
    const age = snap ? Math.max(0, (now - Date.parse(snap.at)) / 1000) : Infinity
    return { snap, loaded, skew, tick, now, age, netError, lastError, busy, run, refresh, logout }
  }, [snap, loaded, skew, tick, netError, lastError, busy, run, refresh, logout])

  return (
    <AppContext.Provider value={value}>
      <div className="mx-auto w-full max-w-xl px-3.5 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
        {/* key theo đường dẫn: mỗi lần đổi tab phát lại hiệu ứng vào, còn state của shell giữ nguyên */}
        <main key={pathname} className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-300">
          {loaded ? children : <PageSkeleton />}
        </main>
      </div>
      <BottomNav />
    </AppContext.Provider>
  )
}
