import { K, redis } from '@/lib/redis'

/**
 * Giới hạn số lần gọi trong một cửa sổ cố định. Trả true nếu còn được phép.
 * INCR mỗi lần; EXPIRE chỉ đặt ở lần đầu của cửa sổ.
 */
export async function allow(bucket: string, who: string, max: number, windowSec: number): Promise<boolean> {
  const key = K.rate(bucket, who)
  const r = redis()
  const n = await r.incr(key)
  if (n === 1) await r.expire(key, windowSec)
  return n <= max
}