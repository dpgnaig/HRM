import { isLoggedIn } from '@/lib/auth'
import { fail, json } from '@/lib/guard'
import { K, redis } from '@/lib/redis'
import type { Snapshot, StateResponse } from '@/lib/types'

/** Trang đang mở gọi định kỳ: trả ảnh chụp mới nhất và đánh dấu "có người đang xem" 45 giây để agent hỏi lệnh dày hơn. */
export async function GET() {
  try {
    if (!(await isLoggedIn())) return json({ error: 'Cần đăng nhập' }, 401)
    const p = redis().pipeline()
    p.get<Snapshot>(K.snapshot)
    p.set(K.active, 1, { ex: 45 })
    const [snapshot] = await p.exec<[Snapshot | null, unknown]>()
    const body: StateResponse = { snapshot: snapshot ?? null, now: Date.now() }
    return json(body)
  } catch (e) {
    return fail(e)
  }
}