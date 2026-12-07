import { describe, expect, it } from 'vitest'
import { AccountService, MAX_NAME_LENGTH, sanitizeName } from '../../server/accounts'
import { hashToken } from '../../server/auth'
import { createState } from '../../server/state'

const setup = () => {
  const state = createState({})
  const service = new AccountService(state, {
    policy: () => ({ registrationMode: 'open', maxAccounts: 0, maxDevicesPerAccount: 2, allowDeviceSelfUnbind: true }),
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

  it('同名账号密码正确时从新设备登录并绑定', async () => {
    const { service } = setup()
    await service.authenticate(credentials('Bob', 'device-0002'))
    const login = await service.authenticate({ ...credentials('Bob', 'device-0003'), address: '10.0.0.2' })
    expect(login.ok).toBe(true)
    if (!login.ok) return
    expect(login.isNew).toBe(false)
    expect(login.summary.devices).toHaveLength(2)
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

  it('昵称清洗控制字符/零宽字符并截断', () => {
    expect(sanitizeName('  A\u200bli\u0000ce  ')).toBe('Alice')
    expect(Array.from(sanitizeName('x'.repeat(MAX_NAME_LENGTH + 10)))).toHaveLength(MAX_NAME_LENGTH)
    expect(sanitizeName('   ')).toBe('Commander')
  })
})
