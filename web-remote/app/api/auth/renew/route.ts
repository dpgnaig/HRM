import { randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { COOKIE, COOKIE_MAX_AGE, cookieOptions, currentSessionState, signSession } from '@/lib/auth'
import { clientIp, fail, json, sameOrigin } from '@/lib/guard'
import { allow } from '@/lib/ratelimit'
import { K, redis } from '@/lib/redis'
import { MAX_PASSWORD_BYTES, sealPassword } from '@/lib/seal'
import { RENEW_ACTION, type Command, type CommandResult } from '@/lib/types'
import { ID_RE } from '@/lib/validate'

/** Cookie giữ id lệnh gia hạn đang chờ. Bản thân id không đủ: vé K.renew(id) trong Redis mới chứng minh lệnh do route này tạo. */
export const RENEW_COOKIE = 'hrm_renew'
const TICKET_SEC = 120

/**
 * Gia hạn đăng nhập đã hết hạn (còn trong thời gian ân hạn) bằng mật khẩu hrmgo.
 * Mật khẩu được niêm phong bằng khoá dẫn xuất từ AGENT_SECRET rồi gửi qua hàng đợi lệnh; hrmgo kiểm tra và trả kết quả.
 * Trang hỏi kết quả ở GET; khi hrmgo xác nhận đúng thì GET cấp cookie phiên mới.
 */
export async function POST(req: Request) {
  try {
    if (!sameOrigin(req)) return json({ error: 'Request không hợp lệ' }, 403)
    if ((await currentSessionState()) !== 'renewable') {
      return json({ error: 'Phiên này không gia hạn được. Gửi /login cho bot để lấy link mới' }, 401)
    }
    if (!(await allow('renew', clientIp(req), 5, 900)) || !(await allow('renew', 'all', 20, 3600))) {
      return json({ error: 'Thử quá nhiều lần, đợi 15 phút' }, 429)
    }
    const { password } = (await req.json().catch(() => ({}))) as { password?: unknown }
    if (typeof password !== 'string' || password === '') return json({ error: 'Nhập mật khẩu hrmgo' }, 400)
    if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) return json({ error: 'Mật khẩu quá dài' }, 400)

    const r = redis()
    if ((await r.set(K.inflight(RENEW_ACTION), 1, { nx: true, ex: 15 })) === null) {
      return json({ error: 'Đang chờ hrmgo kiểm tra mật khẩu, đợi kết quả' }, 409)
    }

    const id = randomBytes(16).toString('hex')
    const cmd: Command = { id, action: RENEW_ACTION, at: Date.now(), payload: sealPassword(id, password) }
    const pending: CommandResult = { state: 'pending', message: '', at: cmd.at }
    const p = r.pipeline()
    p.set(K.result(id), pending, { ex: TICKET_SEC })
    p.set(K.renew(id), 1, { ex: TICKET_SEC })
    p.lpush(K.queue, cmd)
    p.expire(K.queue, 300)
    p.set(K.active, 1, { ex: 45 }) // để hrmgo chuyển sang hỏi lệnh mỗi 2 giây
    await p.exec()

    ;(await cookies()).set(RENEW_COOKIE, id, { ...cookieOptions(), maxAge: TICKET_SEC })
    return json({ ok: true })
  } catch (e) {
    return fail(e)
  }
}

/** Kết quả gia hạn: pending khi hrmgo chưa trả lời; ok thì đã cấp cookie phiên mới. */
export async function GET() {
  try {
    const jar = await cookies()
    const id = jar.get(RENEW_COOKIE)?.value
    if (!id || !ID_RE.test(id)) return json({ error: 'Không có yêu cầu gia hạn nào đang chờ' }, 404)
    if ((await currentSessionState()) === 'none') return json({ error: 'Phiên không còn gia hạn được' }, 401)

    const clear = () => jar.set(RENEW_COOKIE, '', { ...cookieOptions(), maxAge: 0 })
    const r = redis()
    const [res, ticket] = (await r.pipeline().get(K.result(id)).get(K.renew(id)).exec()) as [CommandResult | null, unknown]
    if (!res || ticket === null) {
      clear()
      return json({ state: 'error', message: 'Yêu cầu gia hạn đã hết hạn, thử lại' })
    }
    if (res.state === 'pending') {
      await r.set(K.active, 1, { ex: 45 })
      return json({ state: 'pending', message: '' })
    }

    // Kết quả đã có: dùng vé đúng một lần.
    const used = await r.getdel(K.renew(id))
    clear()
    if (used === null) return json({ state: 'error', message: 'Yêu cầu gia hạn đã được dùng' })
    if (res.state === 'ok') jar.set(COOKIE, await signSession(), { ...cookieOptions(), maxAge: COOKIE_MAX_AGE })
    return json({ state: res.state, message: res.message })
  } catch (e) {
    return fail(e)
  }
}
