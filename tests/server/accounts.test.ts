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
      requireEmailVerification: false
    }),
    failureDelayMs: 0
  })
  return { state, service }
}

const credentials = (name: string) => ({
  name,
  password: 'password123',
  address: '10.0.0.1'
})

describe('AccountService', () => {
  it('注册成功且服务端只保存会话哈希', async () => {
    const { state, service } = setup()
    const result = await service.authenticate(credentials('Alice'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.isNew).toBe(true)
    expect(result.token).toMatch(/^[0-9a-f]{48}$/)
    expect(JSON.stringify(state)).not.toContain(result.token)
    const account = state.accounts[result.account.id]
    expect(account?.session?.hash).toBe(hashToken(result.token))
  })

  it('同一昵称重新登录会换发令牌，旧令牌返回 session_replaced', async () => {
    const { state, service } = setup()
    const first = await service.authenticate(credentials('Bob'))
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const login = await service.authenticate({ ...credentials('Bob'), address: '10.0.0.2' })
    expect(login.ok).toBe(true)
    if (!login.ok) return
    expect(login.isNew).toBe(false)
    expect(login.token).not.toBe(first.token)
    expect(state.accounts[login.account.id]?.session?.hash).toBe(hashToken(login.token))

    const stale = await service.authenticate({ token: first.token, address: '10.0.0.2' })
    expect(stale).toEqual({ ok: false, error: 'session_replaced' })
  })

  it('不同账号各自持有独立会话', async () => {
    const { state, service } = setup()
    const alice = await service.authenticate(credentials('Alice'))
    const bob = await service.authenticate(credentials('Bob'))
    expect(alice.ok).toBe(true)
    expect(bob.ok).toBe(true)
    if (!alice.ok || !bob.ok) return

    expect(alice.account.id).not.toBe(bob.account.id)
    expect(state.accounts[alice.account.id]?.session?.hash).toBe(hashToken(alice.token))
    expect(state.accounts[bob.account.id]?.session?.hash).toBe(hashToken(bob.token))
  })

  it('携带有效令牌可直接恢复会话', async () => {
    const { service } = setup()
    const first = await service.authenticate(credentials('Carol'))
    if (!first.ok) return
    const resumed = await service.authenticate({ token: first.token, address: '10.0.0.9' })
    expect(resumed.ok).toBe(true)
    if (!resumed.ok) return
    expect(resumed.account.id).toBe(first.account.id)
    expect(resumed.token).toBe(first.token)
  })

  it('退出登录后令牌失效', async () => {
    const { service } = setup()
    const first = await service.authenticate(credentials('Logout'))
    if (!first.ok) return
    expect(service.revokeSession(first.account.id, 'password123').ok).toBe(true)
    const resumed = await service.authenticate({ token: first.token, address: '10.0.0.9' })
    expect(resumed.ok).toBe(false)
  })

  it('只带失效令牌时不会新建账号', async () => {
    const { state, service } = setup()
    const result = await service.authenticate({ token: 'f'.repeat(48), address: '10.0.0.9' })
    expect(result).toEqual({ ok: false, error: 'token_expired' })
    expect(Object.keys(state.accounts)).toHaveLength(0)
  })

  it('合并账号只保留账号资料与落位记录', async () => {
    const { state, service } = setup()
    const keep = await service.authenticate(credentials('Keep'))
    const merged = await service.authenticate(credentials('Merged'))
    if (!keep.ok || !merged.ok) return

    state.accounts[keep.account.id]!.profile.spawns = {
      'universe-a': {
        universeId: 'universe-a',
        coordinate: '240e:0000:0000:19e2:0000:0000:d34f:5630',
        planetId: 'p-1',
        planetName: 'Keeper',
        templateId: 'temperate',
        templateVersion: 1,
        claimedAt: 1
      }
    }
    state.accounts[merged.account.id]!.profile.spawns = {
      'universe-b': {
        universeId: 'universe-b',
        coordinate: '240e:0000:0000:19e2:0000:0000:d34f:5640',
        planetId: 'p-2',
        planetName: 'Merged',
        templateId: 'garden',
        templateVersion: 1,
        claimedAt: 2
      }
    }

    const result = service.mergeAccounts(keep.account.id, merged.account.id)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(state.accounts[merged.account.id]).toBeUndefined()
    expect(state.accounts[keep.account.id]?.profile.spawns?.['universe-a']?.planetId).toBe('p-1')
    expect(state.accounts[keep.account.id]?.session?.hash).toBe(hashToken(keep.token))
  })

  it('密码错误统一返回 invalid_credentials', async () => {
    const { service } = setup()
    const registered = await service.authenticate(credentials('Dave'))
    expect(registered.ok).toBe(true)
    const wrong = await service.authenticate({
      ...credentials('Dave'),
      password: 'wrong-password',
      address: '10.0.0.3'
    })
    expect(wrong).toEqual({ ok: false, error: 'invalid_credentials' })
  })

  it('新账号短密码被拒绝', async () => {
    const { service } = setup()
    const result = await service.authenticate({ ...credentials('Eve'), password: 'short' })
    expect(result).toEqual({ ok: false, error: 'password_required' })
  })

  it('连续失败达到上限后锁定账号', async () => {
    const { service } = setup()
    await service.authenticate(credentials('Frank'))
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await service.authenticate({
        ...credentials('Frank'),
        password: 'wrong-password',
        address: '10.0.0.4'
      })
      expect(wrong).toEqual({ ok: false, error: 'invalid_credentials' })
    }
    const locked = await service.authenticate({ ...credentials('Frank'), address: '10.0.0.4' })
    expect(locked).toEqual({ ok: false, error: 'account_locked' })
  })

  it('注销账号后同一邮箱可以立即重新注册', async () => {
    const { state, service } = setup()
    const first = await service.authenticate({
      ...credentials('ReuseMail'),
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
      ...credentials('ReuseMail'),
      email: 'reusemail@example.com'
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.isNew).toBe(true)
    expect(second.account.id).not.toBe(first.account.id)
    expect(second.account.email).toBe('reusemail@example.com')
  })

  it('邮箱唯一，不能绑定到第二个账号', async () => {
    const { service } = setup()
    const first = await service.authenticate({ ...credentials('MailA'), email: 'same@example.com' })
    expect(first.ok).toBe(true)
    const second = await service.authenticate({
      ...credentials('MailB'),
      email: 'same@example.com',
      address: '10.0.0.8'
    })
    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(second.error).toBe('email_taken')
  })

  it('昵称清洗控制字符/零宽字符并截断', () => {
    expect(sanitizeName('  A\u200bli\u0000ce  ')).toBe('Alice')
    expect(Array.from(sanitizeName('x'.repeat(MAX_NAME_LENGTH + 10)))).toHaveLength(MAX_NAME_LENGTH)
    expect(sanitizeName('   ')).toBe('Commander')
  })
})