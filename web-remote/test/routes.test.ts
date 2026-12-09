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
import { POST as agentLogin } from '@/app/api/agent/login/route'
import { POST as authLogin } from '@/app/api/auth/login/route'
import { POST as command } from '@/app/api/command/route'
import { GET as commandResult } from '@/app/api/command/[id]/route'
import { GET as state } from '@/app/api/state/route'
import { sha256Hex } from '@/lib/auth'

const snapshot = {
  v: 1, at: new Date().toISOString(), ok: true, session: { state: 'alive' },
  month: { from: '2026-12-01', to: '2026-12-08', rows: [] },
}

beforeEach(() => {
  fake.kv.clear(); fake.lists.clear(); jar.clear()
  vi.restoreAllMocks()
})

async function login(): Promise<void> {
  const token = 'A'.repeat(43)
  const r = await agentLogin(post('/api/agent/login', { token }, agentHeaders))
  expect(r.status).toBe(200)
  const res = await authLogin(post('/api/auth/login', { token }))
  expect(res.status).toBe(200)
  expect(jar.get('hrm_remote')).toBeTruthy()
}

describe('agent API', () => {
  it('từ chối khi thiếu hoặc sai mã bí mật', async () => {
    expect((await agentSync(post('/api/agent/sync', {}, { 'content-type': 'application/json' }))).status).toBe(401)
    expect((await agentSync(post('/api/agent/sync', {}, { authorization: 'Bearer wrong', 'content-type': 'application/json' }))).status).toBe(401)
    expect((await agentLogin(post('/api/agent/login', { token: 'A'.repeat(43) }, { 'content-type': 'application/json' }))).status).toBe(401)
  })

  it('lưu snapshot và trả lệnh đang chờ, đồng thời báo có người đang mở trang', async () => {
    await login()
    const sent = await command(post('/api/command', { action: 'refresh' }))
    const { id } = (await sent.json()) as { id: string }

    const res = await agentSync(post('/api/agent/sync', { snapshot }, agentHeaders))
    const body = (await res.json()) as { commands: { id: string; action: string }[]; active: boolean }
    expect(body.commands).toHaveLength(1)
    expect(body.commands[0]).toMatchObject({ id, action: 'refresh' })
    expect(body.active).toBe(true)
    expect(fake.kv.get('hrm:snapshot')).toMatchObject({ v: 1 })

    const again = (await (await agentSync(post('/api/agent/sync', {}, agentHeaders))).json()) as { commands: unknown[] }
    expect(again.commands).toHaveLength(0) // lệnh chỉ giao một lần
  })

  it('từ chối snapshot sai định dạng', async () => {
    const res = await agentSync(post('/api/agent/sync', { snapshot: { v: 99 } }, agentHeaders))
    expect(res.status).toBe(400)
  })

  it('ghi kết quả lệnh để trang đọc được, bỏ qua id sai', async () => {
    await login()
    const { id } = (await (await command(post('/api/command', { action: 'refresh' }))).json()) as { id: string }
    const pending = await commandResult(new Request('https://remote.test/x'), { params: Promise.resolve({ id }) })
    expect(await pending.json()).toMatchObject({ state: 'pending' })

    await agentSync(post('/api/agent/sync', { results: [{ id, ok: true, message: 'Xong' }, { id: '../x', ok: true, message: 'bad' }] }, agentHeaders))
    const done = await commandResult(new Request('https://remote.test/x'), { params: Promise.resolve({ id }) })
    expect(await done.json()).toMatchObject({ state: 'ok', message: 'Xong' })
    expect([...fake.kv.keys()].some((k) => k.includes('..'))).toBe(false)
  })
})

describe('đăng nhập', () => {
  it('mã dùng được đúng một lần', async () => {
    const token = 'B'.repeat(43)
    await agentLogin(post('/api/agent/login', { token }, agentHeaders))
    expect(fake.kv.has(`hrm:login:${sha256Hex(token)}`)).toBe(true) // chỉ lưu bản băm
    expect([...fake.kv.keys()].some((k) => k.includes(token))).toBe(false)
    expect((await authLogin(post('/api/auth/login', { token }))).status).toBe(200)
    expect((await authLogin(post('/api/auth/login', { token }))).status).toBe(401)
  })

  it('từ chối mã lạ, mã sai định dạng và request chéo nguồn', async () => {
    expect((await authLogin(post('/api/auth/login', { token: 'C'.repeat(43) }))).status).toBe(401)
    expect((await authLogin(post('/api/auth/login', { token: '<script>' }))).status).toBe(400)
    expect((await authLogin(post('/api/auth/login', { token: 'D'.repeat(43) }, { ...SAME, 'sec-fetch-site': 'cross-site' }))).status).toBe(403)
    expect((await authLogin(post('/api/auth/login', { token: 'D'.repeat(43) }, { 'content-type': 'application/json' }))).status).toBe(403)
  })

  it('khoá sau 10 lần thử sai', async () => {
    let last = 0
    for (let i = 0; i < 12; i++) last = (await authLogin(post('/api/auth/login', { token: 'E'.repeat(43) }))).status
    expect(last).toBe(429)
  })
})

describe('lệnh từ trang', () => {
  it('cần đăng nhập', async () => {
    expect((await command(post('/api/command', { action: 'checkin' }))).status).toBe(401)
    expect((await state()).status).toBe(401)
  })

  it('chỉ nhận hành động trong danh sách', async () => {
    await login()
    expect((await command(post('/api/command', { action: 'rm -rf' }))).status).toBe(400)
    expect((await command(post('/api/command', {}))).status).toBe(400)
    expect(fake.lists.get('hrm:queue') ?? []).toHaveLength(0)
  })

  it('chặn request chéo nguồn dù đã đăng nhập', async () => {
    await login()
    expect((await command(post('/api/command', { action: 'checkin' }, { ...SAME, 'sec-fetch-site': 'cross-site' }))).status).toBe(403)
    expect(fake.lists.get('hrm:queue') ?? []).toHaveLength(0)
  })

  it('chặn bấm check-in hai lần liên tiếp', async () => {
    await login()
    expect((await command(post('/api/command', { action: 'checkin' }))).status).toBe(200)
    expect((await command(post('/api/command', { action: 'checkin' }))).status).toBe(409)
    expect((await command(post('/api/command', { action: 'checkout' }))).status).toBe(200)
  })

  it('giới hạn tần suất', async () => {
    await login()
    const codes: number[] = []
    for (let i = 0; i < 14; i++) codes.push((await command(post('/api/command', { action: 'refresh' }))).status)
    expect(codes.at(-1)).toBe(429)
  })

  it('/api/state trả snapshot và đánh dấu đang có người xem', async () => {
    await login()
    await agentSync(post('/api/agent/sync', { snapshot }, agentHeaders))
    const res = await state()
    const body = (await res.json()) as { snapshot: { v: number } | null }
    expect(body.snapshot?.v).toBe(1)
    expect(fake.kv.has('hrm:active')).toBe(true)
  })
})
describe('lệnh log time', () => {
  const input = { issueId: 5, projectId: 10, spentOn: '2026-12-09', hours: 4, category: ' Development ', comments: ' làm API ' }

  async function queued(): Promise<{ action: string; payload?: unknown }[]> {
    const res = await agentSync(post('/api/agent/sync', { snapshot }, agentHeaders))
    return ((await res.json()) as { commands: { action: string; payload?: unknown }[] }).commands
  }

  it('đưa lệnh logtime đã làm sạch vào hàng đợi', async () => {
    await login()
    const res = await command(post('/api/command', { action: 'logtime', payload: { ...input, userId: 7 } }))
    expect(res.status).toBe(200)
    const cmds = await queued()
    expect(cmds).toHaveLength(1)
    expect(cmds[0]).toMatchObject({
      action: 'logtime',
      payload: { issueId: 5, projectId: 10, spentOn: '2026-12-09', hours: 4, category: 'Development', comments: 'làm API' },
    })
    expect(cmds[0].payload).not.toHaveProperty('userId')
  })

  it('từ chối nội dung log time sai', async () => {
    await login()
    for (const payload of [undefined, { ...input, hours: 0 }, { ...input, hours: 30 }, { ...input, spentOn: '2026-02-31x' }, { ...input, projectId: 'a' }]) {
      expect((await command(post('/api/command', { action: 'logtime', payload }))).status).toBe(400)
    }
    expect(await queued()).toHaveLength(0)
  })

  it('chặn gửi trùng hệt, vẫn cho log task khác cùng ngày', async () => {
    await login()
    expect((await command(post('/api/command', { action: 'logtime', payload: input }))).status).toBe(200)
    expect((await command(post('/api/command', { action: 'logtime', payload: input }))).status).toBe(409)
    expect((await command(post('/api/command', { action: 'logtime', payload: { ...input, issueId: 6 } }))).status).toBe(200)
    expect((await command(post('/api/command', { action: 'logtime', payload: { projectId: 99, spentOn: '2026-12-09', hours: 4 } }))).status).toBe(200)
    expect(await queued()).toHaveLength(3)
  })

  it('xoá time entry: kiểm tra mã và chặn bấm hai lần', async () => {
    await login()
    for (const payload of [undefined, {}, { id: '12' }, { id: 0 }, { id: 1.5 }]) {
      expect((await command(post('/api/command', { action: 'logtime.delete', payload }))).status).toBe(400)
    }
    expect((await command(post('/api/command', { action: 'logtime.delete', payload: { id: 12, extra: 1 } }))).status).toBe(200)
    expect((await command(post('/api/command', { action: 'logtime.delete', payload: { id: 12 } }))).status).toBe(409)
    expect((await command(post('/api/command', { action: 'logtime.delete', payload: { id: 13 } }))).status).toBe(200)
    const cmds = await queued()
    expect(cmds.map((c) => c.payload)).toEqual(expect.arrayContaining([{ id: 12 }, { id: 13 }]))
  })
})
