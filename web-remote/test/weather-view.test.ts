import { describe, expect, it } from 'vitest'
import { clearCoord, COORD_KEY, fmtHour, rainTone, readCoord, weatherView, writeCoord } from '@/lib/weather-view'

const mem = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

describe('weatherView', () => {
  it('ánh xạ mã WMO', () => {
    expect(weatherView(0).label).toBe('Trời quang')
    expect(weatherView(2).label).toBe('Ít mây')
    expect(weatherView(3).label).toBe('Nhiều mây')
    expect(weatherView(45).label).toBe('Sương mù')
    expect(weatherView(53).label).toBe('Mưa phùn')
    expect(weatherView(63).label).toBe('Mưa')
    expect(weatherView(81).label).toBe('Mưa')
    expect(weatherView(73).label).toBe('Tuyết')
    expect(weatherView(95).label).toBe('Dông')
    expect(weatherView(999).label).toBe('Dông')
    expect(weatherView(10).label).toBe('Nhiều mây')
  })
  it('icon khác nhau cho mưa và nắng', () => {
    expect(weatherView(0).icon).not.toBe(weatherView(63).icon)
    expect(weatherView(63).icon).toBe(weatherView(80).icon)
  })
})

describe('rainTone / fmtHour', () => {
  it('ngưỡng mưa', () => {
    expect(rainTone(60)).toBe('high')
    expect(rainTone(59)).toBe('mid')
    expect(rainTone(30)).toBe('mid')
    expect(rainTone(29)).toBe('none')
  })
  it('định dạng giờ', () => {
    expect(fmtHour('2026-05-01T14:00')).toBe('14h')
    expect(fmtHour('2026-05-01T07:00')).toBe('7h')
    expect(fmtHour('2026-05-01T14:00', 'colon')).toBe('14:00')
    expect(fmtHour('xx')).toBe('')
  })
})

describe('toạ độ trong storage', () => {
  it('ghi làm tròn 2 chữ số rồi đọc lại, xoá được', () => {
    const s = mem()
    expect(writeCoord(s, 21.02851, 105.8542)).toEqual({ lat: 21.03, lon: 105.85 })
    expect(readCoord(s)).toEqual({ lat: 21.03, lon: 105.85 })
    clearCoord(s)
    expect(readCoord(s)).toBeNull()
  })
  it('bỏ qua giá trị không hợp lệ', () => {
    for (const v of ['', 'abc', '{}', '{"lat":"1","lon":2}', '{"lat":95,"lon":0}', '{"lat":0,"lon":181}', 'null']) {
      expect(readCoord(mem({ [COORD_KEY]: v }))).toBeNull()
    }
    expect(readCoord(null)).toBeNull()
  })
})
