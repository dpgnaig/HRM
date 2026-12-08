import { describe, expect, it } from 'vitest'
import { fmtNextRun } from '@/lib/format'
import { validateScheduleForm } from '@/lib/schedule'

describe('lịch hẹn', () => {
  it('định dạng giờ chạy kế tiếp theo giờ địa phương', () => {
    expect(fmtNextRun(new Date(2026, 11, 7, 8, 25).toISOString())).toBe('Thứ Hai 07/12 08:25')
    expect(fmtNextRun(new Date(2026, 11, 13, 17, 5).toISOString())).toBe('Chủ nhật 13/12 17:05')
    expect(fmtNextRun('hỏng')).toBe('hỏng')
  })

  it('kiểm tra form', () => {
    expect(validateScheduleForm({ time: '08:30', days: [1], jitter: 0 })).toBe('')
    expect(validateScheduleForm({ time: '', days: [1], jitter: 0 })).not.toBe('')
    expect(validateScheduleForm({ time: '25:00', days: [1], jitter: 0 })).not.toBe('')
    expect(validateScheduleForm({ time: '08:30', days: [], jitter: 0 })).not.toBe('')
    expect(validateScheduleForm({ time: '08:30', days: [1], jitter: 31 })).not.toBe('')
  })
})