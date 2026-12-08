import { useQuery } from '@tanstack/react-query'
import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Cpu, MemoryStick, type LucideIcon } from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

const GB = 1024 ** 3

/** Mức tải: từ 90% là đỏ, từ 70% là vàng. */
function tone(p: number): string {
  return p >= 90 ? 'text-red-600' : p >= 70 ? 'text-amber-600' : ''
}

function Metric({ icon: Icon, label, value, className, title }: { icon: LucideIcon; label: string; value: string; className?: string; title: string }) {
  return (
    <span className={cn('flex items-center gap-1.5', className)} title={title}>
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="hidden text-xs text-muted-foreground xl:inline">{label}</span>
      <span className="text-sm font-medium tabular-nums">{value}</span>
    </span>
  )
}

/**
 * CPU, RAM và pin của máy đang chạy hrmgo, đặt ở header cạnh Heartbeat. Làm mới mỗi 5 giây,
 * tạm dừng khi tab bị ẩn. Lỗi đọc (hệ điều hành chưa hỗ trợ) thì ẩn hẳn, không chiếm chỗ.
 */
export function SystemMonitor({ className }: { className?: string }) {
  const q = useQuery({ queryKey: ['system'], queryFn: api.system, refetchInterval: 5000, retry: false })
  const s = q.data
  if (!s) return null

  const bat = s.battery
  const BatIcon = !bat ? BatteryFull : bat.charging ? BatteryCharging : bat.percent <= 20 ? BatteryLow : bat.percent >= 80 ? BatteryFull : BatteryMedium
  const batTone = bat && !bat.plugged_in ? (bat.percent <= 15 ? 'text-red-600' : bat.percent <= 30 ? 'text-amber-600' : '') : ''

  return (
    <div className={cn('hidden items-center gap-4 rounded-full border bg-card py-1.5 pr-4 pl-3 md:flex', className)} aria-label="Thông tin máy chạy hrmgo">
      <Metric icon={Cpu} label="CPU" value={`${s.cpu_percent}%`} className={tone(s.cpu_percent)} title={`CPU đang dùng ${s.cpu_percent}%`} />
      <Metric
        icon={MemoryStick}
        label="RAM"
        value={`${s.mem_percent}%`}
        className={tone(s.mem_percent)}
        title={`RAM ${(s.mem_used / GB).toFixed(1)} / ${(s.mem_total / GB).toFixed(1)} GB`}
      />
      {bat && (
        <Metric
          icon={BatIcon}
          label="Pin"
          value={`${bat.percent}%`}
          className={batTone}
          title={`Pin ${bat.percent}%, ${bat.charging ? 'đang sạc' : bat.plugged_in ? 'đã cắm sạc' : 'đang dùng pin'}`}
        />
      )}
    </div>
  )
}
