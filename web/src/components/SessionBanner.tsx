import { TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useSettings } from '@/lib/settings-context'
import type { AppState } from '@/lib/api'

/** Nhắc đổi cookie khi chưa có cookie hoặc session HRM đã hết hạn. */
export function SessionBanner({ state }: { state: AppState }) {
  const { open } = useSettings()
  const expired = state.session?.state === 'expired'
  if (state.has_cookie && !expired) return null
  return (
    <Alert variant="destructive" className="mb-6">
      <TriangleAlert />
      <AlertTitle>{expired ? 'Session HRM đã hết hạn' : 'Chưa có cookie HRM'}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-3">
        <span>
          {expired ? 'Bot không giữ được session nữa nên chấm công đang tạm dừng.' : 'Cần cookie HRM để bot giữ session và chấm công giúp bạn.'}
        </span>
        <Button size="sm" variant="outline" onClick={() => open('cookie')}>
          Đổi cookie ngay
        </Button>
      </AlertDescription>
    </Alert>
  )
}