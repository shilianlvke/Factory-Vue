/**
 * 账号会话安全冒烟测试
 *
 * 覆盖：
 * 1. 服务端只保存会话令牌的 SHA-256，不保存明文；
 * 2. 同一账号再次登录会换发新令牌，旧令牌返回 session_replaced；
 * 3. 退出登录后当前会话立即失效。
 *
 * 运行：pnpm smoke:token
 */
import './node-shims'
import assert from 'node:assert/strict'
import { AccountService } from '../server/accounts'
import { hashToken } from '../server/auth'
import { createState } from '../server/state'

const PASS = 'alice-pass-1234'

const main = async (): Promise<void> => {
  const state = createState({ locale: 'zh-CN' })
  const service = new AccountService(state, {
    policy: () => ({ registrationMode: 'open', maxAccounts: 0, requireEmailVerification: false }),
    failureDelayMs: 0
  })

  const first = await service.authenticate({ name: 'Alice', password: PASS, address: '127.0.0.1' })
  if (!first.ok) throw new Error(`首次注册失败：${first.error}`)
  const account = first.account
  assert.ok(account.session, '登录后没有建立会话')
  assert.equal(account.session!.hash, hashToken(first.token), '会话令牌没有以 SHA-256 保存')
  assert.notEqual(account.session!.hash, first.token, '服务端保存了明文令牌')
  console.log('[token] 会话令牌只保存 SHA-256')

  const second = await service.authenticate({ name: 'Alice', password: PASS, address: '127.0.0.1' })
  if (!second.ok) throw new Error(`再次登录失败：${second.error}`)
  assert.notEqual(second.token, first.token, '再次登录没有换发新令牌')

  const replaced = await service.authenticate({ token: first.token, address: '127.0.0.1' })
  assert.equal(replaced.ok, false, '旧令牌仍可登录')
  if (!replaced.ok) assert.equal(replaced.error, 'session_replaced')
  console.log('[token] 旧令牌被新会话替换')

  const current = await service.authenticate({ token: second.token, address: '127.0.0.1' })
  assert.equal(current.ok, true, '当前令牌无法登录')

  const logout = service.revokeSession(account.id, PASS)
  assert.equal(logout.ok, true, '退出登录失败')
  assert.equal(account.session, undefined, '退出登录后会话仍然存在')
  console.log('[token] 退出登录后会话立即失效')

  console.log('✅ 账号会话安全冒烟测试通过')
}

main().catch(error => {
  console.error('[token] 冒烟测试失败', error)
  process.exit(1)
})