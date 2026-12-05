/**
 * 阶段二插件宿主冒烟：
 * - 同一 WASM 在 Node 宿主注册/运行；
 * - 自定义建筑生产、耗电、副产物；
 * - 插件状态存档/读档；
 * - 命令、UI 快照、simHash 稳定性；
 * - 坏插件隔离与路径穿越拒绝。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectory, readPluginDirectoryPackages } from '../server/pluginNode'
import { setActiveContent } from '@/content/active'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'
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
assert.ok(packages.some(pkg => pkg.manifest.id === 'example-arc-furnace'), '示例插件未被发现')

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
assert.ok(behaviorPanels.some(panel => panel.iframe?.html.includes('postMessage')), 'iframe 面板应加载 sandbox HTML')
assert.ok(behaviorPanels.some(panel => panel.elements?.some(element => element.type === 'button')), '声明式面板应保留按钮')

// 同一插件包两次装配必须得到相同 simHash
const second = await PluginSupervisor.create(readPluginDirectoryPackages(modsDir), { content: content.index, gameVersion: '2.0.0', source: 'node-smoke' })
assert.equal(second.simHash, supervisor.simHash, 'simHash 必须可复现')
assert.equal(second.uiHash, supervisor.uiHash, 'uiHash 必须可复现')
assert.equal(hashBytes(new Uint8Array(readPluginDirectory(join(modsDir, 'example-arc-furnace'))!.wasm!)), initialDiagnostics[0]?.codeHash)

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
  arc.slots = Array.from({ length: 3 }, () => ({ recipeId: 'example-arc-furnace:arcSmeltOre', progress: 0, status: 'idle' }))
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
assert.ok(((first.state.stock as Record<string, number>)['example-arc-furnace:arcSlag'] ?? 0) >= 1, '电弧熔炉应排出炉渣')
assert.ok(report.powerRatio > 0, '电力满足率应大于 0')
const snapshot = supervisor.uiSnapshot('example-arc-furnace', first.arc.id)
assert.ok(typeof snapshot.temperature === 'number' && (snapshot.temperature as number) > 0.2, '炉温快照应升温')
assert.ok(typeof snapshot.speed === 'number', '速度倍率应存在')
assert.ok((snapshot.slag as number) >= 1, 'UI 应显示炉渣库存')

// 命令：泄压降低炉温
const beforePurge = supervisor.uiSnapshot('example-arc-furnace', first.arc.id).temperature as number
const command = supervisor.runCommand(first.state, 'example-arc-furnace', 'example-arc-furnace:purge', { buildingId: first.arc.id })
assert.equal(command.ok, true)
const afterPurge = supervisor.uiSnapshot('example-arc-furnace', first.arc.id).temperature as number
assert.ok(afterPurge < beforePurge, `泄压应降低炉温：${beforePurge} → ${afterPurge}`)

// 存档/读档：捕获后在新监督器恢复，炉温保持
supervisor.captureState(first.state)
const envelope = first.state.pluginData?.['example-arc-furnace']
assert.ok(envelope?.data && envelope.codeHash, '插件状态应写入 pluginData')
const restored = await PluginSupervisor.create(readPluginDirectoryPackages(modsDir), { content: content.index, gameVersion: '2.0.0', source: 'node-smoke' })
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
const isolated = await PluginSupervisor.create([...readPluginDirectoryPackages(modsDir), bad], { content: content.index, gameVersion: '2.0.0' })
assert.ok(isolated.diagnostics().some(item => item.pluginId === 'bad-plugin' && item.status === 'error'))
assert.equal(isolated.diagnostics().find(item => item.pluginId === 'example-arc-furnace')?.status, 'loaded')

// 路径穿越：manifest.entry 指向包外必须抛错
const temp = mkdtempSync(join(tmpdir(), 'factory-plugin-'))
try {
  writeFileSync(join(temp, 'manifest.json'), JSON.stringify({
    id: 'escape', name: 'Escape', version: '1.0.0', apiVersion: 1, side: 'simulation',
    capabilities: ['sim:building'], entry: '../evil.wasm'
  }))
  assert.throws(() => readPluginDirectory(temp), /路径越界/)
} finally {
  rmSync(temp, { recursive: true, force: true })
}

console.log('[plugin-smoke] 通过：注册、生产、副产物、命令、UI、存档、simHash、坏插件隔离、路径穿越')
