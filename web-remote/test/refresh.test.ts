import { beforeEach, describe, expect, it, vi } from 'vitest'
import { decodeJwt, SignJWT } from 'jose'
import { fake, jar, setEnv } from './fakes'

vi.mock('@/lib/redis', async (orig) => {
  const real = await orig<typeof import('@/lib/redis')>()
  const { fake } = await import('./fakes')
  return { ...real, redis: () => fake }
})
vi.mock('next/headers', async () => {
  const { jar } = await import('./fakes')
  return {
    cookies: async () => ({
      get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n) } : undefined),
      set: (n: string, v: string, o?: { maxAge?: number }) => (o?.maxAge === 0 ? jar.delete(n) : jar.set(n, v)),
    }),
  }
})

setEnv()

import { GET as state } from '@/app/api/state/route'
import { GET as sessionRoute } from '@/app/api/auth/session/route'
import { REFRESH_AFTER_SEC, SESSION_DAYS, signSession } from '@/lib/auth'

const DAY = 86400
const nowSec = () => Math.floor(Date.now() / 1000)

/** Token đúng chữ ký với thời điểm cấp và hạn tuỳ chọn (giây Unix). */
function token(iat: number, exp: number): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('owner')
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET))
}

beforeEach(() => {
  fake.kv.clear(); fake.lists.clear(); jar.clear()
})

describe('phiên trượt hạn (như refresh token)', () => {
  it('phiên còn hạn đã cấp quá 1 ngày được cấp lại với hạn 30 ngày tính từ bây giờ', async () => {
    const old = await token(nowSec() - 20 * DAY, nowSec() + 10 * DAY)
    jar.set('hrm_remote', old)
    expect((await state()).status).toBe(200)
    const t = jar.get('hrm_remote')!
    expect(t).not.toBe(old)
    expect(Math.abs(decodeJwt(t).exp! - (nowSec() + SESSION_DAYS * DAY))).toBeLessThan(5)
  })

  it('phiên vừa cấp không bị cấp lại ở mỗi lần hỏi', async () => {
    const t = await signSession()
    jar.set('hrm_remote', t)
    expect((await state()).status).toBe(200)
    expect(jar.get('hrm_remote')).toBe(t)

    const almost = await token(nowSec() - REFRESH_AFTER_SEC + 60, nowSec() + SESSION_DAYS * DAY - REFRESH_AFTER_SEC + 60)
    jar.set('hrm_remote', almost)
    expect((await state()).status).toBe(200)
    expect(jar.get('hrm_remote')).toBe(almost)
  })

  it('mở lại trang (hỏi trạng thái phiên) cũng làm mới', async () => {
    const old = await token(nowSec() - 5 * DAY, nowSec() + 25 * DAY)
    jar.set('hrm_remote', old)
    expect(await (await sessionRoute()).json()).toEqual({ state: 'valid' })
    expect(jar.get('hrm_remote')).not.toBe(old)
  })

  it('phiên đã hết hạn không tự gia hạn, vẫn phải nhập mật khẩu', async () => {
    const expired = await token(nowSec() - 31 * DAY, nowSec() - DAY)
    jar.set('hrm_remote', expired)
    expect((await state()).status).toBe(401)
    expect(await (await sessionRoute()).json()).toEqual({ state: 'renewable' })
    expect(jar.get('hrm_remote')).toBe(expired)
  })

  it('không có cookie thì không cấp gì', async () => {
    expect((await state()).status).toBe(401)
    expect(jar.has('hrm_remote')).toBe(false)
  })
})
