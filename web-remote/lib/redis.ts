import { Redis } from '@upstash/redis'

let client: Redis | null = null

/** Đọc biến môi trường bắt buộc; thiếu thì ném lỗi rõ ràng (route sẽ trả 500 kèm tên biến, không kèm giá trị). */
export function need(name: string, ...alt: string[]): string {
  for (const n of [name, ...alt]) {
    const v = process.env[n]
    if (v) return v
  }
  throw new ConfigError(`Thiếu biến môi trường ${[name, ...alt].join(' hoặc ')}`)
}

export class ConfigError extends Error {}

/** Upstash Redis qua REST (HTTPS). Chấp nhận cả tên biến của Vercel KV và của Upstash. */
export function redis(): Redis {
  if (!client) {
    client = new Redis({
      url: need('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL'),
      token: need('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN'),
    })
  }
  return client
}

/** Khoá Redis. Tiền tố riêng để dùng chung một DB với việc khác cũng không đụng nhau. */
export const K = {
  snapshot: 'hrm:snapshot',
  queue: 'hrm:queue',
  active: 'hrm:active',
  loginReq: 'hrm:loginreq',
  /** Mốc "đăng xuất mọi thiết bị" (giây Unix): phiên cấp trước mốc này bị từ chối. */
  revoked: 'hrm:revoked',
  result: (id: string) => `hrm:result:${id}`,
  inflight: (action: string) => `hrm:inflight:${action}`,
  login: (hash: string) => `hrm:login:${hash}`,
  /** Vé gia hạn đăng nhập: chỉ lệnh auth.renew do /api/auth/renew tạo mới có, nên không đổi được kết quả lệnh khác lấy phiên. */
  renew: (id: string) => `hrm:renew:${id}`,
  rate: (bucket: string, who: string) => `hrm:rate:${bucket}:${who}`,
}
