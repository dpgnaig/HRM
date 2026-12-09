import { afterEach, describe, expect, it } from 'vitest'
import { sealPassword } from '@/lib/seal'

// Cùng vector với TestRenewSealMatchesNode trong internal/remote/renew_vector_test.go. Đổi một bên phải đổi cả bên kia.
const VECTOR = {
  secret: 'hrmgo-test-agent-secret-0123456789',
  id: '0123456789abcdef0123456789abcdef',
  password: 'mật khẩu-123',
  nonce: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
  sealed: { n: 'AQIDBAUGBwgJCgsM', c: 'fbN7hSjJSUBTmym8qWVDBs89oLOHGePAH5Xr5tkHoTo' },
}

describe('niêm phong mật khẩu gia hạn', () => {
  const old = process.env.AGENT_SECRET
  afterEach(() => {
    process.env.AGENT_SECRET = old
  })

  it('khớp vector mà hrmgo (renew.go) mở được', () => {
    process.env.AGENT_SECRET = VECTOR.secret
    expect(sealPassword(VECTOR.id, VECTOR.password, VECTOR.nonce)).toEqual(VECTOR.sealed)
  })

  it('mỗi lần dùng nonce ngẫu nhiên khác nhau', () => {
    process.env.AGENT_SECRET = VECTOR.secret
    expect(sealPassword(VECTOR.id, VECTOR.password).n).not.toBe(sealPassword(VECTOR.id, VECTOR.password).n)
  })
})
