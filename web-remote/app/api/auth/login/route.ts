import { cookies } from 'next/headers'
import { COOKIE, cookieOptions, SESSION_HOURS, sha256Hex, signSession } from '@/lib/auth'
import { clientIp, fail, json, sameOrigin } from '@/lib/guard'
import { allow } from '@/lib/ratelimit'
import { K, redis } from '@/lib/redis'
import { TOKEN_RE } from '@/lib/validate'

/** Đổi mã dùng một lần (từ lệnh /login của bot) lấy cookie đăng nhập. Mã bị xoá ngay khi đọc nên chỉ dùng được một lần. */
export async function POST(req: Request) {
  try {
    if (!sameOrigin(req)) return json({ error: 'Request không hợp lệ' }, 403)
    if (!(await allow('login', clientIp(req), 10, 300))) return json({ error: 'Thử quá nhiều lần, đợi vài phút' }, 429)
    const { token } = (await req.json().catch(() => ({}))) as { token?: unknown }
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) return json({ error: 'Mã đăng nhập không hợp lệ' }, 400)

    const hit = await redis().getdel(K.login(sha256Hex(token)))
    if (hit === null) return json({ error: 'Link đã hết hạn hoặc đã dùng. Gửi /login cho bot để lấy link mới' }, 401)

    ;(await cookies()).set(COOKIE, await signSession(), { ...cookieOptions(), maxAge: SESSION_HOURS * 3600 })
    return json({ ok: true })
  } catch (e) {
    return fail(e)
  }
}