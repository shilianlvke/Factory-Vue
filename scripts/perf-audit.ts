/**
 * 临时性能审计脚本 v2：让 900 实体的产线全部满负荷运行，量化真实后期开销。
 */
import CryptoJS from 'crypto-js'
import { reactive, effect } from 'vue'
import { createWorld } from '@/core/world'
import { buildPatch, buildSnapshot, createPatchState, seedPatchState } from '@/core/protocol'
import { applyFactoryDelta } from '@/core/factoryDelta'
import { createFactoryAccount, tickFactoryAccount, liveMaterialRatesOfAccount } from '@/logic/factory/account'
import { tickFactory, normalizeFactoryState, fluidCap, batchBuildings, buildBuildingsAt } from '@/logic/factory/engine'
import { recipeDiagnostics, ProductionWindow } from '@/logic/factory/diagnostics'
import { diffFactory } from '@/core/factoryDelta'
import * as playerBootstrap from '@/logic/playerBootstrap'
import * as planetLogic from '@/logic/planetLogic'
import type { BuildingId, BuildingInstance, PlanetFactory, Slot } from '@/types/factory'
import { RECIPES } from '@/config/factory/recipes'
import { MATERIAL_IDS } from '@/config/factory/materials'

const bench = (label: string, runs: number, fn: () => void): number => {
  for (let i = 0; i < Math.min(10, runs); i++) fn()
  const t0 = performance.now()
  for (let i = 0; i < runs; i++) fn()
  const ms = (performance.now() - t0) / runs
  console.log(`${label.padEnd(46)} ${ms.toFixed(3)} ms/次`)
  return ms
}

const recipesByCategory = (category: string) => RECIPES.filter(r => r.category === category && !r.randomOutput)
const pickRecipe = (category: string, i: number) => {
  const list = recipesByCategory(category)
  return list.length ? list[i % list.length]!.id : null
}

const makeSlots = (type: BuildingId, count: number, seed: number): Slot[] => {
  const slots: Slot[] = []
  for (let i = 0; i < count; i++) {
    if (type === 'mine' || type === 'waterPump' || type === 'oilWell') {
      slots.push({
        recipeId: type === 'oilWell' ? 'crudeOil' : type === 'waterPump' ? 'water' : 'ironOre',
        progress: 0,
        status: 'running'
      })
    } else if (type === 'lab') {
      slots.push({ recipeId: null, progress: 0, status: 'running', techId: 'automation' })
    } else if (type === 'boiler' || type === 'nuclearReactor') {
      slots.push({
        recipeId: null,
        progress: 0,
        status: 'running',
        powerMachine: type === 'boiler' ? 'steamEngine' : 'steamTurbine'
      })
    } else if (type === 'ventValve') {
      slots.push({ recipeId: 'water', progress: 0, status: 'running' })
    } else if (type === 'rocketSilo') {
      slots.push({ recipeId: null, progress: 0, status: 'running' })
    } else if (
      type === 'solarArray' ||
      type === 'accumulatorBank' ||
      type === 'warehouse' ||
      type === 'logisticsTower' ||
      type === 'turret' ||
      type === 'wall' ||
      type === 'radar'
    ) {
      slots.push({ recipeId: null, progress: 0, status: 'running' })
    } else {
      const cat =
        type === 'stoneFurnace' || type === 'electricFurnace'
          ? 'smelt'
          : type === 'chemicalPlant'
            ? 'chem'
            : type === 'oilRefinery'
              ? 'oil'
              : type === 'centrifuge'
                ? 'centrifuge'
                : type === 'salvager'
                  ? 'salvage'
                  : 'craft'
      slots.push({ recipeId: pickRecipe(cat, seed + i), progress: 0, status: 'running' })
    }
  }
  return slots
}

const mix: Array<{ type: BuildingId; slots: number; weight: number }> = [
  { type: 'assembler', slots: 4, weight: 34 },
  { type: 'electricFurnace', slots: 2, weight: 14 },
  { type: 'chemicalPlant', slots: 2, weight: 10 },
  { type: 'mine', slots: 2, weight: 14 },
  { type: 'waterPump', slots: 1, weight: 3 },
  { type: 'boiler', slots: 4, weight: 4 },
  { type: 'solarArray', slots: 1, weight: 6 },
  { type: 'accumulatorBank', slots: 1, weight: 3 },
  { type: 'lab', slots: 4, weight: 4 },
  { type: 'warehouse', slots: 1, weight: 3 },
  { type: 'turret', slots: 1, weight: 3 },
  { type: 'oilRefinery', slots: 2, weight: 2 }
]

const buildFromMix = (
  count: number,
  table: Array<{ type: BuildingId; slots: number; weight: number }>
): PlanetFactory => {
  const account = createFactoryAccount('standard')
  const state = account.factory
  const full: Record<string, number> = {}
  for (const id of MATERIAL_IDS) full[id] = 100_000
  state.stock = { ...full }
  state.fluids = { ...full }
  state.oreReserve = { ...full }
  state.techs = ['power', 'automation', 'logistics', 'mechanics', 'assembly', 'chemical', 'refining', 'modules']
  const buildings: BuildingInstance[] = []
  const totalWeight = table.reduce((a, b) => a + b.weight, 0)
  for (let i = 0; i < count; i++) {
    let roll = (i * 7919) % totalWeight
    let entry = table[0]!
    for (const m of table) {
      roll -= m.weight
      if (roll <= 0) {
        entry = m
        break
      }
    }
    buildings.push({
      id: `b${i}`,
      type: entry.type,
      level: 1 + (i % 3),
      enabled: true,
      slots: makeSlots(entry.type, entry.slots, i),
      modules: [],
      x: i % 36,
      y: Math.floor(i / 36)
    })
  }
  state.buildings = buildings
  return state
}

const buildFactory = (count: number): PlanetFactory => buildFromMix(count, mix)

const run = async () => {
  console.log('=== 工厂后期性能审计 v2（满负荷产线）===\n')

  for (const size of [100, 900]) {
    const state = buildFactory(size)
    const account = createFactoryAccount('standard')
    account.factory = state
    account.lastTickAt = 1000
    const slots = state.buildings.reduce((a, b) => a + b.slots.length, 0)
    console.log(`--- 实体数 ${size}，槽位 ${slots} ---`)

    bench('tickFactory（普通对象）', 20, () => {
      tickFactory(state, { now: 2000, preset: 'standard', techs: state.techs, infinite: state.infiniteResearch }, 1)
    })
    bench('tickFactoryAccount（单机每秒完整推进）', 20, () => {
      tickFactoryAccount(account, 1)
    })

    const json = JSON.stringify(account)
    console.log(`完整账户 JSON 体积: ${(json.length / 1024).toFixed(1)} KB`)
    bench('JSON.stringify（Pinia 持久化）', 20, () => {
      JSON.stringify(account)
    })
    bench('CryptoJS AES 加密（Pinia 持久化）', 10, () => {
      CryptoJS.AES.encrypt(json, 'factorio-vue-ts').toString()
    })

    // 服务端：每 tick diff + 全量深拷贝基线
    const player = playerBootstrap.initializePlayer('p1', 'Tester')
    player.factory = account
    const home = planetLogic.createInitialPlanet(player.id, 'Home')
    player.planets = [home]
    const world = createWorld({
      player,
      players: [player],
      planets: {},
      debrisFields: {},
      locale: 'zh-CN',
      gameSpeed: 1
    })
    const patchState = createPatchState()
    seedPatchState(patchState, buildSnapshot(world, player))
    tickFactoryAccount(account, 1)

    let ops = 0
    let bytes = 0
    const patch = buildPatch(world, player, patchState, { tick: 1 })
    ops = patch.factory?.ops.length ?? 0
    bytes = JSON.stringify(patch).length
    console.log(`单 tick 工厂增量: ${ops} 个叶子 / ${(bytes / 1024).toFixed(1)} KB`)
    const baseline = JSON.parse(JSON.stringify(account))
    tickFactoryAccount(account, 1)
    bench('diffFactory（真实变化，服务端 walk）', 20, () => {
      diffFactory(baseline, account)
    })
    bench('JSON.parse(JSON.stringify(factory))（服务端基线）', 20, () => {
      JSON.parse(JSON.stringify(account))
    })
    bench('buildPatch（服务端每连接每秒）', 20, () => {
      tickFactoryAccount(account, 1)
      buildPatch(world, player, patchState, { tick: 1 })
    })

    // 客户端应用一份固定补丁（排除模拟开销）
    const target = JSON.parse(json)
    const delta = patch.factory ?? { ops: [] }
    bench('applyFactoryDelta（客户端应用补丁，普通对象）', 30, () => {
      applyFactoryDelta(target, delta)
    })

    // Vue 响应式：模拟单机把 tick 写进 Pinia 代理
    const reactiveState = reactive(buildFactory(size))
    bench('tickFactory（Vue reactive 代理，无观察者）', 20, () => {
      tickFactory(
        reactiveState,
        { now: 2000, preset: 'standard', techs: reactiveState.techs, infinite: reactiveState.infiniteResearch },
        1
      )
    })
    const reactiveState2 = reactive(buildFactory(size))
    const reactiveAccount2 = reactive(createFactoryAccount('standard'))
    reactiveAccount2.factory = reactiveState2
    // 模拟 BuildingStatusLayer：读所有槽位状态
    const stop = effect(() => {
      for (const b of reactiveState2.buildings) for (const s of b.slots) void s.status
    })
    bench('tickFactory（Vue reactive 代理 + 状态观察者）', 20, () => {
      tickFactory(
        reactiveState2,
        { now: 2000, preset: 'standard', techs: reactiveState2.techs, infinite: reactiveState2.infiniteResearch },
        1
      )
    })
    bench('tickFactoryAccount（Vue reactive 代理，单机真实路径）', 10, () => {
      tickFactoryAccount(reactiveAccount2 as never, 1)
    })
    const reactiveAccount = reactive(account)
    bench('applyFactoryDelta（Vue reactive 代理）', 20, () => {
      applyFactoryDelta(reactiveAccount as never, delta)
    })
    stop()
    bench('规范化 normalizeFactoryState', 10, () => {
      normalizeFactoryState(state)
    })
    bench('liveMaterialRatesOfAccount（统计面板）', 10, () => {
      liveMaterialRatesOfAccount(account)
    })
    const reactiveState3 = reactive(buildFactory(size))
    const emptyWindow = new ProductionWindow()
    bench('recipeDiagnostics（精算师成就，reactive）', 10, () => {
      recipeDiagnostics(reactiveState3, emptyWindow)
    })
    const reactiveState4 = reactive(buildFactory(size))
    const window4 = new ProductionWindow()
    const report4 = tickFactory(
      reactiveState4,
      { now: 2000, preset: 'standard', techs: reactiveState4.techs, infinite: reactiveState4.infiniteResearch },
      1
    )
    bench('ProductionWindow.add（reactive）', 10, () => {
      window4.add(reactiveState4, report4, 1)
    })
    const ids = state.buildings.map(b => b.id)
    bench('batchBuildings（全选 900 个改用 enable）', 5, () => {
      batchBuildings(state, ids, 'enable')
    })
    bench('fluidCap（单次全表扫描）', 200, () => {
      fluidCap(state)
    })
    {
      const empty = createFactoryAccount('standard').factory
      const cells = Array.from({ length: 900 }, (_, i) => ({ x: i % 36, y: Math.floor(i / 36) }))
      empty.stock = { ...empty.stock, ...Object.fromEntries(Object.keys(empty.stock).map(k => [k, 10_000_000])) }
      bench('buildBuildingsAt（一次建造 900 座）', 1, () => {
        const fresh = createFactoryAccount('standard').factory
        fresh.stock = { ...empty.stock }
        buildBuildingsAt(fresh, 'assembler', cells)
      })
    }
    console.log('')
  }

  console.log('--- 流体产线极端场景：900 实体全部化工/炼油 ---')
  {
    const fluidMix: Array<{ type: BuildingId; slots: number; weight: number }> = [
      { type: 'chemicalPlant', slots: 4, weight: 60 },
      { type: 'oilRefinery', slots: 4, weight: 30 },
      { type: 'waterPump', slots: 1, weight: 10 }
    ]
    const state = buildFromMix(900, fluidMix)
    const account = createFactoryAccount('standard')
    account.factory = state
    account.lastTickAt = 1000
    const slots = state.buildings.reduce((a, b) => a + b.slots.length, 0)
    console.log(`实体 900，槽位 ${slots}`)
    bench('tickFactory（普通对象，流体线）', 20, () => {
      tickFactory(state, { now: 2000, preset: 'standard', techs: state.techs, infinite: state.infiniteResearch }, 1)
    })
    const reactiveState = reactive(buildFromMix(900, fluidMix))
    bench('tickFactory（Vue reactive 代理，流体线）', 10, () => {
      tickFactory(
        reactiveState,
        { now: 2000, preset: 'standard', techs: reactiveState.techs, infinite: reactiveState.infiniteResearch },
        1
      )
    })
  }

  console.log('完成')
}

void run()
