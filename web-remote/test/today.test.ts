import { describe, expect, it } from 'vitest'
import {
  WORK_SECONDS,
  dayBalance,
  expectedCheckOut,
  fmtDateHeading,
  fmtRunWhen,
  latestLog,
  pickNextSchedule,
  progressPercent,
  remainingSec,
} from '@/lib/today'
import type { Schedule, ScheduleLog } from '@/lib/types'

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi)
const iso = (d: Date) => d.toISOString()

const sch = (id: string, nextRun: string | undefined, enabled = true): Schedule => ({
  id,
  action: 'checkout',
  time: '17:35',
  days: [1, 2, 3, 4, 5],
  jitter: 0,
  enabled,
  nextRun,
})

describe('fmtDateHeading', () => {
  it('dùng today.date', () => {
    expect(fmtDateHeading(local(2026, 12, 9).getTime(), '2026-12-08')).toBe('Thứ Ba, 08/12/2026')
  })
  it('rơi về giờ hiện tại khi thiếu hoặc sai ngày', () => {
    const now = local(2026, 12, 7, 10).getTime()
    expect(fmtDateHeading(now)).toBe('Thứ Hai, 07/12/2026')
    expect(fmtDateHeading(now, 'abc')).toBe('Thứ Hai, 07/12/2026')
  })
})

describe('tiến độ', () => {
  it('còn lại và phần trăm', () => {
    const w = 5 * 3600 + 20 * 60
    expect(remainingSec(w)).toBe(2 * 3600 + 40 * 60)
    expect(progressPercent(w)).toBeCloseTo(66.67, 1)
    expect(remainingSec(WORK_SECONDS + 100)).toBe(0)
    expect(progressPercent(WORK_SECONDS * 2)).toBe(100)
  })
  it('giờ ra dự kiến', () => {
    const now = local(2026, 12, 8, 14, 30).getTime()
    expect(expectedCheckOut(now, 5 * 3600 + 20 * 60)).toBe('17:10')
    expect(expectedCheckOut(now, WORK_SECONDS)).toBe('14:30')
  })
  it('đủ, dư, thiếu giờ', () => {
    expect(dayBalance(WORK_SECONDS)).toEqual({ kind: 'enough', sec: 0 })
    expect(dayBalance(WORK_SECONDS + 30)).toEqual({ kind: 'enough', sec: 0 })
    expect(dayBalance(WORK_SECONDS + 600)).toEqual({ kind: 'over', sec: 600 })
    expect(dayBalance(WORK_SECONDS - 25 * 60)).toEqual({ kind: 'short', sec: 25 * 60 })
    expect(dayBalance(WORK_SECONDS - 25 * 60 - 10)).toEqual({ kind: 'short', sec: 26 * 60 })
  })
})

describe('pickNextSchedule', () => {
  const a = iso(local(2026, 12, 8, 17, 36))
  const b = iso(local(2026, 12, 8, 8, 20))
  it('chọn lịch bật có nextRun sớm nhất', () => {
    expect(pickNextSchedule([sch('a', a), sch('b', b), sch('c', iso(local(2026, 12, 8, 7, 0)), false)])?.id).toBe('b')
  })
  it('bỏ lịch thiếu hoặc sai nextRun', () => {
    expect(pickNextSchedule([sch('a', undefined), sch('b', 'xx')])).toBeNull()
    expect(pickNextSchedule(undefined)).toBeNull()
    expect(pickNextSchedule([])).toBeNull()
  })
})

describe('latestLog', () => {
  const log = (at: Date, message: string): ScheduleLog => ({ at: iso(at), level: 'info', message })
  it('lấy bản ghi mới nhất theo at', () => {
    const l = latestLog([log(local(2026, 12, 8, 9), 'b'), log(local(2026, 12, 8, 17), 'c'), log(local(2026, 12, 8, 8), 'a')])
    expect(l?.message).toBe('c')
  })
  it('rỗng thì null', () => {
    expect(latestLog([])).toBeNull()
    expect(latestLog(undefined)).toBeNull()
  })
})

describe('fmtRunWhen', () => {
  const now = local(2026, 12, 8, 12).getTime()
  it('hôm nay, ngày mai, ngày khác', () => {
    expect(fmtRunWhen(iso(local(2026, 12, 8, 17, 36)), now)).toBe('Hôm nay 17:36')
    expect(fmtRunWhen(iso(local(2026, 12, 9, 8, 5)), now)).toBe('Ngày mai 08:05')
    expect(fmtRunWhen(iso(local(2026, 12, 11, 8, 5)), now)).toBe('Thứ Sáu 11/12 08:05')
  })
})

