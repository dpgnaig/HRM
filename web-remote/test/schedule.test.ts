import { beforeEach, describe, expect, it, vi } from 'vitest'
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

import { POST as agentSync } from '@/app/api/agent/sync/route'
import { POST as agentLogin } from '@/app/api/agent/login/route'
import { POST as authLogin } from '@/app/api/auth/login/route'
import { POST as command } from '@/app/api/command/route'
import { parseScheduleInput, parseSnapshot } from '@/lib/validate'

const good = { action: 'checkin', time: '08:25', days: [1, 2, 3, 4, 5], jitter: 5, enabled: true }

beforeEach(() => {
  fake.kv.clear()
  fake.lists.clear()
  jar.clear()
})

async function login() {
  const token = 'A'.repeat(43)
  await agentLogin(post('/api/agent/login', { token }, agentHeaders))
  expect((await authLogin(post('/api/auth/login', { token }))).status).toBe(200)
}

describe('parseScheduleInput', () => {
  it('chấp nhận lịch hợp lệ, sắp và khử trùng ngày, chỉ giữ trường cho phép', () => {
    expect(parseScheduleInput({ ...good, days: [5, 1, 1, 3], extra: 'x' })).toEqual({ ...good, days: [1, 3, 5] })
    expect(parseScheduleInput({ ...good, id: 'abcd1234' })?.id).toBe('abcd1234')
  })
  it('từ chối dữ liệu sai', () => {
    const bad: unknown[] = [
      null, 'x', {},
      { ...good, action: 'refresh' },
      { ...good, time: '24:00' },
      { ...good, time: '8:25' },
      { ...good, days: [] },
      { ...good, days: [0] },
      { ...good, days: [8] },
      { ...good, days: [1.5] },
      { ...good, jitter: -1 },
      { ...good, jitter: 31 },
      { ...good, jitter: 1.5 },
      { ...good, jitter: '5' },
      { ...good, enabled: 'yes' },
      { ...good, id: '../x' },
      { ...good, id: 'ABCD1234' },
    ]
    for (const b of bad) expect(parseScheduleInput(b), JSON.stringify(b)).toBeNull()
  })
})

describe('parseSnapshot với lịch', () => {
  const base = { v: 1, at: '2026-12-08T08:00:00Z', ok: true, session: {}, month: { from: '', to: '', rows: [] } }
  it('chấp nhận snapshot có và không có lịch', () => {
    expect(parseSnapshot(base)).not.toBeNull()
    expect(parseSnapshot({ ...base, schedules: [], scheduleHistory: [] })).not.toBeNull()
  })
  it('từ chối lịch sai kiểu hoặc quá nhiều', () => {
    expect(parseSnapshot({ ...base, schedules: 'x' })).toBeNull()
    expect(parseSnapshot({ ...base, schedules: new Array(21).fill({}) })).toBeNull()
    expect(parseSnapshot({ ...base, scheduleHistory: new Array(51).fill({}) })).toBeNull()
  })
})

describe('POST /api/command với lịch', () => {
  it('nhận schedule.save hợp lệ và đưa payload vào hàng đợi cho agent', async () => {
    await login()
    const res = await command(post('/api/command', { action: 'schedule.save', payload: { ...good, extra: 1 } }))
    expect(res.status).toBe(200)
    const sync = (await (await agentSync(post('/api/agent/sync', {}, agentHeaders))).json()) as {
      commands: { action: string; payload: Record<string, unknown> }[]
    }
    expect(sync.commands).toHaveLength(1)
    expect(sync.commands[0].action).toBe('schedule.save')
    expect(sync.commands[0].payload).toEqual(good) // trường lạ đã bị loại
  })

  it('nhận schedule.delete với id hợp lệ', async () => {
    await login()
    expect((await command(post('/api/command', { action: 'schedule.delete', payload: { id: 'abcd1234' } }))).status).toBe(200)
  })

  it('từ chối payload sai và không đưa gì vào hàng đợi', async () => {
    await login()
    const cases = [
      { action: 'schedule.save' },
      { action: 'schedule.save', payload: { ...good, time: '99:99' } },
      { action: 'schedule.save', payload: { ...good, days: [] } },
      { action: 'schedule.delete' },
      { action: 'schedule.delete', payload: { id: '../etc' } },
      { action: 'schedule.delete', payload: null },
    ]
    for (const c of cases) expect((await command(post('/api/command', c))).status, JSON.stringify(c)).toBe(400)
    expect(fake.lists.get('hrm:queue') ?? []).toHaveLength(0)
  })

  it('lệnh lịch cần đăng nhập', async () => {
    expect((await command(post('/api/command', { action: 'schedule.save', payload: good }))).status).toBe(401)
  })

  it('payload bị bỏ qua với checkin/refresh', async () => {
    await login()
    expect((await command(post('/api/command', { action: 'refresh', payload: { x: 1 } }))).status).toBe(200)
    const sync = (await (await agentSync(post('/api/agent/sync', {}, agentHeaders))).json()) as { commands: { payload?: unknown }[] }
    expect(sync.commands[0].payload).toBeUndefined()
  })
})