/** Redis giả trong bộ nhớ, đủ các lệnh mà route dùng. Giá trị đi qua JSON như Upstash thật (tự serialize). */
export class FakeRedis {
  kv = new Map<string, unknown>()
  lists = new Map<string, unknown[]>()
  ttl = new Map<string, number>()

  private clone<T>(v: T): T {
    return v === undefined || v === null ? v : (JSON.parse(JSON.stringify(v)) as T)
  }
  async get(k: string) { return this.clone(this.kv.get(k) ?? null) }
  async set(k: string, v: unknown, o?: { nx?: boolean; ex?: number }) {
    if (o?.nx && this.kv.has(k)) return null
    this.kv.set(k, this.clone(v))
    if (o?.ex) this.ttl.set(k, o.ex)
    return 'OK'
  }
  async mget(...keys: string[]) { return keys.map((k) => this.clone(this.kv.get(k) ?? null)) }
  async getdel(k: string) { const v = this.kv.get(k) ?? null; this.kv.delete(k); return v }
  async incr(k: string) { const n = ((this.kv.get(k) as number) ?? 0) + 1; this.kv.set(k, n); return n }
  async expire(k: string, s: number) { this.ttl.set(k, s); return 1 }
  async exists(k: string) { return this.kv.has(k) ? 1 : 0 }
  async lpush(k: string, v: unknown) { const l = this.lists.get(k) ?? []; l.unshift(this.clone(v)); this.lists.set(k, l); return l.length }
  async rpop(k: string, n?: number) {
    const l = this.lists.get(k) ?? []
    if (l.length === 0) return null
    return n === undefined ? l.pop() : l.splice(Math.max(0, l.length - n), n).reverse()
  }
  pipeline() {
    const ops: Array<() => Promise<unknown>> = []
    const p = {
      set: (...a: Parameters<FakeRedis['set']>) => (ops.push(() => this.set(...a)), p),
      get: (k: string) => (ops.push(() => this.get(k)), p),
      lpush: (k: string, v: unknown) => (ops.push(() => this.lpush(k, v)), p),
      expire: (k: string, s: number) => (ops.push(() => this.expire(k, s)), p),
      rpop: (k: string, n?: number) => (ops.push(() => this.rpop(k, n)), p),
      exists: (k: string) => (ops.push(() => this.exists(k)), p),
      getdel: (k: string) => (ops.push(() => this.getdel(k)), p),
      exec: async () => Promise.all(ops.map((f) => f())),
    }
    return p
  }
}

export const fake = new FakeRedis()

/** Cookie store giả cho next/headers. */
export const jar = new Map<string, string>()

export const SECRET = 'agent-secret-0123456789'

export function setEnv() {
  process.env.AGENT_SECRET = SECRET
  process.env.SESSION_SECRET = 'session-secret-0123456789-0123456789-xx'
  process.env.KV_REST_API_URL = 'https://example.invalid'
  process.env.KV_REST_API_TOKEN = 'x'
}

export const SAME = { 'x-requested-with': 'hrmremote', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }

export function post(url: string, body: unknown, headers: Record<string, string> = SAME) {
  return new Request(`https://remote.test${url}`, { method: 'POST', headers, body: JSON.stringify(body) })
}

export const agentHeaders = { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' }