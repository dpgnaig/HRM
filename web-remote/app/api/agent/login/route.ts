import { isAgent, sha256Hex } from '@/lib/auth'
import { fail, json } from '@/lib/guard'
import { K, redis } from '@/lib/redis'
import { TOKEN_RE } from '@/lib/validate'

/** Agent đăng ký mã đăng nhập dùng một lần (do bot Telegram gửi cho chủ), hết hạn sau 3 phút. Chỉ lưu bản băm. */
export async function POST(req: Request) {
  try {
    if (!isAgent(req)) return json({ error: 'unauthorized' }, 401)
    const { token } = (await req.json().catch(() => ({}))) as { token?: unknown }
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) return json({ error: 'token không hợp lệ' }, 400)
    await redis().set(K.login(sha256Hex(token)), 1, { ex: 180 })
    return json({ ok: true })
  } catch (e) {
    return fail(e)
  }
}