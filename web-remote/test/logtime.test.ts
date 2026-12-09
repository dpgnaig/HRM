import { describe, expect, it } from 'vitest'
import { buildPoints, leaveSpansByDay, leaveText, shownStatus } from '@/lib/attendance'
import { buildMonth, isPaidLeaveProject, leaveHours, suggestHours } from '@/lib/logtime'
import { buildTargets, defaultCategory, defaultTarget } from '@/lib/logtime-targets'
import type { LeaveRec, RedmineInfo, RmEntry } from '@/lib/types'

let nextId = 1
function entry(spentOn: string, hours: number, extra: Partial<RmEntry> = {}): RmEntry {
  return {
    id: nextId++,
    hours,
    spentOn,
    project: { id: 10, name: 'Dự án A' },
    activity: { id: 9, name: 'Development' },
    ...extra,
  }
}

const PAID = { id: 99, name: 'HR - Paid Leave' }
const paidEntry = (spentOn: string, hours: number) => entry(spentOn, hours, { project: PAID })

function leave(day: string, type: string, from = '08:00', to = '17:00', status = 'Approved'): LeaveRec {
  return { start: `${day} ${from}:00`, end: `${day} ${to}:00`, type, duration: '', status }
}

describe('leaveText / shownStatus', () => {
  it('coi "-", "0", "0.0" là không nghỉ', () => {
    for (const s of ['', '  ', '-', '–', '0', '0.0', '0,00', null, undefined]) expect(leaveText(s)).toBe('')
    expect(leaveText(' Annual Leave ')).toBe('Annual Leave')
    expect(leaveText('0.5')).toBe('0.5')
  })

  it('ẩn nhãn thường lệ, giữ trạng thái có ý nghĩa', () => {
    for (const s of ['NORMAL', 'normal', 'Leave', 'Bình thường', 'Nghỉ phép', '-', '']) expect(shownStatus(s)).toBe('')
    expect(shownStatus('Late')).toBe('Late')
    expect(shownStatus('Về sớm')).toBe('Về sớm')
  })

  it('dòng có leave "-" vẫn bị tính muộn (bản cũ không gửi danh sách đơn)', () => {
    const pts = buildPoints([{ date: '2026-12-02', in: '08:20', out: '', statusIn: 'Late', leave: '-' } as never], '08:00')
    expect(pts[0].late).toBe(true)
    expect(pts[0].leave).toBe('')
  })
})

describe('leaveHours', () => {
  const spans = (from: string, to: string) => leaveSpansByDay([leave('2026-12-07', 'Sick', from, to)]).get('2026-12-07') ?? []

  it('nghỉ nguyên ngày là 8 giờ, trừ giờ nghỉ trưa', () => {
    expect(leaveHours(spans('08:00', '17:00'), '08:00')).toBe(8)
  })

  it('nghỉ nửa ngày sáng hoặc chiều là 4 giờ', () => {
    expect(leaveHours(spans('08:00', '12:00'), '08:00')).toBe(4)
    expect(leaveHours(spans('13:00', '17:00'), '08:00')).toBe(4)
  })

  it('khung làm việc dời theo giờ vào làm', () => {
    // 08:30 -> 17:30: đơn 08:00-17:00 chỉ phủ 08:30-17:00 trừ 1 giờ trưa = 7.5 giờ
    expect(leaveHours(spans('08:00', '17:00'), '08:30')).toBe(7.5)
  })

  it('không có đơn thì 0', () => {
    expect(leaveHours([], '08:00')).toBe(0)
  })
})

describe('isPaidLeaveProject', () => {
  it('khớp Paid leave nhưng không khớp Unpaid leave', () => {
    expect(isPaidLeaveProject('Paid leave')).toBe(true)
    expect(isPaidLeaveProject('HR - Paid Leave')).toBe(true)
    expect(isPaidLeaveProject('paid_leave')).toBe(true)
    expect(isPaidLeaveProject('Unpaid leave')).toBe(false)
  })
})

describe('buildMonth', () => {
  // Tháng 12/2026: 01 là thứ Ba, 05-06 cuối tuần, 04 là ngày lễ, hôm nay là 09.
  const entries = [entry('2026-12-01', 8), entry('2026-12-02', 4), entry('2026-12-09', 2)]
  const ctx = {
    workStart: '08:00',
    leaves: [leave('2026-12-07', 'Annual Leave'), leave('2026-12-08', 'Sick Leave'), leave('2026-12-03', 'Annual Leave', '08:00', '17:00', 'Request')],
    holidays: [{ date: '2026-12-04', title: 'Nghỉ bù' }],
  }
  const { days, summary } = buildMonth('2026-12-01', '2026-12-31', '2026-12-09', entries, ctx)
  const kind = (d: string) => days.find((x) => x.date === d)?.kind

  it('phân loại từng ngày', () => {
    expect(days).toHaveLength(31)
    expect(kind('2026-12-01')).toBe('full')
    expect(kind('2026-12-02')).toBe('partial')
    expect(kind('2026-12-03')).toBe('missing') // đơn chưa duyệt không được tính
    expect(kind('2026-12-04')).toBe('holiday')
    expect(kind('2026-12-05')).toBe('weekend')
    expect(kind('2026-12-07')).toBe('leaveMissing')
    expect(kind('2026-12-08')).toBe('leave')
    expect(kind('2026-12-09')).toBe('today')
    expect(kind('2026-12-10')).toBe('future')
  })

  it('Annual Leave vẫn phải log vào Paid leave, nghỉ loại khác được trừ', () => {
    const d7 = days.find((d) => d.date === '2026-12-07')!
    expect(d7.target).toBe(8)
    expect(d7.annualHours).toBe(8)
    expect(d7.paidMissing).toBe(8)
    const d8 = days.find((d) => d.date === '2026-12-08')!
    expect(d8.target).toBe(0)
    expect(d8.leaveHours).toBe(8)
  })

  it('tổng hợp tháng', () => {
    expect(summary.workdays).toBe(6) // 01, 02, 03, 07, 08, 09
    expect(summary.required).toBe(40)
    expect(summary.logged).toBe(14)
    expect(summary.fullDays).toBe(2) // 01 đủ giờ, 08 nghỉ
    expect(summary.missingDays.map((d) => d.date)).toEqual(['2026-12-02', '2026-12-03', '2026-12-07'])
    expect(summary.missingHours).toBe(20)
    expect(summary.paidMissingDays.map((d) => d.date)).toEqual(['2026-12-07'])
    expect(summary.paidMissingHours).toBe(8)
  })

  it('log đủ Paid leave thì ngày Annual Leave thành leave', () => {
    const r = buildMonth('2026-12-01', '2026-12-31', '2026-12-09', [paidEntry('2026-12-07', 8)], ctx)
    expect(r.days.find((d) => d.date === '2026-12-07')?.kind).toBe('leave')
    expect(r.summary.paidMissingHours).toBe(0)
  })

  it('gợi ý số giờ', () => {
    expect(suggestHours(days.find((d) => d.date === '2026-12-02'))).toBe(4)
    expect(suggestHours(days.find((d) => d.date === '2026-12-07'))).toBe(8)
    expect(suggestHours(days.find((d) => d.date === '2026-12-01'))).toBe(8)
    expect(suggestHours(undefined)).toBe(8)
  })
})

describe('logtime targets', () => {
  const rm: RedmineInfo = {
    from: '2026-12-01',
    to: '2026-12-31',
    entries: [
      entry('2026-12-01', 4, { issueId: 1, category: 'Development' }),
      entry('2026-12-02', 4, { issueId: 2, category: 'Testing' }),
      paidEntry('2026-12-03', 8),
    ],
    tasks: [
      { id: 1, subject: 'Task một', project: { id: 10, name: 'Dự án A' } },
      { id: 2, subject: 'Task hai', project: { id: 10, name: 'Dự án A' }, activityId: 9 },
      { id: 3, subject: 'Task ba', project: { id: 11, name: 'Dự án B' } },
    ],
    category: { name: 'Activity_Category', options: ['Development', 'Testing', 'Leave'] },
    paidLeave: PAID,
  }
  const g = buildTargets(rm)
  const month = buildMonth('2026-12-01', '2026-12-31', '2026-12-09', [], {
    workStart: '08:00',
    leaves: [leave('2026-12-07', 'Annual Leave')],
  })
  const day = (d: string) => month.days.find((x) => x.date === d)!

  it('nhóm Paid leave, task đã log (mới nhất trước) và task được giao', () => {
    expect(g.paid).toMatchObject({ key: 'paid', projectId: 99, paid: true })
    expect(g.logged.map((t) => t.issueId)).toEqual([2, 1])
    expect(g.assigned.map((t) => t.issueId)).toEqual([3])
    expect(g.logged[0]).toMatchObject({ label: '#2 Task hai', projectId: 10, activityId: 9 })
  })

  it('ngày thiếu Paid leave mặc định log vào Paid leave', () => {
    expect(defaultTarget(g, day('2026-12-07'))?.key).toBe('paid')
    expect(defaultTarget(g, day('2026-12-08'))?.issueId).toBe(2)
  })

  it('không có task nào thì rơi về Paid leave', () => {
    const empty = buildTargets({ ...rm, entries: [], tasks: [] })
    expect(defaultTarget(empty, day('2026-12-08'))?.key).toBe('paid')
  })

  it('category mặc định', () => {
    expect(defaultCategory(rm, g.paid)).toBe('Leave')
    expect(defaultCategory(rm, g.logged.find((t) => t.issueId === 1))).toBe('Development')
    expect(defaultCategory(rm, g.assigned[0])).toBe('Testing') // task chưa log: dùng category gần nhất
    expect(defaultCategory({ ...rm, category: undefined }, g.paid)).toBe('')
  })
})
