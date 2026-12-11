/**
 * 账号策略冒烟（R14 / A5）
 *
 * 覆盖：
 * 1. 新账号密码最短 8 位；旧短密码账号允许登录并标记为弱密码；
 * 2. 凭据失败统一返回 invalid_credentials，不暴露账号是否存在；
 * 3. 连续失败 5 次锁定账号；地址失败 20 次触发 IP 限流；
 * 4. 登录失败固定延迟（默认 300ms）。
 *
 * 运行：pnpm smoke:account-policy
 */
import './node-shims'
import assert from 'node:assert/strict'
import { AccountService, MIN_PASSWORD_LENGTH } from '../server/accounts'
import { hashPassword } from '../server/auth'
import { createState } from '../server/state'
import type { Account } from '../server/state'

const policy = {
  registrationMode: 'open' as const,
  maxAccounts: 0,
  maxDevicesPerAccount: 4,
  allowDeviceSelfUnbind: true,
  // 本脚本只验证密码/锁定策略，邮箱强制注册由 smoke:email 覆盖
  requireEmailVerification: false
}

const createService = (state: ReturnType<typeof createState>, failureDelayMs = 0): AccountService =>
  new AccountService(state, {
    policy: () => policy,
    failureDelayMs
  })

const injectAccount = (state: ReturnType<typeof createState>, name: string, password?: string): Account => {
  let passwordHash: string | undefined
  let passwordSalt: string | undefined
  if (password !== undefined) {
    const hashed = hashPassword(password)
    passwordHash = hashed.hash
    passwordSalt = hashed.salt
  }
  const account: Account = {
    id: `p_${name.toLowerCase()}`,
    name,
    tokens: {},
    locale: 'zh-CN',
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
    passwordHash,
    passwordSalt,
    profile: { bio: '', avatarUrl: '' },
    status: 'active',
    role: 'player'
  }
  state.accounts[account.id] = account
  return account
}

const main = async (): Promise<void> => {
  assert.equal(MIN_PASSWORD_LENGTH, 8)

  const state = createState({ locale: 'zh-CN' })
  const service = createService(state)

  // 1) 注册密码长度
  const short = await service.authenticate({
    name: 'Bob',
    password: '1234567',
    deviceId: 'policy-device-bob',
    deviceLabel: 'Bob',
    address: '10.1.0.1'
  })
  assert.equal(short.ok, false, '7 位密码不应允许注册')
  if (!short.ok) assert.equal(short.error, 'password_required')

  const alice = await service.authenticate({
    name: 'Alice',
    password: 'alice-pass-1234',
    deviceId: 'policy-device-alice',
    deviceLabel: 'Alice',
    address: '10.1.0.1'
  })
  if (!alice.ok) throw new Error(`8 位以上密码注册失败：${alice.error}`)
  console.log('[policy] 新账号密码最短 8 位')

  // 2) 凭据失败统一错误文案：密码错误 vs 无密码旧账号
  const wrong = await service.authenticate({
    name: 'Alice',
    password: 'wrong-password',
    deviceId: 'policy-device-alice',
    deviceSecret: alice.device.secret,
    address: '10.1.0.1'
  })
  assert.equal(wrong.ok, false, '错误密码未被拒绝')
  if (!wrong.ok) assert.equal(wrong.error, 'invalid_credentials')

  injectAccount(state, 'LegacyNoPassword')
  const legacy = await service.authenticate({
    name: 'LegacyNoPassword',
    deviceId: 'policy-device-legacy',
    deviceLabel: 'Legacy',
    address: '10.1.0.2'
  })
  assert.equal(legacy.ok, false, '无密码旧账号不应被同名抢占')
  if (!legacy.ok) assert.equal(legacy.error, 'invalid_credentials', '旧账号与密码错误应使用同一文案')
  console.log('[policy] 凭据失败统一为 invalid_credentials')

  // 3) 账号锁定：连续失败 5 次后锁定
  for (let i = 0; i < 5; i += 1) {
    const attempt = await service.authenticate({
      name: 'Alice',
      password: 'wrong-password',
      deviceId: 'policy-device-alice',
      deviceSecret: alice.device.secret,
      address: '10.1.0.1'
    })
    assert.equal(attempt.ok, false)
  }
  const locked = await service.authenticate({
    name: 'Alice',
    password: 'alice-pass-1234',
    deviceId: 'policy-device-alice',
    deviceSecret: alice.device.secret,
    address: '10.1.0.1'
  })
  assert.equal(locked.ok, false, '锁定后正确密码仍可登录')
  if (!locked.ok) assert.equal(locked.error, 'account_locked')
  const aliceAccount = service.findByName('Alice')!
  aliceAccount.lockedUntil = 0
  aliceAccount.failedAttempts = 0
  console.log('[policy] 连续失败 5 次锁定账号')

  // 4) IP 限流：同一地址失败 20 次后拒绝
  injectAccount(state, 'Carol', 'carol-pass-1234')
  let throttled: { ok: boolean; error?: string } | null = null
  for (let i = 0; i < 21; i += 1) {
    const attempt = await service.authenticate({
      name: 'Carol',
      password: 'wrong-password',
      deviceId: 'policy-device-carol',
      address: '10.9.9.9'
    })
    if (!attempt.ok && attempt.error === 'too_many_attempts') {
      throttled = { ok: false, error: attempt.error }
      break
    }
  }
  assert.ok(throttled, '同一地址连续失败未触发 IP 限流')
  console.log('[policy] 地址失败 20 次触发限流')

  // 5) 旧短密码账号：允许登录并标记弱密码；改密后清除
  const weakAccount = injectAccount(state, 'Weak', '1234')
  const weakLogin = await service.authenticate({
    name: 'Weak',
    password: '1234',
    deviceId: 'policy-device-weak',
    deviceLabel: 'Weak',
    address: '10.2.2.2'
  })
  if (!weakLogin.ok) throw new Error(`旧短密码账号被拒绝登录：${weakLogin.error}`)
  assert.equal(weakLogin.summary.passwordWeak, true, '旧短密码账号未标记弱密码')
  const changed = service.changePassword(weakAccount.id, '1234', 'weak-strong-pass-1', 'policy-device-weak')
  assert.ok(changed.ok, '旧账号改密失败')
  const afterChange = service.summary(weakAccount, 'policy-device-weak')
  assert.equal(afterChange.passwordWeak, false, '改密后弱密码标记未清除')
  console.log('[policy] 旧短密码账号允许登录并提示改密')

  // 6) 失败延迟
  const delayedState = createState({ locale: 'zh-CN' })
  const delayedService = createService(delayedState, 300)
  await delayedService.authenticate({
    name: 'Delay',
    password: 'delay-pass-1234',
    deviceId: 'policy-device-delay',
    address: '10.3.3.3'
  })
  const startedAt = Date.now()
  const failure = await delayedService.authenticate({
    name: 'Delay',
    password: 'wrong-password',
    deviceId: 'policy-device-delay',
    address: '10.3.3.3'
  })
  const elapsed = Date.now() - startedAt
  assert.equal(failure.ok, false)
  assert.ok(elapsed >= 250, `登录失败延迟不足：${elapsed}ms`)
  console.log('[policy] 登录失败固定延迟生效')

  console.log('✅ 账号策略冒烟测试通过')
}

main().catch(error => {
  console.error('[policy] 冒烟测试失败', error)
  process.exit(1)
})
