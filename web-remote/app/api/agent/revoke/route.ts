import { COOKIE_MAX_AGE, isAgent } from '@/lib/auth'
import { fail, json } from '@/lib/guard'
import { K, redis } from '@/lib/redis'

/**
 * hrmgo yêu cầu "đăng xuất mọi thiết bị": mọi phiên cấp trước lúc này bị từ chối, kể cả phiên đang chờ gia hạn bằng mật khẩu.
 * iat của phiên tính bằng giây nên mốc làm tròn lên giây kế tiếp, phiên cấp ngay trước đó cũng bị chặn.
 * Khoá tự hết hạn sau COOKIE_MAX_AGE: quá mức đó không phiên cũ nào còn dùng được nữa.
 */
export async function POST(req: Request) {
  try {
    if (!isAgent(req)) return json({ error: 'unauthorized' }, 401)
    const notBefore = Math.ceil(Date.now() / 1000)
    await redis().set(K.revoked, notBefore, { ex: COOKIE_MAX_AGE })
    return json({ ok: true, notBefore })
  } catch (e) {
    return fail(e)
  }
}
