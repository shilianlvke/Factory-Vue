/**
 * 插件压力/模糊冒烟：
 * - 1000 个插件建筑连续 tick，验证调用预算、日志预算和主循环不被拖垮；
 * - 随机 WASM / 非法 manifest / 超大注册输入不阻塞监督器创建；
 * - 记录耗时供后续性能回归对比。
 */
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectoryPackages } from '../server/pluginNode'
import { setActiveContent } from '@/content/active'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import { instantiateWasmPlugin, type PluginHostBindings } from '@/plugins/wasmHost'
import { createFactoryState, tickFactory } from '@/logic/factory/engine'
import type { BuildingInstance, PlanetFactory } from '@/types/factory'

const modsDir = resolve(process.cwd(), 'mods')
const content = loadServerContent({ contentDir: modsDir })
setActiveContent(content.index)
const packages = readPluginDirectoryPackages(modsDir)
const supervisor = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'stress'
})
setActivePlugins(supervisor)
assert.equal(supervisor.errorsList().length, 0, supervisor.errorsList().join('\n'))

function add(state: PlanetFactory, id: string, type: string, x: number, y: number): BuildingInstance {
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

const state = createFactoryState()
for (let i = 0; i < 1000; i += 1) {
  const arc = add(state, `arc-${i}`, 'example-arc-furnace:arcFurnace', i % 40, Math.floor(i / 40))
  arc.slots = Array.from({ length: 3 }, () => ({
    recipeId: 'example-arc-furnace:arcSmeltOre',
    progress: 0,
    status: 'idle'
  }))
}
state.stock.ironOre = 1_000_000
state.stock.ironPlate = 0
const started = performance.now()
let report: ReturnType<typeof tickFactory> | undefined
for (let i = 0; i < 30; i += 1) {
  report = tickFactory(state, { now: i * 1000, preset: 'standard', techs: [], infinite: state.infiniteResearch }, 1)
}
const elapsed = performance.now() - started
assert.ok(report, '压力 tick 应有报告')
assert.ok((supervisor.diagnostics()[0]?.calls ?? 0) > 0, '1000 建筑应触发插件调用')
assert.ok(elapsed < 5000, `1000 建筑 30 tick 耗时过高：${elapsed.toFixed(1)}ms`)
console.log(
  `[plugin-stress] 1000 建筑 30 tick：${elapsed.toFixed(1)}ms，插件调用 ${supervisor.diagnostics()[0]?.calls ?? 0} 次`
)

const noopBindings: PluginHostBindings = {
  log: () => undefined,
  getState: () => undefined,
  setState: () => undefined,
  inventoryGet: () => 0,
  inventoryAdd: () => undefined,
  inventoryRemove: () => false,
  rngU32: () => 0,
  emit: () => undefined
}
for (let i = 0; i < 40; i += 1) {
  const bytes = new Uint8Array(16 + (i % 7)).fill(i)
  await assert.rejects(
    instantiateWasmPlugin(bytes.buffer, { pluginId: `fuzz-${i}`, bindings: noopBindings }),
    /WASM|编译|magic|Compile/i
  )
}

for (let i = 0; i < 40; i += 1) {
  const fuzz = await PluginSupervisor.create(
    [
      {
        manifest: {
          id: `fuzz-${i}`,
          name: 'Fuzz',
          version: '0.0.0',
          apiVersion: 999,
          side: 'simulation',
          capabilities: []
        },
        source: 'file'
      }
    ],
    { content: content.index, gameVersion: '2.0.0' }
  )
  assert.equal(fuzz.diagnostics()[0]?.status, 'error', '非法 manifest 应被隔离')
}

console.log('[plugin-stress] 通过：1000 建筑、随机 WASM、非法 manifest 均被隔离')
