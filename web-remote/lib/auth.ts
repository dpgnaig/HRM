import { createHash, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { jwtVerify, SignJWT } from 'jose'
import { need } from '@/lib/redis'

export const COOKIE = 'hrm_remote'
export const SESSION_HOURS = 12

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
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(key())
}

export async function verifySession(token: string | undefined): Promise<boolean> {
  if (!token) return false
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'] })
    return payload.sub === 'owner'
  } catch {
    return false
  }
}

/** Cookie của request hiện tại có phải phiên đăng nhập hợp lệ không (dùng trong route handler và server component). */
export async function isLoggedIn(): Promise<boolean> {
  return verifySession((await cookies()).get(COOKIE)?.value)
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
