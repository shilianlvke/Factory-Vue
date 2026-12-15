/**
 * 服务端账号恢复
 *
 * 登录页的本地档案只存在于当前浏览器。换电脑后本地档案为空，
 * 需要先向游戏服务器校验账号密码，再把返回的档案写回本地。
 * 该接口只校验凭据，不创建额外会话。
 */
import type { AccountSummary } from '@/core/protocol'
import { defaultServerUrl } from '@/stores/netStore'

export type RemoteLoginError =
  | 'network'
  | 'invalid_request'
  | 'invalid_credentials'
  | 'password_required'
  | 'account_locked'
  | 'account_disabled'
  | 'too_many_attempts'
  | 'server_error'

export type RemoteLoginResult =
  | {
      ok: true
      account: AccountSummary
      token?: string
    }
  | { ok: false; error: RemoteLoginError | string }

const LOGIN_TIMEOUT_MS = 8_000

export const remoteLogin = async (identifier: string, password: string): Promise<RemoteLoginResult> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LOGIN_TIMEOUT_MS)
  try {
    const url = new URL(defaultServerUrl())
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
    url.pathname = '/api/account/login'
    url.search = ''
    url.hash = ''
    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
      cache: 'no-store',
      signal: controller.signal
    })
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean
      account?: AccountSummary
      token?: string
      error?: string
    } | null
    if (!response.ok || !payload?.ok || !payload.account) {
      return {
        ok: false,
        error: payload?.error || (response.status === 429 ? 'too_many_attempts' : 'server_error')
      }
    }
    return {
      ok: true,
      account: payload.account,
      ...(payload.token ? { token: payload.token } : {})
    }
  } catch {
    return { ok: false, error: 'network' }
  } finally {
    clearTimeout(timer)
  }
}
