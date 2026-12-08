import { beforeEach, describe, expect, it, vi } from 'vitest'
import { agentHeaders, fake, jar, post, SAME, setEnv } from './fakes'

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

import { POST as agentSync } from '@/app/api/agent/sync/route'
import { POST as request } from '@/app/api/auth/request/route'

beforeEach(() => {
  fake.kv.clear()
  fake.lists.clear()
  jar.clear()
})

const syncBody = async () =>
  (await (await agentSync(post('/api/agent/sync', {}, agentHeaders))).json()) as { loginRequest: boolean; active: boolean }

describe('POST /api/auth/request (gửi link đăng nhập qua Telegram)', () => {
  it('không cần đăng nhập, ghi yêu cầu và đánh dấu có người xem, không trả gì ngoài ok', async () => {
    const res = await request(post('/api/auth/request', {}))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(fake.kv.has('hrm:loginreq')).toBe(true)
    expect(fake.kv.has('hrm:active')).toBe(true)
    expect(jar.size).toBe(0) // không được cấp cookie
  })

  it('agent nhận yêu cầu đúng một lần', async () => {
    expect((await syncBody()).loginRequest).toBe(false)
    await request(post('/api/auth/request', {}))
    const first = await syncBody()
    expect(first.loginRequest).toBe(true)
    expect(first.active).toBe(true)
    expect((await syncBody()).loginRequest).toBe(false)
  })

  it('chặn request chéo nguồn', async () => {
    expect((await request(post('/api/auth/request', {}, { ...SAME, 'sec-fetch-site': 'cross-site' }))).status).toBe(403)
    expect((await request(post('/api/auth/request', {}, { 'content-type': 'application/json' }))).status).toBe(403)
    expect(fake.kv.has('hrm:loginreq')).toBe(false)
  })

  it('giới hạn 3 lần mỗi 10 phút theo IP', async () => {
    const codes: number[] = []
    for (let i = 0; i < 5; i++) codes.push((await request(post('/api/auth/request', {}))).status)
    expect(codes).toEqual([200, 200, 200, 429, 429])
  })

  it('giới hạn toàn cục 6 lần mỗi giờ dù đổi IP', async () => {
    const from = (ip: string) => ({ ...SAME, 'x-forwarded-for': ip })
    const codes: number[] = []
    for (let i = 0; i < 8; i++) codes.push((await request(post('/api/auth/request', {}, from(`10.0.0.${i}`)))).status)
    expect(codes).toEqual([200, 200, 200, 200, 200, 200, 429, 429])
  })
})