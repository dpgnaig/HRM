import { describe, expect, it } from 'vitest'
import { buildPoints, fmtMinutes, isLateStatus, leaveSpansByDay, monthPoints, summarize, toMinutes } from '@/lib/attendance'
import type { LeaveRec, Row, Snapshot } from '@/lib/types'

const row = (date: string, inn: string, extra: Partial<Row> = {}): Row => ({ date, in: inn, out: '', ...extra })

describe('toMinutes / fmtMinutes', () => {
  it('đọc giờ có và không có giây', () => {
    expect(toMinutes('08:30')).toBe(510)
    expect(toMinutes('08:30:30')).toBe(510.5)
    expect(toMinutes('')).toBeNull()
    expect(toMinutes('25:00')).toBeNull()
  })
  it('định dạng phút', () => {
    expect(fmtMinutes(521)).toBe('08:41')
    expect(fmtMinutes(0)).toBe('00:00')
    expect(fmtMinutes(510.5)).toBe('08:31')
  })
})

describe('isLateStatus', () => {
  it('nhận diện có và không dấu', () => {
    expect(isLateStatus('Late')).toBe(true)
    expect(isLateStatus('Đi muộn')).toBe(true)
    expect(isLateStatus('Di muon')).toBe(true)
    expect(isLateStatus('Trễ')).toBe(true)
    expect(isLateStatus('On time')).toBe(false)
    expect(isLateStatus('')).toBe(false)
  })
})

describe('buildPoints', () => {
  it('muộn theo giờ vào làm, làm tròn xuống giây', () => {
    const p = buildPoints([row('2026-12-01', '08:30:59'), row('2026-12-02', '08:31')], '08:30')
    expect(p.map((x) => x.late)).toEqual([false, true])
  })
  it('muộn theo trạng thái khi chưa đặt giờ vào làm', () => {
    const p = buildPoints([row('2026-12-01', '09:00', { statusIn: 'Đi muộn' }), row('2026-12-02', '09:00')], '')
    expect(p.map((x) => x.late)).toEqual([true, false])
  })
  it('ngày nghỉ phép không bị tính muộn mà là được miễn', () => {
    const [a, b] = buildPoints([row('2026-12-01', '10:00', { leave: 'Nghỉ phép' }), row('2026-12-02', '08:00', { leave: 'x' })], '08:30')
    expect(a).toMatchObject({ late: false, excused: true })
    expect(b).toMatchObject({ late: false, excused: false })
  })
  it('bỏ giờ rỗng, "-" và sắp theo ngày', () => {
    const p = buildPoints([row('2026-12-03', '08:00'), row('2026-12-02', ''), row('2026-12-04', '-'), row('2026-12-01', '08:10', { out: '-' })], '')
    expect(p.map((x) => x.day)).toEqual(['2026-12-01', '2026-12-03'])
    expect(p[0].out).toBe('')
  })
})

describe('summarize', () => {
  it('tính số liệu', () => {
    const pts = buildPoints(
      [row('2026-12-01', '08:00'), row('2026-12-02', '09:00'), row('2026-12-03', '10:00', { leave: 'p' }), row('2026-12-04', '08:20')],
      '08:30',
    )
    const s = summarize(pts)
    expect(s).toMatchObject({ worked: 4, late: 1, excused: 1 })
    expect(s.avg).toBeCloseTo((480 + 540 + 600 + 500) / 4)
    expect(s.earliest?.day).toBe('2026-12-01')
    expect(s.latest?.day).toBe('2026-12-03')
  })
  it('rỗng', () => {
    expect(summarize([])).toEqual({ worked: 0, late: 0, excused: 0, avg: null, earliest: null, latest: null })
  })
})

const leave = (start: string, end: string, status = 'Approved'): LeaveRec => ({ start, end, type: 'Nghỉ phép', duration: 'x', status })
const ctx = (leaves?: LeaveRec[], holidays?: { date: string; title: string }[]) => ({ workStart: '08:30', leaves, holidays })

describe('buildPoints với đơn nghỉ phép và ngày lễ', () => {
  it('nghỉ đã duyệt dời mốc hiệu lực', () => {
    const ls = [leave('2026-12-01 08:00', '2026-12-01 10:00'), leave('2026-12-02 08:00', '2026-12-02 10:00')]
    const p = buildPoints([row('2026-12-01', '10:00:59'), row('2026-12-02', '10:20')], ctx(ls))
    expect(p.map((x) => x.late)).toEqual([false, true])
    expect(p[0].leaves).toHaveLength(1)
  })
  it('nghỉ cả ngày không bao giờ muộn', () => {
    const [p] = buildPoints([row('2026-12-01', '15:00', { statusIn: 'Late' })], ctx([leave('2026-12-01 00:00', '2026-12-01 23:59')]))
    expect(p.late).toBe(false)
  })
  it('đơn chưa duyệt không làm hết muộn, dù row.leave có chữ', () => {
    for (const status of ['Request', 'Rejected']) {
      const [p] = buildPoints([row('2026-12-01', '10:05', { leave: 'Nghỉ phép' })], ctx([leave('2026-12-01 08:00', '2026-12-01 10:00', status)]))
      expect(p).toMatchObject({ late: true, excused: false, leave: 'Nghỉ phép' })
    }
  })
  it('so khớp trạng thái approved không phân biệt hoa thường', () => {
    const [p] = buildPoints([row('2026-12-01', '10:00')], ctx([leave('2026-12-01 08:00', '2026-12-01 10:00', ' approved ')]))
    expect(p.late).toBe(false)
  })
  it('mảng rỗng vẫn dùng thuật toán đầy đủ, bỏ qua row.leave', () => {
    const [p] = buildPoints([row('2026-12-01', '10:00', { leave: 'x' })], ctx([]))
    expect(p).toMatchObject({ late: true, excused: false })
  })
  it('ngày lễ không muộn và ghi excused nếu đáng lẽ muộn', () => {
    const h = [{ date: '2026-12-01', title: 'Quốc khánh' }]
    const [a, b] = buildPoints([row('2026-12-01', '10:00'), row('2026-12-02', '08:00')], ctx([], [...h, { date: '2026-12-02', title: 'Lễ' }]))
    expect(a).toMatchObject({ late: false, excused: true, holiday: 'Quốc khánh' })
    expect(b).toMatchObject({ late: false, excused: false })
  })
  it('đơn nhiều ngày chia theo ngày', () => {
    const ls = [leave('2026-12-01 14:00', '2026-12-03 10:00')]
    const m = leaveSpansByDay(ls)
    expect(m.get('2026-12-01')?.[0]).toMatchObject({ from: 840, to: 1440 })
    expect(m.get('2026-12-02')?.[0]).toMatchObject({ from: 0, to: 1440 })
    expect(m.get('2026-12-03')?.[0]).toMatchObject({ from: 0, to: 600 })
    const p = buildPoints([row('2026-12-02', '13:00'), row('2026-12-03', '10:00'), row('2026-12-03', '10:40')], ctx(ls))
    expect(p.map((x) => x.late)).toEqual([false, false, true])
  })
  it('đơn bắt đầu trước đầu tháng vẫn áp dụng', () => {
    const [p] = buildPoints([row('2026-12-02', '09:00')], ctx([leave('2026-11-30 08:00', '2026-12-02 09:30')]))
    expect(p.late).toBe(false)
  })
  it('không có workStart: muộn theo trạng thái, đơn nghỉ sáng giải thích', () => {
    const rows = [row('2026-12-01', '09:00', { statusIn: 'Late' }), row('2026-12-02', '09:00', { statusIn: 'Late' })]
    const p = buildPoints(rows, { workStart: '', leaves: [leave('2026-12-02 08:00', '2026-12-02 12:00')] })
    expect(p.map((x) => [x.late, x.excused])).toEqual([[true, false], [false, true]])
  })
  it('fallback khi leaves undefined dùng row.leave', () => {
    const [a, b] = buildPoints([row('2026-12-01', '10:00', { leave: 'p' }), row('2026-12-02', '10:00')], ctx(undefined))
    expect(a).toMatchObject({ late: false, excused: true })
    expect(b).toMatchObject({ late: true, excused: false })
  })
})

describe('monthPoints', () => {
  const snap = (month: Partial<Snapshot['month']>, workStart = '08:30') =>
    ({
      today: { workStart },
      month: { from: '2026-12-01', to: '2026-12-31', rows: [row('2026-12-01', '10:00'), row('2026-12-02', '10:05')], ...month },
    }) as unknown as Snapshot
  it('dùng leaves/holidays/workStart của snapshot', () => {
    const p = monthPoints(snap({ leaves: [leave('2026-12-01 08:00', '2026-12-01 10:00')], holidays: [{ date: '2026-12-02', title: 'Lễ' }] }))
    expect(p.map((x) => [x.late, x.excused])).toEqual([[false, true], [false, true]])
    expect(summarize(p)).toMatchObject({ late: 0, excused: 2 })
  })
  it('thiếu leaves thì dự phòng; null thì rỗng', () => {
    expect(monthPoints(snap({})).map((x) => x.late)).toEqual([true, true])
    expect(monthPoints(null)).toEqual([])
  })
})