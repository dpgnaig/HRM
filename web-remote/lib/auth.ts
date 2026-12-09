import { createHash, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { jwtVerify, SignJWT } from 'jose'
import { K, need, redis } from '@/lib/redis'

export const COOKIE = 'hrm_remote'
/** Phiên đăng nhập kéo dài 30 ngày và tự gia hạn khi còn dùng trang (xem touchSession). */
export const SESSION_DAYS = 30
/** Hết hạn chưa quá chừng này ngày thì vẫn gia hạn được bằng mật khẩu hrmgo, không cần link /login mới. */
export const GRACE_DAYS = 30
/** Cookie sống hết cả thời gian ân hạn để trang còn biết phiên nào được gia hạn. */
export const COOKIE_MAX_AGE = (SESSION_DAYS + GRACE_DAYS) * 86400
/** Phiên còn hạn đã cấp quá chừng này (giây) thì được cấp lại. Một ngày một lần để không đặt cookie ở mỗi lần trang hỏi trạng thái. */
export const REFRESH_AFTER_SEC = 86400
/** Giữ cho mã cũ còn dùng tên này. */
export const SESSION_HOURS = SESSION_DAYS * 24

/** valid: còn hạn; renewable: hết hạn nhưng còn trong thời gian ân hạn; none: không có, không hợp lệ hoặc đã bị thu hồi. */
export type SessionState = 'valid' | 'renewable' | 'none'

function key(): Uint8Array {
  const s = need('SESSION_SECRET')
  if (s.length < 32) throw new Error('SESSION_SECRET phải dài ít nhất 32 ký tự')
  return new TextEncoder().encode(s)
}

export async function signSession(): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('owner')
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(key())
}

type Session = { state: SessionState; iat: number }
const NONE: Session = { state: 'none', iat: 0 }

/**
 * Chữ ký luôn phải đúng; chỉ nới hạn dùng thêm GRACE_DAYS để phân biệt "hết hạn nhưng gia hạn được".
 * Phiên cấp trước notBefore (giây Unix, mốc "đăng xuất mọi thiết bị") coi như không có.
 */
async function readSession(token: string | undefined, notBefore = 0): Promise<Session> {
  if (!token) return NONE
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'], clockTolerance: GRACE_DAYS * 86400 })
    if (payload.sub !== 'owner' || typeof payload.exp !== 'number' || typeof payload.iat !== 'number') return NONE
    if (payload.iat < notBefore) return NONE
    return { state: payload.exp * 1000 > Date.now() ? 'valid' : 'renewable', iat: payload.iat }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Thiếu biến')) throw e
    return NONE
  }
}

/** Đổi giá trị đọc từ Redis thành mốc thu hồi (giây Unix); 0 khi chưa thu hồi lần nào. */
export function toEpoch(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Mốc thu hồi hiện tại: phiên cấp trước mốc này bị từ chối (do hrmgo gọi /api/agent/revoke). */
export async function revokedBefore(): Promise<number> {
  return toEpoch(await redis().get(K.revoked))
}

/** Chỉ kiểm tra chữ ký và hạn (không gọi Redis). Muốn xét cả mốc thu hồi thì truyền notBefore hoặc dùng currentSessionState. */
export async function sessionState(token: string | undefined, notBefore = 0): Promise<SessionState> {
  return (await readSession(token, notBefore)).state
}

/** Như sessionState: không xét mốc thu hồi. */
export async function verifySession(token: string | undefined): Promise<boolean> {
  return (await sessionState(token)) === 'valid'
}

/**
 * Phiên của cookie trong request hiện tại, có xét mốc thu hồi. Chỉ hỏi Redis khi cookie đúng chữ ký,
 * nên request rác không tốn lệnh Redis. Route đã đọc sẵn mốc thì truyền vào notBefore để khỏi đọc lại.
 */
async function current(notBefore?: number): Promise<Session> {
  const s = await readSession((await cookies()).get(COOKIE)?.value)
  if (s.state === 'none') return s
  const nb = notBefore ?? (await revokedBefore())
  return s.iat < nb ? NONE : s
}

/** Trạng thái phiên của cookie trong request hiện tại. */
export async function currentSessionState(notBefore?: number): Promise<SessionState> {
  return (await current(notBefore)).state
}

/** Cookie của request hiện tại có phải phiên đăng nhập còn hạn không (dùng trong route handler và server component). */
export async function isLoggedIn(): Promise<boolean> {
  return (await currentSessionState()) === 'valid'
}

/**
 * Như currentSessionState, nhưng phiên còn hạn đã cấp quá REFRESH_AFTER_SEC thì cấp lại cookie mới
 * (hạn SESSION_DAYS ngày tính từ bây giờ), giống refresh token: còn mở trang thì phiên không hết hạn.
 * Phiên đã hết hạn không tự gia hạn ở đây, phải qua mật khẩu hrmgo (/api/auth/renew).
 * Chỉ gọi trong route handler vì server component không đặt được cookie.
 */
export async function touchSession(notBefore?: number): Promise<SessionState> {
  const s = await current(notBefore)
  if (s.state === 'valid' && Date.now() / 1000 - s.iat >= REFRESH_AFTER_SEC) {
    ;(await cookies()).set(COOKIE, await signSession(), { ...cookieOptions(), maxAge: COOKIE_MAX_AGE })
  }
  return s.state
}

export const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/',
})

/** So sánh hai chuỗi trong thời gian không đổi (băm trước để độ dài không lộ ra). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

/** Request từ agent (hrmgo) phải mang `Authorization: Bearer <AGENT_SECRET>`. */
export function isAgent(req: Request): boolean {
  const secret = need('AGENT_SECRET')
  if (secret.length < 16) throw new Error('AGENT_SECRET phải dài ít nhất 16 ký tự')
  const h = req.headers.get('authorization') ?? ''
  if (!h.startsWith('Bearer ')) return false
  return safeEqual(h.slice(7), secret)
}

export function sha256Hex(s: string): string {
  return createHash('sha256').update(s).digest('hex')
}
