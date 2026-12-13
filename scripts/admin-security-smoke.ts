/**
 * 后台安全冒烟测试（R2 / A2）
 *
 * 覆盖：
 * 1. 默认只回环；非回环 + 无强密码 + 无落盘凭据时拒绝启动；
 * 2. 首次启动生成随机强密码，旧默认密码 123456 不可用；
 * 3. 伪造 X-Forwarded-For 不能更换限流桶；登录失败有固定延迟；
 * 4. 可选 TOTP：启用后无动态码/错误动态码登录失败，正确动态码登录成功；
 * 5. 后台安全头（CSP / X-Frame-Options / nosniff）存在。
 *
 * 运行：pnpm smoke:admin-security
 */
import './node-shims'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { startServer } from '../server/app'
import type { RunningServer } from '../server/app'
import { startAdminServer } from '../server/admin/adminServer'
import type { RunningAdminServer } from '../server/admin/adminServer'
import { AdminDomainService } from '../server/admin/adminDomain'
import { AdminAuth } from '../server/admin/adminAuth'
import { resolveClientAddress } from '../server/admin/adminServer'
import { generateTotp, verifyTotp } from '../server/admin/totp'
import { canStartRemoteAdmin, isLoopbackHost } from '../server/config'
import { contentMetaOf, getActiveContent } from '@/content/active'

const fakeRequest = (socketAddress: string, forwarded?: string): IncomingMessage =>
  ({
    socket: { remoteAddress: socketAddress },
    headers: forwarded ? { 'x-forwarded-for': forwarded } : {}
  }) as unknown as IncomingMessage

const login = async (
  base: string,
  password: string,
  options: { totp?: string; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: { ok?: boolean; error?: string } }> => {
  const response = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    body: JSON.stringify({ password, totp: options.totp ?? '' })
  })
  return { status: response.status, body: (await response.json()) as { ok?: boolean; error?: string } }
}

const main = async (): Promise<void> => {
  // 1) 默认回环与远程暴露前置条件
  assert.equal(isLoopbackHost('127.0.0.1'), true)
  assert.equal(isLoopbackHost('127.0.0.2'), true)
  assert.equal(isLoopbackHost('localhost'), true)
  assert.equal(isLoopbackHost('::1'), true)
  assert.equal(isLoopbackHost('[::1]'), true)
  assert.equal(isLoopbackHost('0.0.0.0'), false)
  assert.equal(isLoopbackHost('192.168.1.10'), false)
  assert.equal(canStartRemoteAdmin({ host: '127.0.0.1', hasExplicitPassword: false, hasStoredCredential: false }), true)
  assert.equal(canStartRemoteAdmin({ host: '0.0.0.0', hasExplicitPassword: false, hasStoredCredential: false }), false)
  assert.equal(canStartRemoteAdmin({ host: '0.0.0.0', hasExplicitPassword: true, hasStoredCredential: false }), true)
  assert.equal(canStartRemoteAdmin({ host: '0.0.0.0', hasExplicitPassword: false, hasStoredCredential: true }), true)
  console.log('[admin] 默认回环与远程启动前置条件正确')

  // 2) X-Forwarded-For 只采信受信任代理
  assert.equal(resolveClientAddress(fakeRequest('127.0.0.1', '203.0.113.9')), '127.0.0.1')
  assert.equal(resolveClientAddress(fakeRequest('127.0.0.1', '203.0.113.9'), ['127.0.0.1']), '203.0.113.9')
  assert.equal(resolveClientAddress(fakeRequest('10.0.0.5', '203.0.113.9'), ['127.0.0.1']), '10.0.0.5')
  assert.equal(resolveClientAddress(fakeRequest('::ffff:127.0.0.1', '203.0.113.9'), ['127.0.0.1']), '203.0.113.9')
  console.log('[admin] 伪造 X-Forwarded-For 不会被采信')

  // 3) TOTP 标准测试向量（RFC 6238，SHA-1，截取 6 位）
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
  assert.equal(generateTotp(rfcSecret, 59_000), '287082')
  assert.equal(generateTotp(rfcSecret, 1_111_111_109_000), '081804')
  assert.equal(generateTotp(rfcSecret, 1_111_111_111_000), '050471')
  assert.equal(generateTotp(rfcSecret, 1_234_567_890_000), '005924')
  assert.equal(generateTotp(rfcSecret, 20_000_000_000_000), '353130')
  assert.equal(verifyTotp(rfcSecret, '287082', { now: 59_000 }), true)
  assert.equal(verifyTotp(rfcSecret, '000000', { now: 59_000 }), false)
  console.log('[admin] TOTP 测试向量与校验正确')

  // 4) 首次启动随机密码
  const defaultDir = mkdtempSync(join(tmpdir(), 'factory-admin-default-'))
  try {
    const first = new AdminAuth(defaultDir)
    const initialized = first.init()
    assert.equal(initialized.source, 'default')
    assert.ok(initialized.generatedPassword && initialized.generatedPassword.length >= 12)
    assert.notEqual(initialized.generatedPassword, '123456')
    assert.equal(first.login(initialized.generatedPassword!, '127.0.0.1').ok, true)
    assert.equal(first.login('123456', '127.0.0.1').ok, false)
  } finally {
    rmSync(defaultDir, { recursive: true, force: true })
  }
  console.log('[admin] 首次启动生成随机密码，123456 不可用')

  // 5) HTTP 层：失败延迟、限流桶不受 XFF 影响、安全头
  const dataDir = mkdtempSync(join(tmpdir(), 'factory-admin-http-'))
  let server: RunningServer | null = null
  let admin: RunningAdminServer | null = null
  let totpAdmin: RunningAdminServer | null = null
  try {
    server = await startServer({
  requireEmailVerification: false,
      port: 0,
      host: '127.0.0.1',
      staticDir: resolve('docs'),
      serveStatic: false,
      dataDir,
      tickMs: 3_600_000,
      autosaveMs: 3_600_000
    })
    const context = {
      dataDir,
      serverPort: server.port,
      startedAt: Date.now(),
      contentDir: resolve('mods'),
      domain: new AdminDomainService(server.room, server.room.accounts, server.room.state),
      config: server.config,
      content: () => contentMetaOf(getActiveContent()),
      plugins: () => null,
      pluginSimHash: () => null
    }
    admin = await startAdminServer({
      port: 0,
      host: '127.0.0.1',
      dataDir,
      adminPassword: 'admin-test-pass',
      trustedProxies: [],
      context
    })
    const base = `http://127.0.0.1:${admin.port}`

    const page = await fetch(`${base}/`)
    assert.equal(page.status, 200)
    assert.ok((page.headers.get('content-security-policy') ?? '').includes("default-src 'self'"))
    assert.equal(page.headers.get('x-frame-options'), 'DENY')
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff')

    // 失败延迟：单次错误密码至少等待 300ms
    const startedAt = Date.now()
    const bad = await login(base, 'wrong-password')
    const elapsed = Date.now() - startedAt
    assert.equal(bad.status, 401)
    assert.equal(bad.body.error, 'wrong_password')
    assert.ok(elapsed >= 300, `登录失败延迟不足：${elapsed}ms`)

    // 正确登录成功并重置失败计数
    const good = await login(base, 'admin-test-pass')
    assert.equal(good.status, 200)

    // 连续失败 5 次：即使每次伪造不同 XFF，也命中同一个 socket 限流桶
    for (let i = 0; i < 5; i += 1) {
      const attempt = await login(base, 'wrong-password', { headers: { 'x-forwarded-for': `203.0.113.${i + 1}` } })
      assert.equal(attempt.status, 401, `第 ${i + 1} 次失败登录应为 401`)
    }
    const blocked = await login(base, 'admin-test-pass', { headers: { 'x-forwarded-for': '198.51.100.7' } })
    assert.equal(blocked.status, 429, '伪造 XFF 绕过了登录限流')
    console.log('[admin] 登录失败延迟与 XFF 无关限流生效')

    // 6) 可选 TOTP：独立数据目录与后台实例
    // 注意：上面 5 次失败会让当前地址被限流，这里使用新的 admin 实例（独立内存桶）
    const totpSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    const totpDir = join(dataDir, 'totp-admin')
    totpAdmin = await startAdminServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: totpDir,
      adminPassword: 'admin-totp-pass',
      totpSecret,
      context
    })
    const totpBase = `http://127.0.0.1:${totpAdmin.port}`
    const sessionInfo = (await (await fetch(`${totpBase}/api/session`)).json()) as {
      authenticated: boolean
      totpEnabled: boolean
    }
    assert.equal(sessionInfo.authenticated, false)
    assert.equal(sessionInfo.totpEnabled, true)
    const noCode = await login(totpBase, 'admin-totp-pass')
    assert.equal(noCode.status, 401, '启用 TOTP 后无动态码仍可登录')
    const wrongCode = await login(totpBase, 'admin-totp-pass', { totp: '000000' })
    assert.equal(wrongCode.status, 401, '错误动态码登录未被拒绝')
    const code = generateTotp(totpSecret)
    assert.ok(code, '无法生成动态码')
    const totpLogin = await login(totpBase, 'admin-totp-pass', { totp: code! })
    assert.equal(totpLogin.status, 200, '正确动态码登录失败')
    console.log('[admin] 可选 TOTP 登录校验生效')
  } finally {
    if (totpAdmin) await totpAdmin.close()
    if (admin) await admin.close()
    if (server) await server.close()
    rmSync(dataDir, { recursive: true, force: true })
  }

  console.log('✅ 后台安全冒烟测试通过')
}

main().catch(error => {
  console.error('[admin] 冒烟测试失败', error)
  process.exit(1)
})
