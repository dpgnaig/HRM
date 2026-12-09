import { TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { useSettings } from '@/lib/settings-context'

/** Lỗi khi gọi Redmine. Chưa có key hoặc key bị từ chối thì có nút mở Cài đặt. */
export function RedmineError({ error }: { error: Error }) {
  const { open } = useSettings()
  const authIssue = error instanceof ApiError && (error.code === 'redmine_auth' || error.code === 'no_redmine')
  return (
    <Alert variant="destructive">
      <TriangleAlert />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>{error.message}</span>
        {authIssue && (
          <Button size="sm" variant="outline" onClick={() => open('redmine')}>
            Đổi API key
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}
