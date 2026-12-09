import { touchSession } from '@/lib/auth'
import { fail, json } from '@/lib/guard'

/**
 * Trang đăng nhập hỏi phiên hiện tại: còn hạn, gia hạn được bằng mật khẩu hrmgo, hay phải lấy link /login mới.
 * Phiên còn hạn thì làm mới luôn (xem touchSession).
 */
export async function GET() {
  try {
    return json({ state: await touchSession() })
  } catch (e) {
    return fail(e)
  }
}
