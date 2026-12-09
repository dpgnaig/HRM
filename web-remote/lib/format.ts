/** "07:05" từ số giây. Dưới 1 giờ thì "42 phút". */
export function fmtDur(sec: number): string {
  const m = Math.max(0, Math.floor(sec / 60))
  const h = Math.floor(m / 60)
  return h > 0 ? `${h}g ${String(m % 60).padStart(2, '0')}p` : `${m} phút`
}

export function fmtLate(min: number): string {
  return min >= 60 ? `${Math.floor(min / 60)}g ${String(min % 60).padStart(2, '0')}p` : `${min} phút`
}

/** "vừa xong", "45 giây trước", "3 phút trước", "2 giờ trước". */
export function fmtAgo(sec: number): string {
  if (sec < 5) return 'vừa xong'
  if (sec < 60) return `${Math.floor(sec)} giây trước`
  if (sec < 3600) return `${Math.floor(sec / 60)} phút trước`
  if (sec < 86400) return `${Math.floor(sec / 3600)} giờ trước`
  return `${Math.floor(sec / 86400)} ngày trước`
}

/** "2026-12-08" thành "08/12". */
export function fmtDay(d: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(d)
  return m ? `${m[2]}/${m[1]}` : d
}

export type Freshness = 'online' | 'waking' | 'offline'

/**
 * Độ mới của ảnh chụp. Trang đang mở thì agent làm mới mỗi 30 giây (sau tối đa 20 giây phát hiện),
 * nên quá 90 giây là đang chờ máy phản hồi, quá 10 phút là máy tắt hoặc mất mạng.
 */
export function freshness(ageSec: number): Freshness {
  if (ageSec <= 90) return 'online'
  if (ageSec <= 600) return 'waking'
  return 'offline'
}
const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const p2 = (n: number) => String(n).padStart(2, '0')

/** "08/12 08:25" theo giờ của trình duyệt. Chuỗi sai thì trả về nguyên văn. */
export function fmtDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`
}

/** "Thứ Hai 08/12 08:25" theo giờ của trình duyệt. */
export function fmtNextRun(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${WEEKDAY[d.getDay()]} ${fmtDateTime(iso)}`
}
