import { Navigate, Route, Routes } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Layout } from '@/components/Layout'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, api } from '@/lib/api'
import Login from '@/pages/Login'
import Setup from '@/pages/Setup'
import Dashboard from '@/pages/Dashboard'
import Attendance from '@/pages/Attendance'
import Holidays from '@/pages/Holidays'
import Leaves from '@/pages/Leaves'
import LogTime from '@/pages/LogTime'
import Logs from '@/pages/Logs'
import Schedules from '@/pages/Schedules'
import { isFinishing } from '@/lib/setup-flow'

/**
 * Cổng vào mọi trang trừ /login:
 *  chưa có mật khẩu          -> màn hình cài đặt lần đầu
 *  chưa đăng nhập            -> /login
 *  chưa hoàn tất cài đặt     -> tiếp tục màn hình cài đặt (và màn hình "thành công" cho tới khi chuyển trang)
 *  còn lại                   -> ứng dụng
 */
function Gate() {
  const setup = useQuery({ queryKey: ['setup'], queryFn: api.setupInfo, retry: false })
  const passwordSet = setup.data?.password_set === true
  const state = useQuery({
    queryKey: ['state'],
    queryFn: api.state,
    enabled: passwordSet,
    refetchInterval: 30_000, // cập nhật trạng thái session định kỳ
    retry: false,
  })

  if (setup.isPending) return <Skeleton className="m-6 h-40" />
  if (setup.error) return <p className="m-6 text-destructive">Không kết nối được server: {setup.error.message}</p>
  if (!passwordSet) return <Setup />
  if (state.isPending) return <Skeleton className="m-6 h-40" />
  if (state.error instanceof ApiError && state.error.status === 401) return <Navigate to="/login" replace />
  if (state.error || !state.data) return <p className="m-6 text-destructive">Không tải được trạng thái: {String(state.error)}</p>
  if (!state.data.setup_done || isFinishing()) return <Setup />
  return <Layout state={state.data} />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Gate />}>
        <Route index element={<Dashboard />} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="leaves" element={<Leaves />} />
          <Route path="holidays" element={<Holidays />} />
          <Route path="schedules" element={<Schedules />} />
          <Route path="logtime" element={<LogTime />} />
          <Route path="logs" element={<Logs />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}