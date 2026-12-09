'use client'

import type { CommandResult, StateResponse, Weather } from '@/lib/types'

const HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'hrmremote' }

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { ...init, headers: { ...HEADERS, ...init?.headers }, cache: 'no-store' })
  } catch {
    throw new ApiError('Mất kết nối mạng', 0)
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new ApiError(body.error ?? `Lỗi ${res.status}`, res.status)
  return body as T
}

export const api = {
  state: () => call<StateResponse>('/api/state'),
  command: (action: string, payload?: unknown) =>
    call<{ id: string }>('/api/command', { method: 'POST', body: JSON.stringify({ action, payload }) }),
  result: (id: string) => call<CommandResult>(`/api/command/${id}`),
  login: (token: string) => call<{ ok: true }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ token }) }),
  requestLogin: () => call<{ ok: true }>('/api/auth/request', { method: 'POST' }),
  /** valid: còn hạn; renewable: hết hạn nhưng gia hạn được bằng mật khẩu hrmgo; none: cần link /login mới. */
  session: () => call<{ state: 'valid' | 'renewable' | 'none' }>('/api/auth/session'),
  renew: (password: string) => call<{ ok: true }>('/api/auth/renew', { method: 'POST', body: JSON.stringify({ password }) }),
  renewStatus: () => call<{ state: 'pending' | 'ok' | 'error'; message: string }>('/api/auth/renew'),
  /** Không truyền toạ độ thì server ước lượng theo IP. */
  weather: (lat?: number, lon?: number) =>
    call<Weather>(lat === undefined || lon === undefined ? '/api/weather' : `/api/weather?lat=${lat}&lon=${lon}`),
  logout: () => call<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
}