import { cookies } from 'next/headers'
import { COOKIE, sessionState, toEpoch, touchSession } from '@/lib/auth'
import { fail, json } from '@/lib/guard'
import { K, redis } from '@/lib/redis'
import type { Snapshot, StateResponse } from '@/lib/types'

/**
 * Trang đang mở gọi định kỳ: trả ảnh chụp mới nhất và đánh dấu "có người đang xem" 45 giây để agent hỏi lệnh dày hơn.
 * Đồng thời làm mới phiên (tối đa mỗi ngày một lần) để phiên trượt hạn khi còn dùng trang.
 *
 * Route này bị gọi vài giây một lần nên giữ đúng 2 lệnh Redis như trước: ảnh chụp và mốc thu hồi đọc chung một MGET.
 * Chữ ký kiểm tra trước (không tốn lệnh Redis); "đang xem" chỉ đặt sau khi phiên qua cả mốc thu hồi,
 * để cookie đã bị thu hồi không giữ hrmgo ở chế độ hỏi dày.
 */
export async function GET() {
  try {
    if ((await sessionState((await cookies()).get(COOKIE)?.value)) !== 'valid') return json({ error: 'Cần đăng nhập' }, 401)
    const r = redis()
    const [snapshot, revoked] = await r.mget<[Snapshot | null, unknown]>(K.snapshot, K.revoked)
    if ((await touchSession(toEpoch(revoked))) !== 'valid') return json({ error: 'Cần đăng nhập' }, 401)
    await r.set(K.active, 1, { ex: 45 })
    const body: StateResponse = { snapshot: snapshot ?? null, now: Date.now() }
    return json(body)
  } catch (e) {
    return fail(e)
  }
}
