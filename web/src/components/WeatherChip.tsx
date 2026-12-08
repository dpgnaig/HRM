import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Sun, type LucideIcon } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

// Hà Nội, dùng khi trình duyệt không cho lấy vị trí.
const DEFAULT_COORD = { lat: 21.03, lon: 105.85, name: 'Hà Nội' }

function weatherView(code: number): { label: string; icon: LucideIcon } {
  if (code === 0) return { label: 'Trời quang', icon: Sun }
  if (code <= 2) return { label: 'Ít mây', icon: CloudSun }
  if (code === 3) return { label: 'Nhiều mây', icon: Cloud }
  if (code === 45 || code === 48) return { label: 'Sương mù', icon: CloudFog }
  if (code >= 51 && code <= 57) return { label: 'Mưa phùn', icon: CloudDrizzle }
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: 'Mưa', icon: CloudRain }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Tuyết', icon: CloudSnow }
  if (code >= 95) return { label: 'Dông', icon: CloudLightning }
  return { label: 'Nhiều mây', icon: Cloud }
}

/** Vị trí lấy từ trình duyệt (cần HTTPS hoặc localhost). Bị từ chối hoặc lỗi thì dùng Hà Nội. */
function useCoord() {
  const [coord, setCoord] = useState(DEFAULT_COORD)
  useEffect(() => {
    if (!('geolocation' in navigator)) return
    navigator.geolocation.getCurrentPosition(
      (p) => setCoord({ lat: Math.round(p.coords.latitude * 100) / 100, lon: Math.round(p.coords.longitude * 100) / 100, name: 'Vị trí của bạn' }),
      () => {},
      { timeout: 8000, maximumAge: 60 * 60_000 },
    )
  }, [])
  return coord
}

/** Thời tiết hôm nay, đặt trong thẻ chào ở Dashboard. Lỗi thì ẩn, không chiếm chỗ. */
export function WeatherChip({ className }: { className?: string }) {
  const coord = useCoord()
  const q = useQuery({
    queryKey: ['weather', coord.lat, coord.lon],
    queryFn: () => api.weather(coord.lat, coord.lon),
    staleTime: 15 * 60_000,
    refetchInterval: 15 * 60_000,
    retry: false,
  })

  if (q.isPending) return <Skeleton className={cn('h-5 w-64', className)} />
  const w = q.data
  if (!w) return null
  const { icon: Icon, label } = weatherView(w.code)

  return (
    <div
      className={cn('flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted-foreground', className)}
      title={`${coord.name}: ${label}, cảm giác ${Math.round(w.feels_like)}°C, ẩm ${w.humidity}%, gió ${w.wind_kmh} km/h`}
    >
      <Icon className="size-5 shrink-0 text-primary" aria-hidden />
      <span className="font-semibold text-foreground tabular-nums">{Math.round(w.temp)}°C</span>
      <span>{label}</span>
      <span aria-hidden>·</span>
      <span className="tabular-nums">
        {Math.round(w.temp_min)}° / {Math.round(w.temp_max)}°
      </span>
      <span aria-hidden>·</span>
      <span className="tabular-nums">Mưa {w.rain_chance}%</span>
      <span aria-hidden>·</span>
      <span>{coord.name}</span>
    </div>
  )
}