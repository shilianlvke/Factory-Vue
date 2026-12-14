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
  const runtime = await import('@/features/arrival/app/runtime')
  runtime.setRuntime(bridge)
  const state = await import('@/features/arrival/app/state')
  return { state, runtime }
}

const seedLocalAccount = (state: any) => {
  const store = state.loadStore()
  store.accounts.push({
    id: 'local-old',
    serverId: 'p_deleted',
    pendingServer: false,
    callsign: 'PILOT',
    email: 'pilot@example.com',
    pass: { salt: 'salt', hash: 'hash', iterations: 1 },
    profile: { displayName: 'Pilot', faction: 'frontier', bio: '', avatar: 'sigil-1' },
    homeworld: { galaxy: 'milky', system: 'sol', orbit: 'third', planet: 'verdant', label: '苍翠' },
    createdAt: 1,
    lastLogin: 1
  })
  store.saves['local-old'] = [{ id: 'save-1', name: '旧单人存档' }]
  store.session = { accountId: 'local-old', at: 1 }
  state.persist()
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

  it('服务器注销后同邮箱重注册会替换旧档案并迁移本地单人存档', async () => {
    const registerRemoteAccount = vi.fn(async () => ({
      ok: true,
      token: 'token',
      account: { ...serverAccount, id: 'p_new001', serverId: 'p_new001' }
    }))
    const { state } = await setup({ registerRemoteAccount, accountCreated: vi.fn() })
    seedLocalAccount(state)

    const account = await state.createAccount({
      callsign: 'PILOT',
      email: 'pilot@example.com',
      password: 'PilotPass123!',
      emailTicket: 'ticket'
    })

    expect(account.id).toBe('p_new001')
    expect(state.loadStore().accounts).toHaveLength(1)
    expect(state.loadStore().accounts[0].id).toBe('p_new001')
    expect(state.loadStore().saves['p_new001']).toEqual([{ id: 'save-1', name: '旧单人存档' }])
    expect(state.loadStore().saves['local-old']).toBeUndefined()
    expect(state.loadStore().session?.accountId).toBe('p_new001')
  })

  it('注册响应丢失后同邮箱重试会用密码接管已有服务器账号', async () => {
    const registerRemoteAccount = vi.fn(async () => ({ ok: false, error: 'email_taken' }))
    const recoverRemoteAccount = vi.fn(async () => ({ ok: true, account: serverAccount }))
    const { state } = await setup({ registerRemoteAccount, recoverRemoteAccount, accountCreated: vi.fn() })

    const account = await state.createAccount({
      callsign: 'PILOT',
      email: 'pilot@example.com',
      password: 'PilotPass123!',
      emailTicket: 'ticket'
    })

    expect(account.id).toBe('p_server001')
    expect(state.loadStore().accounts).toHaveLength(1)
    expect(state.loadStore().accounts[0].serverId).toBe('p_server001')
    expect(state.loadStore().session?.accountId).toBe('p_server001')
  })

  it('离线注册遇到本地同邮箱档案时拒绝创建第二个账号', async () => {
    const registerRemoteAccount = vi.fn(async () => ({ ok: false, error: 'network' }))
    const { state } = await setup({ registerRemoteAccount, accountCreated: vi.fn() })
    seedLocalAccount(state)

    await expect(
      state.createAccount({
        callsign: 'PILOT2',
        email: 'pilot@example.com',
        password: 'PilotPass123!'
      })
    ).rejects.toMatchObject({ code: 'email_taken' })
    expect(state.loadStore().accounts).toHaveLength(1)
    expect(state.loadStore().accounts[0].id).toBe('local-old')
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

  it('服务器更新清理本地账号档案时保留单机存档、设置与统计', async () => {
    const { state } = await setup({})
    seedLocalAccount(state)
    const before = state.loadStore()
    before.settings.quality = 'low'
    before.stats.visits = 9
    state.persist()

    state.clearLocalAccountRecords()

    const after = state.loadStore()
    expect(after.accounts).toEqual([])
    expect(after.session).toBeNull()
    expect(after.saves['local-old']).toHaveLength(1)
    expect(after.settings.quality).toBe('low')
    expect(after.stats.visits).toBe(9)
  })
})
