import { isAgent } from '@/lib/auth'
import { fail, json } from '@/lib/guard'
import { K, redis } from '@/lib/redis'
import { parseResults, parseSnapshot } from '@/lib/validate'
import type { Command } from '@/lib/types'

/**
 * Agent (hrmgo) gọi định kỳ: đẩy ảnh chụp trạng thái và kết quả lệnh, nhận lệnh đang chờ.
 * Gói trong một pipeline nên chỉ tốn một lượt gọi Redis; không giữ kết nối chờ vì Vercel Hobby giới hạn 10 giây.
 */
export async function POST(req: Request) {
  try {
    if (!isAgent(req)) return json({ error: 'unauthorized' }, 401)
    if (Number(req.headers.get('content-length') ?? 0) > 200_000) return json({ error: 'quá lớn' }, 413)
    const body = (await req.json().catch(() => ({}))) as { snapshot?: unknown; results?: unknown }

    const snap = body.snapshot ? parseSnapshot(body.snapshot) : null
    if (body.snapshot && !snap) return json({ error: 'snapshot không hợp lệ' }, 400)
    const results = parseResults(body.results)

    const p = redis().pipeline()
    if (snap) p.set(K.snapshot, snap, { ex: 7 * 24 * 3600 })
    for (const r of results) {
      p.set(K.result(r.id), { state: r.ok ? 'ok' : 'error', message: r.message, at: Date.now() }, { ex: 300 })
    }
    p.getdel(K.loginReq) // đọc và xoá: mỗi yêu cầu chỉ giao cho hrmgo một lần
    p.rpop(K.queue, 5)
    p.exists(K.active)
    const out = await p.exec()

    const loginRequest = out[out.length - 3] !== null
    const commands = (out[out.length - 2] as Command[] | null) ?? []
    const active = out[out.length - 1] === 1
    return json({ commands, active, loginRequest })
  } catch (e) {
    return fail(e)
  }
}