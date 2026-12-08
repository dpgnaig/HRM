import { clientIp, fail, json, sameOrigin } from '@/lib/guard'
import { allow } from '@/lib/ratelimit'
import { K, redis } from '@/lib/redis'

/**
 * Trang đăng nhập nhờ hrmgo gửi link đăng nhập vào Telegram của chủ. Không cần đăng nhập vì chính là cách để đăng nhập.
 * An toàn vì link không bao giờ trả về cho người gọi: nó chỉ đi từ hrmgo tới Telegram của chủ. Người lạ gọi được nhiều nhất là
 * làm chủ nhận thêm vài tin nhắn, nên giới hạn chặt theo IP và toàn cục.
 * Đánh dấu "đang có người xem" để hrmgo hỏi dày (2 giây) thay vì 20 giây, link tới nhanh hơn.
 */
export async function POST(req: Request) {
  try {
    if (!sameOrigin(req)) return json({ error: 'Request không hợp lệ' }, 403)
    if (!(await allow('loginreq', clientIp(req), 3, 600))) return json({ error: 'Yêu cầu quá nhiều lần, đợi vài phút' }, 429)
    if (!(await allow('loginreq', 'all', 6, 3600))) return json({ error: 'Đã gửi quá nhiều yêu cầu trong giờ này, thử lại sau' }, 429)

    const p = redis().pipeline()
    p.set(K.loginReq, 1, { ex: 120 }) // hrmgo không thấy trong 2 phút thì bỏ
    p.set(K.active, 1, { ex: 45 })
    await p.exec()
    return json({ ok: true })
  } catch (e) {
    return fail(e)
  }
}