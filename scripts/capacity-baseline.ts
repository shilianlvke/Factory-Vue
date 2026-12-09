/**
 * C4 容量基线（可重复运行，不触碰真实 data 目录）：
 * 1. 20 插件调度：最小 WASM 插件 ×20，记录 tick 延迟与插件内存；
 * 2. 10 年存档：500 名成熟玩家（各 200 建筑）的全量存档/读档/单分片存档耗时；
 * 3. 100 / 500 CCU：真实 WebSocket 登录 + 持续广播，记录 tick 延迟、加入耗时、ping RTT、内存。
 *
 * 结果以 `[capacity] {json}` 输出，供 doc/ops/OPS_CAPACITY_BASELINE.md 对照与回归。
 *
 * 环境变量：
 * - CAPACITY_CCU=100,500   并发连接档位
 * - CAPACITY_CCU_TICKS=12  每个档位的测量 tick 数
 * - CAPACITY_PLAYERS=500   10 年存档玩家数
 * - CAPACITY_BUILDINGS=200 每个成熟玩家的建筑数
 * - CAPACITY_SKIP_CCU=1    只跑插件与存档场景
 */
import './node-shims'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { WebSocket } from 'ws'
import { startServer } from '../server/app'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectoryPackages } from '../server/pluginNode'
import { createToken, hashToken } from '../server/auth'
import { loadWorld, saveWorld } from '../server/persist'
import { createState, type ServerState } from '../server/state'
import { contentMetaOf, setActiveContent } from '@/content/active'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import { PLUGIN_API_VERSION, type LoadedPluginPackage } from '@/plugins/schema'
import { createFactoryState, tickFactory } from '@/logic/factory/engine'
import type { FactoryContext } from '@/logic/factory/engine'
import type { PlanetFactory } from '@/types/factory'
import { initializePlayer } from '@/logic/gameLogic'
import { PROTOCOL_VERSION } from '@/core/protocol'
import type { GameContext } from '@/core/context'

const root = resolve(process.cwd())
const modsDir = join(root, 'mods')
const content = loadServerContent({ contentDir: modsDir })
setActiveContent(content.index)
const meta = contentMetaOf(content.index)

const CCU_LEVELS = (process.env.CAPACITY_CCU ?? '100,500')
  .split(',')
  .map(value => Number.parseInt(value.trim(), 10))
  .filter(value => Number.isFinite(value) && value > 0)
const CCU_TICKS = Math.max(3, Number.parseInt(process.env.CAPACITY_CCU_TICKS ?? '12', 10))
const SAVE_PLAYERS = Math.max(1, Number.parseInt(process.env.CAPACITY_PLAYERS ?? '500', 10))
const SAVE_BUILDINGS = Math.max(1, Number.parseInt(process.env.CAPACITY_BUILDINGS ?? '200', 10))
const SKIP_CCU = process.env.CAPACITY_SKIP_CCU === '1'
const TICK_MS = 1000

interface Percentiles {
  samples: number
  p50: number
  p95: number
  max: number
  avg: number
}

const percentile = (values: number[], ratio: number): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(ratio * sorted.length) - 1))
  return sorted[index]!
}

const summarize = (values: number[]): Percentiles => ({
  samples: values.length,
  p50: round(percentile(values, 0.5)),
  p95: round(percentile(values, 0.95)),
  max: round(values.length ? Math.max(...values) : 0),
  avg: round(values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0)
})

const round = (value: number): number => Math.round(value * 100) / 100

const mb = (bytes: number): number => Math.round((bytes / 1024 / 1024) * 100) / 100

const emit = (scenario: string, data: Record<string, unknown>): void => {
  console.log(`[capacity] ${JSON.stringify({ scenario, ...data })}`)
}

const sleep = (ms: number): Promise<void> => new Promise(resolveSleep => setTimeout(resolveSleep, ms))

/* ------------------------------ 20 插件调度 ------------------------------ */

const uleb = (value: number): number[] => {
  const out: number[] = []
  let n = value
  do {
    let byte = n & 0x7f
    n >>>= 7
    if (n !== 0) byte |= 0x80
    out.push(byte)
  } while (n !== 0)
  return out
}

/** 有符号 LEB128（i32.const 立即数）。 */
const sleb = (value: number): number[] => {
  const out: number[] = []
  let n = value
  let more = true
  while (more) {
    let byte = n & 0x7f
    n >>= 7
    const signBit = (byte & 0x40) !== 0
    more = !((n === 0 && !signBit) || (n === -1 && signBit))
    if (more) byte |= 0x80
    out.push(byte)
  }
  return out
}

const wasmSection = (id: number, payload: number[]): number[] => [id, ...uleb(payload.length), ...payload]

const wasmName = (text: string): number[] => [...uleb(Buffer.byteLength(text)), ...Buffer.from(text, 'utf8')]

/**
 * 生成一个合法的最小插件 WASM：
 * plugin_register 返回空注册 JSON，plugin_tick 立即返回，供数量/调度基线使用。
 */
function minimalPluginWasm(): ArrayBuffer {
  const registration = Buffer.from(JSON.stringify({ behaviors: [], systems: [], commands: [], ui: [] }), 'utf8')
  const types = [0x60, 0x00, 0x01, 0x7f, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f, 0x60, 0x01, 0x7f, 0x00]
  // register, tick, load, output_ptr, output_cap, state_ptr, state_len, input_ptr, input_cap
  const funcs = [0x00, 0x01, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]
  const exports = [
    'plugin_register',
    'plugin_tick',
    'plugin_load',
    'plugin_output_ptr',
    'plugin_output_cap',
    'plugin_state_ptr',
    'plugin_state_len',
    'plugin_input_ptr',
    'plugin_input_cap'
  ]
  const exportPayload = [...uleb(exports.length + 1)]
  exports.forEach((entry, index) => exportPayload.push(...wasmName(entry), 0x00, ...uleb(index)))
  // 导出线性内存：kind 0x02，memory index 0
  exportPayload.push(...wasmName('memory'), 0x02, 0x00)
  const bodies = [
    [0x00, 0x41, ...sleb(registration.length), 0x0b],
    [0x00, 0x41, 0x00, 0x0b],
    [0x00, 0x0b],
    [0x00, 0x41, ...sleb(1024), 0x0b],
    [0x00, 0x41, ...sleb(registration.length), 0x0b],
    [0x00, 0x41, ...sleb(1024), 0x0b],
    [0x00, 0x41, 0x00, 0x0b],
    [0x00, 0x41, ...sleb(2048), 0x0b],
    [0x00, 0x41, ...sleb(64), 0x0b]
  ]
  const codePayload = [...uleb(bodies.length)]
  for (const body of bodies) codePayload.push(...uleb(body.length), ...body)
  const dataPayload = [0x01, 0x00, 0x41, ...sleb(1024), 0x0b, ...uleb(registration.length), ...registration]
  const bytes = [
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    ...wasmSection(1, [0x03, ...types]),
    ...wasmSection(3, [0x09, ...funcs]),
    // 必须声明 max：宿主会拒绝未声明上限的线性内存。
    ...wasmSection(5, [0x01, 0x01, 0x01, 0x01]),
    ...wasmSection(7, exportPayload),
    ...wasmSection(10, codePayload),
    ...wasmSection(11, dataPayload)
  ]
  return new Uint8Array(bytes).buffer
}

const benchmarkPlugins = async (
  pluginCount: number
): Promise<{
  tick: Percentiles
  loadMs: number
  memoryBytes: number
  errors: string[]
}> => {
  const wasm = minimalPluginWasm()
  const packages: LoadedPluginPackage[] = Array.from({ length: pluginCount }, (_, index) => ({
    manifest: {
      id: `capacity-plugin-${String(index).padStart(2, '0')}`,
      name: `Capacity ${index}`,
      version: '1.0.0',
      apiVersion: PLUGIN_API_VERSION,
      side: 'simulation',
      entry: 'plugin.wasm',
      capabilities: []
    },
    wasm,
    source: 'server'
  }))
  const startedAt = performance.now()
  const supervisor = await PluginSupervisor.create(packages, {
    content: content.index,
    gameVersion: '2.0.0',
    source: 'capacity'
  })
  const loadMs = performance.now() - startedAt
  const errors = supervisor.errorsList()
  assert.equal(errors.length, 0, errors.join('\n'))
  assert.equal(supervisor.diagnostics().filter(item => item.status === 'loaded').length, pluginCount)
  setActivePlugins(supervisor)
  const state = createFactoryState()
  const ctx: FactoryContext = {
    now: 0,
    preset: 'standard',
    techs: [],
    infinite: { ...createFactoryState().infiniteResearch }
  }
  for (let i = 0; i < 50; i += 1) tickFactory(state, ctx, 1)
  const durations: number[] = []
  for (let i = 0; i < 500; i += 1) {
    const tickStarted = performance.now()
    tickFactory(state, ctx, 1)
    durations.push(performance.now() - tickStarted)
  }
  const memoryBytes = supervisor.diagnostics().reduce((sum, item) => sum + (item.memoryBytes ?? 0), 0)
  supervisor.dispose()
  return { tick: summarize(durations), loadMs: round(loadMs), memoryBytes, errors }
}

/* ------------------------------ 10 年存档 ------------------------------ */

const buildMatureState = (players: number, buildings: number): ServerState => {
  const state = createState()
  const now = Date.now()
  for (let i = 0; i < players; i += 1) {
    const id = `p_veteran_${String(i).padStart(4, '0')}`
    const player = initializePlayer(id, `Veteran${String(i).padStart(4, '0')}`)
    const factory: PlanetFactory = player.factory.factory
    for (let b = 0; b < buildings; b += 1) {
      factory.buildings.push({
        id: `${id}-b${String(b).padStart(3, '0')}`,
        type: b % 5 === 0 ? 'solarArray' : 'assembler',
        level: 1 + (b % 3),
        enabled: true,
        slots: Array.from({ length: 3 }, () => ({ recipeId: null, progress: 0.5, status: 'idle' })),
        modules: b % 4 === 0 ? ['speed', 'productivity'] : [],
        x: b % 30,
        y: Math.floor(b / 30)
      })
    }
    factory.stock.ironPlate = 10_000_000
    factory.stock.ironOre = 20_000_000
    factory.lifetimeProduced = 1_000_000
    factory.techs = ['automation', 'logistics', 'steelSmelting']
    player.factory.ships = { 巡洋舰: 50_000, 轻型战斗机: 120_000 }
    player.factory.achievements = ['firstPlate', 'firstResearch']
    player.points = 100_000
    player.lastSeenAt = now
    state.players[id] = player
  }
  return state
}

const dirSize = (dir: string): number => {
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    total += entry.isDirectory() ? dirSize(path) : statSync(path).size
  }
  return total
}

const benchmarkSave = (
  context: GameContext,
  plugins: PluginSupervisor,
  players: number,
  buildings: number
): {
  players: number
  buildingsPerPlayer: number
  saveMs: number
  shardSaveMs: number
  loadMs: number
  sizeBytes: number
  loadedPlayers: number
} => {
  const dataDir = mkdtempSync(join(tmpdir(), 'factory-capacity-save-'))
  try {
    const state = buildMatureState(players, buildings)
    const file = join(dataDir, 'world.json')
    const refs = { content: context.content, plugins }
    const saveStarted = performance.now()
    const ok = saveWorld(file, state, undefined, refs)
    const saveMs = performance.now() - saveStarted
    assert.equal(ok, true, '10 年存档写入失败')
    const sizeBytes = dirSize(dataDir)
    const single = Object.keys(state.players)[0]!
    const shardStarted = performance.now()
    assert.equal(saveWorld(file, state, [single], refs), true)
    const shardSaveMs = performance.now() - shardStarted
    const loadStarted = performance.now()
    const loaded = loadWorld(file, refs)
    const loadMs = performance.now() - loadStarted
    assert.ok(loaded, '10 年存档读取失败')
    assert.equal(Object.keys(loaded.players).length, players)
    return {
      players,
      buildingsPerPlayer: buildings,
      saveMs: round(saveMs),
      shardSaveMs: round(shardSaveMs),
      loadMs: round(loadMs),
      sizeBytes,
      loadedPlayers: Object.keys(loaded.players).length
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true })
  }
}

/* ------------------------------ 100/500 CCU ------------------------------ */

interface Credential {
  name: string
  token: string
  deviceId: string
  deviceSecret: string
}

const seedAccounts = (state: ServerState, count: number): Credential[] => {
  const credentials: Credential[] = []
  const now = Date.now()
  for (let i = 0; i < count; i += 1) {
    const suffix = String(i).padStart(4, '0')
    const id = `p_load_${suffix}`
    const name = `Load${suffix}`
    const deviceId = `load-device-${suffix}`
    const token = createToken(24)
    const deviceSecret = createToken(18)
    state.accounts[id] = {
      id,
      name,
      tokens: {
        [deviceId]: {
          hash: hashToken(token),
          issuedAt: now,
          lastUsedAt: now,
          expiresAt: now + 30 * 24 * 3600 * 1000
        }
      },
      deviceBindings: {
        [deviceId]: {
          id: deviceId,
          accountId: id,
          label: 'Capacity',
          secret: deviceSecret,
          boundAt: now,
          lastSeenAt: now
        }
      },
      locale: 'zh-CN',
      createdAt: now,
      lastSeenAt: now,
      profile: { bio: '', avatarUrl: '' },
      status: 'active',
      role: 'player',
      lastDeviceId: deviceId
    }
    credentials.push({ name, token, deviceId, deviceSecret })
  }
  return credentials
}

interface LoadClient {
  socket: WebSocket
  patches: number
  patchBytes: number
  joinMs: number
  rtts: number[]
  pendingPings: Map<number, number>
}

const connectClient = (
  port: number,
  credential: Credential,
  simHash: string,
  plugins: ReturnType<PluginSupervisor['simulationPlugins']>
): Promise<LoadClient> => {
  return new Promise((resolveClient, rejectClient) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)
    const startedAt = performance.now()
    const client: LoadClient = {
      socket,
      patches: 0,
      patchBytes: 0,
      joinMs: 0,
      rtts: [],
      pendingPings: new Map()
    }
    const timer = setTimeout(() => rejectClient(new Error(`${credential.name} 登录超时`)), 30_000)
    socket.on('message', raw => {
      const text = String(raw)
      let message: { t?: string; time?: number; message?: string }
      try {
        message = JSON.parse(text) as { t?: string; time?: number; message?: string }
      } catch {
        return
      }
      if (message.t === 'patch' || message.t === 'snapshot') {
        client.patches += 1
        client.patchBytes += Buffer.byteLength(text)
      }
      if (message.t === 'welcome') {
        clearTimeout(timer)
        client.joinMs = performance.now() - startedAt
        resolveClient(client)
      } else if (message.t === 'pong' && typeof message.time === 'number') {
        const startedAt = client.pendingPings.get(message.time)
        if (startedAt !== undefined) {
          client.pendingPings.delete(message.time)
          client.rtts.push(performance.now() - startedAt)
        }
      } else if (message.t === 'error') {
        clearTimeout(timer)
        rejectClient(new Error(`${credential.name} 登录失败：${message.message ?? 'unknown'}`))
      }
    })
    socket.on('error', error => {
      clearTimeout(timer)
      rejectClient(error)
    })
    socket.on('open', () => {
      socket.send(
        JSON.stringify({
          t: 'hello',
          protocolVersion: PROTOCOL_VERSION,
          name: credential.name,
          token: credential.token,
          deviceId: credential.deviceId,
          deviceLabel: 'Capacity',
          deviceSecret: credential.deviceSecret,
          locale: 'zh-CN',
          contentHash: meta.hash,
          contentPacks: meta.packs,
          hashAlgorithm: meta.hashAlgorithm,
          simHash,
          plugins
        })
      )
    })
  })
}

const benchmarkCcu = async (
  ccu: number,
  plugins: PluginSupervisor,
  context: GameContext
): Promise<Record<string, unknown>> => {
  const dataDir = mkdtempSync(join(tmpdir(), `factory-capacity-ccu-${ccu}-`))
  const server = await (async () => {
    try {
      const state = createState({ context })
      const credentials = seedAccounts(state, ccu)
      assert.equal(saveWorld(join(dataDir, 'world.json'), state, undefined, context), true)
      const running = await startServer({
        port: 0,
        host: '127.0.0.1',
        dataDir,
        staticDir: join(root, 'docs'),
        serveStatic: false,
        tickMs: TICK_MS,
        autosaveMs: 3_600_000,
        context
      })
      return { running, credentials }
    } catch (error) {
      rmSync(dataDir, { recursive: true, force: true })
      throw error
    }
  })()

  const tickDurations: number[] = []
  let recording = false
  let teardown = false
  let teardownBroadcasts = 0
  let teardownBroadcastMs = 0
  // 断线 leave 走 JoinHost.broadcast → BroadcastService，不经过 Room.broadcast；
  // 这里直接包住真实广播服务，统计收尾期的广播次数与耗时。
  const broadcaster = (
    server.running.room as unknown as { services: { broadcaster: { broadcast: (now: number) => void } } }
  ).services.broadcaster
  const originalBroadcast = broadcaster.broadcast.bind(broadcaster)
  broadcaster.broadcast = (now: number) => {
    const started = performance.now()
    originalBroadcast(now)
    if (teardown) {
      teardownBroadcasts += 1
      teardownBroadcastMs += performance.now() - started
    }
  }
  const originalTick = server.running.room.tickOnce.bind(server.running.room)
  server.running.room.tickOnce = async (now?: number) => {
    const started = performance.now()
    try {
      await originalTick(now)
    } finally {
      if (recording) tickDurations.push(performance.now() - started)
    }
  }

  const heapBefore = process.memoryUsage().heapUsed
  const rssBefore = process.memoryUsage().rss
  const clients: LoadClient[] = []
  const joinDurations: number[] = []
  const batchSize = 25
  let closed = false
  try {
    for (let offset = 0; offset < server.credentials.length; offset += batchSize) {
      const batch = server.credentials.slice(offset, offset + batchSize)
      const joined = await Promise.all(
        batch.map(credential =>
          connectClient(server.running.port, credential, plugins.simHash, plugins.simulationPlugins())
        )
      )
      joinDurations.push(...joined.map(client => client.joinMs))
      clients.push(...joined)
    }

    // 预热 2 个 tick，再开始记录。
    await sleep(TICK_MS * 2 + 200)
    for (const client of clients) {
      client.patches = 0
      client.patchBytes = 0
    }
    recording = true
    const pingTimer = setInterval(() => {
      const time = Date.now()
      for (const client of clients) {
        if (client.socket.readyState !== WebSocket.OPEN) continue
        client.pendingPings.set(time, performance.now())
        client.socket.send(JSON.stringify({ t: 'ping', time }))
      }
    }, TICK_MS)
    const measureStarted = performance.now()
    await sleep(TICK_MS * CCU_TICKS)
    const measureMs = performance.now() - measureStarted
    clearInterval(pingTimer)
    recording = false

    const patches = clients.reduce((sum, client) => sum + client.patches, 0)
    const patchBytes = clients.reduce((sum, client) => sum + client.patchBytes, 0)
    const rtts = clients.flatMap(client => client.rtts)
    const heapAfter = process.memoryUsage().heapUsed
    const rssAfter = process.memoryUsage().rss
    const online = server.running.room.onlineCount
    assert.equal(online, ccu, `在线人数应为 ${ccu}，实际 ${online}`)

    // 先单独测量落盘，再测量关闭连接与重复落盘的收尾耗时。
    const saveStarted = performance.now()
    const saved = server.running.room.persistNow()
    const shutdownSaveMs = performance.now() - saveStarted
    assert.equal(saved, true, `${ccu} CCU 停机存档失败`)
    const teardownStarted = performance.now()
    teardown = true
    for (const client of clients) client.socket.terminate()
    await new Promise(resolveClose => setTimeout(resolveClose, 100))
    await server.running.close()
    closed = true
    const teardownMs = performance.now() - teardownStarted

    const result = {
      ccu,
      tickMs: TICK_MS,
      measuredTicks: tickDurations.length,
      tickDurationMs: summarize(tickDurations),
      joinMs: summarize(joinDurations),
      rttMs: summarize(rtts),
      patches,
      patchesPerSecond: round(patches / (measureMs / 1000)),
      patchKbPerSecond: round(patchBytes / 1024 / (measureMs / 1000)),
      heapUsedMb: mb(heapAfter),
      rssMb: mb(rssAfter),
      heapDeltaMb: mb(heapAfter - heapBefore),
      rssDeltaMb: mb(rssAfter - rssBefore),
      shutdownSaveMs: round(shutdownSaveMs),
      teardownMs: round(teardownMs),
      teardownBroadcasts,
      teardownBroadcastMs: round(teardownBroadcastMs)
    }
    assert.ok(result.tickDurationMs.p95 <= TICK_MS, `${ccu} CCU tick P95 超过 tick 间隔`)
    assert.ok(result.shutdownSaveMs <= 30_000, `${ccu} CCU 停机存档超过 30s`)
    assert.ok(result.teardownMs <= 15_000, `${ccu} CCU 断线收尾超过 15s（广播风暴回归？）`)
    // 高并发下 setInterval 可能合并/顺延 tick，允许一半样本。
    assert.equal(tickDurations.length >= Math.max(3, Math.floor(CCU_TICKS / 2)), true, 'tick 样本不足')
    return result
  } finally {
    for (const client of clients) client.socket.terminate()
    if (!closed) await server.running.close().catch(() => undefined)
    rmSync(dataDir, { recursive: true, force: true })
  }
}

/* --------------------------------- 主流程 --------------------------------- */

const main = async (): Promise<void> => {
  const plugins = await PluginSupervisor.create(readPluginDirectoryPackages(modsDir), {
    content: content.index,
    gameVersion: '2.0.0',
    source: 'capacity'
  })
  setActivePlugins(plugins)
  assert.equal(plugins.errorsList().length, 0, plugins.errorsList().join('\n'))
  const context: GameContext = { content: content.index, plugins }

  const pluginReport = await benchmarkPlugins(20)
  emit('plugins-20', pluginReport)
  // benchmarkPlugins 会把 20 插件监督器设为活动实例；测完恢复真实插件上下文。
  setActivePlugins(plugins)
  assert.ok(pluginReport.tick.p95 <= 32, `20 插件 tick P95 ${pluginReport.tick.p95}ms 超过 32ms 预算`)
  assert.ok(pluginReport.memoryBytes <= 64 * 1024 * 1024, '20 插件内存超过总上限')

  const saveReport = benchmarkSave(context, plugins, SAVE_PLAYERS, SAVE_BUILDINGS)
  emit('save-10y', saveReport)
  assert.ok(saveReport.saveMs <= 30_000, `10 年存档耗时 ${saveReport.saveMs}ms 超过 30s`)
  assert.ok(saveReport.loadMs <= 15_000, `10 年读档耗时 ${saveReport.loadMs}ms 超过 15s`)

  if (!SKIP_CCU) {
    for (const ccu of CCU_LEVELS) {
      const report = await benchmarkCcu(ccu, plugins, context)
      emit('ccu', report)
    }
  }

  plugins.dispose()
  console.log('[capacity] 通过：20 插件调度、10 年存档与 CCU 基线均在阈值内')
}

void main().catch(error => {
  console.error('[capacity] 失败', error)
  process.exit(1)
})
