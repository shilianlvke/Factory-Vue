import { describe, expect, it } from 'vitest'
import { AccountService, MAX_NAME_LENGTH, sanitizeName } from '../../server/accounts'
import { hashToken } from '../../server/auth'
import { createState } from '../../server/state'

const setup = () => {
  const state = createState({})
  const service = new AccountService(state, {
    policy: () => ({
      registrationMode: 'open',
      maxAccounts: 0,
      maxDevicesPerAccount: 2,
      allowDeviceSelfUnbind: true,
      requireEmailVerification: false
    }),
    failureDelayMs: 0
  })
  return { state, service }
}

const credentials = (name: string, deviceId: string) => ({
  name,
  password: 'password123',
  deviceId,
  deviceLabel: 'Test PC',
  address: '10.0.0.1'
})

describe('AccountService', () => {
  it('注册成功且服务端只保存令牌哈希', async () => {
    const { state, service } = setup()
    const result = await service.authenticate(credentials('Alice', 'device-0001'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.isNew).toBe(true)
    expect(result.token).toMatch(/^[0-9a-f]{48}$/)
    expect(JSON.stringify(state)).not.toContain(result.token)
    const account = state.accounts[result.account.id]
    expect(account?.tokens?.['device-0001']?.hash).toBe(hashToken(result.token))
    expect(account?.tokens?.['device-0001']?.token).toBeUndefined()
  })

  it('同一昵称在新设备用密码登录并绑定', async () => {
    const { service } = setup()
    await service.authenticate(credentials('Bob', 'device-0002'))
    const login = await service.authenticate({ ...credentials('Bob', 'device-0003'), address: '10.0.0.2' })
    expect(login.ok).toBe(true)
    if (!login.ok) return
    expect(login.isNew).toBe(false)
    expect(login.summary.devices).toHaveLength(2)
  })

  it('同一台设备可以注册多个账号，每个账号各自持有设备绑定', async () => {
    const { state, service } = setup()
    const alice = await service.authenticate(credentials('Alice', 'device-shared'))
    const bob = await service.authenticate(credentials('Bob', 'device-shared'))
    expect(alice.ok).toBe(true)
    expect(bob.ok).toBe(true)
    if (!alice.ok || !bob.ok) return

    expect(alice.account.id).not.toBe(bob.account.id)
    expect(state.accounts[alice.account.id]?.deviceBindings?.['device-shared']).toBeDefined()
    expect(state.accounts[bob.account.id]?.deviceBindings?.['device-shared']).toBeDefined()
    expect(state.accounts[alice.account.id]?.tokens?.['device-shared']).toBeDefined()
    expect(state.accounts[bob.account.id]?.tokens?.['device-shared']).toBeDefined()
    expect(state.devices).toEqual({})
  })

  it('同一台设备切换账号时互不影响令牌', async () => {
    const { state, service } = setup()
    const alice = await service.authenticate(credentials('Alice', 'device-switch'))
    const bob = await service.authenticate(credentials('Bob', 'device-switch'))
    if (!alice.ok || !bob.ok) return

    const back = await service.authenticate({
      ...credentials('Alice', 'device-switch'),
      token: alice.token,
      password: ''
    })
    expect(back.ok).toBe(true)
    if (!back.ok) return
    expect(back.account.id).toBe(alice.account.id)
    expect(state.accounts[bob.account.id]?.tokens?.['device-switch']).toBeDefined()
  })

  it('设备上限按账号独立计算，不牵连同设备的其它账号', async () => {
    const { state, service } = setup()
    const alice = await service.authenticate(credentials('Alice', 'device-a1'))
    const aliceSecond = await service.authenticate(credentials('Alice', 'device-a2'))
    const bob = await service.authenticate(credentials('Bob', 'device-a1'))
    const bobSecond = await service.authenticate(credentials('Bob', 'device-b2'))
    if (!alice.ok || !aliceSecond.ok || !bob.ok || !bobSecond.ok) return

    const aliceThird = await service.authenticate(credentials('Alice', 'device-a3'))
    expect(aliceThird.ok).toBe(true)
    if (!aliceThird.ok) return
    expect(aliceThird.device.replaced?.id).toBe('device-a1')

    const aliceBindings = state.accounts[alice.account.id]?.deviceBindings ?? {}
    expect(aliceBindings['device-a1']).toBeUndefined()
    expect(aliceBindings['device-a2']).toBeDefined()
    expect(aliceBindings['device-a3']).toBeDefined()
    // 同一台 device-a1 上 Bob 的绑定不受 Alice 设备上限影响
    expect(state.accounts[bob.account.id]?.deviceBindings?.['device-a1']).toBeDefined()
  })

  it('合并同设备上的两个账号时只保留保留账号的绑定', async () => {
    const { state, service } = setup()
    const keep = await service.authenticate(credentials('Keep', 'device-merge'))
    const merged = await service.authenticate(credentials('Merged', 'device-merge'))
    if (!keep.ok || !merged.ok) return

    const result = service.mergeAccounts(keep.account.id, merged.account.id)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const keepAccount = state.accounts[keep.account.id]
    expect(keepAccount?.deviceBindings?.['device-merge']).toBeDefined()
    expect(Object.keys(state.accounts[keep.account.id]?.deviceBindings ?? {})).toHaveLength(1)
    expect(state.accounts[merged.account.id]).toBeUndefined()
  })

  it('密码错误统一返回 invalid_credentials', async () => {
    const { service } = setup()
    const registered = await service.authenticate(credentials('Carol', 'device-0004'))
    expect(registered.ok).toBe(true)
    const wrong = await service.authenticate({
      ...credentials('Carol', 'device-0005'),
      password: 'wrong-password',
      address: '10.0.0.3'
    })
    expect(wrong).toEqual({ ok: false, error: 'invalid_credentials' })
  })

  it('新账号短密码被拒绝', async () => {
    const { service } = setup()
    const result = await service.authenticate({ ...credentials('Dave', 'device-0006'), password: 'short' })
    expect(result).toEqual({ ok: false, error: 'password_required' })
  })

  it('连续失败达到上限后锁定账号', async () => {
    const { service } = setup()
    await service.authenticate(credentials('Eve', 'device-0007'))
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await service.authenticate({
        ...credentials('Eve', `device-10${attempt}`),
        password: 'wrong-password',
        address: '10.0.0.4'
      })
      expect(wrong).toEqual({ ok: false, error: 'invalid_credentials' })
    }
    const locked = await service.authenticate({ ...credentials('Eve', 'device-0008'), address: '10.0.0.4' })
    expect(locked).toEqual({ ok: false, error: 'account_locked' })
  })

  it('注销账号后同一邮箱可以立即重新注册', async () => {
    const { state, service } = setup()
    const first = await service.authenticate({
      ...credentials('ReuseMail', 'device-reuse'),
      email: 'ReuseMail@example.com'
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.account.email).toBe('reusemail@example.com')

    const removed = service.deleteAccount(first.account.id, 'password123')
    expect(removed.ok).toBe(true)
    expect(state.accounts[first.account.id]).toBeUndefined()
    expect(service.findByEmail('reusemail@example.com')).toBeUndefined()

    const second = await service.authenticate({
      ...credentials('ReuseMail', 'device-reuse'),
      email: 'reusemail@example.com'
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.isNew).toBe(true)
    expect(second.account.id).not.toBe(first.account.id)
    expect(second.account.email).toBe('reusemail@example.com')
  })

  it('昵称清洗控制字符/零宽字符并截断', () => {
    expect(sanitizeName('  A\u200bli\u0000ce  ')).toBe('Alice')
    expect(Array.from(sanitizeName('x'.repeat(MAX_NAME_LENGTH + 10)))).toHaveLength(MAX_NAME_LENGTH)
    expect(sanitizeName('   ')).toBe('Commander')
  })
})
