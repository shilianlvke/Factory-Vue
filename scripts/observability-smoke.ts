/**
 * 可观测性冒烟（R12 / B7）
 *
 * 覆盖：
 * 1. 结构化日志敏感字段脱敏；
 * 2. `/metrics` 暴露 tick、在线数、命令拒绝、存档失败、插件错误/超时；
 * 3. 手动 tick 后 tick 指标增长；
 * 4. 存档失败可被指标捕获（无需真实 kill 进程）。
 *
 * 运行：pnpm smoke:observability
 */
import './node-shims'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import WebSocket from 'ws'
import type { ClientMessage, ServerMessage } from '@/core/protocol'
import { PROTOCOL_VERSION } from '@/core/protocol'
import { contentMetaOf, getActiveContent } from '@/content/active'
import { withSmokeDatabase, initializeSmoke } from './smokeDatabase'
import type { Database } from '../server/db/pool'
import { startServer } from '../server/app'
import type { RunningServer } from '../server/app'
import { logEvent, renderMetrics } from '../server/observability'

const wait = (ms: number): Promise<void> => new Promise(resolveWait => setTimeout(resolveWait, ms))

const fetchMetrics = async (base: string): Promise<Map<string, number>> => {
  const response = await fetch(`${base}/metrics`)
  assert.equal(response.status, 200, '/metrics 不可用')
  const text = await response.text()
  const values = new Map<string, number>()
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue
    const [name, raw] = line.split(' ')
    const value = Number(raw)
    if (name && Number.isFinite(value)) values.set(name, value)
  }
  return values
}

const main = async (database: Database): Promise<void> => {
  // 1) 日志脱敏
  {
    const lines: string[] = []
    const original = console.log
    console.log = (value?: unknown) => {
      lines.push(String(value))
    }
    try {
      logEvent('info', 'test.redaction', {
        playerId: 'p_1',
        durationMs: 12,
        token: 'plain-token',
        password: 'secret',
        sessionToken: 'secret-2',
        avatarUrl: 'data:image/png;base64,AAAA'
      })
    } finally {
      console.log = original
    }
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>
    assert.equal(parsed.event, 'test.redaction')
    assert.equal(parsed.playerId, 'p_1')
    assert.equal(parsed.durationMs, 12)
    for (const key of ['token', 'password', 'sessionToken', 'avatarUrl']) {
      assert.equal(parsed[key], '[redacted]', `${key} 未被脱敏`)
    }
  }
  console.log('[metrics] 结构化日志脱敏正常')

  // 2) 指标渲染（插件错误/超时）
  {
    const text = renderMetrics({
      online: 3,
      players: 5,
      tick: 42,
      uptimeSeconds: 10,
      pluginErrors: 2,
      pluginTimeouts: 1
    })
    assert.match(text, /factory_worlds 1/)
    assert.match(text, /factory_rooms 1/)
    assert.match(text, /factory_online_players 3/)
    assert.match(text, /factory_players 5/)
    assert.match(text, /factory_tick 42/)
    assert.match(text, /factory_plugin_errors 2/)
    assert.match(text, /factory_plugin_timeouts 1/)
  }

  // 3) 真实服务：命令拒绝 / tick / 存档失败
  const root = mkdtempSync(join(tmpdir(), 'factory-observability-'))
  const dataDir = join(root, 'data')
  await initializeSmoke(database, dataDir)
  mkdirSync(dataDir, { recursive: true })
  let server: RunningServer | null = null
  let socket: WebSocket | null = null
  try {
    server = await startServer({
      database,
      requireEmailVerification: false,
      port: 0,
      host: '127.0.0.1',
      staticDir: resolve('docs'),
      serveStatic: false,
      dataDir,
      tickMs: 3_600_000,
      autosaveMs: 3_600_000
    })
    const base = `http://127.0.0.1:${server.port}`

    socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`)
    await new Promise<void>((resolveOpen, rejectOpen) => {
      socket!.once('open', () => resolveOpen())
      socket!.once('error', rejectOpen)
    })
    const content = contentMetaOf(getActiveContent())
    socket.send(
      JSON.stringify({
        t: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        name: 'Metrics',
        password: 'metrics-pass-1234',
        profile: { bio: '', avatarUrl: '', homeworld: { galaxy: 1, system: 1, orbit: 1, planetType: 'lush' } },
        contentHash: content.hash,
        hashAlgorithm: content.hashAlgorithm,
        contentPacks: content.packs
      } satisfies ClientMessage)
    )
    const welcome = await new Promise<ServerMessage>((resolveMessage, rejectMessage) => {
      const timer = setTimeout(() => rejectMessage(new Error('等待 welcome 超时')), 5000)
      socket!.once('message', data => {
        clearTimeout(timer)
        resolveMessage(JSON.parse(data.toString()) as ServerMessage)
      })
    })
    assert.equal(welcome.t, 'welcome', '登录失败')
    const pending = welcome as Extract<ServerMessage, { t: 'welcome' }>
    if (!pending.snapshot) {
      const batch = server.room.requestCandidates(pending.playerId, 'default', { templateId: 'temperate' })
      assert.ok(batch.ok, '应能取到候选批次')
      const candidate = batch.batch.candidates.find(item => item.planets.some(planet => planet.homeworldEligible))
      const planet = candidate?.planets.find(item => item.homeworldEligible)
      assert.ok(candidate && planet, '候选应包含可落户行星')
      const claimed = server.room.claimHomeworld(pending.playerId, 'default', {
        candidateId: candidate!.candidateId,
        planetIndex: planet!.index,
        requestId: 2,
        claimId: 'observability-smoke'
      })
      assert.ok(claimed.ok, '落位应成功')
      socket!.close()
      await new Promise(resolveSleep => setTimeout(resolveSleep, 50))
      socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`)
      await new Promise<void>((resolveOpen, rejectOpen) => {
        socket!.once('open', () => resolveOpen())
        socket!.once('error', rejectOpen)
      })
      socket.send(
        JSON.stringify({
          t: 'hello',
          protocolVersion: PROTOCOL_VERSION,
          name: 'Metrics',
          token: pending.token,
          contentHash: content.hash,
          hashAlgorithm: content.hashAlgorithm,
          contentPacks: content.packs
        } satisfies ClientMessage)
      )
      const rejoined = await new Promise<ServerMessage>((resolveMessage, rejectMessage) => {
        const timer = setTimeout(() => rejectMessage(new Error('等待重连 welcome 超时')), 5000)
        socket!.once('message', data => {
          clearTimeout(timer)
          resolveMessage(JSON.parse(data.toString()) as ServerMessage)
        })
      })
      assert.equal(rejoined.t, 'welcome', '重连失败')
    }

    // 非法命令 → 服务端 reject 且计入指标
    socket.send(JSON.stringify({ t: 'cmd', seq: 1, command: { type: 'metrics.unknown' } } as unknown as ClientMessage))
    await new Promise<void>((resolveReject, rejectReject) => {
      const timer = setTimeout(() => rejectReject(new Error('等待 reject 超时')), 5000)
      socket!.on('message', data => {
        const message = JSON.parse(data.toString()) as ServerMessage
        if (message.t === 'reject' && message.seq === 1) {
          clearTimeout(timer)
          resolveReject()
        }
      })
    })

    await server.room.tickOnce(Date.now())
    const before = await fetchMetrics(base)
    assert.equal(before.get('factory_online_players'), 1, '在线数指标不正确')
    assert.ok((before.get('factory_players') ?? 0) >= 1, '玩家数指标不正确')
    assert.ok((before.get('factory_command_rejects_total') ?? 0) >= 1, '命令拒绝指标未增长')
    assert.ok((before.get('factory_tick_count') ?? 0) >= 1, 'tick 指标未增长')
    const beforeFailures = before.get('factory_save_failures_total') ?? 0

    // 只在隔离事务中制造一次可重试的锁超时。
    const transact = database.transaction
    database.transaction = async () => {
      throw Object.assign(new Error('模拟锁超时'), { code: '55P03' })
    }
    try {
      await server.autosave()
    } finally {
      database.transaction = transact
    }
    await wait(20)
    const after = await fetchMetrics(base)
    assert.ok((after.get('factory_save_failures_total') ?? 0) > beforeFailures, '存档失败指标未增长')
    assert.ok((after.get('factory_saves_total') ?? 0) >= 1, '存档尝试指标未增长')
    console.log('[metrics] /metrics 暴露在线、tick、命令拒绝与存档失败')

    const health = (await (await fetch(`${base}/health`)).json()) as { ok?: boolean }
    assert.equal(health.ok, true, '存档失败后 /health 不可用')
  } finally {
    try {
      socket?.close()
    } catch {
      // ignore
    }
    if (server) await server.close()
    rmSync(root, { recursive: true, force: true })
  }

  console.log('✅ 可观测性冒烟测试通过')
}

withSmokeDatabase(main).catch(error => {
  console.error('[metrics] 冒烟测试失败', error)
  process.exit(1)
})
