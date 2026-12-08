import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { fmtDur } from '@/lib/format'
import { WORK_SECONDS, dayBalance, expectedCheckOut, progressPercent, remainingSec } from '@/lib/today'
import { cn } from '@/lib/utils'

/** Tiến độ ngày làm so với 8 giờ. Chỉ render khi đã check-in. */
export function WorkProgress({ workedSec, checkedOut, nowMs }: { workedSec: number; checkedOut: boolean; nowMs: number }) {
  const remain = remainingSec(workedSec)
  const balance = dayBalance(workedSec)

  return (
    <div className="grid gap-2">
      <Separator />
      <div className="flex items-baseline justify-between gap-2 pt-1 text-sm">
        <span className="font-medium">
          Đã làm {fmtDur(workedSec)} / {WORK_SECONDS / 3600}g
        </span>
        {checkedOut ? (
          <span
            className={cn(
              'shrink-0 font-medium',
              balance.kind === 'short' ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400',
            )}
          >
            {balance.kind === 'enough' && 'Đủ giờ'}
            {balance.kind === 'over' && `Dư ${fmtDur(balance.sec)}`}
            {balance.kind === 'short' && `Thiếu ${fmtDur(balance.sec)}`}
          </span>
        ) : (
          <span className="shrink-0 text-muted-foreground">{remain > 0 ? `Còn ${fmtDur(remain)}` : 'Đã đủ giờ'}</span>
        )}
      </div>
      <Progress value={progressPercent(workedSec)} aria-label="Tiến độ ngày làm" />
      {!checkedOut && (
        <p className="text-xs text-muted-foreground">
          {remain > 0 ? (
            <>
              Giờ ra dự kiến <strong className="font-semibold text-foreground tabular-nums">{expectedCheckOut(nowMs, workedSec)}</strong>
            </>
          ) : (
            'Có thể check-out bất cứ lúc nào.'
          )}
        </p>
      )}
    </div>
  )
}
