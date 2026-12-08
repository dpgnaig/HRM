import { cookies } from 'next/headers'
import { COOKIE, cookieOptions } from '@/lib/auth'
import { json, sameOrigin } from '@/lib/guard'

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Request không hợp lệ' }, 403)
  ;(await cookies()).set(COOKIE, '', { ...cookieOptions(), maxAge: 0 })
  return json({ ok: true })
}