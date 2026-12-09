import { describe, expect, it } from 'vitest'
import { isEntryId, parseLogTime, parseSnapshot } from '@/lib/validate'

const base = { projectId: 10, spentOn: '2026-12-09', hours: 8 }

describe('parseLogTime', () => {
  it('nhận đủ trường, cắt khoảng trắng và bỏ trường lạ', () => {
    expect(
      parseLogTime({ ...base, issueId: 5, activityId: 9, category: '  Development ', comments: '  làm API  ', userId: 1, hacker: true }),
    ).toEqual({ issueId: 5, projectId: 10, spentOn: '2026-12-09', hours: 8, activityId: 9, category: 'Development', comments: 'làm API' })
  })

  it('log thẳng vào project (Paid leave): không có issueId, 0 coi như không có', () => {
    expect(parseLogTime(base)).toEqual(base)
    expect(parseLogTime({ ...base, issueId: 0, activityId: 0, category: '   ', comments: '' })).toEqual(base)
  })

  it('làm tròn số giờ 2 chữ số', () => {
    expect(parseLogTime({ ...base, hours: 1.234 })?.hours).toBe(1.23)
    expect(parseLogTime({ ...base, hours: 0.25 })?.hours).toBe(0.25)
    expect(parseLogTime({ ...base, hours: 24 })?.hours).toBe(24)
  })

  it('từ chối nội dung sai', () => {
    const bad: unknown[] = [
      null,
      'x',
      [],
      { ...base, hours: 0.1 },
      { ...base, hours: 24.5 },
      { ...base, hours: '8' },
      { ...base, hours: Number.NaN },
      { ...base, spentOn: '2026-13-01' },
      { ...base, spentOn: '09/12/2026' },
      { ...base, projectId: 0 },
      { ...base, projectId: -1 },
      { ...base, projectId: 1.5 },
      { ...base, projectId: '10' },
      { ...base, issueId: -3 },
      { ...base, activityId: 'dev' },
      { ...base, category: 5 },
      { ...base, category: 'x'.repeat(101) },
      { ...base, comments: 'x'.repeat(1001) },
    ]
    for (const v of bad) expect(parseLogTime(v), JSON.stringify(v)).toBeNull()
  })

  it('isEntryId chỉ nhận số nguyên dương', () => {
    expect(isEntryId(123)).toBe(true)
    for (const v of [0, -1, 1.5, '1', null, 2 ** 31]) expect(isEntryId(v)).toBe(false)
  })
})

describe('parseSnapshot: system và redmine', () => {
  const snap = {
    v: 1,
    at: new Date().toISOString(),
    ok: true,
    session: { state: 'alive' },
    month: { from: '2026-12-01', to: '2026-12-31', rows: [] },
  }
  const named = (id: number, name: string) => ({ id, name })
  const goodEntry = { id: 1, hours: 8, spentOn: '2026-12-01', project: named(10, 'A'), activity: named(9, 'Dev') }

  it('Go gửi null cho mảng rỗng', () => {
    const r = parseSnapshot({ ...snap, redmine: { from: '2026-12-01', to: '2026-12-31', entries: null, tasks: null } })
    expect(r?.redmine).toEqual({ from: '2026-12-01', to: '2026-12-31', entries: [], tasks: [] })
  })

  it('bỏ phần tử sai định dạng, giữ phần còn lại', () => {
    const r = parseSnapshot({
      ...snap,
      redmine: {
        user: 'Giang',
        from: '2026-12-01',
        to: '2026-12-31',
        entries: [goodEntry, { id: 2, hours: '8' }, { ...goodEntry, id: 3, project: { id: 'x' } }],
        tasks: [{ id: 5, project: named(10, 'A') }, { id: 6 }],
        category: { name: 'Activity_Category', options: ['Dev', 'Test'] },
        paidLeave: named(99, 'Paid leave'),
      },
    })
    expect(r?.redmine?.entries.map((e) => e.id)).toEqual([1])
    expect(r?.redmine?.tasks.map((t) => t.id)).toEqual([5])
    expect(r?.redmine?.category?.options).toEqual(['Dev', 'Test'])
    expect(r?.redmine?.paidLeave).toEqual(named(99, 'Paid leave'))
    expect(r?.redmine?.user).toBe('Giang')
  })

  it('category hoặc paidLeave sai thì bỏ riêng trường đó', () => {
    const r = parseSnapshot({
      ...snap,
      redmine: { from: 'a', to: 'b', entries: [], tasks: [], category: { name: 'C', options: [1, 2] }, paidLeave: { id: 'x' } },
    })
    expect(r?.redmine).toBeDefined()
    expect(r?.redmine?.category).toBeUndefined()
    expect(r?.redmine?.paidLeave).toBeUndefined()
  })

  it('redmine hoặc system sai định dạng thì bỏ phần đó, snapshot vẫn nhận', () => {
    const r = parseSnapshot({ ...snap, redmine: { entries: [] }, system: { cpu: 'cao' } })
    expect(r).not.toBeNull()
    expect(r?.redmine).toBeUndefined()
    expect(r?.system).toBeUndefined()
    expect(parseSnapshot({ ...snap, redmine: { from: 'a', to: 'b', entries: Array.from({ length: 1001 }, () => goodEntry) } })?.redmine).toBeUndefined()
  })

  it('cắt ngắn lỗi Redmine', () => {
    const r = parseSnapshot({ ...snap, redmine: { from: 'a', to: 'b', error: 'x'.repeat(500) } })
    expect(r?.redmine?.error).toHaveLength(300)
  })

  it('system: pin chỉ có khi hợp lệ', () => {
    const sys = { cpu: 12.5, memUsed: 4e9, memTotal: 16e9, memPercent: 25, at: '2026-12-09T04:00:00Z' }
    expect(parseSnapshot({ ...snap, system: sys })?.system).toEqual(sys)
    expect(parseSnapshot({ ...snap, system: { ...sys, battery: { percent: 80, charging: 1 } } })?.system?.battery).toEqual({
      percent: 80,
      charging: false,
      pluggedIn: false,
    })
    expect(parseSnapshot({ ...snap, system: { ...sys, battery: { percent: 'đầy' } } })?.system?.battery).toBeUndefined()
  })
})
