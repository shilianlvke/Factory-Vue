import type { FactoryAccount, PlanetFactory } from '@/types/factory'
import {
  newCost,
  createFactoryState,
  fluidCap,
  liveMaterialRates,
  planMaterialDevice,
  normalizeFactoryState,
  storageCap,
  tickFactory,
  productionProgressRate,
  type TickReport
} from './engine'
import { productionWindowOf } from './diagnostics'
import { applyDrops, baseDrops, isElite, rewardFactor, stepBattle } from './waves'
import { type Outpost, outpostLoadCapacity, outpostTripSeconds, outpostTransportMultiplier, tickOutpost } from './outposts'
import { createMarketState, expireOrders, matchMarket, type MarketState } from './market'
import { MARKET_MATCH_INTERVAL, MATERIALS } from '@/config/gameConfig'
import { createCycleState } from './cycle'
import { createAchievementStats, evaluateAchievements, hasAllMaterials, totalMaterials, type AchievementStats } from './achievements'
import { applyReward, isQuestComplete, type CampaignContext } from './campaign'
import { campaignQuestHash, normalizeCampaignAnchorAccount } from './campaignProgress'
import { activeAchievements, activeCampaignQuests } from '@/logic/progression/runtime'
import { normalizeProgression, progressionOf } from '@/logic/progression/state'
import { evaluateCatalogAchievements } from '@/logic/progression/rules/achievements'
import { progressionBus } from '@/logic/progression/bus'
import { progressionService } from '@/logic/progression/service'
import { SOLAR_SATELLITE_MAX_COUNT, WAVE_COOLDOWN_MINUTES } from '@/config/gameConfig'
import { addRep, REP_BONUS_DIVISOR, type FactionId, type FreeFleetEvent } from './factions'
import { darkMatterRatePerHour, shipCargoCapacity, solarSatellitePower } from './ships'
import { statsHistoryOf } from './statsHistory'
import type { MaterialId } from '@/types/factory'
import { resolvePlugins } from '@/core/context'
import type { PluginSupervisor } from '@/plugins/supervisor'

progressionService.start()

/**
 * 工厂账户的创建、补全与每秒推进。
 *
 * 这些函数只操作普通对象，不依赖 Pinia / Vue，因此可以同时被单机 `core/engine`
 * 与服务端房间复用。`Player.factory` 是唯一权威状态。
 */

export const createFactoryAccount = (preset: FactoryAccount['preset'] = 'standard'): FactoryAccount => {
  const first = activeCampaignQuests()[0]
  return {
    factory: createFactoryState(preset),
    preset,
    lastTickAt: 0,
    running: true,
    wave: { clearCounts: {}, cooldownUntil: {}, dailyKey: '', battle: null, lastResult: null },
    ships: {},
    outposts: [],
    market: createMarketState(0),
    cycle: createCycleState(),
    campaignClaimed: [],
    campaignReady: [],
    campaignAnchorId: first?.id,
    campaignAnchorChapter: first?.chapter,
    campaignAnchorOrder: first?.order,
    campaignSkipped: [],
    campaignReadyHash: {},
    productionRates: {},
    productionMaterialRates: {},
    darkMatter: 0,
    achievements: [],
    achStats: createAchievementStats(),
    factionRep: {},
    blueprintsPurchased: 0,
    freeFleetEvents: [],
    eventCooldownUntil: 0,
    lastActiveAt: 0
  }
}

/** 读档归一：补齐缺失字段（幂等，业务层只接收当前结构） */
export const normalizeFactoryAccount = (account: FactoryAccount): FactoryAccount => {
  account.factory = normalizeFactoryState(account.factory)
  if (!account.market || !Array.isArray(account.market.orders)) {
    account.market = createMarketState(account.lastTickAt ?? 0)
  }
  // 旧版挂单曾经预扣资产；新版不预扣。读到旧单时退回资产并移除，避免资产丢失。
  const unsecuredOrders = account.market.orders.filter(order => order.escrow === undefined)
  for (const order of unsecuredOrders) {
    if (order.side === 'sell') {
      account.factory.stock[order.material] = (account.factory.stock[order.material] ?? 0) + order.amount
    } else {
      account.market.credit = Math.round((account.market.credit + order.price * order.amount) * 100) / 100
    }
  }
  if (unsecuredOrders.length > 0) account.market.orders = account.market.orders.filter(order => order.escrow !== undefined)
  if (!Array.isArray(account.market.log)) account.market.log = []
  if (!Array.isArray(account.market.book)) account.market.book = []
  if (!Array.isArray(account.market.notices)) account.market.notices = []
  if (!account.cycle || typeof account.cycle.cycle !== 'number') account.cycle = createCycleState()
  if (!Array.isArray(account.campaignClaimed)) account.campaignClaimed = []
  if (!Array.isArray(account.campaignReady)) account.campaignReady = []
  if (!Array.isArray(account.campaignSkipped)) account.campaignSkipped = []
  if (!account.campaignReadyHash || typeof account.campaignReadyHash !== 'object') account.campaignReadyHash = {}
  if (!account.productionRates || typeof account.productionRates !== 'object') account.productionRates = {}
  if (!account.productionMaterialRates || typeof account.productionMaterialRates !== 'object')
    account.productionMaterialRates = {}
  if (typeof account.darkMatter !== 'number') account.darkMatter = 0
  if (!Array.isArray(account.achievements)) account.achievements = []
  if (!account.achStats || typeof account.achStats !== 'object') {
    account.achStats = createAchievementStats()
  } else {
    // 逐字段补默认值：只缺一个统计字段时不能整体重置，否则会丢累计进度
    const defaults = createAchievementStats()
    for (const key of Object.keys(defaults) as (keyof AchievementStats)[]) {
      if (typeof account.achStats[key] !== typeof defaults[key]) {
        ;(account.achStats as unknown as Record<string, unknown>)[key] = defaults[key]
      }
    }
  }
  if (!account.factionRep || typeof account.factionRep !== 'object') account.factionRep = {}
  if (typeof account.blueprintsPurchased !== 'number') account.blueprintsPurchased = 0
  if (!Array.isArray(account.freeFleetEvents)) account.freeFleetEvents = []
  if (typeof account.eventCooldownUntil !== 'number') account.eventCooldownUntil = 0
  if (typeof account.lastActiveAt !== 'number') account.lastActiveAt = 0
  if (typeof account.lastTickAt !== 'number') account.lastTickAt = 0
  if (typeof account.running !== 'boolean') account.running = true
  if (!account.wave || typeof account.wave !== 'object') {
    account.wave = { clearCounts: {}, cooldownUntil: {}, dailyKey: '', battle: null, lastResult: null }
  }
  if (!Array.isArray(account.outposts)) account.outposts = []
  if (!account.ships || typeof account.ships !== 'object') account.ships = {}
  if ((account.ships['太阳能卫星'] ?? 0) > SOLAR_SATELLITE_MAX_COUNT)
    account.ships['太阳能卫星'] = SOLAR_SATELLITE_MAX_COUNT
  normalizeCampaignAnchorAccount(account)
  // 迁移期双写：扁平字段仍是 tick/命令的读写面，嵌套结构作为新 UI/后台的权威镜像
  normalizeProgression(account)
  return account
}

/** 工厂世界时间的只读上下文 */
const contextOf = (account: FactoryAccount, plugins?: PluginSupervisor | null) => ({
  now: account.lastTickAt,
  preset: account.preset,
  techs: account.factory.techs,
  infinite: account.factory.infiniteResearch,
  satellitePower: solarSatellitePower(account.ships),
  plugins: resolvePlugins(plugins)
})

/** 当前工厂配置对应的单位游戏秒产耗。 */
export const liveMaterialRatesOfAccount = (account: FactoryAccount) =>
  liveMaterialRates(account.factory, contextOf(account))

/** 读取一台机器各槽位的周期推进速率。 */
export function productionProgressRatesOfAccount(account: FactoryAccount, machineId: string): number[] {
  const machine = account.factory.buildings.find(building => building.id === machineId)
  if (!machine) return []
  const context = contextOf(account)
  return machine.slots.map(slot => productionProgressRate(account.factory, context, machine, slot))
}

/** 读取派系声望 */
export const repOfAccount = (account: FactoryAccount, id: FactionId): number => {
  if (id === 'minersGuild') return account.market.minersGuildRep
  return account.factionRep[id] ?? 0
}

/** 增减派系声望 */
export const addFactionRepAccount = (account: FactoryAccount, id: FactionId, delta: number): void => {
  if (id === 'minersGuild') {
    account.market.minersGuildRep = addRep(account.market.minersGuildRep, delta)
  } else {
    account.factionRep[id] = addRep(account.factionRep[id] ?? 0, delta)
  }
}

/** 精算师诊断的节流表：只在未解锁时每 30 秒（墙钟）跑一次全量配方诊断 */
const calculatorCheckAt = new WeakMap<FactoryAccount, number>()
/** 战役 ready 锁存的节流表：每 5 游戏秒检查一次，避免 130 个任务每秒全跑 */
const campaignCheckAt = new WeakMap<FactoryAccount, number>()
const CALCULATOR_INTERVAL_SECONDS = 30
const CAMPAIGN_CHECK_INTERVAL_SECONDS = 5

/** 每 tick 更新成就累计统计 */
const trackAchievementsAccount = (account: FactoryAccount, report: TickReport, dt: number): void => {
  const stats = account.achStats
  if (!stats.builtMine && account.factory.buildings.some(b => b.type === 'mine')) {
    stats.builtMine = true
  }
  // 只关心“是否全部运行”，不构造 2400 项的临时数组
  let hasSlot = false
  let allRunning = true
  for (const b of account.factory.buildings) {
    if (!b.enabled) continue
    for (const s of b.slots) {
      if (!s.recipeId) continue
      hasSlot = true
      if (s.status !== 'running') {
        allRunning = false
        break
      }
    }
    if (!allRunning) break
  }
  if (hasSlot && allRunning) {
    stats.fullLoadSeconds += dt
  } else {
    stats.fullLoadSeconds = 0
  }
  if (account.factory.powerRatio <= 0.2) {
    stats.undervoltSeen = true
  } else if (stats.undervoltSeen) {
    stats.powerOut = true
  }
  stats.salvagedWreck += report.consumed.rustWreck ?? 0
  if (totalMaterials(account.factory) <= 0) {
    if (stats.bankruptAt === 0) stats.bankruptAt = account.lastTickAt
  } else if (stats.bankruptAt > 0 && account.lastTickAt - stats.bankruptAt > 3600) {
    stats.bankruptAt = 0
  }
}

/** 检查并即时发放成就奖励；规则来自运行时 Catalog，内置旧判定只负责 calculator/bankrupt */
const checkAchievementsAccount = (account: FactoryAccount): void => {
  const now = account.lastTickAt
  const nowMs = Date.now()
  const lastCalculator = calculatorCheckAt.get(account)
  const calculatorDue =
    !account.achievements.includes('calculator') &&
    (lastCalculator === undefined || nowMs - lastCalculator >= CALCULATOR_INTERVAL_SECONDS * 1000)
  if (calculatorDue) calculatorCheckAt.set(account, nowMs)

  const baselineMet = evaluateAchievements(
    {
      factory: account.factory,
      outposts: account.outposts,
      cycle: account.cycle.cycle,
      launchCount: account.cycle.launchCount,
      now,
      productionWindow: productionWindowOf(account),
      calculatorDue
    },
    account.achStats,
    account.achievements
  )
  const builtinMet = new Set<string>()
  if (baselineMet.has('calculator')) builtinMet.add('calculator')
  if (baselineMet.has('bankrupt')) builtinMet.add('bankrupt')

  const state = progressionOf(account)
  // 同步事实总线负责把 tick 快照收敛成计数器；此处只消费归一化后的事实。
  progressionBus.emit({ type: 'factory.snapshot', account })
  const counters = state.achievements.counters

  const active = activeAchievements()
  const met = evaluateCatalogAchievements(
    active,
    {
      stats: account.achStats,
      counters,
      flags: state.achievements.flags,
      launchCount: account.cycle.launchCount,
      cycle: account.cycle.cycle,
      outpostsActive: account.outposts.filter(outpost => outpost.mineSlots > 0).length,
      materialKinds: hasAllMaterials(account.factory) ? 62 : 0,
      builtinMet
    },
    account.achievements
  )
  const byId = new Map(active.map(achievement => [achievement.id, achievement]))
  for (const id of met) {
    if (account.achievements.includes(id)) continue
    const def = byId.get(id)
    if (!def) continue
    const rewardAccount = { ships: account.ships, darkMatter: account.darkMatter }
    applyReward(def.reward, account.factory, rewardAccount)
    account.ships = rewardAccount.ships
    account.darkMatter = rewardAccount.darkMatter
    account.achievements.push(id)
    state.achievements.unlocked.push(id)
    state.achievements.unlockedAt[id] = now
  }
  state.achievements.unlocked = [...account.achievements]
  state.revision += 1
  account.progression = state
}

/**
 * 结算一场已结束的波次：掉落、首通、冷却、成就与锈群声望。
 * 观看模式与自动模式共用；`autoFactor` 为自动模式的 0.8 倍率。
 */
export const settleWaveAccount = (account: FactoryAccount, autoFactor = 1): void => {
  const battle = account.wave.battle
  if (!battle || !battle.finished) return
  const n = battle.wave
  const won = battle.won
  const clear = account.wave.clearCounts[n] ?? 0
  const today = new Date().toISOString().slice(0, 10)
  const dailyBonus = won && clear === 0 && account.wave.dailyKey !== today
  if (won) {
    const rustBonus = 1 + repOfAccount(account, 'rustSwarm') / REP_BONUS_DIVISOR
    const factor = rewardFactor(clear, dailyBonus) * autoFactor * rustBonus
    const drops = baseDrops(n, account.preset)
    const applied = applyDrops(account.factory, drops, factor)
    account.wave.clearCounts[n] = clear + 1
    account.wave.lastResult = { wave: n, won: true, drops: applied }
    if (dailyBonus) account.wave.dailyKey = today
    if (clear >= 1) account.wave.cooldownUntil[n] = Date.now() + WAVE_COOLDOWN_MINUTES * 60 * 1000
    if (isElite(n) && battle.progress === 0) account.achStats.zeroLoss = true
    if (clear === 0) addFactionRepAccount(account, 'rustSwarm', 1)
  } else {
    account.wave.lastResult = { wave: n, won: false, drops: null }
    account.wave.cooldownUntil[n] = Date.now() + WAVE_COOLDOWN_MINUTES * 60 * 1000
  }
  progressionBus.emit({ type: 'wave.settled', account, wave: n, won })
  account.wave.battle = null
}

/**
 * 推进工厂账户。固定步长（最多 60 秒），与离线快进共用。
 */
/** 把当前锚点任务锁存为 ready；绝不扫描后续任务，避免未来任务被提前完成 */
export const syncCampaignReadyAccount = (account: FactoryAccount, force = false): void => {
  const now = account.lastTickAt
  const last = campaignCheckAt.get(account)
  if (!force && last !== undefined && now - last < CAMPAIGN_CHECK_INTERVAL_SECONDS) return
  campaignCheckAt.set(account, now)

  normalizeCampaignAnchorAccount(account)
  const anchor = account.campaignAnchorId
    ? activeCampaignQuests().find(quest => quest.id === account.campaignAnchorId)
    : undefined
  if (!anchor || account.campaignClaimed.includes(anchor.id)) return

  const hash = campaignQuestHash(anchor)
  const previousHash = account.campaignReadyHash?.[anchor.id]
  if (account.campaignReady.includes(anchor.id) && previousHash && previousHash !== hash) {
    account.campaignReady = account.campaignReady.filter(id => id !== anchor.id)
    delete account.campaignReadyHash?.[anchor.id]
  }

  const ctx: CampaignContext = {
    factory: account.factory,
    clearCounts: account.wave.clearCounts,
    outposts: account.outposts.length,
    routeCapacity: account.outposts.reduce((sum, outpost) => sum + outpost.cargo, 0),
    ships: account.ships,
    cycle: account.cycle.cycle,
    launchCount: account.cycle.launchCount,
    productionWindow: productionWindowOf(account),
    productionRates: account.productionRates,
    productionMaterialRates: account.productionMaterialRates,
    readyQuests: new Set(account.campaignReady),
    anchorQuestId: account.campaignAnchorId,
    anchorChapter: account.campaignAnchorChapter,
    anchorOrder: account.campaignAnchorOrder,
    skippedQuests: new Set(account.campaignSkipped ?? [])
  }

  if (!account.campaignReady.includes(anchor.id) && isQuestComplete(anchor, ctx)) {
    account.campaignReady.push(anchor.id)
    account.campaignReadyHash = { ...(account.campaignReadyHash ?? {}), [anchor.id]: hash }
  } else if (account.campaignReady.includes(anchor.id) && !previousHash) {
    account.campaignReadyHash = { ...(account.campaignReadyHash ?? {}), [anchor.id]: hash }
  }
}

export const tickFactoryAccount = (
  account: FactoryAccount,
  seconds: number,
  plugins?: PluginSupervisor | null
): void => {
  for (const _step of tickFactoryAccountSteps(account, seconds, plugins)) void _step
}

export type FactoryAccountTickStep =
  | { phase: 'prepare'; account: FactoryAccount; dt: number; ctx: ReturnType<typeof contextOf> }
  | { phase: 'commit'; account: FactoryAccount; dt: number; report: TickReport }

/**
 * 把账户推进拆成可暂停的步骤，供同步离线补算和异步 Worker 主循环共用。
 *
 * `prepare` 在 `tickFactory` 之前、`commit` 在之后；异步壳可以在两个阶段
 * 分别等待插件 Worker。同步壳忽略这些边界，保持原有离线补算/测试行为。
 */
export function* tickFactoryAccountSteps(
  account: FactoryAccount,
  seconds: number,
  plugins?: PluginSupervisor | null
): Generator<FactoryAccountTickStep> {
  if (seconds <= 0 || !account.running) return
  let left = seconds
  while (left > 0) {
    const step = Math.min(60, left)
    const ctx = contextOf(account, plugins)
    yield { phase: 'prepare', account, dt: step, ctx }
    const report = tickFactory(account.factory, ctx, step)
    yield { phase: 'commit', account, dt: step, report }
    const window = productionWindowOf(account)
    window.add(account.factory, report, step)
    account.productionRates = window.snapshotRates()
    account.productionMaterialRates = window.snapshotMaterialRates()
    account.lastTickAt += step
    statsHistoryOf(account).record(account.lastTickAt, step, report, account.factory.powerStats)
    trackAchievementsAccount(account, report, step)

    if (account.wave.battle && !account.wave.battle.finished) {
      const beforeHp = account.wave.battle.hp
      stepBattle(account.factory, account.wave.battle, step)
      account.achStats.rustHpKilled += Math.max(0, beforeHp - account.wave.battle.hp)
      if (account.wave.battle.finished) settleWaveAccount(account)
    }

    if (account.outposts.length) {
      let availableCargo = shipCargoCapacity(account.ships) -
        account.outposts.reduce((sum, op) => sum + (op.shipment?.capacity ?? 0), 0)
      const multiplier = outpostTransportMultiplier(account.factory.techs)
      const solidCapacity = storageCap(account.factory)
      const liquidCapacity = account.outposts.some(op => MATERIALS[op.ore]?.fluid) ? fluidCap(account.factory) : 0
      for (const op of account.outposts) {
        const colony = op.colony
        if (colony && !op.paused) {
          const local = colony.factory
          if (local.techs.length !== account.factory.techs.length) local.techs = [...account.factory.techs]
          const stock = MATERIALS[op.ore].fluid ? local.fluids : local.stock
          const cap = MATERIALS[op.ore].fluid ? fluidCap(local) : storageCap(local)
          const amount = Math.min(op.stock, Math.max(0, cap - (stock[op.ore] ?? 0)))
          stock[op.ore] = (stock[op.ore] ?? 0) + amount
          op.stock -= amount
          tickFactory(local, { ...ctx, satellitePower: 0 }, step)
        }
        const material = op.shipment?.material ?? op.ore
        const isFluid = MATERIALS[material]?.fluid
        const outbound = op.shipment?.outbound && colony
        const inventory = outbound ? colony.factory.stock : isFluid ? account.factory.fluids : account.factory.stock
        const stock = inventory[material] ?? 0
        const room = (outbound ? storageCap(colony.factory) : isFluid ? liquidCapacity : solidCapacity) - stock
        const reserved = op.shipment?.capacity ?? 0
        const delivered = tickOutpost(op, step, room, availableCargo, account.lastTickAt, multiplier)
        if (colony && !reserved && !op.shipment) dispatchColonyCargo(op, account.factory, availableCargo, multiplier)
        availableCargo += reserved - (op.shipment?.capacity ?? 0)
        if (delivered > 0) inventory[material] = stock + delivered
      }
    }

    const darkMatterRate = darkMatterRatePerHour(account.ships)
    if (darkMatterRate > 0) account.darkMatter += (darkMatterRate * step) / 3600

    if (!account.market.global && account.lastTickAt >= account.market.nextMatchAt) {
      expireOrders(account.market, account.factory, account.lastTickAt)
      matchMarket(account.market, account.factory, account.lastTickAt)
      account.market.nextMatchAt = account.lastTickAt + MARKET_MATCH_INTERVAL
    }

    checkAchievementsAccount(account)
    left -= step
  }
  syncCampaignReadyAccount(account)
  normalizeProgression(account)
}

/**
 * 异步账户推进：每个 60 秒步长前等待插件 Worker 准备 tick，tick 后提交换算结果。
 * 浏览器实时循环/服务端房间使用此入口；同步入口保留给离线补算与测试。
 */
export async function tickFactoryAccountAsync(
  account: FactoryAccount,
  seconds: number,
  injected?: PluginSupervisor | null
): Promise<void> {
  const plugins = resolvePlugins(injected)
  for (const step of tickFactoryAccountSteps(account, seconds, injected)) {
    if (step.phase === 'prepare') {
      await plugins?.prepareTick(step.account.factory, step.ctx, step.dt, step.account.factory.powerRatio || 1)
    } else {
      await plugins?.commitRecipeEvents(step.account.factory, step.report.produced)
    }
  }
}

/** 便于测试/工具：清空生产诊断窗口 */
export const resetFactoryWindow = (account: FactoryAccount): void => {
  productionWindowOf(account).reset()
  account.productionRates = {}
  account.productionMaterialRates = {}
}

/** 提供给 UI 的类型便捷别名 */
export type { PlanetFactory, MarketState, AchievementStats, FreeFleetEvent, MaterialId }

/** 每个已配置槽位各完成一轮所需的原料，多个槽位共享同一份库存。 */
export function machineMaterials(account: FactoryAccount, id: string) {
  const state = account.factory
  const inst = state.buildings.find(item => item.id === id)
  if (!inst) return []
  const ctx = contextOf(account)
  const rows = new Map<MaterialId, { id: MaterialId; need: number; output: boolean }>()
  inst.slots.forEach((slot, index) => {
    const plan = planMaterialDevice(state, ctx, inst, slot, index)
    if (!plan) return
    for (const key of Object.keys({ ...plan.consumed, ...plan.produced })) {
      const material = key as MaterialId
      const row = rows.get(material) ?? { id: material, need: 0, output: false }
      row.need += plan.inputs?.[material] ?? plan.consumed[material] ?? 0
      row.output ||= material in plan.produced
      rows.set(material, row)
    }
  })
  return [...rows.values()].map(row => {
    const stock = (MATERIALS[row.id].fluid ? state.fluids : state.stock)[row.id] ?? 0
    return { ...row, stock, missing: Math.max(0, row.need - stock) }
  }).sort((a,b) => Number(b.missing > 0) - Number(a.missing > 0))
}


/** 两个方向共用一份运力。装船后锁定货物和方向，改航线只影响下一趟。 */
function dispatchColonyCargo(op: Outpost, home: PlanetFactory, free: number, speed: number) {
  const colony = op.colony!
  const capacity = Math.min(outpostLoadCapacity(op), free)
  if (capacity <= 0) return
  for (const outbound of [colony.nextOutbound, !colony.nextOutbound]) {
    const kit = outbound && colony.supply ? Object.entries(newCost(colony.supply)).find(([key, need]) =>
      (colony.factory.stock[key as MaterialId] ?? 0) < need && (home.stock[key as MaterialId] ?? 0) > colony.keep) : undefined
    const material = kit ? kit[0] as MaterialId : outbound ? colony.send : colony.receive
    if (!material || (!outbound && colony.supply && newCost(colony.supply)[material])) continue
    const origin = outbound ? home : colony.factory
    const stock = MATERIALS[material].fluid ? origin.fluids : origin.stock
    const available = (stock[material] ?? 0) - (outbound ? colony.keep : 0)
    const room = outbound ? Math.min(kit?.[1] ?? colony.limit, storageCap(colony.factory)) - (colony.factory.stock[material] ?? 0) : capacity
    const cargo = Math.floor(Math.min(capacity, available, room))
    if (cargo <= 0) continue
    stock[material] = (stock[material] ?? 0) - cargo
    op.shipment = { material, outbound, cargo, capacity, remainingSeconds: outpostTripSeconds(op, speed) }
    colony.nextOutbound = !outbound
    return
  }
}
