/**
 * 阶段三 Worker 隔离冒烟：
 * - 真实 Node Worker 中加载示例插件；
 * - 账户 tick 走 prepare/commit 两阶段；
 * - UI/命令异步、状态镜像与读档；
 * - Worker 超时硬终止（用不响应的 Worker 端口验证客户端边界）。
 */
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectoryPackages } from '../server/pluginNode'
import { setActiveContent } from '@/content/active'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import { SandboxClient, type WorkerPort } from '@/plugins/sandbox/client'
import { createFactoryAccount, tickFactoryAccountAsync } from '@/logic/factory/account'
import type { BuildingInstance } from '@/types/factory'

const root = resolve(process.cwd())
const content = loadServerContent({ contentDir: join(root, 'mods') })
setActiveContent(content.index)
const packages = readPluginDirectoryPackages(join(root, 'mods'))
const workerFile = resolve(root, 'server-dist/plugin-worker.js')

class FileWorkerPort implements WorkerPort {
  private readonly worker: Worker
  constructor() {
    this.worker = new Worker(workerFile)
  }
  postMessage(message: unknown): void {
    this.worker.postMessage(message)
  }
  terminate(): void {
    void this.worker.terminate()
  }
  onMessage(listener: (message: unknown) => void): void {
    this.worker.on('message', message => listener(message))
  }
  onError(listener: (error: Error) => void): void {
    this.worker.on('error', listener)
  }
}

const supervisor = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'worker-smoke',
  sandboxFactory: () => new SandboxClient(() => new FileWorkerPort())
})
setActivePlugins(supervisor)
assert.equal(supervisor.errorsList().length, 0, supervisor.errorsList().join('\n'))
assert.equal(supervisor.diagnostics()[0]?.status, 'loaded')
assert.ok(supervisor.diagnostics()[0]?.memoryBytes && supervisor.diagnostics()[0]!.memoryBytes! > 0)

const account = createFactoryAccount()
account.factory = makeState()
account.running = true
for (let i = 0; i < 31; i += 1) await tickFactoryAccountAsync(account, 1)
assert.ok((account.factory.stock.ironPlate ?? 0) >= 2, `Worker 插件应生产铁板，实际 ${account.factory.stock.ironPlate}`)
assert.ok(
  ((account.factory.stock as Record<string, number>)['example-arc-furnace:arcSlag'] ?? 0) >= 1,
  `Worker 插件应排出炉渣；errors=${supervisor.errorsList().join(' | ')}；diag=${JSON.stringify(supervisor.diagnostics())}`
)

const arc = account.factory.buildings.find(building => building.id === 'arc-1')!
const snapshot = await supervisor.uiSnapshotAsync('example-arc-furnace', arc.id, account.factory)
assert.ok(typeof snapshot.temperature === 'number' && (snapshot.temperature as number) > 0.2, 'Worker UI 快照应有效')

const before = snapshot.temperature as number
const command = await supervisor.runCommandAsync(account.factory, 'example-arc-furnace', 'example-arc-furnace:purge', {
  buildingId: arc.id
})
assert.equal(command.ok, true)
const after = (await supervisor.uiSnapshotAsync('example-arc-furnace', arc.id, account.factory)).temperature as number
assert.ok(after < before, `Worker 命令应降低炉温：${before} → ${after}`)

supervisor.captureState(account.factory)
assert.ok(account.factory.pluginData?.['example-arc-furnace']?.data, 'Worker 状态镜像应写入 pluginData')

const restored = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'worker-smoke',
  sandboxFactory: () => new SandboxClient(() => new FileWorkerPort())
})
setActivePlugins(restored)
assert.deepEqual(restored.restoreState(account.factory), [])
await tickFactoryAccountAsync(account, 1)
const restoredSnapshot = await restored.uiSnapshotAsync('example-arc-furnace', arc.id, account.factory)
assert.ok(
  Math.abs((restoredSnapshot.temperature as number) - after) < 1.5,
  `读档后炉温应恢复：${after} → ${restoredSnapshot.temperature}`
)

// 客户端超时边界：Worker 永不回消息时必须在 100ms 级别终止。
class SilentWorker implements WorkerPort {
  postMessage(): void {}
  terminate(): void {}
  onMessage(): void {}
  onError(): void {}
}
const silent = new SandboxClient(() => new SilentWorker())
const started = Date.now()
await assert.rejects(
  () =>
    silent.prepare({
      stock: {},
      state: {},
      tick: 1,
      dtMs: 1000,
      ratioPermille: 1000,
      buildings: []
    }),
  /超时/
)
assert.ok(Date.now() - started < 1000, '超时必须在 1 秒内触发')
silent.dispose()

// 真正的无限循环 WASM：加载成功后进入 plugin_tick 死循环，Worker 必须在 100ms 级被 terminate。
const loopClient = new SandboxClient(() => new FileWorkerPort())
const loopWasm = infiniteLoopWasm()
const loopLoaded = await loopClient.load({
  wasm: loopWasm,
  pluginId: 'loop-plugin',
  contentHash: 'loop-content',
  limits: {
    maxMemoryBytes: 16 * 1024 * 1024,
    maxPlugins: 64,
    maxTotalMemoryBytes: 64 * 1024 * 1024,
    globalTickBudgetMs: 32,
    slowTickMs: 50,
    slowTickLimit: 3,
    tickBudgetMs: 4,
    maxOperationMs: 16,
    loadTimeoutMs: 5000,
    maxCallsPerTick: 4096,
    maxLogsPerTick: 32,
    maxStateBytes: 65536,
    maxStateKeys: 128,
    maxInventoryWritePerTick: 1_000_000
  },
  allowedItems: []
})
assert.equal(loopLoaded.ok, true, loopLoaded.error)
const loopStarted = Date.now()
await assert.rejects(
  () =>
    loopClient.prepare({
      stock: {},
      state: {},
      tick: 1,
      dtMs: 1000,
      ratioPermille: 1000,
      buildings: []
    }),
  /超时/
)
assert.ok(Date.now() - loopStarted < 1000, '无限循环必须在 1 秒内硬终止')
loopClient.dispose()

console.log('[plugin-worker-smoke] 通过：Worker 加载、两阶段 tick、UI/命令、状态镜像、读档与超时硬终止')
supervisor.dispose()
restored.dispose()

function uleb(value: number): number[] {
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

function section(id: number, payload: number[]): number[] {
  return [id, ...uleb(payload.length), ...payload]
}

/** 生成一个合法但 plugin_tick 永不返回的最小 WASM，用于验证 Worker 硬终止。 */
function infiniteLoopWasm(): ArrayBuffer {
  const bytes = [
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    ...section(1, [0x02, 0x60, 0x00, 0x01, 0x7f, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f]),
    ...section(3, [0x04, 0x00, 0x01, 0x00, 0x00]),
    ...section(5, [0x01, 0x01, 0x01, 0x01]),
    ...section(7, [
      0x05,
      0x0f,
      ...Array.from(new TextEncoder().encode('plugin_register')),
      0x00,
      0x00,
      0x0b,
      ...Array.from(new TextEncoder().encode('plugin_tick')),
      0x00,
      0x01,
      0x11,
      ...Array.from(new TextEncoder().encode('plugin_output_ptr')),
      0x00,
      0x02,
      0x11,
      ...Array.from(new TextEncoder().encode('plugin_output_cap')),
      0x00,
      0x03,
      0x06,
      ...Array.from(new TextEncoder().encode('memory')),
      0x02,
      0x00
    ]),
    ...section(
      10,
      [
        0x04, 0x04, 0x00, 0x41, 0x02, 0x0b, 0x09, 0x00, 0x03, 0x40, 0x0c, 0x00, 0x0b, 0x41, 0x00, 0x0b, 0x05, 0x00,
        0x41, 0x80, 0x08, 0x0b, 0x05, 0x00, 0x41, 0x80, 0x20, 0x0b
      ]
    ),
    ...section(11, [0x01, 0x00, 0x41, 0x80, 0x08, 0x0b, 0x02, 0x7b, 0x7d])
  ]
  return new Uint8Array(bytes).buffer
}

function makeState() {
  const state = createFactoryAccount().factory
  for (let i = 0; i < 6; i += 1) {
    state.buildings.push({
      id: `solar-${i}`,
      type: 'solarArray',
      level: 1,
      enabled: true,
      slots: [],
      modules: [],
      x: i * 2,
      y: 0
    })
  }
  const arc: BuildingInstance = {
    id: 'arc-1',
    type: 'example-arc-furnace:arcFurnace' as BuildingInstance['type'],
    level: 1,
    enabled: true,
    slots: Array.from({ length: 3 }, () => ({
      recipeId: 'example-arc-furnace:arcSmeltOre',
      progress: 0,
      status: 'idle' as const
    })),
    modules: [],
    x: 10,
    y: 10
  }
  state.buildings.push(arc)
  state.stock.ironOre = 100
  state.stock.ironPlate = 0
  ;(state.stock as Record<string, number>)['example-arc-furnace:arcSlag'] = 0
  return state
}
