/**
 * 阶段二插件宿主冒烟：
 * - 同一 WASM 在 Node 宿主注册/运行；
 * - 自定义建筑生产、耗电、副产物；
 * - 插件状态存档/读档；
 * - 命令、UI 快照、simHash 稳定性；
 * - 坏插件隔离与路径穿越拒绝。
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectory, readPluginDirectoryPackages } from '../server/pluginNode'
import { setActiveContent } from '@/content/active'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import { instantiateWasmPlugin } from '@/plugins/wasmHost'
import { createFactoryState, tickFactory } from '@/logic/factory/engine'
import type { FactoryContext } from '@/logic/factory/engine'
import type { BuildingInstance, PlanetFactory } from '@/types/factory'
import { hashBytes } from '@/plugins/hash'
import { getActivePlugins } from '@/plugins/active'
import type { LoadedPluginPackage } from '@/plugins/schema'

const root = resolve(process.cwd())
const modsDir = join(root, 'mods')
const content = loadServerContent({ contentDir: modsDir })
setActiveContent(content.index)
const packages = readPluginDirectoryPackages(modsDir)
assert.ok(
  packages.some(pkg => pkg.manifest.id === 'example-arc-furnace'),
  '示例插件未被发现'
)

const supervisor = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke'
})
setActivePlugins(supervisor)
assert.equal(supervisor.errorsList().length, 0, supervisor.errorsList().join('\n'))
const initialDiagnostics = supervisor.diagnostics()
assert.equal(initialDiagnostics[0]?.status, 'loaded')
assert.ok(initialDiagnostics[0]?.behaviors.includes('example-arc-furnace:arcSmelter'))
assert.ok(initialDiagnostics[0]?.commands.includes('example-arc-furnace:purge'))
assert.ok(initialDiagnostics[0]?.panels.includes('example-arc-furnace:arcPanel'))
assert.ok(initialDiagnostics[0]?.panels.includes('example-arc-furnace:arcIframe'))
const behaviorPanels = supervisor.panelsForBehavior('example-arc-furnace:arcSmelter')
assert.ok(
  behaviorPanels.some(panel => panel.iframe?.html.includes('postMessage')),
  'iframe 面板应加载 sandbox HTML'
)
assert.ok(
  behaviorPanels.some(panel => panel.elements?.some(element => element.type === 'button')),
  '声明式面板应保留按钮'
)

// 同一插件包两次装配必须得到相同 simHash
const second = await PluginSupervisor.create(readPluginDirectoryPackages(modsDir), {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke'
})
assert.equal(second.simHash, supervisor.simHash, 'simHash 必须可复现')
assert.equal(second.uiHash, supervisor.uiHash, 'uiHash 必须可复现')
assert.equal(
  hashBytes(new Uint8Array(readPluginDirectory(join(modsDir, 'example-arc-furnace'))!.wasm!)),
  initialDiagnostics[0]?.codeHash
)

// 同一 WASM 只改变 manifest 能力：能力会改变宿主绑定行为，必须改变 simHash。
const noInventory = packages.map(pkg =>
  pkg.manifest.id === 'example-arc-furnace'
    ? {
        ...pkg,
        manifest: {
          ...pkg.manifest,
          capabilities: (pkg.manifest.capabilities ?? []).filter(capability => capability !== 'sim:inventory')
        }
      }
    : pkg
)
const noInventorySupervisor = await PluginSupervisor.create(noInventory, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke'
})
assert.notEqual(noInventorySupervisor.simHash, supervisor.simHash, '能力差异必须进入 simHash')

// 同一 WASM 只改变 UI 面板内容：必须改变 uiHash，且不能改变 simHash。
const uiVariant = packages.map(pkg => {
  if (pkg.manifest.id !== 'example-arc-furnace') return pkg
  const panels = { ...(pkg.panels ?? {}) }
  const panel = panels['ui/panel.json']
  if (panel) panels['ui/panel.json'] = { ...panel, title: '电弧熔炉状态（改）' }
  return { ...pkg, panels }
})
const uiVariantSupervisor = await PluginSupervisor.create(uiVariant, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke'
})
assert.equal(uiVariantSupervisor.simHash, supervisor.simHash, 'UI 变化不应影响 simHash')
assert.notEqual(uiVariantSupervisor.uiHash, supervisor.uiHash, 'UI 内容必须进入 uiHash')

// 失败插件必须清理已注册的面板和行为，不能留下幽灵 UI。
const brokenUi = packages.map(pkg => {
  if (pkg.manifest.id !== 'example-arc-furnace') return pkg
  return {
    ...pkg,
    manifest: {
      ...pkg.manifest,
      ui: [
        ...(pkg.manifest.ui ?? []),
        { id: 'example-arc-furnace:missingPanel', slot: 'building.inspector' as const, entry: 'ui/missing.json' }
      ]
    }
  }
})
const brokenUiSupervisor = await PluginSupervisor.create(brokenUi, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke'
})
const brokenRuntime = brokenUiSupervisor.diagnostics().find(item => item.pluginId === 'example-arc-furnace')
assert.equal(brokenRuntime?.status, 'error')
assert.equal(brokenUiSupervisor.panelsForBehavior('example-arc-furnace:arcSmelter').length, 0, '失败插件不应留下面板')
assert.equal(brokenUiSupervisor.behaviorAvailable('example-arc-furnace:arcSmelter'), false, '失败插件不应留下可用行为')
assert.notEqual(brokenUiSupervisor.simHash, supervisor.simHash, '失败插件必须从 simHash 中移除')

// 总耗时预算：单次调用很快，但阶段累计预算为负时必须在加载期被禁用。
const overBudget = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke',
  limits: { maxOperationMs: -1 }
})
const overBudgetRuntime = overBudget.diagnostics().find(item => item.pluginId === 'example-arc-furnace')
assert.equal(overBudgetRuntime?.status, 'error')
assert.match(overBudgetRuntime?.error ?? '', /总时间预算|总耗时预算|单次操作/)

// allowlist 必须在内容装配阶段排除插件内容，而不是只过滤插件代码。
const filteredContent = loadServerContent({ contentDir: modsDir, excludePackIds: ['example-arc-furnace'] })
assert.equal(
  Boolean(filteredContent.index.buildingMap['example-arc-furnace:arcFurnace']),
  false,
  'allowlist 排除后不应保留插件建筑'
)
assert.notEqual(filteredContent.index.hash, content.index.hash, '排除插件内容后内容 hash 必须变化')

// 排除目录必须在读取 pack.json 前生效：被排除插件的坏包不能阻断服务端启动。
const skippedTemp = mkdtempSync(join(tmpdir(), 'factory-content-skip-'))
try {
  mkdirSync(join(skippedTemp, 'broken-pack'))
  writeFileSync(join(skippedTemp, 'broken-pack', 'pack.json'), '{ this is not json')
  const skipped = loadServerContent({ contentDir: skippedTemp, excludeDirs: ['broken-pack'] })
  assert.equal(
    skipped.packs.some(pack => pack.id === 'broken-pack'),
    false,
    '被排除目录不应被读取'
  )
} finally {
  rmSync(skippedTemp, { recursive: true, force: true })
}

function addBuilding(state: PlanetFactory, id: string, type: string, x: number, y: number): BuildingInstance {
  const building: BuildingInstance = {
    id,
    type: type as BuildingInstance['type'],
    level: 1,
    enabled: true,
    slots: [],
    modules: [],
    x,
    y
  }
  state.buildings.push(building)
  return building
}

function makeProductionState(): { state: PlanetFactory; arc: BuildingInstance } {
  const state = createFactoryState()
  // 足够白天的光电，保证 120 kW 槽位有电。
  for (let i = 0; i < 6; i += 1) addBuilding(state, `solar-${i}`, 'solarArray', i * 2, 0)
  const arc = addBuilding(state, 'arc-1', 'example-arc-furnace:arcFurnace', 10, 10)
  arc.slots = Array.from({ length: 3 }, () => ({
    recipeId: 'example-arc-furnace:arcSmeltOre',
    progress: 0,
    status: 'idle'
  }))
  state.stock.ironOre = 100
  state.stock.ironPlate = 0
  ;(state.stock as Record<string, number>)['example-arc-furnace:arcSlag'] = 0
  return { state, arc }
}

const ctx: FactoryContext = {
  now: 0,
  preset: 'standard',
  techs: [],
  infinite: { ...createFactoryState().infiniteResearch }
}

const first = makeProductionState()
let report = tickFactory(first.state, ctx, 1)
for (let i = 0; i < 30; i += 1) report = tickFactory(first.state, ctx, 1)
assert.ok((first.state.stock.ironPlate ?? 0) >= 2, `电弧熔炉应生产铁板，实际 ${first.state.stock.ironPlate}`)
assert.ok(
  ((first.state.stock as Record<string, number>)['example-arc-furnace:arcSlag'] ?? 0) >= 1,
  '电弧熔炉应排出炉渣'
)
assert.ok(report.powerRatio > 0, '电力满足率应大于 0')
const snapshot = supervisor.uiSnapshot('example-arc-furnace', first.arc.id)
assert.ok(typeof snapshot.temperature === 'number' && (snapshot.temperature as number) > 0.2, '炉温快照应升温')
assert.ok(typeof snapshot.speed === 'number', '速度倍率应存在')
assert.ok((snapshot.slag as number) >= 1, 'UI 应显示炉渣库存')

// 命令：泄压降低炉温
const beforePurge = supervisor.uiSnapshot('example-arc-furnace', first.arc.id).temperature as number
const command = supervisor.runCommand(first.state, 'example-arc-furnace', 'example-arc-furnace:purge', {
  buildingId: first.arc.id
})
assert.equal(command.ok, true)
const afterPurge = supervisor.uiSnapshot('example-arc-furnace', first.arc.id).temperature as number
assert.ok(afterPurge < beforePurge, `泄压应降低炉温：${beforePurge} → ${afterPurge}`)

// 存档/读档：捕获后在新监督器恢复，炉温保持
supervisor.captureState(first.state)
const envelope = first.state.pluginData?.['example-arc-furnace']
assert.ok(envelope?.data && envelope.codeHash, '插件状态应写入 pluginData')
const restored = await PluginSupervisor.create(readPluginDirectoryPackages(modsDir), {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke'
})
setActivePlugins(restored)
const orphaned = restored.restoreState(first.state)
assert.deepEqual(orphaned, [])
const restoredSnapshot = restored.uiSnapshot('example-arc-furnace', first.arc.id)
assert.ok(Math.abs((restoredSnapshot.temperature as number) - afterPurge) < 0.001, '读档后炉温应恢复')
assert.equal(getActivePlugins(), restored)

// 禁用插件后：建筑保留但行为不可用，不再消耗电力/生产
const disabledSupervisor = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke',
  disabledPlugins: ['example-arc-furnace']
})
assert.equal(disabledSupervisor.diagnostics()[0]?.status, 'disabled')
setActivePlugins(disabledSupervisor)
const disabledState = makeProductionState()
for (let i = 0; i < 30; i += 1) tickFactory(disabledState.state, ctx, 1)
assert.equal(disabledState.state.stock.ironPlate ?? 0, 0, '禁用插件后建筑不应继续生产')
setActivePlugins(restored)

// C2：插件数量上限、全局 tick 预算与慢调用熔断
const overPluginLimit = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke',
  limits: { maxPlugins: 0 }
})
assert.ok(
  overPluginLimit.errorsList().some(error => error.includes('插件数量超过上限')),
  '超过插件数量上限应被拒绝'
)

const budgetSkipped = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke',
  limits: { globalTickBudgetMs: -1 }
})
const budgetState = makeProductionState()
setActivePlugins(budgetSkipped)
tickFactory(budgetState.state, ctx, 1)
setActivePlugins(restored)
assert.ok((budgetSkipped.diagnostics()[0]?.skippedTicks ?? 0) > 0, '全局 tick 预算不足时应跳过插件并记录 skippedTicks')

const circuit = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke',
  limits: { slowTickMs: -1, slowTickLimit: 1, globalTickBudgetMs: 1000 }
})
const circuitState = makeProductionState()
setActivePlugins(circuit)
tickFactory(circuitState.state, ctx, 1)
setActivePlugins(restored)
const circuitDiag = circuit.diagnostics()[0]
assert.equal(circuitDiag?.circuitBroken, true, '连续慢 tick 应触发熔断')
assert.equal(circuitDiag?.status, 'error', '熔断后插件应标记失败')

// 库存写入边界：超过单 tick 上限时必须回滚，而不是把部分资源留在世界里。
const limitedInventory = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'node-smoke',
  limits: { maxInventoryWritePerTick: 0 }
})
setActivePlugins(limitedInventory)
const limitedState = makeProductionState()
limitedState.state.stock.ironOre = 10_000
for (let i = 0; i < 600; i += 1) tickFactory(limitedState.state, ctx, 1)
const limitedRuntime = limitedInventory.diagnostics().find(item => item.pluginId === 'example-arc-furnace')
assert.equal(limitedRuntime?.status, 'error', '超过库存写入上限应禁用插件')
assert.match(limitedRuntime?.error ?? '', /库存写入/)
assert.equal(
  (limitedState.state.stock as Record<string, number>)['example-arc-furnace:arcSlag'] ?? 0,
  0,
  '失败插件的库存写入必须回滚'
)
setActivePlugins(restored)

// 坏插件隔离：API 版本不兼容的包不能拖垮已加载插件
const bad: LoadedPluginPackage = {
  manifest: {
    id: 'bad-plugin',
    name: 'Bad',
    version: '1.0.0',
    apiVersion: 999,
    side: 'simulation',
    capabilities: []
  },
  source: 'file'
}
const isolated = await PluginSupervisor.create([...readPluginDirectoryPackages(modsDir), bad], {
  content: content.index,
  gameVersion: '2.0.0'
})
assert.ok(isolated.diagnostics().some(item => item.pluginId === 'bad-plugin' && item.status === 'error'))
assert.equal(isolated.diagnostics().find(item => item.pluginId === 'example-arc-furnace')?.status, 'loaded')

// 初始内存预检：必须在 instantiate 前拒绝 4 GiB 初始内存，而不是先分配再检查。
const hugeMemoryWasm = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 5, 5, 1, 0, 128, 128, 4])
await assert.rejects(
  () =>
    instantiateWasmPlugin(hugeMemoryWasm.buffer, {
      pluginId: 'huge-memory',
      bindings: {
        log: () => undefined,
        getState: () => undefined,
        setState: () => undefined,
        inventoryGet: () => 0,
        inventoryAdd: () => undefined,
        inventoryRemove: () => false,
        rngU32: () => 0,
        emit: () => undefined
      }
    }),
  /初始内存超过上限/
)

// 声明最大内存同样必须在实例化前拒绝，避免初始内存很小但允许后续长到 4 GiB。
const hugeMaxMemoryWasm = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 5, 6, 1, 1, 1, 128, 128, 4])
await assert.rejects(
  () =>
    instantiateWasmPlugin(hugeMaxMemoryWasm.buffer, {
      pluginId: 'huge-max-memory',
      bindings: {
        log: () => undefined,
        getState: () => undefined,
        setState: () => undefined,
        inventoryGet: () => 0,
        inventoryAdd: () => undefined,
        inventoryRemove: () => false,
        rngU32: () => 0,
        emit: () => undefined
      }
    }),
  /声明最大内存超过上限/
)

// 路径穿越：manifest.entry 指向包外必须抛错
const temp = mkdtempSync(join(tmpdir(), 'factory-plugin-'))
try {
  writeFileSync(
    join(temp, 'manifest.json'),
    JSON.stringify({
      id: 'escape',
      name: 'Escape',
      version: '1.0.0',
      apiVersion: 1,
      side: 'simulation',
      capabilities: ['sim:building'],
      entry: '../evil.wasm'
    })
  )
  assert.throws(() => readPluginDirectory(temp), /路径越界/)
} finally {
  rmSync(temp, { recursive: true, force: true })
}

console.log(
  '[plugin-smoke] 通过：注册、生产、副产物、命令、UI、存档、simHash/uiHash、资源预算、失败清理、库存回滚、allowlist 内容隔离、路径穿越'
)
