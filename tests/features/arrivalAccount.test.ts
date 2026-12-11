import { describe, expect, it, vi } from 'vitest'

class MemoryStorage {
  private readonly data = new Map<string, string>()

  get length(): number {
    return this.data.size
  }

  clear(): void {
    this.data.clear()
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }

  setItem(key: string, value: string): void {
    this.data.set(key, String(value))
  }
}

const serverAccount = {
  id: 'p_server001',
  serverId: 'p_server001',
  callsign: 'PILOT',
  email: 'pilot@example.com',
  profile: {
    displayName: 'Pilot',
    faction: 'frontier' as const,
    bio: 'server profile',
    avatar: 'sigil-3'
  },
  homeworld: { galaxy: 'milky', system: 'sol', orbit: 'third', planet: 'verdant', label: '苍翠' },
  createdAt: 1,
  lastLogin: 1
}

const setup = async (bridge: Record<string, unknown>) => {
  vi.resetModules()
  Object.defineProperty(globalThis, 'localStorage', {
    value: new MemoryStorage(),
    configurable: true,
    writable: true
  })
  const runtime = await import('@/features/arrival/legacy/js/runtime')
  runtime.setRuntime(bridge)
  const state = await import('@/features/arrival/legacy/js/state')
  return { state, runtime }
}

describe('arrival account storage', () => {
  it('服务器明确拒绝注册时不落本地孤儿账号', async () => {
    const registerRemoteAccount = vi.fn(async () => ({ ok: false, error: 'email_taken' }))
    const accountCreated = vi.fn()
    const { state } = await setup({ registerRemoteAccount, accountCreated })

    await expect(
      state.createAccount({
        callsign: 'PILOT',
        email: 'pilot@example.com',
        password: 'PilotPass123!',
        emailTicket: 'ticket'
      })
    ).rejects.toMatchObject({ code: 'email_taken' })
    expect(state.loadStore().accounts).toHaveLength(0)
    expect(state.loadStore().session).toBeNull()
    expect(accountCreated).not.toHaveBeenCalled()
  })

  it('服务器注册成功后使用服务器账号 ID 并清除待联机标记', async () => {
    const registerRemoteAccount = vi.fn(async () => ({
      ok: true,
      token: 'token',
      account: serverAccount
    }))
    const accountCreated = vi.fn()
    const { state } = await setup({ registerRemoteAccount, accountCreated })

    const account = await state.createAccount({
      callsign: 'PILOT',
      email: 'pilot@example.com',
      password: 'PilotPass123!',
      emailTicket: 'ticket'
    })
    expect(account.id).toBe('p_server001')
    expect(account.pendingServer).toBe(false)
    expect(state.loadStore().accounts[0]?.serverId).toBe('p_server001')
    expect(accountCreated).toHaveBeenCalledWith(account, 'PilotPass123!', '')
  })

  it('网络不可达时保留本地待联机档案和注册票据', async () => {
    const registerRemoteAccount = vi.fn(async () => ({ ok: false, error: 'network' }))
    const { state } = await setup({ registerRemoteAccount, accountCreated: vi.fn() })

    const account = await state.createAccount({
      callsign: 'PILOT',
      email: 'pilot@example.com',
      password: 'PilotPass123!',
      emailTicket: 'ticket'
    })
    expect(account.id).not.toBe('p_server001')
    expect(account.pendingServer).toBe(true)
    expect(account.emailTicket).toBe('ticket')
  })

  it('本地密码过期时由服务器裁决并回写新哈希', async () => {
    const registerRemoteAccount = vi.fn(async () => ({ ok: false, error: 'network' }))
    const { state, runtime } = await setup({
      registerRemoteAccount,
      accountCreated: vi.fn(),
      recoverRemoteAccount: vi.fn()
    })
    const account = await state.createAccount({
      callsign: 'PILOT',
      email: 'pilot@example.com',
      password: 'OldPass123!',
      emailTicket: 'ticket'
    })

    const recoverRemoteAccount = vi.fn(async () => ({ ok: true, account: serverAccount }))
    runtime.setRuntime({ recoverRemoteAccount })
    const login = await state.loginAccount('PILOT', 'NewPass123!')
    expect(login.ok).toBe(true)
    expect(login.account.serverId).toBe('p_server001')
    expect(recoverRemoteAccount).toHaveBeenCalledTimes(1)

    const again = await state.loginAccount('PILOT', 'NewPass123!')
    expect(again.ok).toBe(true)
    expect(recoverRemoteAccount).toHaveBeenCalledTimes(1)
    expect(account.id).toBe(login.account.id)
  })
})
