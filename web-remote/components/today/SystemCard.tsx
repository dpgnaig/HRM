'use client'

import { Battery, BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Cpu, MemoryStick, PlugZap } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { Battery as BatteryInfo, SystemInfo } from '@/lib/types'
import { cn } from '@/lib/utils'

type Tone = 'ok' | 'warn' | 'bad'

const BAR: Record<Tone, string> = {
  ok: 'bg-emerald-500',
  warn: 'bg-amber-500',
  bad: 'bg-red-500',
}

/** Mức tải: dưới 70% bình thường, 70-90% cảnh báo, trên 90% cao. */
function loadTone(p: number): Tone {
  return p >= 90 ? 'bad' : p >= 70 ? 'warn' : 'ok'
}

/** Pin: dưới 15% thấp, dưới 30% cảnh báo. Đang sạc thì luôn bình thường. */
function batteryTone(b: BatteryInfo): Tone {
  if (b.charging || b.pluggedIn) return 'ok'
  return b.percent < 15 ? 'bad' : b.percent < 30 ? 'warn' : 'ok'
}

function batteryIcon(b: BatteryInfo) {
  if (b.charging) return BatteryCharging
  if (b.percent >= 80) return BatteryFull
  if (b.percent >= 40) return BatteryMedium
  if (b.percent >= 15) return BatteryLow
  return Battery
}

const clamp = (n: number) => Math.min(100, Math.max(0, Number.isFinite(n) ? n : 0))

/** 8_589_934_592 -> "8.0 GB" */
export function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(i >= 3 ? 1 : 0)} ${units[i]}`
}

function fmtAt(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
}

function Meter({
  icon: Icon,
  label,
  value,
  detail,
  tone,
}: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  label: string
  value: number
  detail?: React.ReactNode
  tone: Tone
}) {
  const pct = clamp(value)
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-2 text-sm">
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="flex-1">{label}</span>
        {detail && <span className="text-xs text-muted-foreground tabular-nums">{detail}</span>}
        <strong className="w-11 text-right font-semibold tabular-nums">{Math.round(pct)}%</strong>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <div className={cn('h-full rounded-full transition-[width] duration-500', BAR[tone])} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/** Thẻ tài nguyên máy chạy hrmgo: CPU, bộ nhớ và pin (nếu có). */
export function SystemCard({ info, className, style }: { info: SystemInfo; className?: string; style?: React.CSSProperties }) {
  const b = info.battery
  const at = fmtAt(info.at)
  return (
    <Card size="sm" className={className} style={style}>
      <CardHeader>
        <CardTitle>Máy chạy hrmgo</CardTitle>
        <CardDescription>{at ? `Đo lúc ${at}` : 'Tài nguyên hệ thống'}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Meter icon={Cpu} label="CPU" value={info.cpu} tone={loadTone(info.cpu)} />
        <Meter
          icon={MemoryStick}
          label="Bộ nhớ"
          value={info.memPercent}
          detail={`${fmtBytes(info.memUsed)} / ${fmtBytes(info.memTotal)}`}
          tone={loadTone(info.memPercent)}
        />
        {b && (
          <Meter
            icon={batteryIcon(b)}
            label="Pin"
            value={b.percent}
            detail={
              b.charging ? (
                'Đang sạc'
              ) : b.pluggedIn ? (
                <span className="flex items-center gap-1">
                  <PlugZap className="size-3.5" aria-hidden /> Đã cắm sạc
                </span>
              ) : (
                'Dùng pin'
              )
            }
            tone={batteryTone(b)}
          />
        )}
      </CardContent>
    </Card>
  )
}
