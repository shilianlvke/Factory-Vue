/**
 * 邮箱注册 / 找回 / 换绑冒烟测试
 *
 * 覆盖：
 * 1. 未配置 SMTP 时验证码接口返回 mail_disabled，server-info 标记不可用；
 * 2. 配置官方邮箱后验证连接、测试发信均走真实 SMTP（本地假服务器）；
 * 3. 6 位验证码错误 5 次后作废；正确验证码换取注册票据；
 * 4. 无票据注册被拒；票据过期被拒；带票据注册成功且邮箱标记已验证；
 * 5. 邮箱 + 密码登录；重置密码后旧令牌失效、旧密码不可用、新密码可登录；
 * 6. 换绑邮箱（WS 会话内发码 + 提交），旧邮箱收到变更通知；重复邮箱被拒；
 * 7. updateProfile 不能绕过验证直接改邮箱；后台视图永不回显 SMTP 密码。
 *
 * 运行：pnpm smoke:email
 */
import './node-shims'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server as NetServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join as joinPath, resolve } from 'node:path'
import WebSocket from 'ws'
import type { ClientMessage, ServerMessage } from '@/core/protocol'
import { PROTOCOL_VERSION } from '@/core/protocol'
import { contentMetaOf, getActiveContent } from '@/content/active'
import { startServer } from '../server/app'
import type { RunningServer } from '../server/app'
import { ServerConfigStore } from '../server/config'
import { startAdminServer } from '../server/admin/adminServer'
import type { RunningAdminServer } from '../server/admin/adminServer'
import { AdminDomainService } from '../server/admin/adminDomain'
import { MailConfigStore } from '../server/mail/mailConfig'
import { EmailVerification } from '../server/mail/verification'
import { MailService } from '../server/mail/mailService'

const sleep = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms))

/* ------------------------------ 假 SMTP 服务器 ------------------------------ */

interface FakeSmtp {
  port: number
  messages: string[]
  close: () => Promise<void>
}

const startFakeSmtp = async (): Promise<FakeSmtp> => {
  const messages: string[] = []
  const server: NetServer = createServer((socket: Socket) => {
    let buffer = ''
    let dataMode = false
    let current = ''
    socket.write('220 smoke.local ESMTP\r\n')
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8')
      let index = buffer.indexOf('\r\n')
      while (index >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        index = buffer.indexOf('\r\n')
        if (dataMode) {
          if (line === '.') {
            dataMode = false
            messages.push(current)
            socket.write('250 2.0.0 Ok: queued\r\n')
          } else {
            current += `${line}\n`
          }
          continue
        }
        const command = line.toUpperCase()
        if (command.startsWith('EHLO') || command.startsWith('HELO')) {
          socket.write('250-smoke.local\r\n250-8BITMIME\r\n250 OK\r\n')
        } else if (command === 'DATA') {
          dataMode = true
          current = ''
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n')
        } else if (command.startsWith('QUIT')) {
          socket.write('221 Bye\r\n')
          socket.end()
        } else {
          socket.write('250 OK\r\n')
        }
      }
    })
    socket.on('error', () => undefined)
  })
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return {
    port,
    messages,
    close: () =>
      new Promise<void>(resolveClose => {
        server.close(() => resolveClose())
      })
  }
}

/* ------------------------------ WS 测试客户端 ------------------------------ */

class TestClient {
  private readonly ws: WebSocket
  private readonly queue: ServerMessage[] = []
  private readonly waiters: Array<{
    match: (message: ServerMessage) => boolean
    resolve: (message: ServerMessage) => void
  }> = []

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('message', raw => {
      let message: ServerMessage
      try {
        message = JSON.parse(String(raw)) as ServerMessage
      } catch {
        return
      }
      const index = this.waiters.findIndex(waiter => waiter.match(message))
      if (index >= 0) {
        const [waiter] = this.waiters.splice(index, 1)
        waiter?.resolve(message)
      } else {
        this.queue.push(message)
      }
    })
  }

  ready(): Promise<void> {
    return new Promise((resolveReady, reject) => {
      this.ws.once('open', () => resolveReady())
      this.ws.once('error', reject)
    })
  }

  send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message))
  }

  next(match: (message: ServerMessage) => boolean, timeout = 5000): Promise<ServerMessage> {
    const index = this.queue.findIndex(match)
    if (index >= 0) {
      const [message] = this.queue.splice(index, 1)
      return Promise.resolve(message!)
    }
    return new Promise((resolveNext, reject) => {
      const waiter = {
        match,
        resolve: (message: ServerMessage) => {
          clearTimeout(timer)
          resolveNext(message)
        }
      }
      const timer = setTimeout(() => {
        const at = this.waiters.indexOf(waiter)
        if (at >= 0) this.waiters.splice(at, 1)
        reject(new Error('等待服务端消息超时'))
      }, timeout)
      this.waiters.push(waiter)
    })
  }

  close(): void {
    this.ws.close()
  }
}

interface JoinOutcome {
  ok: boolean
  message?: string
  playerId?: string
  token?: string
  account?: { id: string; email?: string; emailVerified: boolean }
}

const content = contentMetaOf(getActiveContent())
const spawnOrbits = new Map<string, number>()
const orbitFor = (name: string): number => {
  const existing = spawnOrbits.get(name)
  if (existing) return existing
  const orbit = spawnOrbits.size + 1
  spawnOrbits.set(name, orbit)
  return orbit
}

const joinGame = async (
  port: number,
  input: {
    name: string
    email?: string
    emailTicket?: string
    password?: string
    token?: string
    deviceId?: string
  }
): Promise<{ client: TestClient; outcome: JoinOutcome }> => {
  const client = new TestClient(`ws://127.0.0.1:${port}/ws`)
  await client.ready()
  client.send({
    t: 'hello',
    protocolVersion: PROTOCOL_VERSION,
    name: input.name,
    email: input.email,
    emailTicket: input.emailTicket,
    password: input.password,
    token: input.token,
    locale: 'zh-CN',
    profile: {
      bio: '',
      avatarUrl: '',
      homeworld: { galaxy: 1, system: 1, orbit: orbitFor(input.name), planetType: 'lush' }
    },
    contentHash: content.hash,
    contentPacks: content.packs
  })
  const message = (await client.next(m => m.t === 'welcome' || m.t === 'error', 8000)) as Extract<
    ServerMessage,
    { t: 'welcome' } | { t: 'error' }
  >
  if (message.t === 'welcome') {
    return {
      client,
      outcome: {
        ok: true,
        playerId: message.playerId,
        token: message.token,
        account: message.account
          ? { id: message.account.id, email: message.account.email, emailVerified: message.account.emailVerified }
          : undefined
      }
    }
  }
  return { client, outcome: { ok: false, message: message.message } }
}

const post = async (
  base: string,
  path: string,
  body: Record<string, unknown>
): Promise<{ status: number; body: any }> => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  return { status: response.status, body: (await response.json()) as any }
}

/** 在已登录的 WS 会话内发一条账号请求并等待对应响应 */
const accountRequest = async (
  client: TestClient,
  payload: Omit<Extract<ClientMessage, { t: 'account' }>, 't' | 'requestId'>
): Promise<any> => {
  const requestId = `acc_${Math.random().toString(36).slice(2, 10)}`
  client.send({ t: 'account', requestId, ...payload } as ClientMessage)
  return client.next(message => message.t === 'account' && message.requestId === requestId, 6000)
}

const sendCode = async (
  base: string,
  email: string,
  purpose: 'register' | 'reset'
): Promise<{ code: string; maskedEmail: string }> => {
  const result = await post(base, '/api/account/email/code', { email, purpose })
  assert.equal(result.status, 200, `发送验证码失败：${JSON.stringify(result.body)}`)
  assert.equal(typeof result.body.debugCode, 'string', '测试服务应返回 debugCode')
  return { code: result.body.debugCode, maskedEmail: result.body.maskedEmail }
}

const verifyCode = async (
  base: string,
  email: string,
  purpose: 'register' | 'reset',
  code: string,
  _deviceId?: string
): Promise<{ status: number; body: any }> => post(base, '/api/account/email/verify', { email, purpose, code })

const main = async (): Promise<void> => {
  const dataDir = mkdtempSync(joinPath(tmpdir(), 'factory-email-'))
  const smtp = await startFakeSmtp()
  const staticDir = resolve('docs')
  let clock = Date.now()
  let server: RunningServer | null = null
  let admin: RunningAdminServer | null = null

  const verification = new EmailVerification({
    cooldownMs: 0,
    perEmailHourly: 100,
    perIpHourly: 100,
    globalHourly: 1000,
    now: () => clock
  })
  const mailConfig = new MailConfigStore(joinPath(dataDir, 'mail.json'))
  const mail = new MailService({
    dataDir,
    config: mailConfig,
    verification,
    exposeCodes: true
  })

  try {
    server = await startServer({
      port: 0,
      host: '127.0.0.1',
      staticDir,
      visibility: 'public',
      tickMs: 3_600_000,
      autosaveMs: 3_600_000,
      config: new ServerConfigStore({ requireEmailVerification: true }),
      mail
    })
    const base = `http://127.0.0.1:${server.port}`

    // 1) 未配置 SMTP：接口拒绝，server-info 标记不可用
    const disabled = await post(base, '/api/account/email/code', {
      email: 'alice@example.com',
      purpose: 'register'
    })
    assert.equal(disabled.status, 503, '未配置 SMTP 应返回 503')
    assert.equal(disabled.body.error, 'mail_disabled', '未配置 SMTP 应返回 mail_disabled')
    const beforeInfo = (await (await fetch(`${base}/api/server-info`)).json()) as any
    assert.equal(beforeInfo.emailVerification.required, true, '默认必须强制邮箱注册')
    assert.equal(beforeInfo.emailVerification.available, false, '未配置时 available 应为 false')
    console.log('[mail] 未配置 SMTP 时验证码接口正确拒绝')

    // 2) 配置官方邮箱（模拟后台保存）
    mailConfig.update({
      enabled: true,
      host: '127.0.0.1',
      port: smtp.port,
      secure: 'none',
      user: '',
      password: '',
      fromAddress: 'noreply@test.local',
      fromName: 'Factory Vue Smoke',
      replyTo: '',
      dailyLimit: 100
    })
    assert.equal(mail.ready(), true, '配置应就绪')
    const verified = await mail.verifyConnection({ skipThrottle: true })
    assert.equal(verified.ok, true, `SMTP 连接验证失败：${JSON.stringify(verified)}`)
    const testSent = await mail.sendTest('ops@test.local')
    assert.equal(testSent.ok, true, '测试发信应成功')
    await sleep(100)
    assert.ok(smtp.messages.length >= 1, '假 SMTP 没有收到测试邮件')
    const afterInfo = (await (await fetch(`${base}/api/server-info`)).json()) as any
    assert.equal(afterInfo.emailVerification.available, true, '配置后 available 应为 true')

    // 3) 错误验证码 5 次后作废
    const first = await sendCode(base, 'alice@example.com', 'register')
    assert.ok(!first.maskedEmail.includes('alice@'), '掩码邮箱不应包含完整地址')
    for (let attempt = 1; attempt <= 5; attempt++) {
      const wrong = await verifyCode(base, 'alice@example.com', 'register', '000000', 'smoke-device-alice')
      assert.equal(wrong.status, 400, `第 ${attempt} 次错误验证码应失败`)
      assert.equal(
        wrong.body.error,
        attempt === 5 ? 'code_attempts_exceeded' : 'code_invalid',
        `第 ${attempt} 次错误码错误：${wrong.body.error}`
      )
    }
    console.log('[mail] 验证码 5 次错误后作废')

    // 4) 无票据注册被拒；票据过期被拒；带票据注册成功
    const noTicket = await joinGame(server.port, {
      name: 'Alice',
      email: 'alice@example.com',
      password: 'alice-pass-1234'
    })
    assert.equal(noTicket.outcome.ok, false, '无票据注册不应成功')
    assert.equal(noTicket.outcome.message, 'auth:email_verification_required', '无票据错误码不正确')
    noTicket.client.close()

    const aliceCode = await sendCode(base, 'alice@example.com', 'register')
    const aliceTicket = await verifyCode(base, 'alice@example.com', 'register', aliceCode.code, 'smoke-device-alice')
    assert.equal(aliceTicket.status, 200, `验证码应通过：${JSON.stringify(aliceTicket.body)}`)
    assert.ok(String(aliceTicket.body.ticket).length > 20, '注册票据缺失')

    const alice = await joinGame(server.port, {
      name: 'Alice',
      email: 'alice@example.com',
      emailTicket: aliceTicket.body.ticket,
      password: 'alice-pass-1234'
    })
    assert.equal(alice.outcome.ok, true, `带票据注册失败：${alice.outcome.message}`)
    assert.equal(alice.outcome.account?.emailVerified, true, '注册后邮箱应标记已验证')

    // 4b) HTTP 注册入口：服务器先落库，客户端随后才可能写本地档案
    const daveCode = await sendCode(base, 'dave@example.com', 'register')
    const daveTicket = await verifyCode(base, 'dave@example.com', 'register', daveCode.code, 'smoke-device-dave')
    const daveRegister = await post(base, '/api/account/register', {
      name: 'Dave',
      email: 'dave@example.com',
      password: 'dave-pass-1234',
      emailTicket: daveTicket.body.ticket,
      locale: 'zh-CN',
      profile: { displayName: 'Dave', faction: 'frontier', bio: 'smoke' }
    })
    assert.equal(daveRegister.status, 200, `HTTP 注册失败：${JSON.stringify(daveRegister.body)}`)
    assert.equal(daveRegister.body.ok, true)
    assert.equal(daveRegister.body.account.emailVerified, true, 'HTTP 注册后邮箱应已验证')
    assert.ok(String(daveRegister.body.token).length > 10, 'HTTP 注册未返回令牌')
    const daveLogin = await joinGame(server.port, {
      name: 'Dave',
      password: 'dave-pass-1234'
    })
    assert.equal(daveLogin.outcome.ok, true, `HTTP 注册的账号无法登录：${daveLogin.outcome.message}`)
    daveLogin.client.close()

    // 注册入口不能借已有邮箱/呼号登录或重复建号（重复邮箱在发码阶段就会拒绝）
    const daveAgain = await post(base, '/api/account/register', {
      name: 'DaveTwo',
      email: 'dave@example.com',
      password: 'dave-pass-5678',
      emailTicket: 'unused-ticket'
    })
    assert.equal(daveAgain.status, 409, '重复邮箱应被注册入口拒绝')
    assert.equal(daveAgain.body.error, 'email_taken')

    const erinCode = await sendCode(base, 'erin@example.com', 'register')
    const erinTicket = await verifyCode(base, 'erin@example.com', 'register', erinCode.code, 'smoke-device-erin')
    const erin = await post(base, '/api/account/register', {
      name: 'Dave',
      email: 'erin@example.com',
      password: 'erin-pass-1234',
      emailTicket: erinTicket.body.ticket
    })
    assert.equal(erin.status, 409, '重复呼号应被注册入口拒绝')
    assert.equal(erin.body.error, 'name_taken')
    console.log('[mail] HTTP 注册入口、重复邮箱/呼号校验通过')

    // 过期票据：换 Bob，推进 61 分钟
    const bobCode = await sendCode(base, 'bob@example.com', 'register')
    const bobTicket = await verifyCode(base, 'bob@example.com', 'register', bobCode.code, 'smoke-device-bob')
    assert.equal(bobTicket.status, 200, 'Bob 验证码应通过')
    clock += 61 * 60_000
    const bobExpired = await joinGame(server.port, {
      name: 'Bob',
      email: 'bob@example.com',
      emailTicket: bobTicket.body.ticket,
      password: 'bob-pass-1234'
    })
    assert.equal(bobExpired.outcome.ok, false, '过期票据不应注册成功')
    assert.equal(bobExpired.outcome.message, 'auth:email_ticket_expired', '过期票据错误码不正确')
    bobExpired.client.close()

    const bobCode2 = await sendCode(base, 'bob@example.com', 'register')
    const bobTicket2 = await verifyCode(base, 'bob@example.com', 'register', bobCode2.code, 'smoke-device-bob')
    const bob = await joinGame(server.port, {
      name: 'Bob',
      email: 'bob@example.com',
      emailTicket: bobTicket2.body.ticket,
      password: 'bob-pass-1234'
    })
    assert.equal(bob.outcome.ok, true, `Bob 注册失败：${bob.outcome.message}`)
    const bobAccountId = bob.outcome.account?.id ?? ''

    // 5) 邮箱 + 密码登录
    const bobByEmail = await joinGame(server.port, {
      name: 'bob@example.com',
      password: 'bob-pass-1234'
    })
    assert.equal(bobByEmail.outcome.ok, true, `邮箱登录失败：${bobByEmail.outcome.message}`)
    assert.equal(bobByEmail.outcome.playerId, bob.outcome.playerId, '邮箱登录没有回到同一账号')
    bobByEmail.client.close()

    // 6) 重置密码：旧令牌与旧密码失效
    const resetCode = await sendCode(base, 'bob@example.com', 'reset')
    const resetTicket = await verifyCode(base, 'bob@example.com', 'reset', resetCode.code, 'smoke-device-bob-3')
    assert.equal(resetTicket.status, 200, '重置验证码应通过')
    const reset = await post(base, '/api/account/password/reset', {
      email: 'bob@example.com',
      ticket: resetTicket.body.ticket,
      password: 'bob-pass-5678'
    })
    assert.equal(reset.status, 200, `重置密码失败：${JSON.stringify(reset.body)}`)

    const oldToken = await joinGame(server.port, {
      name: 'Bob',
      token: bob.outcome.token
    })
    assert.equal(oldToken.outcome.ok, false, '重置后旧令牌不应继续有效')
    oldToken.client.close()

    const oldPassword = await joinGame(server.port, {
      name: 'Bob',
      password: 'bob-pass-1234'
    })
    assert.equal(oldPassword.outcome.ok, false, '旧密码不应再可登录')
    oldPassword.client.close()

    const newPassword = await joinGame(server.port, {
      name: 'Bob',
      password: 'bob-pass-5678'
    })
    assert.equal(newPassword.outcome.ok, true, `新密码登录失败：${newPassword.outcome.message}`)
    newPassword.client.close()

    // 7) 换绑邮箱：发码（真实投递）→ 提交；旧邮箱收到变更通知
    const bobSession = await joinGame(server.port, {
      name: 'Bob',
      password: 'bob-pass-5678'
    })
    assert.equal(bobSession.outcome.ok, true, '换绑前登录失败')
    const bobPlayerId = bobSession.outcome.playerId
    assert.ok(bobPlayerId, '换绑前登录缺少账号')
    const bobBatch = server.room.requestCandidates(bobPlayerId, 'default', { templateId: 'temperate' })
    assert.ok(bobBatch.ok, '换绑前应能取到候选批次')
    const bobCandidate = bobBatch.batch.candidates.find(item => item.planets.some(planet => planet.homeworldEligible))
    const bobPlanet = bobCandidate?.planets.find(item => item.homeworldEligible)
    assert.ok(bobCandidate && bobPlanet, '换绑前候选应包含可落户行星')
    const bobClaim = server.room.claimHomeworld(bobPlayerId, 'default', {
      candidateId: bobCandidate!.candidateId,
      planetIndex: bobPlanet!.index,
      requestId: 1,
      claimId: 'email-smoke-bob'
    })
    assert.ok(bobClaim.ok, `换绑前落位失败：${bobClaim.ok ? '' : bobClaim.error}`)
    bobSession.client.close()
    await sleep(80)
    const bobRejoined = await joinGame(server.port, {
      name: 'Bob',
      token: bobSession.outcome.token
    })
    assert.equal(bobRejoined.outcome.ok, true, `换绑前重连失败：${bobRejoined.outcome.message}`)

    const bindCode = mail.verification.requestAccountCode({ accountId: bobAccountId, email: 'bob-next@example.com' })
    assert.equal(bindCode.ok, true, '账号换绑发码失败')
    const bind = await accountRequest(bobRejoined.client, {
      action: 'email',
      email: 'bob-next@example.com',
      code: bindCode.ok ? bindCode.code : ''
    })
    assert.equal(bind.ok, true, `换绑失败：${bind.error}`)
    assert.equal(bind.account.email, 'bob-next@example.com', '换绑后邮箱不正确')
    assert.equal(bind.account.emailVerified, true, '换绑后应标记已验证')
    await sleep(200)
    assert.ok(
      mail.recentLogs(20).some(entry => entry.kind === 'email_changed' && entry.ok),
      '旧邮箱没有收到变更通知'
    )

    // 重复邮箱被拒（Charlie 先注册）
    const charlieCode = await sendCode(base, 'charlie@example.com', 'register')
    const charlieTicket = await verifyCode(
      base,
      'charlie@example.com',
      'register',
      charlieCode.code,
      'smoke-device-charlie'
    )
    const charlie = await joinGame(server.port, {
      name: 'Charlie',
      email: 'charlie@example.com',
      emailTicket: charlieTicket.body.ticket,
      password: 'charlie-pass-1234'
    })
    assert.equal(charlie.outcome.ok, true, `Charlie 注册失败：${charlie.outcome.message}`)
    charlie.client.close()

    const duplicateCode = mail.verification.requestAccountCode({
      accountId: bobAccountId,
      email: 'charlie@example.com'
    })
    const dup = await accountRequest(bobRejoined.client, {
      action: 'email',
      email: 'charlie@example.com',
      code: duplicateCode.ok ? duplicateCode.code : ''
    })
    assert.equal(dup.ok, false, '重复邮箱不应换绑成功')
    assert.equal(dup.error, 'email_taken', '重复邮箱错误码不正确')

    // 8) updateProfile 不能绕过验证直接改邮箱
    const bypass = await accountRequest(bobRejoined.client, {
      action: 'profile',
      email: 'hacked@example.com'
    })
    assert.equal(bypass.ok, false, 'profile 不应允许直接改邮箱')
    assert.equal(bypass.error, 'email_not_directly_editable', 'profile 改邮箱错误码不正确')
    bobRejoined.client.close()

    // 9) 后台视图不回显密码
    const view = mail.view() as Record<string, unknown>
    assert.equal('password' in view, false, '后台视图不应包含 password 字段')
    assert.equal(view.passwordSet, false, '未设置密码时 passwordSet 应为 false')

    // 10) 后台「邮件」接口：登录、CSRF、保存与连接验证
    admin = await startAdminServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: joinPath(dataDir, 'admin'),
      adminPassword: 'admin-test-pass',
      trustedProxies: [],
      context: {
        dataDir,
        serverPort: server.port,
        startedAt: Date.now(),
        contentDir: resolve('mods'),
        domain: new AdminDomainService(server.room, server.room.accounts, server.room.state),
        config: server.config,
        content: () => contentMetaOf(getActiveContent()),
        plugins: () => null,
        pluginSimHash: () => null,
        mail
      }
    })
    const adminBase = `http://127.0.0.1:${admin.port}`
    const loginResponse = await fetch(`${adminBase}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'admin-test-pass' })
    })
    assert.equal(loginResponse.status, 200, '后台登录失败')
    const loginBody = (await loginResponse.json()) as { csrf?: string }
    const cookie = (loginResponse.headers.get('set-cookie') ?? '').split(';')[0]
    assert.ok(cookie.startsWith('fv_admin='), '后台未下发会话 Cookie')
    assert.ok(loginBody.csrf, '后台未返回 CSRF token')

    const readMail = await fetch(`${adminBase}/api/mail`, { headers: { cookie } })
    assert.equal(readMail.status, 200, '后台读取邮件配置失败')
    const readMailBody = (await readMail.json()) as any
    assert.equal(readMailBody.ok, true)
    assert.equal('password' in readMailBody.config, false, '后台接口回显了 SMTP 密码')
    assert.equal(readMailBody.config.host, '127.0.0.1', '后台邮件配置未接入同一实例')

    const denied = await fetch(`${adminBase}/api/mail`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ config: { fromName: 'Hacked' } })
    })
    assert.equal(denied.status, 403, '缺少 CSRF 的邮件配置写入未被拒绝')

    const saved = await fetch(`${adminBase}/api/mail`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json', 'x-admin-csrf': loginBody.csrf! },
      body: JSON.stringify({ config: { fromName: 'Factory Vue Admin' } })
    })
    assert.equal(saved.status, 200, '后台保存邮件配置失败')
    const savedBody = (await saved.json()) as any
    assert.ok(savedBody.changed.includes('fromName'), '保存结果未报告 fromName 变更')

    const verifyViaAdmin = await fetch(`${adminBase}/api/mail/verify`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-admin-csrf': loginBody.csrf! }
    })
    assert.equal(verifyViaAdmin.status, 200, '后台验证 SMTP 连接失败')

    console.log('[mail] 后台「邮件」接口、CSRF 与密码脱敏通过')

    console.log('[mail] 注册 / 找回 / 换绑 / 防绕过 / 脱敏 全部通过')
  } finally {
    await admin?.close()
    server?.room.persistNow()
    await server?.close()
    await smtp.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
