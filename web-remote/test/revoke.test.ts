import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SignJWT } from 'jose'
import { agentHeaders, fake, jar, post, setEnv } from './fakes'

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

import { POST as revoke } from '@/app/api/agent/revoke/route'
import { GET as state } from '@/app/api/state/route'
import { GET as sessionRoute } from '@/app/api/auth/session/route'
import { POST as renew } from '@/app/api/auth/renew/route'
import { POST as command } from '@/app/api/command/route'
import { COOKIE_MAX_AGE } from '@/lib/auth'

const DAY = 86400
const nowSec = () => Math.floor(Date.now() / 1000)

function token(iat: number, exp: number): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('owner')
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET))
}

async function doRevoke(): Promise<number> {
  const res = await revoke(post('/api/agent/revoke', {}, agentHeaders))
  expect(res.status).toBe(200)
  return ((await res.json()) as { notBefore: number }).notBefore
}

beforeEach(() => {
  fake.kv.clear(); fake.lists.clear(); fake.ttl.clear(); jar.clear()
})

describe('đăng xuất mọi thiết bị', () => {
  it('chỉ agent mới gọi được', async () => {
    expect((await revoke(post('/api/agent/revoke', {}))).status).toBe(401)
    expect(fake.kv.has('hrm:revoked')).toBe(false)
  })

  it('đặt mốc làm tròn lên giây, tự hết hạn sau thời gian sống của cookie', async () => {
    const nb = await doRevoke()
    expect(nb).toBeGreaterThanOrEqual(nowSec())
    expect(fake.kv.get('hrm:revoked')).toBe(nb)
    expect(fake.ttl.get('hrm:revoked')).toBe(COOKIE_MAX_AGE)
  })

  it('phiên còn hạn cấp trước mốc bị từ chối ở mọi route và không được làm mới', async () => {
    const old = await token(nowSec() - 5 * DAY, nowSec() + 25 * DAY)
    jar.set('hrm_remote', old)
    expect((await state()).status).toBe(200)
    const refreshed = jar.get('hrm_remote')!
    fake.kv.delete('hrm:active') // lần gọi trên (trước khi thu hồi) đã đặt

    await doRevoke()
    expect((await state()).status).toBe(401)
    expect(fake.kv.has('hrm:active')).toBe(false)
    expect(await (await sessionRoute()).json()).toEqual({ state: 'none' })
    expect((await command(post('/api/command', { action: 'refresh' }))).status).toBe(401)
    expect(jar.get('hrm_remote')).toBe(refreshed)
  })

  it('phiên đang chờ gia hạn bằng mật khẩu cũng bị thu hồi', async () => {
    jar.set('hrm_remote', await token(nowSec() - 31 * DAY, nowSec() - DAY))
    expect(await (await sessionRoute()).json()).toEqual({ state: 'renewable' })
    await doRevoke()
    expect(await (await sessionRoute()).json()).toEqual({ state: 'none' })
    expect((await renew(post('/api/auth/renew', { password: 'x' }))).status).toBe(401)
  })

  it('đăng nhập lại sau mốc thì dùng bình thường', async () => {
    const nb = await doRevoke()
    jar.set('hrm_remote', await token(nb, nb + 30 * DAY))
    expect((await state()).status).toBe(200)
    expect(await (await sessionRoute()).json()).toEqual({ state: 'valid' })
  })
})
