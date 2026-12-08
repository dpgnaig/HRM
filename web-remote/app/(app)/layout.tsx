import { redirect } from 'next/navigation'
import { isLoggedIn } from '@/lib/auth'
import { AppShell } from '@/components/AppShell'

export const dynamic = 'force-dynamic'

// Layout chỉ chạy lại khi vào từ đầu (không chạy khi đổi tab), nên 401 giữa chừng do AppShell xử lý ở phía client.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!(await isLoggedIn())) redirect('/login')
  return <AppShell>{children}</AppShell>
}