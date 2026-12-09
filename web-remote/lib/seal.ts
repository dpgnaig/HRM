import { createCipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { need } from '@/lib/redis'
import type { Sealed } from '@/lib/types'

/**
 * Niêm phong mật khẩu hrmgo cho lệnh auth.renew, khớp internal/remote/renew.go. Đổi một bên phải đổi cả bên kia.
 * Khoá: HKDF-SHA256(AGENT_SECRET, salt rỗng, info = RENEW_INFO), 32 byte. Mã: AES-256-GCM, nonce 12 byte,
 * id lệnh làm dữ liệu gắn kèm (AAD) nên gói của lệnh này không dùng lại được cho lệnh khác. Redis chỉ thấy bản mã.
 */
export const RENEW_INFO = 'hrmgo remote renew v1'
/** Giới hạn độ dài mật khẩu (byte UTF-8); hrmgo nhận bản mã tối đa 1024 byte. */
export const MAX_PASSWORD_BYTES = 512

function renewKey(): Buffer {
  return Buffer.from(hkdfSync('sha256', need('AGENT_SECRET'), Buffer.alloc(0), RENEW_INFO, 32))
}

export function sealPassword(id: string, password: string, nonce: Buffer = randomBytes(12)): Sealed {
  const c = createCipheriv('aes-256-gcm', renewKey(), nonce)
  c.setAAD(Buffer.from(id, 'utf8'))
  const ct = Buffer.concat([c.update(password, 'utf8'), c.final(), c.getAuthTag()])
  return { n: nonce.toString('base64url'), c: ct.toString('base64url') }
}
