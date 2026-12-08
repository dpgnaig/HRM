import { isLoggedIn } from '@/lib/auth'
import { fail, json } from '@/lib/guard'
import { K, redis } from '@/lib/redis'
import { ID_RE } from '@/lib/validate'
import type { CommandResult } from '@/lib/types'

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    if (!(await isLoggedIn())) return json({ error: 'Cần đăng nhập' }, 401)
    const { id } = await ctx.params
    if (!ID_RE.test(id)) return json({ error: 'id không hợp lệ' }, 400)
    const r = await redis().get<CommandResult>(K.result(id))
    if (!r) return json({ error: 'Không tìm thấy lệnh (đã hết hạn)' }, 404)
    return json(r)
  } catch (e) {
    return fail(e)
  }
}