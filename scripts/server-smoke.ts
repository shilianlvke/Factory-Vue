/**
 * 服务端冒烟测试（P8 连续空间口径）
 *
 * 覆盖：健康检查、候选落位、双人在线、快照可见性、工厂命令/补丁、
 * 局部星图锚点、存档落盘与重启后的令牌重连。
 */
import './node-shims'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'
import type { ClientMessage, ServerMessage, WorldSnapshot } from '@/core/protocol'
import { PROTOCOL_VERSION } from '@/core/protocol'
import { contentMetaOf, getActiveContent } from '@/content/active'
import { deserializeSiteCoordinate } from '@/core/coordinates'
import { withSmokeDatabase, initializeSmoke } from './smokeDatabase'
import type { Database } from '../server/db/pool'
import { startServer } from '../server/app'
import type { RunningServer } from '../server/app'

const UNIVERSE_ID = 'default'
const DEFAULT_PASSWORD = 'test-pass-1234'

const fail = (message: string): never => {
  console.error(`❌ ${message}`)
  process.exit(1)
}

const assert = (condition: unknown, message: string): void => {
  if (!condition) fail(message)
}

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

interface Joined {
  client: TestClient
  playerId: string
  token: string
  snapshot: WorldSnapshot
}

const hello = (client: TestClient, name: string, token?: string, password?: string): void => {
  const content = contentMetaOf(getActiveContent())
  client.send({
    t: 'hello',
    protocolVersion: PROTOCOL_VERSION,
    name,
    password: password ?? (token ? undefined : DEFAULT_PASSWORD),
    token,
    contentHash: content.hash,
    contentPacks: content.packs
  })
}

/** 到达会话：拿候选、落第一颗可落户行星，再重连取快照。 */
const claimHomeworld = async (client: TestClient, name: string): Promise<void> => {
  client.send({ t: 'homeworld.candidates', requestId: 1, universeId: UNIVERSE_ID, templateId: 'temperate' })
  const batch = (await client.next(
    m => m.t === 'homeworld.candidates' && m.requestId === 1,
    5000,
    `${name} 的候选批次`
  )) as Extract<ServerMessage, { t: 'homeworld.candidates' }>
  if (!batch.ok || !batch.batch) throw new Error(`${name} 取候选失败：${batch.error ?? 'unknown'}`)
  const candidate = batch.batch.candidates.find(item => item.planets.some(planet => planet.homeworldEligible))
  if (!candidate) throw new Error(`${name} 没有可落户候选`)
  const planet = candidate.planets.find(item => item.homeworldEligible)
  if (!planet) throw new Error(`${name} 候选没有可落户行星`)
  client.send({
    t: 'homeworld.claim',
    requestId: 2,
    universeId: UNIVERSE_ID,
    candidateId: candidate.candidateId,
    planetIndex: planet.index,
    claimId: `smoke-${name.toLowerCase()}-${Date.now()}`
  })
  const claimed = (await client.next(
    m => m.t === 'homeworld.claim' && m.requestId === 2,
    8000,
    `${name} 的落位结果`
  )) as Extract<ServerMessage, { t: 'homeworld.claim' }>
  if (!claimed.ok) throw new Error(`${name} 落位失败：${claimed.error ?? 'unknown'}`)
}

const connectAndJoin = async (
  port: number,
  name: string,
  token?: string,
  password: string = DEFAULT_PASSWORD
): Promise<Joined> => {
  let client = new TestClient(`ws://127.0.0.1:${port}/ws`)
  await client.ready()
  hello(client, name, token, password)
  let welcome = (await client.next(m => m.t === 'welcome', 8000, `${name} 的 welcome`)) as Extract<
    ServerMessage,
    { t: 'welcome' }
  >
  if (!welcome.snapshot) {
    const pendingToken = welcome.token
    await claimHomeworld(client, name)
    client.close()
    await new Promise(resolveSleep => setTimeout(resolveSleep, 80))
    client = new TestClient(`ws://127.0.0.1:${port}/ws`)
    await client.ready()
    hello(client, name, pendingToken)
    welcome = (await client.next(m => m.t === 'welcome', 8000, `${name} 落位后的 welcome`)) as Extract<
      ServerMessage,
      { t: 'welcome' }
    >
    if (!welcome.snapshot) throw new Error(`${name} 落位后仍未拿到快照`)
  }
  return { client, playerId: welcome.playerId, token: welcome.token, snapshot: welcome.snapshot }
}

const main = async (database: Database): Promise<void> => {
  const dataDir = mkdtempSync(join(tmpdir(), 'factory-server-'))
  await initializeSmoke(database, dataDir)
  let server: RunningServer = await startServer({
    database,
    port: 0,
    host: '127.0.0.1',
    staticDir: 'docs',
    dataDir,
    visibility: 'public',
    requireEmailVerification: false,
    tickMs: 3_600_000,
    autosaveMs: 3_600_000
  })

  try {
    const base = `http://127.0.0.1:${server.port}`
    const health = (await (await fetch(`${base}/health`)).json()) as { ok: boolean }
    assert(health.ok === true, '/health 未返回 ok')
    const info = (await (await fetch(`${base}/api/info`)).json()) as { protocolVersion: number; visibility: string }
    assert(info.protocolVersion === PROTOCOL_VERSION, '/api/info 协议版本不正确')
    assert(info.visibility === 'public', '/api/info 可见性模式不正确')
    console.log('[http] /health 与 /api/info 正常')

    const alice = await connectAndJoin(server.port, 'Alice')
    const aliceHome = alice.snapshot.self.planets[0]
    assert(!!aliceHome?.coordinate, 'Alice 的母星缺少权威坐标')
    assert(!!alice.snapshot.self.currentSystem, 'Alice 缺少 currentSystem')
    const aliceCoordinate = deserializeSiteCoordinate(aliceHome!.coordinate!)
    assert(
      aliceCoordinate.system.toString() === alice.snapshot.self.currentSystem!.system,
      'currentSystem 与母星坐标不一致'
    )
    console.log('[spawn] 候选落位、currentSystem 与母星坐标一致')

    const bob = await connectAndJoin(server.port, 'Bob')
    assert(bob.playerId !== alice.playerId, '两名玩家出现了相同 ID')
    if (!alice.snapshot.players?.some(player => player.id === bob.playerId && player.online)) {
      await alice.client.next(
        m => m.t === 'patch' && !!m.players?.some(player => player.id === bob.playerId && player.online === true),
        5000,
        '玩家上线补丁'
      )
    }
    console.log('[players] 双人上线补丁正常')

    // 工厂命令：服务端权威状态 + 补丁同步
    const factoryPlayer = server.room.profileOf(alice.playerId)!
    const before = factoryPlayer.factory.factory.buildings.length
    alice.client.send({ t: 'cmd', seq: 90, command: { type: 'factory.build', buildingType: 'mine', level: 1 } })
    await alice.client.next(m => m.t === 'ack' && m.seq === 90, 5000, '工厂建造 ack')
    assert(factoryPlayer.factory.factory.buildings.length === before + 1, '服务端没有应用工厂建造命令')
    await alice.client.next(
      m =>
        m.t === 'patch' &&
        !!m.factory &&
        m.factory.ops.some(op => op.p === 'factory.buildings' || op.p.startsWith('factory.buildings.')),
      5000,
      '工厂补丁'
    )
    console.log('[factory] 工厂命令与补丁同步正常')

    // 局部星图：锚点恒星必须在视野内
    alice.client.send({
      t: 'starmap.local',
      requestId: 10,
      universeId: UNIVERSE_ID,
      region: aliceCoordinate.region
    })
    const local = (await alice.client.next(
      m => m.t === 'starmap.local' && m.requestId === 10,
      5000,
      '局部星图'
    )) as Extract<ServerMessage, { t: 'starmap.local' }>
    assert(local.ok && !!local.view, '局部星图请求失败')
    assert(
      local.view!.systems.some(system => system.system === aliceCoordinate.system.toString()),
      '局部星图缺少玩家锚点'
    )
    console.log('[starmap] 局部星图包含玩家锚点')

    // 存档落盘 + 重启后令牌仍能回到同一玩家
    server.room.persistNow()
    const aliceToken = alice.token
    await alice.client.close()
    await bob.client.close()
    await server.close()

    server = await startServer({
      database,
      port: 0,
      host: '127.0.0.1',
      staticDir: 'docs',
      dataDir,
      visibility: 'public',
      requireEmailVerification: false,
      tickMs: 3_600_000,
      autosaveMs: 3_600_000
    })
    const resumed = await connectAndJoin(server.port, 'Alice', aliceToken)
    assert(resumed.playerId === alice.playerId, '重启后令牌没有回到同一玩家')
    assert(resumed.snapshot.self.currentSystem?.system === alice.snapshot.self.currentSystem?.system, '重启后位置丢失')
    console.log('[persistence] 重启后令牌、位置与存档正常')
  } finally {
    await server.close().catch(() => undefined)
    rmSync(dataDir, { recursive: true, force: true })
  }
}

withSmokeDatabase(main).catch(error => {
  console.error('❌ 服务端冒烟测试异常：', error)
  process.exit(1)
})
