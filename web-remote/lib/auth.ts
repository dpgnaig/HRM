import { createHash, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { jwtVerify, SignJWT } from 'jose'
import { need } from '@/lib/redis'

export const COOKIE = 'hrm_remote'
/** Phiên đăng nhập kéo dài 30 ngày. */
export const SESSION_DAYS = 30
/** Hết hạn chưa quá chừng này ngày thì vẫn gia hạn được bằng mật khẩu hrmgo, không cần link /login mới. */
export const GRACE_DAYS = 30
/** Cookie sống hết cả thời gian ân hạn để trang còn biết phiên nào được gia hạn. */
export const COOKIE_MAX_AGE = (SESSION_DAYS + GRACE_DAYS) * 86400
/** Giữ cho mã cũ còn dùng tên này. */
export const SESSION_HOURS = SESSION_DAYS * 24

/** valid: còn hạn; renewable: hết hạn nhưng còn trong thời gian ân hạn; none: không có hoặc không hợp lệ. */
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

/** Chữ ký luôn phải đúng; chỉ nới hạn dùng thêm GRACE_DAYS để phân biệt "hết hạn nhưng gia hạn được". */
export async function sessionState(token: string | undefined): Promise<SessionState> {
  if (!token) return 'none'
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'], clockTolerance: GRACE_DAYS * 86400 })
    if (payload.sub !== 'owner' || typeof payload.exp !== 'number') return 'none'
    return payload.exp * 1000 > Date.now() ? 'valid' : 'renewable'
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Thiếu biến')) throw e
    return 'none'
  }
}

export async function verifySession(token: string | undefined): Promise<boolean> {
  return (await sessionState(token)) === 'valid'
}

/** Trạng thái phiên của cookie trong request hiện tại. */
export async function currentSessionState(): Promise<SessionState> {
  return sessionState((await cookies()).get(COOKIE)?.value)
}

/** Cookie của request hiện tại có phải phiên đăng nhập còn hạn không (dùng trong route handler và server component). */
export async function isLoggedIn(): Promise<boolean> {
  return (await currentSessionState()) === 'valid'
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
