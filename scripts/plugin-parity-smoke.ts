/**
 * 浏览器/服务端宿主逐 tick 对拍：
 * - 同一个内容包、同一个 WASM、同一组输入；
 * - 两个独立 PluginSupervisor（source=browser / source=server）；
 * - 每个 tick 切换活动监督器，比较库存、建筑槽位、产物、UI 快照和插件存档；
 * - 任何一步不一致立即失败。
 *
 * 注意：两端复用的是同一份 WasmPluginInstance/ABI 实现，本测试用于捕获
 * 宿主状态绑定、调用顺序和存档序列化上的差异，不替代真实浏览器 E2E。
 */
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectoryPackages } from '../server/pluginNode'
import { setActiveContent } from '@/content/active'
import { setActivePlugins } from '@/plugins/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import type { FactoryContext } from '@/logic/factory/engine'
import { createFactoryState, tickFactory } from '@/logic/factory/engine'
import type { BuildingInstance, PlanetFactory } from '@/types/factory'

const modsDir = resolve(process.cwd(), 'mods')
const content = loadServerContent({ contentDir: modsDir })
setActiveContent(content.index)
const packages = readPluginDirectoryPackages(modsDir)
const browser = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'browser'
})
const server = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'server'
})
assert.equal(browser.simHash, server.simHash, '两端 simHash 应一致')
assert.equal(browser.uiHash, server.uiHash, '两端 uiHash 应一致')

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

function makeState(): { state: PlanetFactory; arc: BuildingInstance } {
  const state = createFactoryState()
  for (let i = 0; i < 6; i += 1) add(state, `solar-${i}`, 'solarArray', i * 2, 0)
  const arc = add(state, 'arc-1', 'example-arc-furnace:arcFurnace', 10, 10)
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

const left = makeState()
const right = makeState()
const infinite = createFactoryState().infiniteResearch
const ctx = (tick: number): FactoryContext => ({
  now: tick * 1000,
  preset: 'standard',
  techs: [],
  infinite: { ...infinite }
})

function stockKey(state: PlanetFactory): string {
  return JSON.stringify(Object.entries(state.stock).sort(([a], [b]) => a.localeCompare(b)))
}

function buildingKey(state: PlanetFactory): string {
  return JSON.stringify(
    state.buildings.map(building => ({
      id: building.id,
      type: building.type,
      enabled: building.enabled,
      slots: building.slots.map(slot => ({
        recipeId: slot.recipeId,
        progress: Number(slot.progress.toFixed(6)),
        status: slot.status
      })),
      modules: building.modules
    }))
  )
}

for (let tick = 0; tick < 180; tick += 1) {
  setActivePlugins(browser)
  const leftReport = tickFactory(left.state, ctx(tick), 1)
  setActivePlugins(server)
  const rightReport = tickFactory(right.state, ctx(tick), 1)
  assert.equal(stockKey(left.state), stockKey(right.state), `第 ${tick} tick 库存不一致`)
  assert.equal(buildingKey(left.state), buildingKey(right.state), `第 ${tick} tick 建筑槽位不一致`)
  assert.deepEqual(leftReport.produced, rightReport.produced, `第 ${tick} tick 产物不一致`)
  assert.equal(leftReport.powerRatio, rightReport.powerRatio, `第 ${tick} tick 电力满足率不一致`)
  const leftUi = browser.uiSnapshot('example-arc-furnace', left.arc.id)
  const rightUi = server.uiSnapshot('example-arc-furnace', right.arc.id)
  delete leftUi.tickMs
  delete rightUi.tickMs
  assert.deepEqual(leftUi, rightUi, `第 ${tick} tick UI 快照不一致`)
  if (tick % 30 === 0) {
    setActivePlugins(browser)
    browser.captureState(left.state)
    setActivePlugins(server)
    server.captureState(right.state)
    assert.deepEqual(left.state.pluginData, right.state.pluginData, `第 ${tick} tick 插件存档不一致`)
  }
}

setActivePlugins(browser)
console.log(`[plugin-parity] 通过：${browser.simHash} / ${browser.uiHash}，180 tick 库存/槽位/产物/UI/存档一致`)
