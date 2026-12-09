import { currentSessionState } from '@/lib/auth'
import { fail, json } from '@/lib/guard'

/** Trang đăng nhập hỏi phiên hiện tại: còn hạn, gia hạn được bằng mật khẩu hrmgo, hay phải lấy link /login mới. */
export async function GET() {
  try {
    return json({ state: await currentSessionState() })
  } catch (e) {
    return fail(e)
  }
}
