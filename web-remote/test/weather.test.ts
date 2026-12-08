import { describe, expect, it } from 'vitest'
import { forecastUrl, parseForecast, pickPlace } from '@/lib/weather'
import { parseSnapshot } from '@/lib/validate'

const raw = {
  current: { time: '2026-12-08T10:15', temperature_2m: 27.34, apparent_temperature: 30.1, relative_humidity_2m: 78.4, weather_code: 3, wind_speed_10m: 9.26 },
  hourly: {
    time: ['2026-12-08T09:00', '2026-12-08T10:00', '2026-12-08T11:00', '2026-12-08T12:00', '2026-12-08T13:00', '2026-12-08T14:00', '2026-12-08T15:00', '2026-12-08T16:00', '2026-12-08T17:00', '2026-12-08T18:00', '2026-12-08T19:00'],
    temperature_2m: [26, 27, 28, 29, 30, 31, 30, 29, 28, 27, 26],
    precipitation_probability: [0, 5, 10, 20, 30, 40, 60, 70, 50, 20, 10],
    weather_code: [3, 3, 3, 61, 61, 63, 63, 61, 3, 3, 3],
  },
  daily: { temperature_2m_max: [31.2], temperature_2m_min: [24.8], precipitation_probability_max: [70] },
}

describe('parseForecast', () => {
  it('đọc thời tiết hiện tại, tối đa và tối thiểu, xác suất mưa trong ngày', () => {
    const w = parseForecast(raw, 'Hà Nội', 'default', new Date('2026-12-08T03:15:00Z'))!
    expect(w).toMatchObject({ place: 'Hà Nội', source: 'default', temp: 27.3, feelsLike: 30.1, humidity: 78, windKmh: 9.3, code: 3, tempMax: 31.2, tempMin: 24.8, rainChance: 70 })
    expect(w.updatedAt).toBe('2026-12-08T03:15:00.000Z')
  })
  it('chỉ lấy các giờ từ giờ hiện tại trở đi, tối đa 8 giờ', () => {
    const w = parseForecast(raw, 'x', 'ip')!
    expect(w.hours).toHaveLength(8)
    expect(w.hours[0]).toEqual({ time: '2026-12-08T10:00', temp: 27, rain: 5, code: 3 })
    expect(w.hours.at(-1)?.time).toBe('2026-12-08T17:00')
  })
  it('thiếu trường bắt buộc thì từ chối', () => {
    expect(parseForecast(null, 'x', 'ip')).toBeNull()
    expect(parseForecast({}, 'x', 'ip')).toBeNull()
    expect(parseForecast({ ...raw, daily: {} }, 'x', 'ip')).toBeNull()
    expect(parseForecast({ ...raw, current: { ...raw.current, temperature_2m: 'nóng' } }, 'x', 'ip')).toBeNull()
  })
  it('thiếu hourly vẫn cho kết quả với danh sách giờ rỗng', () => {
    expect(parseForecast({ current: raw.current, daily: raw.daily }, 'x', 'ip')!.hours).toEqual([])
  })
})

describe('pickPlace', () => {
  const none = { lat: null, lon: null }
  const h = (o: Record<string, string> = {}) => new Headers(o)
  it('ưu tiên toạ độ trình duyệt và làm tròn 2 chữ số', () => {
    expect(pickPlace({ lat: '10.77654', lon: '106.70098' }, h(), {})).toMatchObject({ lat: 10.78, lon: 106.7, source: 'query' })
  })
  it('từ chối toạ độ sai hoặc thiếu một nửa', () => {
    for (const q of [{ lat: '91', lon: '0' }, { lat: 'abc', lon: '1' }, { lat: '1', lon: null }, { lat: '', lon: '' }]) {
      expect(pickPlace(q, h(), {}), JSON.stringify(q)).toHaveProperty('error')
    }
  })
  it('không có toạ độ thì dùng IP của Vercel, giải mã tên thành phố', () => {
    const p = pickPlace(none, h({ 'x-vercel-ip-latitude': '10.8', 'x-vercel-ip-longitude': '106.6', 'x-vercel-ip-city': 'H%E1%BB%93%20Ch%C3%AD%20Minh' }), {})
    expect(p).toMatchObject({ lat: 10.8, lon: 106.6, name: 'Hồ Chí Minh', source: 'ip' })
  })
  it('header IP hỏng thì rơi xuống biến môi trường, rồi Hà Nội', () => {
    expect(pickPlace(none, h({ 'x-vercel-ip-latitude': 'x', 'x-vercel-ip-longitude': 'y' }), { WEATHER_LAT: '16.05', WEATHER_LON: '108.2', WEATHER_PLACE: 'Đà Nẵng' })).toMatchObject({ name: 'Đà Nẵng', source: 'env' })
    expect(pickPlace(none, h(), {})).toMatchObject({ name: 'Hà Nội', source: 'default' })
    expect(pickPlace(none, h(), { WEATHER_LAT: '999', WEATHER_LON: '1' })).toMatchObject({ source: 'default' })
  })
  it('forecastUrl dùng toạ độ 2 chữ số và múi giờ tự động', () => {
    const u = new URL(forecastUrl(21.03, 105.85))
    expect(u.searchParams.get('latitude')).toBe('21.03')
    expect(u.searchParams.get('timezone')).toBe('auto')
  })
})

describe('parseSnapshot với nghỉ phép và ngày lễ', () => {
  const base = { v: 1, at: '2026-12-08T08:00:00Z', ok: true, session: {}, month: { from: '', to: '', rows: [] } }
  it('nhận snapshot có hoặc không có leaves/holidays', () => {
    expect(parseSnapshot(base)).not.toBeNull()
    expect(parseSnapshot({ ...base, month: { ...base.month, leaves: [], holidays: [] } })).not.toBeNull()
  })
  it('từ chối sai kiểu hoặc quá nhiều', () => {
    expect(parseSnapshot({ ...base, month: { ...base.month, leaves: 'x' } })).toBeNull()
    expect(parseSnapshot({ ...base, month: { ...base.month, leaves: new Array(201).fill({}) } })).toBeNull()
    expect(parseSnapshot({ ...base, month: { ...base.month, holidays: new Array(101).fill({}) } })).toBeNull()
  })
})