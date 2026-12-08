import { randomBytes } from 'node:crypto'
import { isLoggedIn } from '@/lib/auth'
import { fail, json, sameOrigin } from '@/lib/guard'
import { allow } from '@/lib/ratelimit'
import { K, redis } from '@/lib/redis'
import { isAction, parseScheduleInput, SCHEDULE_ID_RE } from '@/lib/validate'
import type { Command, CommandResult } from '@/lib/types'

/** Đưa lệnh vào hàng đợi cho agent. Trả id để hỏi kết quả ở /api/command/[id]. */
export async function POST(req: Request) {
  try {
    if (!(await isLoggedIn())) return json({ error: 'Cần đăng nhập' }, 401)
    if (!sameOrigin(req)) return json({ error: 'Request không hợp lệ' }, 403)
    if (!(await allow('cmd', 'owner', 12, 60))) return json({ error: 'Gửi lệnh quá nhanh, đợi một chút' }, 429)

    const { action, payload } = (await req.json().catch(() => ({}))) as { action?: unknown; payload?: unknown }
    if (!isAction(action)) return json({ error: 'Lệnh không được hỗ trợ' }, 400)

    // Lệnh về lịch mang theo nội dung, kiểm tra chặt ở đây; hrmgo kiểm tra lại lần nữa.
    let body: Command['payload']
    if (action === 'schedule.save') {
      const input = parseScheduleInput(payload)
      if (!input) return json({ error: 'Nội dung lịch không hợp lệ' }, 400)
      body = input
    } else if (action === 'schedule.delete') {
      const id = (payload as { id?: unknown } | null)?.id
      if (typeof id !== 'string' || !SCHEDULE_ID_RE.test(id)) return json({ error: 'Mã lịch không hợp lệ' }, 400)
      body = { id }
    }

    const r = redis()
    // Chống bấm hai lần: check-in/out chỉ cho một lệnh cùng loại trong 15 giây.
    if (action !== 'refresh' && (await r.set(K.inflight(action), 1, { nx: true, ex: 15 })) === null) {
      return json({ error: 'Lệnh này đang được xử lý, đợi kết quả' }, 409)
    }

    const id = randomBytes(16).toString('hex')
    const cmd: Command = { id, action, at: Date.now(), ...(body ? { payload: body } : {}) }
    const pending: CommandResult = { state: 'pending', message: '', at: cmd.at }
    const p = r.pipeline()
    p.set(K.result(id), pending, { ex: 300 })
    p.lpush(K.queue, cmd)
    p.expire(K.queue, 300) // lệnh bị bỏ quên (máy tắt) tự biến mất, không chạy muộn
    p.set(K.active, 1, { ex: 45 })
    await p.exec()
    return json({ id })
  } catch (e) {
    return fail(e)
  }
}