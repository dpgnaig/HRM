'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Droplets, MapPin, RefreshCw, Wind } from 'lucide-react'
import { ApiError, api } from '@/components/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { Weather } from '@/lib/types'
import { cn } from '@/lib/utils'
import { clearCoord, fmtHour, rainTone, readCoord, weatherView, writeCoord, type Coord } from '@/lib/weather-view'

const REFRESH_MS = 15 * 60_000

const deg = (n: number) => `${Math.round(n)}°`

/** Thẻ dự báo thời tiết. Tự tải ở client, lỗi chỉ hiện trong thẻ. */
export function WeatherCard({ className, style }: { className?: string; style?: React.CSSProperties }) {
  const [coord, setCoord] = useState<Coord | null>(null)
  const [ready, setReady] = useState(false) // đã đọc localStorage (chỉ sau khi mounted)
  const [data, setData] = useState<Weather | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [locating, setLocating] = useState(false)
  const [note, setNote] = useState('')
  const seq = useRef(0)

  useEffect(() => {
    setCoord(readCoord(window.localStorage))
    setReady(true)
  }, [])

  const load = useCallback(async (c: Coord | null) => {
    const id = ++seq.current
    try {
      const w = c ? await api.weather(c.lat, c.lon) : await api.weather()
      if (id !== seq.current) return
      setData(w)
      setError('')
    } catch (e) {
      if (id !== seq.current) return
      if (e instanceof ApiError && e.status === 401) return // AppShell tự xử lý đăng nhập lại
      setError(e instanceof Error && e.message ? e.message : 'Không tải được thời tiết')
    } finally {
      if (id === seq.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    void load(coord)
    const timer = setInterval(() => void load(coord), REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load(coord)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      seq.current++ // huỷ kết quả đang bay
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ready, coord, load])

  function pickExact() {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setNote('Thiết bị không hỗ trợ định vị.')
      return
    }
    setLocating(true)
    setNote('')
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false)
        setLoading(true)
        setCoord(writeCoord(window.localStorage, p.coords.latitude, p.coords.longitude))
      },
      (err) => {
        setLocating(false)
        setNote(err.code === 1 ? 'Bạn đã từ chối quyền vị trí.' : 'Không lấy được vị trí, thử lại sau.')
      },
      { timeout: 8000, maximumAge: 10 * 60_000 },
    )
  }

  function pickAuto() {
    clearCoord(window.localStorage)
    setNote('')
    setLoading(true)
    setCoord(null)
  }

  const view = data ? weatherView(data.code) : null
  const Icon = view?.icon
  const hours = data?.hours.slice(0, 8) ?? []
  const mayRain = hours.some((h) => h.rain >= 60)
  const estimated = data?.source === 'ip' || data?.source === 'default'

  return (
    <Card size="sm" className={className} style={style}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-x-2 gap-y-1">
          Thời tiết
          {mayRain && <Badge className="bg-sky-500/15 text-sky-700 dark:text-sky-300">Có thể mưa</Badge>}
        </CardTitle>
        <CardDescription className="truncate">
          {data ? (
            <>
              {data.place}
              {estimated && <span className="ml-1 text-xs">(ước lượng)</span>}
            </>
          ) : (
            'Dự báo theo vị trí của bạn'
          )}
        </CardDescription>
        {data && (
          <CardAction>
            <Button variant="ghost" size="icon-sm" aria-label="Làm mới thời tiết" onClick={() => void load(coord)}>
              <RefreshCw />
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="grid min-w-0 gap-3">
        {loading && !data && (
          <div className="grid gap-3" aria-busy="true">
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <div className="flex gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-20 w-14 shrink-0" />
              ))}
            </div>
          </div>
        )}

        {error && (
          <Alert>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>{data ? `Chưa cập nhật được: ${error}` : error}</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setLoading(true)
                  void load(coord)
                }}
              >
                Thử lại
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {data && Icon && view && (
          <>
            <div className="flex items-center gap-3">
              <Icon className="size-10 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <strong className="text-4xl leading-none font-semibold tabular-nums">{deg(data.temp)}</strong>
                  <span className="truncate text-sm text-muted-foreground">{view.label}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  Cảm giác {deg(data.feelsLike)} · Cao {deg(data.tempMax)} / Thấp {deg(data.tempMin)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
              <span className="flex items-center gap-1">
                <Droplets className="size-3.5" aria-hidden /> Mưa {Math.round(data.rainChance)}%
              </span>
              <span>Ẩm {Math.round(data.humidity)}%</span>
              <span className="flex items-center gap-1">
                <Wind className="size-3.5" aria-hidden /> {Math.round(data.windKmh)} km/h
              </span>
            </div>

            {hours.length > 0 && (
              <ul
                className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                aria-label="Dự báo các giờ tới"
              >
                {hours.map((h) => {
                  const tone = rainTone(h.rain)
                  const HourIcon = weatherView(h.code).icon
                  return (
                    <li
                      key={h.time}
                      className={cn(
                        'grid w-14 shrink-0 snap-start justify-items-center gap-1 rounded-lg px-1 py-2 text-xs tabular-nums',
                        tone === 'high' && 'bg-sky-500/20 text-sky-800 dark:text-sky-200',
                        tone === 'mid' && 'bg-sky-500/10',
                        tone === 'none' && 'bg-muted/60',
                      )}
                    >
                      <span className="text-muted-foreground">{fmtHour(h.time)}</span>
                      <HourIcon className="size-5" aria-hidden />
                      <strong className="font-semibold">{deg(h.temp)}</strong>
                      <span className={cn(tone === 'none' && 'text-muted-foreground')}>{Math.round(h.rain)}%</span>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}

        {note && <p className="text-xs text-muted-foreground">{note}</p>}

        <div className="flex flex-wrap gap-2">
          {coord ? (
            <Button variant="outline" size="sm" onClick={pickAuto}>
              <MapPin /> Dùng vị trí tự động
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled={locating} onClick={pickExact}>
              <MapPin /> {locating ? 'Đang định vị…' : 'Dùng vị trí chính xác'}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
