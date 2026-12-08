import { describe, expect, it } from 'vitest'
import { setEnv } from './fakes'
import { sameOrigin } from '@/lib/guard'
import { fmtAgo, fmtDur, fmtLate, freshness } from '@/lib/format'
import { isAction, parseResults, parseSnapshot } from '@/lib/validate'
import { safeEqual, signSession, verifySession } from '@/lib/auth'

setEnv()

describe('sameOrigin', () => {
  const h = (o: Record<string, string>) => new Request('https://a.test/x', { method: 'POST', headers: o })
  it('cần header tự đặt', () => expect(sameOrigin(h({ 'sec-fetch-site': 'same-origin' }))).toBe(false))
  it('nhận same-origin', () => expect(sameOrigin(h({ 'x-requested-with': 'hrmremote', 'sec-fetch-site': 'same-origin' }))).toBe(true))
  it('từ chối cross-site và same-site', () => {
    expect(sameOrigin(h({ 'x-requested-with': 'hrmremote', 'sec-fetch-site': 'cross-site' }))).toBe(false)
    expect(sameOrigin(h({ 'x-requested-with': 'hrmremote', 'sec-fetch-site': 'same-site' }))).toBe(false)
  })
  it('trình duyệt cũ: so Origin với Host', () => {
    expect(sameOrigin(h({ 'x-requested-with': 'hrmremote', origin: 'https://a.test', host: 'a.test' }))).toBe(true)
    expect(sameOrigin(h({ 'x-requested-with': 'hrmremote', origin: 'https://evil.test', host: 'a.test' }))).toBe(false)
    expect(sameOrigin(h({ 'x-requested-with': 'hrmremote', host: 'a.test' }))).toBe(false)
  })
})

describe('validate', () => {
  it('isAction', () => {
    expect(isAction('checkin')).toBe(true)
    expect(isAction('constructor')).toBe(false)
    expect(isAction(1)).toBe(false)
  })
  it('parseSnapshot kiểm tra phiên bản và cấu trúc', () => {
    const ok = { v: 1, at: '2026-12-08T08:00:00Z', ok: true, session: {}, month: { from: '', to: '', rows: [] } }
    expect(parseSnapshot(ok)).not.toBeNull()
    expect(parseSnapshot({ ...ok, v: 2 })).toBeNull()
    expect(parseSnapshot({ ...ok, at: 'hôm qua' })).toBeNull()
    expect(parseSnapshot({ ...ok, month: { rows: new Array(100).fill({}) } })).toBeNull()
    expect(parseSnapshot(null)).toBeNull()
  })
  it('parseResults lọc phần tử sai và cắt thông báo dài', () => {
    const id = 'a'.repeat(32)
    const r = parseResults([{ id, ok: true, message: 'x'.repeat(1000) }, { id: 'bad', ok: true }, null, { id, ok: 'yes' }])
    expect(r).toHaveLength(1)
    expect(r[0].message).toHaveLength(300)
  })
})

describe('auth', () => {
  it('cookie ký và kiểm tra được, chuỗi lạ bị từ chối', async () => {
    expect(await verifySession(await signSession())).toBe(true)
    expect(await verifySession('abc.def.ghi')).toBe(false)
    expect(await verifySession(undefined)).toBe(false)
  })
  it('cookie ký bằng khoá khác bị từ chối', async () => {
    const t = await signSession()
    process.env.SESSION_SECRET = 'another-secret-0123456789-0123456789'
    expect(await verifySession(t)).toBe(false)
    setEnv()
  })
  it('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true)
    expect(safeEqual('abc', 'abd')).toBe(false)
    expect(safeEqual('abc', 'abcd')).toBe(false)
  })
})

describe('format', () => {
  it('fmtDur/fmtLate/fmtAgo', () => {
    expect(fmtDur(7 * 3600 + 5 * 60)).toBe('7g 05p')
    expect(fmtDur(120)).toBe('2 phút')
    expect(fmtLate(75)).toBe('1g 15p')
    expect(fmtAgo(3)).toBe('vừa xong')
    expect(fmtAgo(125)).toBe('2 phút trước')
  })
  it('freshness', () => {
    expect(freshness(30)).toBe('online')
    expect(freshness(200)).toBe('waking')
    expect(freshness(3000)).toBe('offline')
  })
})