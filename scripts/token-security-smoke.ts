/**
 * 令牌安全冒烟测试（R3 / A3）
 *
 * 覆盖：
 * 1. 旧存档明文令牌在加载时迁移为 SHA-256；落盘 world.json 不再出现明文令牌；
 * 2. 令牌绑定设备：旧令牌不能在新设备直接登录（必须密码或设备密钥）；
 * 3. 设备密钥校验、设备上限替换、全部下线（保留当前设备）；
 * 4. 令牌过期后拒绝登录。
 *
 * 运行：pnpm smoke:token
 */
import './node-shims'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import WebSocket from 'ws'
import type { ClientMessage, ServerMessage } from '@/core/protocol'
import { PROTOCOL_VERSION } from '@/core/protocol'
import { contentMetaOf, getActiveContent } from '@/content/active'
import { startServer } from '../server/app'
import type { RunningServer } from '../server/app'
import { hashToken } from '../server/auth'
import { parseState } from '../server/state'

const PASS = 'alice-pass-1234'

class TestClient {
  readonly ws: WebSocket
  private readonly buffered: ServerMessage[] = []
  private readonly waiters: Array<{ predicate: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }> =
    []

  constructor(url: string) {
    this.ws = new WebSocket(url)
    this.ws.on('message', data => {
      const message = JSON.parse(data.toString()) as ServerMessage
      const index = this.waiters.findIndex(waiter => waiter.predicate(message))
      if (index >= 0) {
        const [waiter] = this.waiters.splice(index, 1)
        waiter.resolve(message)
      } else {
        this.buffered.push(message)
      }
    })
  }

  ready(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve()
    return new Promise((resolveReady, rejectReady) => {
      this.ws.once('open', () => resolveReady())
      this.ws.once('error', rejectReady)
    })
  }

  send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message))
  }

  next(predicate: (m: ServerMessage) => boolean, timeoutMs = 5000, label = 'message'): Promise<ServerMessage> {
    const index = this.buffered.findIndex(predicate)
    if (index >= 0) {
      const [message] = this.buffered.splice(index, 1)
      return Promise.resolve(message)
    }
    return new Promise((resolveNext, rejectNext) => {
      const timer = setTimeout(() => {
        const at = this.waiters.findIndex(waiter => waiter.resolve === wrappedResolve)
        if (at >= 0) this.waiters.splice(at, 1)
        rejectNext(new Error(`等待 ${label} 超时`))
      }, timeoutMs)
      const wrappedResolve = (message: ServerMessage): void => {
        clearTimeout(timer)
        resolveNext(message)
      }
      this.waiters.push({ predicate, resolve: wrappedResolve })
    })
  }

  close(): void {
    this.ws.close()
  }
}

interface HelloInput {
  name: string
  password?: string
  token?: string
  deviceId: string
  deviceSecret?: string
}

type JoinOutcome =
  | { ok: true; welcome: Extract<ServerMessage, { t: 'welcome' }>; client: TestClient }
  | { ok: false; error: string; client: TestClient }

const spawnOrbits = new Map<string, number>()
const orbitFor = (name: string): number => {
  const existing = spawnOrbits.get(name)
  if (existing) return existing
  const orbit = spawnOrbits.size + 1
  spawnOrbits.set(name, orbit)
  return orbit
}

const tryJoin = async (port: number, input: HelloInput): Promise<JoinOutcome> => {
  const client = new TestClient(`ws://127.0.0.1:${port}/ws`)
  await client.ready()
  const content = contentMetaOf(getActiveContent())
  client.send({
    t: 'hello',
    protocolVersion: PROTOCOL_VERSION,
    name: input.name,
    password: input.password,
    token: input.token,
    deviceId: input.deviceId,
    deviceLabel: `Token ${input.deviceId}`,
    deviceSecret: input.deviceSecret,
    profile: {
      bio: '',
      avatarUrl: '',
      homeworld: { galaxy: 1, system: 1, orbit: orbitFor(input.name), planetType: 'lush' }
    },
    contentHash: content.hash,
    contentPacks: content.packs
  })
  const first = await client.next(m => m.t === 'welcome' || m.t === 'error', 5000, `${input.name} 登录结果`)
  if (first.t === 'error') return { ok: false, error: first.message, client }
  return { ok: true, welcome: first as Extract<ServerMessage, { t: 'welcome' }>, client }
}

const main = async (): Promise<void> => {
  // 1) 旧存档明文令牌迁移
  const legacyState = {
    version: 3,
    createdAt: 1,
    gameSpeed: 1,
    locale: 'zh-CN',
    accounts: {
      p_legacy: {
        id: 'p_legacy',
        name: 'Legacy',
        tokens: { 'device-old': { token: 'plain-token', issuedAt: 1, lastUsedAt: 2 } }
      }
    },
    devices: {},
    players: {},
    planets: {},
    debrisFields: {}
  }
  const migrated = parseState(JSON.stringify(legacyState))
  assert.ok(migrated, '旧存档解析失败')
  const entry = migrated!.accounts.p_legacy!.tokens!['device-old']!
  assert.equal(entry.token, undefined, '旧明文令牌没有被清空')
  assert.equal(entry.hash, hashToken('plain-token'), '旧令牌没有迁移为 SHA-256')
  console.log('[token] 旧存档明文令牌迁移为 SHA-256')

  // 2) 设备绑定 / 设备密钥 / 全部下线
  const dataDir = mkdtempSync(join(tmpdir(), 'factory-token-'))
  let server: RunningServer | null = null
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

    const first = await tryJoin(server.port, {
      name: 'Alice',
      password: PASS,
      deviceId: 'token-device-1'
    })
    if (!first.ok) throw new Error(`首次注册失败：${first.error}`)
    const token1 = first.welcome.token
    const secret1 = first.welcome.device?.secret ?? ''
    assert.ok(token1 && secret1, '注册没有返回令牌或设备密钥')
    first.client.close()
    await new Promise(r => setTimeout(r, 60))

    // 2.1 旧令牌 + 新设备 + 无密码：必须拒绝
    const noProof = await tryJoin(server.port, { name: 'Alice', token: token1, deviceId: 'token-device-2' })
    assert.equal(noProof.ok, false, '令牌在新设备无密码登录未被拒绝')
    if (!noProof.ok) assert.equal(noProof.error, 'auth:password_required', `错误码不正确：${noProof.error}`)
    noProof.client.close()

    // 2.2 旧令牌 + 新设备 + 错误密码：拒绝
    const wrongPassword = await tryJoin(server.port, {
      name: 'Alice',
      token: token1,
      password: 'wrong-pass',
      deviceId: 'token-device-2'
    })
    assert.equal(wrongPassword.ok, false, '令牌 + 错误密码未被拒绝')
    if (!wrongPassword.ok) assert.equal(wrongPassword.error, 'auth:invalid_credentials')
    wrongPassword.client.close()

    // 2.3 旧令牌 + 新设备 + 正确密码：允许（设备上限默认 1，旧设备被替换）
    const withPassword = await tryJoin(server.port, {
      name: 'Alice',
      token: token1,
      password: PASS,
      deviceId: 'token-device-2'
    })
    if (!withPassword.ok) throw new Error(`令牌 + 正确密码在新设备登录失败：${withPassword.error}`)
    const token2 = withPassword.welcome.token
    const secret2 = withPassword.welcome.device?.secret ?? ''
    assert.equal(withPassword.welcome.device?.replaced?.id, 'token-device-1', '新设备登录没有按上限替换旧设备')
    withPassword.client.close()
    await new Promise(r => setTimeout(r, 60))

    // 2.4 设备密钥错误：拒绝
    const badSecret = await tryJoin(server.port, {
      name: 'Alice',
      token: token2,
      deviceId: 'token-device-2',
      deviceSecret: 'bogus-secret'
    })
    assert.equal(badSecret.ok, false, '错误设备密钥未被拒绝')
    if (!badSecret.ok) assert.equal(badSecret.error, 'auth:device_verification_failed')
    badSecret.client.close()

    // 2.5 新设备 + 有效设备密钥：允许
    const withSecret = await tryJoin(server.port, {
      name: 'Alice',
      token: token2,
      deviceId: 'token-device-3',
      deviceSecret: secret2
    })
    if (!withSecret.ok) throw new Error(`有效设备密钥在新设备登录失败：${withSecret.error}`)
    const token3 = withSecret.welcome.token
    const secret3 = withSecret.welcome.device?.secret ?? ''
    withSecret.client.close()
    await new Promise(r => setTimeout(r, 60))

    // 2.6 全部下线：保留当前设备，吊销其它设备
    server.config.update({ maxDevicesPerAccount: 2 })
    const current = await tryJoin(server.port, {
      name: 'Alice',
      token: token3,
      deviceId: 'token-device-3',
      deviceSecret: secret3
    })
    if (!current.ok) throw new Error(`当前设备令牌登录失败：${current.error}`)
    const currentToken = current.welcome.token
    // 再用密码在设备 4 登录，让设备 3 与 4 同时持有令牌
    const other = await tryJoin(server.port, { name: 'Alice', password: PASS, deviceId: 'token-device-4' })
    if (!other.ok) throw new Error(`第二台设备密码登录失败：${other.error}`)
    const otherToken = other.welcome.token

    other.client.send({ t: 'account', requestId: 'logout-all', action: 'logout_all', password: PASS })
    const logoutResult = (await other.client.next(
      m => m.t === 'account' && m.requestId === 'logout-all',
      5000,
      '全部下线结果'
    )) as Extract<ServerMessage, { t: 'account' }>
    assert.equal(logoutResult.ok, true, `全部下线失败：${logoutResult.error}`)
    other.client.close()
    current.client.close()
    await new Promise(r => setTimeout(r, 60))

    // 当前设备令牌仍有效
    const kept = await tryJoin(server.port, {
      name: 'Alice',
      token: otherToken,
      deviceId: 'token-device-4'
    })
    assert.ok(kept.ok, '执行全部下线后当前设备令牌失效')
    if (kept.ok) kept.client.close()

    // 其它设备旧令牌已吊销：不带密码会走密码路径并被要求密码
    const revoked = await tryJoin(server.port, { name: 'Alice', token: currentToken, deviceId: 'token-device-3' })
    assert.equal(revoked.ok, false, '全部下线后旧设备令牌仍可登录')
    if (!revoked.ok) {
      assert.ok(
        revoked.error === 'auth:password_required' || revoked.error === 'auth:invalid_credentials',
        `吊销后的错误码不正确：${revoked.error}`
      )
    }
    revoked.client.close()
    console.log('[token] 设备绑定 / 设备密钥 / 全部下线行为正确')

    // 2.7 落盘不出现明文令牌
    await server.close()
    server = null
    const worldRaw = readFileSync(join(dataDir, 'world.json'), 'utf8')
    for (const token of [token1, token2, token3, currentToken, otherToken]) {
      assert.ok(token && !worldRaw.includes(token), 'world.json 中出现明文令牌')
    }
    const world = JSON.parse(worldRaw) as {
      accounts: Record<string, { tokens?: Record<string, { hash?: string; token?: string }> }>
    }
    for (const account of Object.values(world.accounts)) {
      for (const tokenEntry of Object.values(account.tokens ?? {})) {
        assert.ok(tokenEntry.hash, '落盘令牌缺少哈希')
        assert.equal(tokenEntry.token, undefined, '落盘令牌仍含明文')
      }
    }
    console.log('[token] world.json 仅保存令牌哈希')

    // 3) 令牌过期
    const ttlDir = mkdtempSync(join(tmpdir(), 'factory-token-ttl-'))
    let ttlServer: RunningServer | null = null
    try {
      ttlServer = await startServer({
  requireEmailVerification: false,
        port: 0,
        host: '127.0.0.1',
        staticDir: resolve('docs'),
        serveStatic: false,
        dataDir: ttlDir,
        tickMs: 3_600_000,
        autosaveMs: 3_600_000,
        accountTokenTtlMs: 250
      })
      const bob = await tryJoin(ttlServer.port, { name: 'Bob', password: 'bob-pass-1234', deviceId: 'token-bob-1' })
      if (!bob.ok) throw new Error(`Bob 注册失败：${bob.error}`)
      const bobToken = bob.welcome.token
      bob.client.close()
      await new Promise(r => setTimeout(r, 350))
      const expired = await tryJoin(ttlServer.port, { name: 'Bob', token: bobToken, deviceId: 'token-bob-1' })
      assert.equal(expired.ok, false, '过期令牌仍可登录')
      if (!expired.ok) assert.equal(expired.error, 'auth:token_expired', `过期错误码不正确：${expired.error}`)
      expired.client.close()
      console.log('[token] 令牌过期后拒绝登录')
    } finally {
      if (ttlServer) await ttlServer.close()
      rmSync(ttlDir, { recursive: true, force: true })
    }
  } finally {
    if (server) await server.close()
    rmSync(dataDir, { recursive: true, force: true })
  }

  console.log('✅ 令牌安全冒烟测试通过')
}

main().catch(error => {
  console.error('[token] 冒烟测试失败', error)
  process.exit(1)
})
