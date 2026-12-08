import { ConfigError } from '@/lib/redis'

export const CSRF_HEADER = 'x-requested-with'
export const CSRF_VALUE = 'hrmremote'

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Biến lỗi thành phản hồi: lỗi cấu hình trả 500 kèm tên biến thiếu, lỗi khác trả 500 chung chung (chi tiết chỉ ở log). */
export function fail(e: unknown): Response {
  if (e instanceof ConfigError) return json({ error: e.message }, 500)
  console.error('lỗi máy chủ:', e)
  return json({ error: 'Lỗi máy chủ' }, 500)
}

/**
 * Chặn request đổi dữ liệu không đến từ chính trang này (CSRF):
 * 1. bắt buộc header tự đặt (trình duyệt không tự thêm được vào request chéo nguồn nếu không qua preflight);
 * 2. nếu có Sec-Fetch-Site (do trình duyệt đặt, trang web không giả được) thì chỉ nhận same-origin;
 * 3. trình duyệt cũ không có thì so Origin với Host.
 */
export function sameOrigin(req: Request): boolean {
  if (req.headers.get(CSRF_HEADER) !== CSRF_VALUE) return false
  const site = req.headers.get('sec-fetch-site')
  if (site) return site === 'same-origin'
  const origin = req.headers.get('origin')
  const host = req.headers.get('host')
  if (!origin || !host) return false
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase()
  } catch {
    return false
  }
}

/** Địa chỉ client. Vercel tự đặt x-vercel-forwarded-for / x-forwarded-for nên đáng tin khi chạy trên Vercel. */
export function clientIp(req: Request): string {
  const v = req.headers.get('x-vercel-forwarded-for') ?? req.headers.get('x-forwarded-for') ?? req.headers.get('x-real-ip') ?? 'unknown'
  return v.split(',')[0].trim() || 'unknown'
}
