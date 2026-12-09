import { createDecipheriv, hkdfSync } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SignJWT } from 'jose'
import { agentHeaders, fake, jar, post, SECRET, setEnv } from './fakes'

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
import { POST as command } from '@/app/api/command/route'
import { GET as renewStatus, POST as renew } from '@/app/api/auth/renew/route'
import { GET as sessionRoute } from '@/app/api/auth/session/route'
import { sessionState, signSession } from '@/lib/auth'
import { sealPassword } from '@/lib/seal'
import type { Command, Sealed } from '@/lib/types'

const DAY = 86400
const PW = 'mật khẩu-đúng 123'
const nowSec = () => Math.floor(Date.now() / 1000)

/** Token đúng chữ ký với hạn tuỳ chọn (giây Unix). */
function tokenWithExp(exp: number): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('owner')
    .setIssuedAt(exp - 30 * DAY)
    .setExpirationTime(exp)
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET))
}

/** Mở gói như hrmgo (renew.go) làm, độc lập với lib/seal.ts. */
function openSealed(id: string, s: Sealed): string {
  const key = Buffer.from(hkdfSync('sha256', SECRET, Buffer.alloc(0), 'hrmgo remote renew v1', 32))
  const raw = Buffer.from(s.c, 'base64url')
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(s.n, 'base64url'))
  d.setAAD(Buffer.from(id))
  d.setAuthTag(raw.subarray(raw.length - 16))
  return Buffer.concat([d.update(raw.subarray(0, raw.length - 16)), d.final()]).toString('utf8')
}

async function renewable(): Promise<void> {
  jar.set('hrm_remote', await tokenWithExp(nowSec() - DAY))
}

async function startRenew(): Promise<{ id: string; cmd: Command }> {
  expect((await renew(post('/api/auth/renew', { password: PW }))).status).toBe(200)
  const id = jar.get('hrm_renew')!
  expect(id).toMatch(/^[a-f0-9]{32}$/)
  const sync = (await (await agentSync(post('/api/agent/sync', {}, agentHeaders))).json()) as { commands: Command[] }
  expect(sync.commands).toHaveLength(1)
  return { id, cmd: sync.commands[0] }
}

beforeEach(() => {
  fake.kv.clear(); fake.lists.clear(); jar.clear()
  vi.restoreAllMocks()
})

describe('trạng thái phiên', () => {
  it('phân biệt còn hạn, gia hạn được và hết hẳn', async () => {
    expect(await sessionState(await signSession())).toBe('valid')
    expect(await sessionState(await tokenWithExp(nowSec() - DAY))).toBe('renewable')
    expect(await sessionState(await tokenWithExp(nowSec() - 31 * DAY))).toBe('none')
    expect(await sessionState('rác')).toBe('none')
    expect(await sessionState(undefined)).toBe('none')
  })

  it('route session trả đúng trạng thái', async () => {
    expect(await (await sessionRoute()).json()).toEqual({ state: 'none' })
    await renewable()
    expect(await (await sessionRoute()).json()).toEqual({ state: 'renewable' })
    jar.set('hrm_remote', await signSession())
    expect(await (await sessionRoute()).json()).toEqual({ state: 'valid' })
  })
})

describe('gia hạn bằng mật khẩu', () => {
  it('chỉ nhận phiên hết hạn trong thời gian ân hạn', async () => {
    expect((await renew(post('/api/auth/renew', { password: PW }))).status).toBe(401)
    jar.set('hrm_remote', await tokenWithExp(nowSec() - 31 * DAY))
    expect((await renew(post('/api/auth/renew', { password: PW }))).status).toBe(401)
    jar.set('hrm_remote', await signSession())
    expect((await renew(post('/api/auth/renew', { password: PW }))).status).toBe(401)
  })

  it('từ chối mật khẩu rỗng, quá dài và request chéo nguồn', async () => {
    await renewable()
    expect((await renew(post('/api/auth/renew', {}))).status).toBe(400)
    expect((await renew(post('/api/auth/renew', { password: 'a'.repeat(513) }))).status).toBe(400)
    expect((await renew(post('/api/auth/renew', { password: PW }, { 'content-type': 'application/json' }))).status).toBe(403)
  })

  it('niêm phong mật khẩu, Redis không thấy bản rõ, thành công thì cấp phiên mới', async () => {
    await renewable()
    expect((await renew(post('/api/auth/renew', { password: PW }))).status).toBe(200)
    const id = jar.get('hrm_renew')!
    expect(JSON.stringify([...fake.kv.entries(), ...fake.lists.entries()])).not.toContain(PW)
    expect(await (await renewStatus()).json()).toMatchObject({ state: 'pending' })

    const sync = (await (await agentSync(post('/api/agent/sync', {}, agentHeaders))).json()) as { commands: Command[] }
    const cmd = sync.commands[0]
    expect(cmd).toMatchObject({ id, action: 'auth.renew' })
    expect(openSealed(id, cmd.payload as Sealed)).toBe(PW)
    expect(() => openSealed('f'.repeat(32), cmd.payload as Sealed)).toThrow() // gói gắn với đúng id lệnh

    await agentSync(post('/api/agent/sync', { results: [{ id, ok: true, message: 'Đã xác nhận mật khẩu' }] }, agentHeaders))
    const old = jar.get('hrm_remote')
    expect(await (await renewStatus()).json()).toMatchObject({ state: 'ok' })
    expect(jar.get('hrm_remote')).not.toBe(old)
    expect(await sessionState(jar.get('hrm_remote'))).toBe('valid')
    expect(jar.has('hrm_renew')).toBe(false)
    expect((await renewStatus()).status).toBe(404)
  })

  it('sai mật khẩu thì giữ nguyên phiên và báo lỗi', async () => {
    await renewable()
    const { id } = await startRenew()
    await agentSync(post('/api/agent/sync', { results: [{ id, ok: false, message: 'Mật khẩu không đúng' }] }, agentHeaders))
    expect(await (await renewStatus()).json()).toMatchObject({ state: 'error', message: 'Mật khẩu không đúng' })
    expect(await sessionState(jar.get('hrm_remote'))).toBe('renewable')
    expect(jar.has('hrm_renew')).toBe(false)
  })

  it('không dùng kết quả của lệnh khác để lấy phiên', async () => {
    await renewable()
    const fid = 'a'.repeat(32)
    fake.kv.set(`hrm:result:${fid}`, { state: 'ok', message: 'Xong', at: Date.now() })
    jar.set('hrm_renew', fid)
    expect(await (await renewStatus()).json()).toMatchObject({ state: 'error' })
    expect(await sessionState(jar.get('hrm_remote'))).toBe('renewable')
  })

  it('hỏi kết quả cần phiên còn gia hạn được', async () => {
    jar.set('hrm_renew', 'b'.repeat(32))
    expect((await renewStatus()).status).toBe(401)
  })

  it('giới hạn 5 lần mỗi 15 phút', async () => {
    await renewable()
    const codes: number[] = []
    for (let i = 0; i < 6; i++) {
      fake.kv.delete('hrm:inflight:auth.renew')
      codes.push((await renew(post('/api/auth/renew', { password: PW }))).status)
    }
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true)
    expect(codes[5]).toBe(429)
  })

  it('/api/command không nhận auth.renew', async () => {
    jar.set('hrm_remote', await signSession())
    const sealed = sealPassword('c'.repeat(32), PW)
    expect((await command(post('/api/command', { action: 'auth.renew', payload: sealed }))).status).toBe(400)
  })
})
