import type {
  BuildingId,
  BuildingInstance,
  BuildingPasteOptions,
  EquipmentId,
  FactoryZone,
  InfiniteResearchId,
  MaterialId,
  ModuleType,
  PayloadId,
  PlanetFactory,
  PowerMachine,
  PowerSourceKey,
  RecipeDef,
  Slot,
  SuitTier,
  TechId
} from '@/types/factory'
import {
  BUILDINGS,
  FLUID_CAPACITY,
  FACTORY_GRID_SIZE,
  MAX_LEVEL,
  MAX_INSTANCES,
  MODULE_EFFICIENCY_SAVING,
  MODULE_PRODUCTIVITY_BONUS,
  MODULE_PRODUCTIVITY_POWER,
  MODULE_SPEED_BONUS,
  MODULE_SPEED_POWER,
  OIL_DECAY_FLOOR,
  ORE_PRESETS,
  INITIAL_INFINITE,
  INITIAL_STOCK,
  LAB_RESEARCH_SPEED_PER_LEVEL,
  RESEARCH_UNITS_PER_SLOT,
  DEFAULT_STORAGE,
  BUILDING_LEVEL_SPEED_BONUS,
  NIGHT_SECONDS,
  DAY_SECONDS,
  REACTOR_FUEL_PER_SECOND,
  BOILER_COAL_PER_SECOND,
  BOILER_SOLID_FUEL_PER_SECOND,
  BOILER_GAS_PER_SECOND,
  STEAM_ENGINE_POWER,
  STEAM_ENGINE_WATER_PER_SECOND,
  STEAM_TURBINE_POWER,
  STEAM_TURBINE_WATER_PER_SECOND,
  ACCUMULATOR_OUTPUT_PER_LEVEL,
  MAX_SLOTS_PER_TYPE,
  UPGRADE_MULTIPLIER,
  UPGRADE_MULTIPLIER_POWER,
  UPGRADE_MULTIPLIER_SILO,
  DEMOLISH_REFUND,
  ROCKET_PARTS,
  ROCKET_ASSEMBLY_SECONDS
} from '@/config/gameConfig'
import { MATERIALS, MINEABLE } from '@/config/gameConfig'
import { RECIPE_MAP, RECIPES } from '@/config/gameConfig'
import { TECH_MAP } from '@/config/gameConfig'
import { equipmentEffects } from './equipment'
import { resolvePlugins } from '@/core/context'
import type { PluginSupervisor } from '@/plugins/supervisor'

/** 引擎外部上下文 */
export interface FactoryContext {
  /** 世界时间，秒。用于昼夜判定 */
  now: number
  /** 矿石开采方案 */
  preset: keyof typeof ORE_PRESETS
  /** 已完成科技，用于速度加成 */
  techs: TechId[]
  /** 无限研究等级 */
  infinite: Record<InfiniteResearchId, number>
  /** 太阳能卫星提供的光电装机（kW），由账户层传入 */
  satellitePower?: number
  /** 插件监督器；undefined 时回退进程级单例（迁移期兼容） */
  plugins?: PluginSupervisor | null
}

export interface TickReport {
  powerRatio: number
  produced: Partial<Record<MaterialId, number>>
  consumed: Partial<Record<MaterialId, number>>
  researched: TechId[]
}

const emptySlot = (): Slot => ({ recipeId: null, progress: 0, status: 'idle' })

function emptyPowerStats() {
  return {
    thermal: { installed: 0, available: 0, used: 0 },
    solar: { installed: 0, available: 0, used: 0 },
    nuclear: { installed: 0, available: 0, used: 0 },
    demand: 0,
    supplied: 0,
    storageAvailable: 0
  }
}

export const DEFAULT_POWER_PRIORITY: PowerSourceKey[] = ['solar', 'nuclear', 'thermal']

/** 电力优先级补全：只接受三种来源，去重并补齐缺项 */
export function normalizePowerPriority(input: unknown): PowerSourceKey[] {
  const allowed: PowerSourceKey[] = ['solar', 'nuclear', 'thermal']
  const order: PowerSourceKey[] = []
  if (Array.isArray(input)) {
    for (const item of input) {
      if ((allowed as string[]).includes(item) && !order.includes(item as PowerSourceKey))
        order.push(item as PowerSourceKey)
    }
  }
  for (const key of DEFAULT_POWER_PRIORITY) if (!order.includes(key)) order.push(key)
  return order
}

/** 新建一份空的工厂状态 */
export function createFactoryState(preset: keyof typeof ORE_PRESETS = 'standard'): PlanetFactory {
  const oreReserve: Partial<Record<MaterialId, number>> = {}
  const def = ORE_PRESETS[preset]
  for (const ore of MINEABLE) {
    const offset = ore === 'uraniumOre' ? def.rareOffset : 1
    oreReserve[ore] = Math.round(def.homeReserve * offset)
  }
  // 油井使用独立原油储量；不足时产量会按剩余比例衰减
  oreReserve.crudeOil = Math.round(def.homeReserve * 0.5)
  return {
    stock: { ...INITIAL_STOCK },
    fluids: {},
    payloads: {},
    equipment: {},
    equipped: [],
    templates: [],
    zones: [],
    buildings: [],
    techs: [],
    infiniteResearch: { ...INITIAL_INFINITE },
    oreReserve,
    oreReserveMax: { ...oreReserve },
    oilExtracted: 0,
    powerRatio: 1,
    powerPriority: ['solar', 'nuclear', 'thermal'],
    powerStats: emptyPowerStats(),
    lifetimeProduced: 0,
    researchProgress: {},
    priority: {},
    rockets: 0,
    unlockedRecipes: [],
    recipeBonus: {},
    moduleSlotBonus: 0
  }
}

/** 存档补全：旧存档缺少的字段填默认值 */
export function normalizeFactoryState(state: PlanetFactory): PlanetFactory {
  const base = createFactoryState('standard')
  const oreReserve = { ...base.oreReserve, ...(state.oreReserve ?? {}) }
  const oreReserveMax = { ...base.oreReserveMax, ...(state.oreReserveMax ?? {}) }
  const buildings = (state.buildings ?? []).map(instance => {
    const def = BUILDINGS[instance.type]
    if (!def) return instance
    // 旧存档里被堵塞的采掘槽会把进度一直累加（线上出现过 1.8 亿），
    // 一次 tick 要结算上百万单位会直接卡死主线程；进度只需要保留 [0, 1]。
    if (Array.isArray(instance.slots)) {
      instance = {
        ...instance,
        slots: instance.slots.map(slot => ({
          ...slot,
          progress: Number.isFinite(slot.progress) ? Math.min(Math.max(slot.progress, 0), 1) : 0
        }))
      }
    }
    if (instance.type === 'lab' && instance.slots.length !== 1) {
      // 旧版实验室按等级生成多个槽位；新规则下一座实验室只有 1 个槽位
      const kept = instance.slots.find(slot => slot.techId) ?? instance.slots[0] ?? emptySlot()
      instance = { ...instance, slots: [kept] }
    }
    if (def.powerSlots && !instance.powerConfigured) {
      // 旧存档的火电/核电建筑没有机械槽概念：一次性补满机械，保持原有供电能力
      instance = {
        ...instance,
        slots: instance.slots.map(slot => ({ ...slot, powerMachine: def.powerSlots })),
        powerConfigured: true
      }
    }
    if (def.powerSlots && instance.type === 'boiler' && !instance.fuelType) {
      instance = { ...instance, fuelType: 'coal' }
    }
    if (!def.canElectrify && def.coalPerSlot) return { ...instance, coalMode: true }
    if (!def.canElectrify) return { ...instance, coalMode: undefined }
    return instance
  })

  // 旧存档没有格子坐标：保留合法且不重复的位置，其余按行优先补到空格
  const placed: BuildingInstance[] = []
  const placedIds = new Set<string>()
  const usedCells = new Set<string>()
  for (const instance of buildings) {
    if (!isInsideGrid(instance.x, instance.y)) continue
    const key = cellKey(instance.x, instance.y)
    if (usedCells.has(key)) continue
    usedCells.add(key)
    placedIds.add(instance.id)
    placed.push(instance)
  }
  for (const instance of buildings) {
    if (placedIds.has(instance.id)) continue
    let assigned: { x: number; y: number } | null = null
    for (let y = 0; y < FACTORY_GRID_SIZE && !assigned; y++) {
      for (let x = 0; x < FACTORY_GRID_SIZE; x++) {
        if (usedCells.has(cellKey(x, y))) continue
        assigned = { x, y }
        break
      }
    }
    if (!assigned) continue
    usedCells.add(cellKey(assigned.x, assigned.y))
    placed.push({ ...instance, x: assigned.x, y: assigned.y })
  }
  const normalizedBuildings = placed.slice(0, MAX_INSTANCES)
  const activeResearch = new Set(
    normalizedBuildings.flatMap(instance =>
      instance.slots.map(slot => slot.techId).filter((id): id is TechId => Boolean(id))
    )
  )
  const researchProgress: Record<string, number> = { ...(state.researchProgress ?? {}) }
  for (const techId of Object.keys(researchProgress)) {
    if (!activeResearch.has(techId as TechId)) delete researchProgress[techId]
  }
  normalizeZones(state)
  return {
    ...base,
    ...state,
    stock: { ...base.stock, ...state.stock },
    fluids: { ...(state.fluids ?? {}) },
    oreReserve,
    oreReserveMax,
    equipped: state.equipped ?? [],
    templates: state.templates ?? [],
    zones: state.zones ?? [],
    researchProgress,
    priority: state.priority ?? {},
    infiniteResearch: { ...INITIAL_INFINITE, ...(state.infiniteResearch ?? {}) },
    rockets: state.rockets ?? 0,
    unlockedRecipes: state.unlockedRecipes ?? [],
    recipeBonus: state.recipeBonus ?? {},
    moduleSlotBonus: state.moduleSlotBonus ?? 0,
    powerStats: state.powerStats
      ? {
          thermal: { ...emptyPowerStats().thermal, ...state.powerStats.thermal },
          solar: { ...emptyPowerStats().solar, ...state.powerStats.solar },
          nuclear: { ...emptyPowerStats().nuclear, ...state.powerStats.nuclear },
          demand: state.powerStats.demand ?? 0,
          supplied: state.powerStats.supplied ?? 0,
          storageAvailable: state.powerStats.storageAvailable ?? 0
        }
      : emptyPowerStats(),
    powerPriority: normalizePowerPriority(state.powerPriority),
    buildings: normalizedBuildings
  }
}

let instanceSeq = 0
function nextId(): string {
  instanceSeq += 1
  return `b${Date.now().toString(36)}${instanceSeq.toString(36)}`
}

export function instanceCount(state: PlanetFactory, type: BuildingId): number {
  return state.buildings.filter(b => b.type === type).length
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`
}

export function isInsideGrid(x: number, y: number): boolean {
  return (
    Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < FACTORY_GRID_SIZE && y < FACTORY_GRID_SIZE
  )
}

/** 当前已占用格子；excludeId 用于移动建筑时忽略自身 */
export function occupiedCells(state: PlanetFactory, excludeId?: string): Set<string> {
  const used = new Set<string>()
  for (const inst of state.buildings) {
    if (inst.id === excludeId) continue
    if (!isInsideGrid(inst.x, inst.y)) continue
    used.add(cellKey(inst.x, inst.y))
  }
  return used
}

/** 按行优先找第一个空格子；格子满返回 null */
export function findFreeCell(state: PlanetFactory, excludeId?: string): { x: number; y: number } | null {
  const used = occupiedCells(state, excludeId)
  for (let y = 0; y < FACTORY_GRID_SIZE; y++) {
    for (let x = 0; x < FACTORY_GRID_SIZE; x++) {
      if (!used.has(cellKey(x, y))) return { x, y }
    }
  }
  return null
}

/** 目标格是否可放置 */
export function canPlaceBuilding(state: PlanetFactory, x: number, y: number, excludeId?: string): boolean {
  if (!isInsideGrid(x, y)) return false
  return !occupiedCells(state, excludeId).has(cellKey(x, y))
}

/** 批量移动：先整体校验，再落位（自动排序/框选移动用） */
export function layoutBuildings(
  state: PlanetFactory,
  placements: Array<{ instanceId: string; x: number; y: number }>
): boolean {
  const byId = new Map(state.buildings.map(inst => [inst.id, inst]))
  const moving = new Set<string>()
  const targetCells = new Set<string>()

  for (const placement of placements) {
    const inst = byId.get(placement.instanceId)
    if (!inst || !isInsideGrid(placement.x, placement.y)) return false
    if (moving.has(inst.id)) return false
    const key = cellKey(placement.x, placement.y)
    if (targetCells.has(key)) return false
    moving.add(inst.id)
    targetCells.add(key)
  }

  // 未参与移动的建筑不能被压住
  for (const inst of state.buildings) {
    if (moving.has(inst.id)) continue
    if (isInsideGrid(inst.x, inst.y) && targetCells.has(cellKey(inst.x, inst.y))) return false
  }

  for (const placement of placements) {
    const inst = byId.get(placement.instanceId)
    if (!inst) return false
    inst.x = placement.x
    inst.y = placement.y
  }
  return true
}

export function totalLevel(state: PlanetFactory, type: BuildingId): number {
  return state.buildings.filter(b => b.type === type && b.enabled).reduce((a, b) => a + b.level, 0)
}

export function slotsOf(level: number, type?: BuildingId): number {
  // 实验室：实例数量决定并行槽位，等级只影响研究速度
  if (type === 'lab') return 1
  return Math.max(1, Math.min(MAX_LEVEL, level))
}

/** 建筑等级带来的额外产能/速度：Lv1 为 1x，之后每级 +20% */
export function buildingLevelSpeed(inst: BuildingInstance): number {
  return 1 + Math.max(0, inst.level - 1) * BUILDING_LEVEL_SPEED_BONUS
}

/** 实验室单槽研究速度倍率（等级 + 速度模块） */
export function labResearchSpeed(inst: BuildingInstance): number {
  const levelBonus = 1 + Math.max(0, inst.level - 1) * LAB_RESEARCH_SPEED_PER_LEVEL
  const moduleBonus = 1 + inst.modules.filter(m => m === 'speed').length * MODULE_SPEED_BONUS
  return levelBonus * moduleBonus
}

export function newCost(type: BuildingId): Partial<Record<MaterialId, number>> {
  return BUILDINGS[type].baseCost
}

function upgradeMultiplier(type: BuildingId): number {
  if (type === 'rocketSilo') return UPGRADE_MULTIPLIER_SILO
  if (BUILDINGS[type].powerPerLevel) return UPGRADE_MULTIPLIER_POWER
  return UPGRADE_MULTIPLIER
}

export function upgradeCost(type: BuildingId, nextLevel: number): Partial<Record<MaterialId, number>> {
  if (nextLevel <= 1) return newCost(type)
  const factor = Math.pow(upgradeMultiplier(type), nextLevel - 1)
  const out: Partial<Record<MaterialId, number>> = {}
  for (const [k, v] of Object.entries(BUILDINGS[type].baseCost))
    out[k as MaterialId] = Math.ceil((v as number) * factor)
  return out
}

/** 从当前等级升级到下一级实际需要支付的增量成本 */
export function upgradeDeltaCost(type: BuildingId, currentLevel: number): Partial<Record<MaterialId, number>> {
  if (currentLevel >= MAX_LEVEL) return {}
  const current = currentLevel <= 1 ? newCost(type) : upgradeCost(type, currentLevel)
  const next = upgradeCost(type, currentLevel + 1)
  const delta: Partial<Record<MaterialId, number>> = {}
  for (const [k, v] of Object.entries(next)) {
    const already = (current[k as MaterialId] ?? 0) as number
    delta[k as MaterialId] = Math.max(0, (v as number) - already)
  }
  return delta
}

export function demolishRefund(type: BuildingId, level: number): Partial<Record<MaterialId, number>> {
  const out: Partial<Record<MaterialId, number>> = {}
  for (const [k, v] of Object.entries(BUILDINGS[type].baseCost))
    out[k as MaterialId] = Math.floor((v as number) * level * DEMOLISH_REFUND)
  return out
}

function canAfford(state: PlanetFactory, cost: Partial<Record<MaterialId, number>>): boolean {
  return Object.entries(cost).every(([k, v]) => (state.stock[k as MaterialId] ?? 0) >= (v as number))
}

function pay(state: PlanetFactory, cost: Partial<Record<MaterialId, number>>) {
  for (const [k, v] of Object.entries(cost)) {
    const id = k as MaterialId
    state.stock[id] = Math.max(0, (state.stock[id] ?? 0) - (v as number))
  }
}

function gain(state: PlanetFactory, cost: Partial<Record<MaterialId, number>>) {
  for (const [k, v] of Object.entries(cost)) {
    const id = k as MaterialId
    state.stock[id] = (state.stock[id] ?? 0) + (v as number)
  }
}

/** 新建实例 */
let zoneSequence = 0

/** 创建异形区域；mergeInto 存在时把选中格合并到已有区域。 */
export function createZone(
  state: PlanetFactory,
  cells: string[],
  name: string,
  color: string,
  icon?: string,
  mergeInto?: string
): FactoryZone | null {
  const valid = [
    ...new Set(
      cells.filter(key => {
        const [x = NaN, y = NaN] = key.split(',').map(Number)
        return isInsideGrid(x, y)
      })
    )
  ]
  if (valid.length === 0) return null
  const zones = (state.zones ??= [])
  const selected = new Set(valid)

  if (mergeInto) {
    const target = zones.find(zone => zone.id === mergeInto)
    if (!target) return null
    target.cells = [...new Set([...target.cells, ...valid])]
    for (const zone of zones) {
      if (zone.id === target.id) continue
      zone.cells = zone.cells.filter(key => !selected.has(key))
    }
    state.zones = zones.filter(zone => zone.cells.length > 0)
    return target
  }

  // 一个格子只归属一个区域；未选择合并时从旧区域中移除被重新划分的格子
  for (const zone of zones) zone.cells = zone.cells.filter(key => !selected.has(key))
  const remaining = zones.filter(zone => zone.cells.length > 0)
  const validIcon = icon && (MATERIALS[icon as MaterialId] || BUILDINGS[icon as BuildingId]) ? icon : undefined
  const zone: FactoryZone = {
    id: `zone-${Date.now().toString(36)}-${(zoneSequence += 1)}`,
    name:
      name.trim().slice(0, 24) ||
      (validIcon
        ? (MATERIALS[validIcon as MaterialId]?.name ??
          BUILDINGS[validIcon as BuildingId]?.name ??
          `区域 ${remaining.length + 1}`)
        : `区域 ${remaining.length + 1}`),
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#3b82f6',
    icon: validIcon,
    cells: valid.sort()
  }
  state.zones = [...remaining, zone]
  return zone
}

/** 更新区域标记，建筑位置保持原样。 */
export function updateZone(
  state: PlanetFactory,
  id: string,
  change: { name: string; color: string; icon?: string } | { mode: 'add' | 'remove'; cells: string[] }
): boolean {
  const zone = state.zones?.find(item => item.id === id)
  if (!zone || !change || typeof change !== 'object') return false
  if ('mode' in change) {
    if (
      (change.mode !== 'add' && change.mode !== 'remove') ||
      !Array.isArray(change.cells) ||
      change.cells.some(cell => typeof cell !== 'string')
    )
      return false
    if (change.mode === 'add') return Boolean(createZone(state, change.cells, '', '', undefined, id))
    const selected = new Set(change.cells)
    const remaining = zone.cells.filter(cell => !selected.has(cell))
    if (remaining.length === zone.cells.length) return false
    if (!remaining.length) return deleteZone(state, id)
    zone.cells = remaining
    return true
  }
  const name = typeof change.name === 'string' ? change.name.trim().slice(0, 24) : ''
  if (!name || !/^#[0-9a-f]{6}$/i.test(change.color)) return false
  if (change.icon && !MATERIALS[change.icon as MaterialId] && !BUILDINGS[change.icon as BuildingId]) return false
  Object.assign(zone, { name, color: change.color, icon: change.icon || undefined })
  return true
}

/** 删除区域 */
export function deleteZone(state: PlanetFactory, zoneId: string): boolean {
  if (!state.zones) return false
  const before = state.zones.length
  state.zones = state.zones.filter(zone => zone.id !== zoneId)
  return state.zones.length < before
}

/** 区域单元格清洗：去重、剔除越界、去重跨区域归属 */
export function normalizeZones(state: PlanetFactory): void {
  const seen = new Set<string>()
  const result: FactoryZone[] = []
  for (const zone of state.zones ?? []) {
    const cells: string[] = []
    for (const key of zone.cells ?? []) {
      const [x = NaN, y = NaN] = key.split(',').map(Number)
      if (!isInsideGrid(x, y) || seen.has(key)) continue
      seen.add(key)
      cells.push(key)
    }
    if (cells.length === 0) continue
    result.push({
      id: String(zone.id || `zone-${result.length + 1}`),
      name: String(zone.name || `区域 ${result.length + 1}`).slice(0, 24),
      color: /^#[0-9a-f]{6}$/i.test(String(zone.color)) ? zone.color : '#3b82f6',
      icon:
        zone.icon && (MATERIALS[zone.icon as MaterialId] || BUILDINGS[zone.icon as BuildingId]) ? zone.icon : undefined,
      cells: cells.sort()
    })
  }
  state.zones = result
}

export function addBuilding(
  state: PlanetFactory,
  type: BuildingId,
  level = 1,
  x?: number,
  y?: number
): BuildingInstance | null {
  const def = BUILDINGS[type]
  if (!def.defaultUnlocked && (!def.unlockedBy || !state.techs.includes(def.unlockedBy))) return null
  if (state.buildings.length >= MAX_INSTANCES) return null
  const position = x !== undefined && y !== undefined ? { x, y } : findFreeCell(state)
  if (!position || !canPlaceBuilding(state, position.x, position.y)) return null
  const cost = level <= 1 ? newCost(type) : upgradeCost(type, level)
  if (!canAfford(state, cost)) return null
  pay(state, cost)
  const slots = Array.from({ length: slotsOf(level, type) }, emptySlot)
  const instance: BuildingInstance = {
    id: nextId(),
    type,
    level,
    enabled: true,
    slots,
    modules: [],
    x: position.x,
    y: position.y,
    coalMode: !def.canElectrify && Boolean(def.coalPerSlot) ? true : undefined,
    powerConfigured: Boolean(def.powerSlots),
    fuelType: type === 'boiler' ? 'coal' : undefined
  }
  state.buildings.push(instance)
  return instance
}

export interface BatchBuildStats {
  built: number
  skipped: number
}

/** 一次命令在多个空格建造同一种建筑；已占用/材料不足/越界的格子跳过 */
export function buildBuildingsAt(
  state: PlanetFactory,
  type: BuildingId,
  cells: Array<{ x: number; y: number }>,
  level = 1
): BatchBuildStats {
  let built = 0
  let skipped = 0
  const seen = new Set<string>()
  for (const cell of cells) {
    const key = cellKey(cell.x, cell.y)
    if (seen.has(key)) {
      skipped += 1
      continue
    }
    seen.add(key)
    if (addBuilding(state, type, level, cell.x, cell.y)) built += 1
    else skipped += 1
  }
  return { built, skipped }
}

/** 免费追加一座建筑实例（任务奖励用，不扣成本，受全星球实例数上限约束） */
export function grantBuilding(state: PlanetFactory, type: BuildingId, level = 1, x?: number, y?: number): boolean {
  if (state.buildings.length >= MAX_INSTANCES) return false
  const position = x !== undefined && y !== undefined ? { x, y } : findFreeCell(state)
  if (!position || !canPlaceBuilding(state, position.x, position.y)) return false
  const slots = Array.from({ length: slotsOf(level, type) }, emptySlot)
  state.buildings.push({
    id: nextId(),
    type,
    level,
    enabled: true,
    slots,
    modules: [],
    x: position.x,
    y: position.y,
    coalMode: !BUILDINGS[type].canElectrify && Boolean(BUILDINGS[type].coalPerSlot) ? true : undefined,
    powerConfigured: Boolean(BUILDINGS[type].powerSlots),
    fuelType: type === 'boiler' ? 'coal' : undefined
  })
  return true
}

/** 任务奖励：提升指定建筑等级（优先加到最高实例，无实例则新建），不扣成本 */
export function upgradeBuildingFree(state: PlanetFactory, type: BuildingId, levels: number): void {
  const list = state.buildings.filter(b => b.type === type).sort((a, b) => b.level - a.level)
  const target = list[0]
  if (!target) {
    grantBuilding(state, type, Math.min(MAX_LEVEL, Math.max(1, levels + 1)))
    return
  }
  target.level = Math.min(MAX_LEVEL, target.level + levels)
  while (target.type !== 'lab' && target.slots.length < slotsOf(target.level, target.type))
    target.slots.push(emptySlot())
}

/** 配方是否已解锁：默认解锁、科技解锁或任务解锁 */
export function isRecipeUnlocked(state: PlanetFactory, recipeId: string): boolean {
  const recipe = RECIPE_MAP[recipeId]
  if (!recipe) return false
  if (!recipe.unlockedBy) return true
  return state.techs.includes(recipe.unlockedBy) || (state.unlockedRecipes?.includes(recipeId) ?? false)
}

/** 升级实例，成本为增量（目标等级成本 - 当前等级成本） */
export function upgradeBuilding(state: PlanetFactory, instanceId: string): boolean {
  const inst = state.buildings.find(b => b.id === instanceId)
  if (!inst || inst.level >= MAX_LEVEL) return false
  const type = inst.type
  const delta = upgradeDeltaCost(type, inst.level)
  if (!canAfford(state, delta)) return false
  pay(state, delta)
  inst.level += 1
  if (inst.type !== 'lab') {
    while (inst.slots.length < slotsOf(inst.level, inst.type)) inst.slots.push(emptySlot())
  }
  return true
}

/** 拆除实例，返还一半基础成本 */
export function removeBuilding(state: PlanetFactory, instanceId: string): boolean {
  const idx = state.buildings.findIndex(b => b.id === instanceId)
  if (idx < 0) return false
  const inst = state.buildings[idx]!
  gain(state, demolishRefund(inst.type, inst.level))
  const moduleCount: Record<ModuleType, MaterialId> = {
    speed: 'speedModule',
    productivity: 'productivityModule',
    efficiency: 'efficiencyModule'
  }
  for (const m of inst.modules) if (m) state.stock[moduleCount[m]] = (state.stock[moduleCount[m]] ?? 0) + 1
  state.buildings.splice(idx, 1)
  return true
}

/** 移动单座建筑到指定格子 */
export function moveBuilding(state: PlanetFactory, instanceId: string, x: number, y: number): boolean {
  const inst = state.buildings.find(b => b.id === instanceId)
  if (!inst || !canPlaceBuilding(state, x, y, instanceId)) return false
  inst.x = x
  inst.y = y
  return true
}

/** 交换两座建筑的位置（画布拖拽到已占用格时使用） */
export function swapBuildingPositions(state: PlanetFactory, firstId: string, secondId: string): boolean {
  if (firstId === secondId) return false
  const first = state.buildings.find(b => b.id === firstId)
  const second = state.buildings.find(b => b.id === secondId)
  if (!first || !second) return false
  const x = first.x
  const y = first.y
  first.x = second.x
  first.y = second.y
  second.x = x
  second.y = y
  return true
}

export type BuildingBatchAction = 'enable' | 'disable' | 'clearSlots' | 'demolish'

/** 对一组实例执行批量操作；返回实际处理的实例数 */
export function batchBuildings(state: PlanetFactory, ids: string[], action: BuildingBatchAction): number {
  const validIds = [...new Set(ids)].filter(id => state.buildings.some(inst => inst.id === id))
  if (validIds.length === 0) return 0

  if (action === 'demolish') {
    for (const id of validIds) removeBuilding(state, id)
    return validIds.length
  }

  for (const id of validIds) {
    const inst = state.buildings.find(building => building.id === id)
    if (!inst) continue
    if (action === 'enable') {
      inst.enabled = true
      continue
    }
    if (action === 'disable') {
      inst.enabled = false
      continue
    }
    for (const slot of inst.slots) {
      if (slot.techId) delete state.researchProgress[slot.techId]
      slot.recipeId = null
      slot.powerMachine = undefined
      slot.techId = undefined
      slot.outputItem = undefined
      slot.progress = 0
      slot.productivityCarry = 0
      slot.status = 'idle'
    }
  }
  return validIds.length
}

/** 设置库存目标。清空目标后恢复按物理仓容生产。 */
export function setOutputStockLimit(state: PlanetFactory, instanceId: string, limit: number | null): boolean {
  const inst = state.buildings.find(building => building.id === instanceId)
  if (!inst || (limit !== null && (!Number.isSafeInteger(limit) || limit < 0))) return false
  const def = BUILDINGS[inst.type]
  if (!def.yieldPerSlot && !def.categories.length) return false
  if (limit === null) delete inst.outputStockLimit
  else inst.outputStockLimit = limit
  for (const slot of inst.slots) clearStockLimitWait(slot)
  return true
}

/** 分配槽位配方 */
export function setSlot(state: PlanetFactory, instanceId: string, slotIndex: number, recipeId: string | null): boolean {
  const inst = state.buildings.find(b => b.id === instanceId)
  if (!inst || slotIndex < 0 || slotIndex >= inst.slots.length) return false
  const slot = inst.slots[slotIndex]!
  if (slot.recipeId === recipeId) return true
  if (recipeId !== null) {
    const recipe = RECIPE_MAP[recipeId]
    if (!recipe) return false
    const def = BUILDINGS[inst.type]
    if (def.categories.length && !def.categories.includes(recipe.category)) return false
    if (!def.categories.length) return false
    if (!isRecipeUnlocked(state, recipeId)) return false
  }
  clearStockLimitWait(slot)
  slot.recipeId = recipeId
  slot.outputItem = undefined
  slot.progress = 0
  slot.status = recipeId ? 'running' : 'idle'
  return true
}

/** 采掘建筑是否允许指定矿种（铀矿需要核能科技） */
export function isOreAllowedForBuilding(state: PlanetFactory, type: string, ore: MaterialId | null): boolean {
  if (ore === null) return true
  if (type === 'waterPump') return ore === 'water'
  if (type === 'oilWell') return ore === 'crudeOil'
  if (type === 'ventValve') return Boolean(MATERIALS[ore]?.fluid)
  if (type !== 'mine') return false
  if (!MINEABLE.includes(ore)) return false
  if (ore === 'uraniumOre' && !state.techs.includes('nuclear')) return false
  return true
}

/** 采掘建筑指定矿种 */
export function setOreSlot(
  state: PlanetFactory,
  instanceId: string,
  slotIndex: number,
  ore: MaterialId | null
): boolean {
  const inst = state.buildings.find(b => b.id === instanceId)
  if (!inst) return false
  const def = BUILDINGS[inst.type]
  if (!def.yieldPerSlot && inst.type !== 'ventValve') return false
  if (!isOreAllowedForBuilding(state, inst.type, ore)) return false
  const slot = inst.slots[slotIndex]
  if (!slot) return false
  clearStockLimitWait(slot)
  slot.recipeId = ore
  slot.progress = 0
  slot.status = ore ? 'running' : 'idle'
  return true
}

export interface SlotConfigSnapshot {
  recipeId: string | null
  powerMachine?: PowerMachine | null
}

export interface BatchConfigStats {
  buildings: number
  slots: number
  skipped: number
}

export function batchUpgradeBuildings(state: PlanetFactory, ids: string[]): BatchConfigStats {
  const stats: BatchConfigStats = { buildings: 0, slots: 0, skipped: 0 }
  for (const id of [...new Set(ids)]) {
    if (upgradeBuilding(state, id)) {
      stats.buildings += 1
      stats.slots += 1
    } else {
      stats.skipped += 1
    }
  }
  return stats
}

export function batchSetRecipe(
  state: PlanetFactory,
  ids: string[],
  recipeId: string,
  slotMode: 'all' | 'empty'
): BatchConfigStats {
  const stats: BatchConfigStats = { buildings: 0, slots: 0, skipped: 0 }
  const recipe = RECIPE_MAP[recipeId]
  if (!recipe) return stats
  for (const id of [...new Set(ids)]) {
    const target = state.buildings.find(inst => inst.id === id)
    if (!target) continue
    const def = BUILDINGS[target.type]
    if (!def.categories.includes(recipe.category)) {
      stats.skipped += 1
      continue
    }
    let changed = false
    for (let index = 0; index < target.slots.length; index += 1) {
      if (slotMode === 'empty' && target.slots[index]!.recipeId !== null) continue
      if (setSlot(state, id, index, recipeId)) {
        stats.slots += 1
        changed = true
      } else {
        stats.skipped += 1
      }
    }
    if (changed) stats.buildings += 1
  }
  return stats
}

export function batchSetOre(state: PlanetFactory, ids: string[], ore: MaterialId | null): BatchConfigStats {
  const stats: BatchConfigStats = { buildings: 0, slots: 0, skipped: 0 }
  for (const id of [...new Set(ids)]) {
    const target = state.buildings.find(inst => inst.id === id)
    if (!target) continue
    const def = BUILDINGS[target.type]
    if (!def.yieldPerSlot && target.type !== 'ventValve') {
      stats.skipped += 1
      continue
    }
    let changed = false
    for (let index = 0; index < target.slots.length; index += 1) {
      if (setOreSlot(state, id, index, ore)) {
        stats.slots += 1
        changed = true
      } else {
        stats.skipped += 1
      }
    }
    if (changed) stats.buildings += 1
  }
  return stats
}

export function batchSetModules(
  state: PlanetFactory,
  ids: string[],
  type: ModuleType,
  count: number
): BatchConfigStats {
  const stats: BatchConfigStats = { buildings: 0, slots: 0, skipped: 0 }
  for (const id of [...new Set(ids)]) {
    const target = state.buildings.find(inst => inst.id === id)
    if (!target || !BUILDINGS[target.type].moduleSlots) {
      stats.skipped += 1
      continue
    }
    if (setModuleCount(state, id, type, count)) {
      stats.buildings += 1
      stats.slots += Math.max(0, count)
    } else {
      stats.skipped += 1
    }
  }
  return stats
}

/** 一次命令交换多个建筑的位置；所有目标格必须被非移动建筑占用 */
export function swapBuildingGroups(
  state: PlanetFactory,
  placements: Array<{ instanceId: string; x: number; y: number }>
): BatchConfigStats {
  const stats: BatchConfigStats = { buildings: 0, slots: 0, skipped: 0 }
  const moving = new Set(placements.map(item => item.instanceId))
  if (moving.size !== placements.length) return stats
  const pairs: Array<{ movingId: string; occupantId: string }> = []
  const targetCells = new Set<string>()
  for (const placement of placements) {
    if (!isInsideGrid(placement.x, placement.y)) return stats
    const key = cellKey(placement.x, placement.y)
    if (targetCells.has(key)) return stats
    targetCells.add(key)
    const occupant = state.buildings.find(inst => inst.x === placement.x && inst.y === placement.y)
    if (!occupant || moving.has(occupant.id)) return stats
    pairs.push({ movingId: placement.instanceId, occupantId: occupant.id })
  }
  for (const pair of pairs) {
    if (!swapBuildingPositions(state, pair.movingId, pair.occupantId)) return stats
    stats.buildings += 1
  }
  stats.slots = stats.buildings * 2
  return stats
}

/**
 * 一次命令把完整槽位配置应用到多座同类型建筑。
 * 用于右键复制/粘贴和批量配置，避免逐槽位派发命令造成卡顿和部分生效。
 */
export function applyConfigToBuildings(
  state: PlanetFactory,
  ids: string[],
  type: BuildingId,
  slots: SlotConfigSnapshot[],
  options: BuildingPasteOptions = {}
): BatchConfigStats {
  const unique = [...new Set(ids)]
  const stats: BatchConfigStats = { buildings: 0, slots: 0, skipped: 0 }
  const byId = new Map(state.buildings.map(inst => [inst.id, inst]))
  for (const id of unique) {
    const target = byId.get(id)
    if (!target) continue
    const def = BUILDINGS[target.type]
    let changed = false
    if (options.modules && def.moduleSlots) {
      if (!replaceModules(state, target, options.modules, options.slotMode === 'empty', options.moduleIndex)) {
        stats.skipped++
        continue
      }
      changed = true
    }
    if (options.outputStockLimit !== undefined && (options.slotMode !== 'empty' || target.outputStockLimit === undefined)) {
      if ((target.outputStockLimit ?? null) === options.outputStockLimit) changed ||= Boolean(def.yieldPerSlot || def.categories.length)
      else if (setOutputStockLimit(state, id, options.outputStockLimit)) changed = true
    }
    if (typeof options.enabled === 'boolean') {
      target.enabled = options.enabled
      changed = true
    }
    if (target.type !== type) {
      if (changed) stats.buildings++
      else stats.skipped++
      continue
    }
    if (options.slotMode !== 'empty') {
      if (def.canElectrify && typeof options.coalMode === 'boolean' && Boolean(target.coalMode) !== options.coalMode) {
        target.coalMode = options.coalMode
        changed = true
      }
      if (options.fuelType && def.powerFuels?.includes(options.fuelType) && target.fuelType !== options.fuelType) {
        target.fuelType = options.fuelType
        changed = true
      }
    }
    const count = Math.min(slots.length, target.slots.length)
    for (let index = 0; index < count; index += 1) {
      const from = slots[index]!
      const to = target.slots[index]!
      if (options.slotMode === 'empty' && (to.recipeId || to.powerMachine || to.techId)) continue
      let applied = false
      if (from.recipeId && from.recipeId === to.recipeId && !def.powerSlots) continue
      if (from.recipeId) {
        applied =
          def.yieldPerSlot || type === 'ventValve'
            ? setOreSlot(state, id, index, from.recipeId as MaterialId)
            : setSlot(state, id, index, from.recipeId)
      } else if (to.recipeId !== null) {
        applied =
          def.yieldPerSlot || type === 'ventValve'
            ? setOreSlot(state, id, index, null)
            : setSlot(state, id, index, null)
      }
      if (applied) {
        changed = true
        stats.slots += 1
      } else if (from.recipeId || to.recipeId !== null) {
        stats.skipped += 1
      }
      if (
        def.powerSlots &&
        (from.powerMachine === def.powerSlots || from.powerMachine === null) &&
        (to.powerMachine ?? null) !== from.powerMachine
      ) {
        to.powerMachine = from.powerMachine ?? undefined
        to.recipeId = null
        changed = true
        stats.slots += 1
      }
    }
    if (changed) stats.buildings += 1
  }
  return stats
}

/** 批量把某配方的槽位分配到指定数量，不影响其他配方已占用的槽位 */
export function assignRecipe(state: PlanetFactory, instanceId: string, recipeId: string, count: number): void {
  const inst = state.buildings.find(b => b.id === instanceId)
  if (!inst) return
  const target = Math.max(0, Math.min(count, inst.slots.length))
  const owned = inst.slots.filter(s => s.recipeId === recipeId).length

  if (target > owned) {
    let need = target - owned
    for (let i = 0; i < inst.slots.length && need > 0; i++) {
      const cur = inst.slots[i]!
      if (cur.recipeId === null) {
        setSlot(state, instanceId, i, recipeId)
        need--
      }
    }
  } else if (target < owned) {
    let drop = owned - target
    for (let i = inst.slots.length - 1; i >= 0 && drop > 0; i--) {
      if (inst.slots[i]!.recipeId === recipeId) {
        setSlot(state, instanceId, i, null)
        drop--
      }
    }
  }
}

/** 三类模块共用一排槽位。 */
export const MODULE_LIMIT = 9
export const MODULE_ITEMS = {
  speed: 'speedModule', productivity: 'productivityModule', efficiency: 'efficiencyModule'
} as const

/** 等级提供基础槽，额外加成可以提前解锁。 */
export function moduleCapacity(state: PlanetFactory, inst: BuildingInstance): number {
  if (!BUILDINGS[inst.type].moduleSlots) return 0
  const bonus = Number(state.techs.includes('robotLogistics')) + (state.moduleSlotBonus ?? 0) + equipmentEffects(state).moduleSlots
  return Math.min(MODULE_LIMIT, 1 + Math.floor(inst.level / 2) + bonus)
}

/** 按位置替换。先核算仓库净变化，单台机器不能只装一半。 */
function replaceModules(state: PlanetFactory, inst: BuildingInstance, layout: BuildingInstance['modules'], emptyOnly = false, index?: number) {
  const capacity = moduleCapacity(state, inst)
  if (!capacity || !Array.isArray(layout) || layout.length > MODULE_LIMIT ||
      layout.some(m => m !== null && (typeof m !== 'string' || !Object.prototype.hasOwnProperty.call(MODULE_ITEMS, m))) ||
      (index !== undefined && (!Number.isInteger(index) || index < 0 || index >= capacity))) return false
  const next = Array.from({ length: capacity }, (_, n) => {
    const old = inst.modules[n] ?? null
    if ((index !== undefined && index !== n) || (emptyOnly && old)) return old
    return layout[n] ?? null
  })
  while (next.length && !next[next.length - 1]) next.pop()
  const changes = (Object.keys(MODULE_ITEMS) as ModuleType[]).map(type => {
    const id = MODULE_ITEMS[type]
    const delta = inst.modules.filter(m => m === type).length - next.filter(m => m === type).length
    return { id, delta, amount: (state.stock[id] ?? 0) + delta }
  })
  if (changes.some(row => row.amount < 0 || (row.delta > 0 && row.amount > storageCap(state)))) return false
  for (const row of changes) if (row.delta) state.stock[row.id] = row.amount
  inst.modules = next
  return true
}

/** 数量指令保留其他模块的位置。 */
export function setModuleCount(state: PlanetFactory, instanceId: string, type: ModuleType, count: number): boolean {
  const inst = state.buildings.find(b => b.id === instanceId)
  if (!inst || !Number.isInteger(count) || count < 0 || !Object.prototype.hasOwnProperty.call(MODULE_ITEMS, type)) return false
  let remaining = count
  const next = inst.modules.map(m => {
    if (m !== type) return m
    if (!remaining) return null
    remaining--
    return m
  })
  for (let n = 0; n < moduleCapacity(state, inst) && remaining; n++) {
    if (!next[n]) { next[n] = type; remaining-- }
  }
  return !remaining && replaceModules(state, inst, next)
}

/** 仓库单种上限 */
export function storageCap(state: PlanetFactory): number {
  return DEFAULT_STORAGE + totalLevel(state, 'warehouse') * (BUILDINGS.warehouse.storagePerLevel ?? 5000)
}

/** 流体单种上限（基础 + 流体储罐） */
export function fluidCap(state?: PlanetFactory): number {
  let cap = FLUID_CAPACITY
  if (state) {
    for (const building of state.buildings) {
      if (!building.enabled || building.type !== 'fluidTank') continue
      cap += (BUILDINGS.fluidTank.fluidCapacityPerLevel ?? 0) * building.level
    }
  }
  return cap
}

/** 流体吞吐：物流塔与相关科技提高炼油/化工中的流体处理速度 */
export function fluidThroughput(state: PlanetFactory): number {
  let throughput = 100 + totalLevel(state, 'logisticsTower') * (BUILDINGS.logisticsTower.fluidThroughputPerLevel ?? 40)
  if (state.techs.includes('advancedLogistics')) throughput *= 1.25
  if (state.techs.includes('robotLogistics')) throughput *= 1.25
  return throughput
}

/** 各电源实际消耗的资源，用于按调度比例返还备用部分 */
interface SourceConsumption {
  water: number
  coal: number
  solidFuel: number
  petroleumGas: number
  nuclearFuelCell: number
  depletedNuclearFuelCell: number
}

const emptySourceConsumption = (): SourceConsumption => ({
  water: 0,
  coal: 0,
  solidFuel: 0,
  petroleumGas: 0,
  nuclearFuelCell: 0,
  depletedNuclearFuelCell: 0
})

/** 电力：按资源支持计算各来源装机/可用容量，实际燃料在调度后结算 */
function powerSources(state: PlanetFactory, ctx: FactoryContext, dt: number) {
  const stats = emptyPowerStats()
  const consumed: Record<'thermal' | 'nuclear', SourceConsumption> = {
    thermal: emptySourceConsumption(),
    nuclear: emptySourceConsumption()
  }
  const satellitePower = Math.max(0, ctx.satellitePower ?? 0)
  stats.solar.installed += satellitePower
  // 太阳能卫星始终朝向恒星，不受星球昼夜影响
  stats.solar.available += satellitePower
  for (const b of state.buildings) {
    const def = BUILDINGS[b.type]
    if (b.type === 'solarArray') {
      const installed = (def.powerPerLevel ?? 0) * b.level
      stats.solar.installed += installed
      if (!b.enabled) continue
      const phase = ctx.now % DAY_SECONDS
      if (phase < DAY_SECONDS - NIGHT_SECONDS) stats.solar.available += installed
      continue
    }
    if (!def.powerSlots) continue
    const source = b.type === 'boiler' ? 'thermal' : b.type === 'nuclearReactor' ? 'nuclear' : null
    if (!source) continue
    const machine = def.powerSlots
    const perMachine = def.powerPerMachine ?? (source === 'thermal' ? STEAM_ENGINE_POWER : STEAM_TURBINE_POWER)
    const waterPerMachine =
      def.waterPerMachine ?? (source === 'thermal' ? STEAM_ENGINE_WATER_PER_SECOND : STEAM_TURBINE_WATER_PER_SECOND)
    for (const slot of b.slots) {
      if (slot.powerMachine !== machine) {
        if (b.enabled) slot.status = 'idle'
        continue
      }
      stats[source].installed += perMachine
      if (!b.enabled) continue
      const waterNeed = waterPerMachine * dt
      if ((state.fluids.water ?? 0) < waterNeed) {
        slot.status = 'starved'
        continue
      }
      if (b.type === 'boiler') {
        const fuel = b.fuelType ?? 'coal'
        const fuelNeed =
          fuel === 'petroleumGas'
            ? BOILER_GAS_PER_SECOND * dt
            : fuel === 'solidFuel'
              ? BOILER_SOLID_FUEL_PER_SECOND * dt
              : BOILER_COAL_PER_SECOND * dt
        const hasFuel =
          fuel === 'petroleumGas' ? (state.fluids.petroleumGas ?? 0) >= fuelNeed : (state.stock[fuel] ?? 0) >= fuelNeed
        if (!hasFuel) {
          slot.status = 'starved'
          continue
        }
        state.fluids.water = (state.fluids.water ?? 0) - waterNeed
        consumed.thermal.water += waterNeed
        if (fuel === 'petroleumGas') {
          state.fluids.petroleumGas = (state.fluids.petroleumGas ?? 0) - fuelNeed
          consumed.thermal.petroleumGas += fuelNeed
        } else if (fuel === 'solidFuel') {
          state.stock.solidFuel = (state.stock.solidFuel ?? 0) - fuelNeed
          consumed.thermal.solidFuel += fuelNeed
        } else {
          state.stock.coal = (state.stock.coal ?? 0) - fuelNeed
          consumed.thermal.coal += fuelNeed
        }
      } else {
        const fuelNeed = REACTOR_FUEL_PER_SECOND * dt
        if ((state.stock.nuclearFuelCell ?? 0) < fuelNeed) {
          slot.status = 'starved'
          continue
        }
        state.fluids.water = (state.fluids.water ?? 0) - waterNeed
        state.stock.nuclearFuelCell = (state.stock.nuclearFuelCell ?? 0) - fuelNeed
        state.stock.depletedNuclearFuelCell = (state.stock.depletedNuclearFuelCell ?? 0) + fuelNeed
        consumed.nuclear.water += waterNeed
        consumed.nuclear.nuclearFuelCell += fuelNeed
        consumed.nuclear.depletedNuclearFuelCell += fuelNeed
      }
      stats[source].available += perMachine
      slot.status = 'running'
    }
  }
  return { stats, consumed }
}

/** 按实际调度比例返还备用电站的燃料，并把未调度机械标为备用 */
function settlePowerConsumption(
  state: PlanetFactory,
  power: ReturnType<typeof emptyPowerStats>,
  consumed: Record<'thermal' | 'nuclear', SourceConsumption>,
  unmet: number
): void {
  for (const source of ['thermal', 'nuclear'] as const) {
    const stat = power[source]
    const dispatched = stat.available > 0 ? Math.min(1, stat.used / stat.available) : 0
    const unused = Math.max(0, 1 - dispatched)
    const usedPercent = dispatched
    const c = consumed[source]
    if (unused > 0) {
      state.fluids.water = (state.fluids.water ?? 0) + c.water * unused
      if (source === 'thermal') {
        state.stock.coal = (state.stock.coal ?? 0) + c.coal * unused
        state.stock.solidFuel = (state.stock.solidFuel ?? 0) + c.solidFuel * unused
        state.fluids.petroleumGas = (state.fluids.petroleumGas ?? 0) + c.petroleumGas * unused
      } else {
        state.stock.nuclearFuelCell = (state.stock.nuclearFuelCell ?? 0) + c.nuclearFuelCell * unused
        state.stock.depletedNuclearFuelCell = Math.max(
          0,
          (state.stock.depletedNuclearFuelCell ?? 0) - c.depletedNuclearFuelCell * unused
        )
      }
    }
    if (usedPercent >= 0.999) continue
    for (const inst of state.buildings) {
      const isThermal = inst.type === 'boiler'
      const isNuclear = inst.type === 'nuclearReactor'
      if ((source === 'thermal' && !isThermal) || (source === 'nuclear' && !isNuclear)) continue
      for (const slot of inst.slots) {
        if (!slot.powerMachine) continue
        if (stat.used <= 0) {
          // 高优先级电源已满足负载：这些机械只是备用，不是断料
          slot.status = unmet > 0 ? 'starved' : 'standby'
        } else if (slot.status === 'starved' && unmet <= 0) {
          slot.status = 'standby'
        }
      }
    }
  }
}

/** 蓄电器容量，MJ */
function accumulatorCapacity(state: PlanetFactory): number {
  let cap = 0
  for (const b of state.buildings) {
    if (!b.enabled || b.type !== 'accumulatorBank') continue
    cap += (BUILDINGS.accumulatorBank.capacityPerLevel ?? 5) * b.level
  }
  return cap
}

/** 蓄电阵列夜间最大放电功率，kW */
function accumulatorOutput(state: PlanetFactory, includeDisabled = false): number {
  let output = 0
  for (const b of state.buildings) {
    if (b.type !== 'accumulatorBank' || (!includeDisabled && !b.enabled)) continue
    output += ACCUMULATOR_OUTPUT_PER_LEVEL * b.level
  }
  return output
}

/** 单个槽位的“有效电力需求”：断料/堵塞/停用不计入，空槽不计入 */
export function slotPowerDemand(state: PlanetFactory, inst: BuildingInstance, slot: Slot): number {
  if (!inst.enabled) return 0
  if (slot.status === 'starved') return 0
  if (slot.status === 'blocked' && slot.stockLimitWaitSince === undefined) return 0
  if (inst.outputStockLimit !== undefined && !hasOutputStockRoom(state, inst, slot)) return 0
  const def = BUILDINGS[inst.type]
  if (inst.type === 'lab') {
    return state.techs.includes('power') && slot.techId ? (def.powerPerSlot ?? 0) * buildingLevelSpeed(inst) : 0
  }
  if (!slot.recipeId) return 0
  if (def.categories.length) {
    const recipe = RECIPE_MAP[slot.recipeId]
    return recipe ? slotEnergy(inst, recipe) : 0
  }
  return def.yieldPerSlot && !inst.coalMode ? (def.powerPerSlot ?? 0) * buildingLevelSpeed(inst) : 0
}

/** 整座建筑的有效电力需求（只统计当前真正需要电的槽位） */
export function buildingPowerDemand(
  state: PlanetFactory,
  inst: BuildingInstance,
  plugins?: PluginSupervisor | null
): number {
  if (!inst.enabled) return 0
  const behavior = BUILDINGS[inst.type]?.behavior
  if (behavior && !behavior.startsWith('core:') && resolvePlugins(plugins)?.behaviorAvailable(behavior) === false)
    return 0
  let demand = 0
  for (const slot of inst.slots) demand += slotPowerDemand(state, inst, slot)
  return demand
}

/** 槽位能耗（含模块） */
function slotEnergy(inst: BuildingInstance, recipe: RecipeDef): number {
  const def = BUILDINGS[inst.type]
  // 纯燃煤建筑没有电力需求；可燃煤可电驱建筑只有切到燃煤时才免除电力
  if (def.coalPerSlot && (!def.canElectrify || inst.coalMode)) return 0
  let energy = recipe.energy > 0 ? recipe.energy : (def.powerPerSlot ?? 0)
  energy *= buildingLevelSpeed(inst)
  const speedMods = inst.modules.filter(m => m === 'speed').length
  const productivityMods = inst.modules.filter(m => m === 'productivity').length
  const efficiencyMods = inst.modules.filter(m => m === 'efficiency').length
  energy *= 1 + speedMods * MODULE_SPEED_POWER + productivityMods * MODULE_PRODUCTIVITY_POWER
  energy *= Math.pow(1 - MODULE_EFFICIENCY_SAVING, efficiencyMods)
  if (inst.coalMode) energy = 0
  return energy
}

/** 槽位速度倍率（含模块与科技） */
interface SpeedContext {
  /** 本 tick 只算一次的装备速度加成 */
  equipmentSpeedBonus?: number
  /** 本 tick 只算一次的流体吞吐倍率（fluidThroughput / 100） */
  fluidMultiplier?: number
}

/** 配方输入的 [材料, 数量] 列表缓存，避免热循环里反复 Object.entries */
interface RecipeEntries {
  inputs: Array<[MaterialId, number]>
  outputs: Array<[MaterialId, number]>
  fluidOutput: boolean
}

const recipeEntriesCache = new WeakMap<RecipeDef, RecipeEntries>()

function recipeEntriesOf(recipe: RecipeDef): RecipeEntries {
  const cached = recipeEntriesCache.get(recipe)
  if (cached) return cached
  const outputs = Object.entries(recipe.outputs).map(
    ([id, amount]) => [id as MaterialId, amount as number] as [MaterialId, number]
  )
  const entries: RecipeEntries = {
    inputs: Object.entries(recipe.inputs).map(
      ([id, amount]) => [id as MaterialId, amount as number] as [MaterialId, number]
    ),
    outputs,
    fluidOutput: outputs.some(([id]) => Boolean(MATERIALS[id]?.fluid))
  }
  recipeEntriesCache.set(recipe, entries)
  return entries
}

function slotSpeed(
  inst: BuildingInstance,
  recipe: RecipeDef,
  ctx: FactoryContext,
  state: PlanetFactory,
  pre?: SpeedContext
): number {
  const def = BUILDINGS[inst.type]
  let speed = def.speed ?? 1
  speed *= buildingLevelSpeed(inst)
  if (inst.coalMode) speed *= def.coalSpeedFactor ?? 0.5
  speed *= 1 + inst.modules.filter(m => m === 'speed').length * MODULE_SPEED_BONUS
  if (recipe.category === 'smelt')
    speed *= 1 + 0.1 * (ctx.techs.includes('smeltingOptimization') ? 1 : 0) + 0.05 * ctx.infinite.smelting
  if (inst.type === 'assembler') speed *= 1 + 0.1 * (ctx.techs.includes('advancedAssembly') ? 1 : 0)
  speed *= 1 + (state.recipeBonus?.[recipe.id] ?? 0)
  speed *= 1 + (pre?.equipmentSpeedBonus ?? equipmentEffects(state).speedBonus)
  if (recipeEntriesOf(recipe).fluidOutput) {
    speed *= pre?.fluidMultiplier ?? fluidThroughput(state) / 100
  }
  return speed
}

/** 采掘速率 */
function miningRate(
  inst: BuildingInstance,
  ctx: FactoryContext,
  state: PlanetFactory,
  ore: MaterialId,
  pre?: SpeedContext
): number {
  const def = BUILDINGS[inst.type]
  let rate = def.yieldPerSlot ?? 0
  rate *= buildingLevelSpeed(inst)
  if (def.canElectrify) {
    if (inst.coalMode) rate *= def.coalSpeedFactor ?? 0.5
    else rate *= 1 + 0.1 * (ctx.techs.includes('miningEfficiency') ? 1 : 0)
  }
  rate *= 1 + 0.02 * ctx.infinite.mining
  rate *= 1 + (pre?.equipmentSpeedBonus ?? equipmentEffects(state).speedBonus)
  if (inst.type === 'oilWell') {
    const max = state.oreReserveMax?.crudeOil ?? 0
    const left = state.oreReserve.crudeOil ?? 0
    const ratio = max > 0 ? left / max : 1
    rate *= Math.max(OIL_DECAY_FLOOR, ratio)
  } else if (ore) {
    const max = state.oreReserveMax?.[ore] ?? 0
    const left = state.oreReserve[ore] ?? 0
    const ratio = max > 0 ? left / max : 1
    rate *= ratio > 0.4 ? 1 : ratio > 0.2 ? 0.5 : 0.2
  }
  return rate
}

/** 采掘槽每游戏秒的实际推进量，供结算和进度显示共用。 */
export function miningProgressRate(
  state: PlanetFactory,
  ctx: FactoryContext,
  inst: BuildingInstance,
  ore: MaterialId,
  ratio: number,
  speedContext?: SpeedContext
): number {
  const def = BUILDINGS[inst.type]
  const power = inst.coalMode || (def.powerPerSlot ?? 0) <= 0 ? 1 : ratio
  return miningRate(inst, ctx, state, ore, speedContext) * power
}

/** 当前生产槽每游戏秒的周期进度，和结算使用相同的速度规则。 */
export function productionProgressRate(state: PlanetFactory, ctx: FactoryContext, inst: BuildingInstance, slot: Slot): number {
  if (!inst.enabled || slot.status !== 'running') return 0
  const def = BUILDINGS[inst.type]
  const ratio = state.powerRatio ?? 1
  if (inst.type === 'rocketSilo') {
    if ((state.stock.rocketPart ?? 0) < ROCKET_PARTS) return 0
    return (def.speed ?? 1) * buildingLevelSpeed(inst) * ratio / ROCKET_ASSEMBLY_SECONDS
  }
  if (!slot.recipeId) return 0
  if (def.yieldPerSlot) return miningProgressRate(state, ctx, inst, slot.recipeId as MaterialId, ratio)
  const recipe = RECIPE_MAP[slot.recipeId]
  if (!def.categories.length || !recipe) return 0
  const behavior = def.behavior
  const multiplier = behavior && !behavior.startsWith('core:')
    ? resolvePlugins(ctx.plugins)?.buildingSpeed(behavior, inst.id) ?? 0
    : 1
  return slotSpeed(inst, recipe, ctx, state) * (inst.coalMode ? 1 : ratio) * multiplier / recipe.time
}

/** 科技在当前运行中的实验室合计每游戏秒推进多少研究单位。 */
export function researchProgressRate(state: PlanetFactory, techId: TechId): number {
  if (!TECH_MAP[techId] || state.techs.includes(techId)) return 0
  const power = state.techs.includes('power') ? state.powerRatio ?? 1 : 1
  let rate = 0
  for (const lab of state.buildings) {
    if (lab.type !== 'lab' || !lab.enabled) continue
    for (const slot of lab.slots) {
      if (slot.techId === techId && slot.status === 'running') rate += RESEARCH_UNITS_PER_SLOT * labResearchSpeed(lab) * power
    }
  }
  return rate
}

/**
 * 库存还能再放多少（整数）。
 * `fluidLimit` 由调用方在 tick 开始时算一次：fluidCap 会遍历全部建筑，
 * 若在逐单位循环里反复调用，产量一高就会把主线程卡死。
 */
function stockRoom(state: PlanetFactory, material: MaterialId, cap: number, fluidLimit: number): number {
  const def = MATERIALS[material]
  if (def?.fluid) return Math.max(0, Math.floor(fluidLimit - (state.fluids[material] ?? 0)))
  return Math.max(0, Math.floor(cap - (state.stock[material] ?? 0)))
}

function fitsOutputStockLimit(state: PlanetFactory, limit: number, material: MaterialId, amount: number): boolean {
  const inventory = MATERIALS[material]?.fluid ? state.fluids : state.stock
  return (inventory[material] ?? 0) + amount <= limit
}

function hasOutputStockRoom(state: PlanetFactory, inst: BuildingInstance, slot: Slot): boolean {
  const limit = inst.outputStockLimit
  if (limit === undefined || !slot.recipeId) return true
  if (BUILDINGS[inst.type].yieldPerSlot) {
    return fitsOutputStockLimit(state, limit, slot.recipeId as MaterialId, 1)
  }
  const recipe = RECIPE_MAP[slot.recipeId]
  if (!recipe) return true
  if (slot.outputItem) {
    const bonus = 1 + inst.modules.filter(module => module === 'productivity').length * MODULE_PRODUCTIVITY_BONUS
    if (!fitsOutputStockLimit(state, limit, slot.outputItem, 400 * bonus)) return false
  }
  return recipeEntriesOf(recipe).outputs.every(([id, amount]) => fitsOutputStockLimit(state, limit, id, amount))
}

function waitForStockLimit(slot: Slot, now: number): void {
  slot.stockLimitWaitSince ??= now
  slot.status = 'blocked'
}

function clearStockLimitWait(slot: Slot): void {
  if (slot.stockLimitWaitSince === undefined) return
  delete slot.stockLimitWaitSince
  if (slot.status === 'blocked') slot.status = 'running'
}

/** 批量入库：调用前必须用 stockRoom 确认不会超过上限 */
function addStockBulk(state: PlanetFactory, material: MaterialId, amount: number): void {
  if (MATERIALS[material]?.fluid) state.fluids[material] = (state.fluids[material] ?? 0) + amount
  else state.stock[material] = (state.stock[material] ?? 0) + amount
}

function hasInput(state: PlanetFactory, material: MaterialId, amount: number): boolean {
  const def = MATERIALS[material]
  const cur = def.fluid ? (state.fluids[material] ?? 0) : (state.stock[material] ?? 0)
  return cur >= amount
}

function takeInput(state: PlanetFactory, material: MaterialId, amount: number) {
  const def = MATERIALS[material]
  if (def.fluid) state.fluids[material] = Math.max(0, (state.fluids[material] ?? 0) - amount)
  else state.stock[material] = Math.max(0, (state.stock[material] ?? 0) - amount)
}

type MaterialRates = TickReport['produced']

export interface LiveMaterialDevice {
  instanceId: string
  slot: number
  label: string
  produced: MaterialRates
  consumed: MaterialRates
  reason?: '缺料' | '仓库已满' | '供电不足' | '设备停用' | '未调度' | '储量不足'
}

interface RatePlan extends LiveMaterialDevice {
  inputs?: MaterialRates
}

function scaleRates(rates: MaterialRates, factor: number): MaterialRates {
  return Object.fromEntries(Object.entries(rates).map(([id, rate]) => [id, rate * factor]))
}

/** 设备速率按配置计算，库存结算的批次进度不参与。 */
export function planMaterialDevice(
  state: PlanetFactory,
  ctx: FactoryContext,
  inst: BuildingInstance,
  slot: Slot,
  index: number,
  pre?: SpeedContext
): RatePlan | undefined {
  const def = BUILDINGS[inst.type]
  const ratio = state.powerRatio ?? 1
  const base = { instanceId: inst.id, slot: index, label: def.name }
  if (def.powerSlots && slot.powerMachine) {
    const isThermal = inst.type === 'boiler'
    const source = isThermal ? state.powerStats?.thermal : state.powerStats?.nuclear
    const fraction = source?.available && slot.status === 'running' ? Math.min(1, source.used / source.available) : 0
    if (isThermal) {
      const fuel = inst.fuelType ?? 'coal'
      const rate =
        fuel === 'petroleumGas'
          ? BOILER_GAS_PER_SECOND
          : fuel === 'solidFuel'
            ? BOILER_SOLID_FUEL_PER_SECOND
            : BOILER_COAL_PER_SECOND
      return {
        ...base,
        produced: {},
        inputs: { water: def.waterPerMachine ?? STEAM_ENGINE_WATER_PER_SECOND, [fuel]: rate },
        consumed: { water: (def.waterPerMachine ?? STEAM_ENGINE_WATER_PER_SECOND) * fraction, [fuel]: rate * fraction },
        reason: fraction > 0 ? undefined : '未调度'
      }
    }
    return {
      ...base,
      inputs: { water: def.waterPerMachine ?? STEAM_TURBINE_WATER_PER_SECOND, nuclearFuelCell: REACTOR_FUEL_PER_SECOND },
      produced: { depletedNuclearFuelCell: REACTOR_FUEL_PER_SECOND * fraction },
      consumed: {
        water: (def.waterPerMachine ?? STEAM_TURBINE_WATER_PER_SECOND) * fraction,
        nuclearFuelCell: REACTOR_FUEL_PER_SECOND * fraction
      },
      reason: fraction > 0 ? undefined : '未调度'
    }
  }
  if (inst.type === 'lab') {
    const tech = slot.techId && TECH_MAP[slot.techId]
    if (!tech || state.techs.includes(tech.id)) return
    const power = state.techs.includes('power') ? ratio : 1
    const rate = RESEARCH_UNITS_PER_SLOT * labResearchSpeed(inst) * power
    const packs = packsForLayer(tech.layer)
    return {
      ...base,
      label: tech.name,
      produced: {},
      consumed: Object.fromEntries(packs.map(id => [id, rate])),
      inputs: Object.fromEntries(packs.map(id => [id, 0.001])),
      reason: power <= 0 ? '供电不足' : undefined
    }
  }
  if (!slot.recipeId) return
  const coal = inst.coalMode || !def.canElectrify ? (def.coalPerSlot ?? 0) : 0
  if (def.yieldPerSlot) {
    const ore = slot.recipeId as MaterialId
    if (!MATERIALS[ore] || !isOreAllowedForBuilding(state, inst.type, ore)) return
    const power = inst.coalMode || (def.powerPerSlot ?? 0) <= 0 ? 1 : ratio
    const reserveEmpty = !(inst.type === 'waterPump' && ore === 'water') && (state.oreReserve[ore] ?? 0) < 1
    return {
      ...base,
      label: `开采${MATERIALS[ore].name}`,
      produced: { [ore]: miningRate(inst, ctx, state, ore, pre) * power },
      consumed: coal > 0 ? { coal } : {},
      inputs: coal > 0 ? { coal } : {},
      reason: reserveEmpty ? '储量不足' : power <= 0 ? '供电不足' : undefined
    }
  }
  if (inst.type === 'ventValve') {
    const fluid = slot.recipeId as MaterialId
    if (!MATERIALS[fluid]?.fluid) return
    return {
      ...base,
      label: '排空',
      produced: {},
      consumed: {
        [fluid]: (def.ventPerSlot ?? 5) * inst.level * (pre?.fluidMultiplier ?? fluidThroughput(state) / 100)
      },
      inputs: { [fluid]: 0.001 }
    }
  }
  const recipe = RECIPE_MAP[slot.recipeId]
  if (!recipe) return
  const power = inst.coalMode ? 1 : ratio
  const cycles = Math.min(1, (slotSpeed(inst, recipe, ctx, state, pre) * power) / recipe.time)
  const bonus = 1 + inst.modules.filter(module => module === 'productivity').length * MODULE_PRODUCTIVITY_BONUS
  const outputs = scaleRates(recipe.outputs, bonus)
  const consumed = scaleRates(recipe.inputs, cycles)
  if (coal > 0) consumed.coal = (consumed.coal ?? 0) + coal
  const inputs = { ...recipe.inputs }
  if (coal > 0) inputs.coal = (inputs.coal ?? 0) + coal
  return {
    ...base,
    label: recipe.name,
    produced: scaleRates(outputs, cycles),
    consumed,
    inputs,
    reason: power <= 0 ? '供电不足' : undefined
  }
}

function totalMaterialRates(devices: LiveMaterialDevice[]): Pick<TickReport, 'produced' | 'consumed'> {
  const totals: Pick<TickReport, 'produced' | 'consumed'> = { produced: {}, consumed: {} }
  for (const device of devices) {
    for (const side of ['produced', 'consumed'] as const) {
      for (const [id, rate] of Object.entries(device[side])) {
        const material = id as MaterialId
        totals[side][material] = (totals[side][material] ?? 0) + rate
      }
    }
  }
  return totals
}

/** 汇总设备净速率。空仓可由上游供料。仓容只限制入库，面板速率保留计划产耗差额。 */
export function liveMaterialRates(state: PlanetFactory, ctx: FactoryContext) {
  const plans: RatePlan[] = []
  const speedContext: SpeedContext = {
    equipmentSpeedBonus: equipmentEffects(state).speedBonus,
    fluidMultiplier: fluidThroughput(state) / 100
  }
  for (const inst of state.buildings) {
    inst.slots.forEach((slot, index) => {
      const plan = planMaterialDevice(state, ctx, inst, slot, index, speedContext)
      if (plan) plans.push(inst.enabled ? plan : { ...plan, reason: '设备停用' })
    })
  }
  const isFluid = (id: MaterialId) => Boolean(MATERIALS[id].fluid)
  const stock = (id: MaterialId) => (isFluid(id) ? state.fluids[id] : state.stock[id]) ?? 0
  const mix = (plan: RatePlan, factor: number): LiveMaterialDevice => ({
    instanceId: plan.instanceId,
    slot: plan.slot,
    label: plan.label,
    reason: plan.reason,
    produced: scaleRates(plan.produced, factor),
    consumed: scaleRates(plan.consumed, factor)
  })

  let devices = plans.map(plan => mix(plan, plan.reason ? 0 : 1))
  let totals = totalMaterialRates(devices)
  // 上游缺料会传到下一层，迭代只会降低速率，限制轮数避免大工厂阻塞界面。
  for (let pass = 0; pass < 5; pass++) {
    let changed = false
    devices = devices.map((device, index) => {
      const plan = plans[index]!
      if (plan.reason) return device
      let factor = 1
      let reason = device.reason
      for (const [id, quantity] of Object.entries(plan.inputs ?? {})) {
        const material = id as MaterialId
        if (stock(material) >= quantity) continue
        const demand = totals.consumed[material] ?? 0
        const supply = totals.produced[material] ?? 0
        if (demand > supply && demand > 0) {
          factor = Math.min(factor, supply / demand)
          reason = '缺料'
        }
      }
      if (factor >= 0.9999) return device
      changed = true
      return {
        ...device,
        reason,
        produced: scaleRates(device.produced, factor),
        consumed: scaleRates(device.consumed, factor)
      }
    })
    if (!changed) break
    totals = totalMaterialRates(devices)
  }

  return { ...totals, devices, plans }
}

/** 结算一次 tick。dt 为秒，在线为 1，离线批量时可放大 */
export function tickFactory(state: PlanetFactory, ctx: FactoryContext, dt = 1): TickReport {
  const produced: Partial<Record<MaterialId, number>> = {}
  const consumed: Partial<Record<MaterialId, number>> = {}
  const researched: TechId[] = []
  const cap = storageCap(state)
  // 流体上限在本 tick 内不变，只算一次；逐单位循环里重复计算会退化成 O(产量×建筑数)
  const fluidLimit = fluidCap(state)
  // 装备/物流科技在 tick 内不变，只汇总一次，避免每个槽位都重建 Set 和排序
  const speedContext: SpeedContext = {
    equipmentSpeedBonus: equipmentEffects(state).speedBonus,
    fluidMultiplier: fluidThroughput(state) / 100
  }
  const priorityRanks = buildPriorityRanks(state.priority ?? {})

  // 1. 电力：先算需求，再算燃料受限的容量，最后由蓄电器补缺或吸收盈余
  let demand = 0
  for (const inst of state.buildings) {
    if (!inst.enabled) continue
    // 只有真正需要运行的槽位才计入需求；断料/堵塞槽位不耗电
    demand += buildingPowerDemand(state, inst, ctx.plugins)
  }
  const powerResult = powerSources(state, ctx, dt)
  const power = powerResult.stats
  const accCap = accumulatorCapacity(state)
  // 蓄电阵列按“光电”归类，其放电功率计入光电装机能力
  power.solar.installed += accumulatorOutput(state, true)
  const night = ctx.now % DAY_SECONDS >= DAY_SECONDS - NIGHT_SECONDS
  const storagePower =
    accCap > 0 && night
      ? Math.min(accumulatorOutput(state), ((state.storedEnergy ?? 0) * 1000) / Math.max(dt, 0.001))
      : 0
  const priority = normalizePowerPriority(state.powerPriority)
  let remaining = demand
  let storageUsed = 0
  for (const key of priority) {
    let capacity = power[key].available
    if (key === 'solar' && storagePower > 0) capacity += storagePower
    const used = Math.min(remaining, capacity)
    if (key === 'solar' && storagePower > 0) {
      const panelUsed = Math.min(used, power[key].available)
      storageUsed += Math.min(storagePower, used - panelUsed)
    }
    power[key].used = used
    remaining -= used
  }
  // 未被调度的火电/核电不消耗燃料，只标记为备用
  settlePowerConsumption(state, power, powerResult.consumed, remaining)
  for (const source of ['thermal', 'nuclear'] as const) {
    if (power[source].available <= 0 || power[source].used <= 0) continue
    const fraction = Math.min(1, power[source].used / power[source].available)
    for (const [id, amount] of Object.entries(powerResult.consumed[source])) {
      if (amount <= 0 || id === 'depletedNuclearFuelCell') continue
      const material = id as MaterialId
      consumed[material] = (consumed[material] ?? 0) + amount * fraction
    }
  }
  const supplied = demand - remaining
  const ratio = demand > 0 ? Math.min(1, supplied / demand) : 1
  state.powerRatio = ratio

  // 插件全局系统与自定义建筑行为；必须在电力结算后、配方推进前执行。
  const pluginRuntime = resolvePlugins(ctx.plugins)
  pluginRuntime?.beforeTick(state, ctx, dt, ratio)

  // 只有光伏盈余进入蓄电阵列；火电/核电未调度不产生“免费盈余”
  if (accCap > 0) {
    const panelUsed = Math.max(0, power.solar.used - storageUsed)
    const surplus = Math.max(0, power.solar.available - panelUsed)
    const next = (state.storedEnergy ?? 0) + (surplus * dt) / 1000 - (storageUsed * dt) / 1000
    state.storedEnergy = Math.max(0, Math.min(accCap, next))
  }
  power.demand = demand
  power.supplied = supplied
  power.storageAvailable = storagePower
  state.powerStats = power

  // 达到上限的机器共用等待顺序。每个槽位每 tick 最多尝试一次，避免满仓反复扫描。
  const limitedOutputQueue: Array<{ slot: Slot; advance: () => void }> = []
  function advanceMining(inst: BuildingInstance, slot: Slot): void {
    const def = BUILDINGS[inst.type]
    if (!slot.recipeId) return
    const ore = slot.recipeId as MaterialId
    if (!MATERIALS[ore]) return
    if (!isOreAllowedForBuilding(state, inst.type, ore)) {
      clearStockLimitWait(slot)
      slot.recipeId = null
      slot.progress = 0
      slot.status = 'idle'
      return
    }
    if (!hasOutputStockRoom(state, inst, slot)) {
      waitForStockLimit(slot, ctx.now)
      return
    }
    clearStockLimitWait(slot)
    if (inst.coalMode) {
      const need = (def.coalPerSlot ?? 0) * dt
      if ((state.stock.coal ?? 0) < need) {
        slot.status = 'starved'
        return
      }
      state.stock.coal = (state.stock.coal ?? 0) - need
      consumed.coal = (consumed.coal ?? 0) + need
    } else if ((def.powerPerSlot ?? 0) > 0 && ratio <= 0) {
      slot.status = 'undervolt'
      return
    }
    const rate = miningProgressRate(state, ctx, inst, ore, ratio, speedContext)
    slot.progress += rate * dt
    if (slot.progress >= 1) {
      const infiniteWater = inst.type === 'waterPump' && ore === 'water'
      // 一次性结算整批产量：逐单位循环在 dt=60 或高等级矿机下会跑上百万次
      let units = Math.floor(slot.progress)
      if (!infiniteWater) units = Math.min(units, Math.floor(state.oreReserve[ore] ?? 0))
      const limit = inst.outputStockLimit ?? Infinity
      units = Math.min(units, stockRoom(state, ore, Math.min(cap, limit), Math.min(fluidLimit, limit)))
      if (units > 0) {
        addStockBulk(state, ore, units)
        if (!infiniteWater) state.oreReserve[ore] = (state.oreReserve[ore] ?? 0) - units
        if (inst.type === 'oilWell') state.oilExtracted += units
        produced[ore] = (produced[ore] ?? 0) + units
        slot.progress -= units
        if (!hasOutputStockRoom(state, inst, slot)) slot.progress = Math.min(slot.progress, 1)
        slot.status = 'running'
      } else {
        // 库存满 / 矿脉枯竭：进度必须封顶，否则堵塞越久积压越多，
        // 一旦腾出空间就会在单个 tick 内结算掉全部积压（线上白屏的根因）
        slot.progress = Math.min(slot.progress, 1)
        slot.status = infiniteWater || (state.oreReserve[ore] ?? 0) >= 1 ? 'blocked' : 'starved'
      }
    }
  }

  // 2. 采掘
  for (const inst of state.buildings) {
    if (!inst.enabled || !BUILDINGS[inst.type].yieldPerSlot) continue
    for (const slot of inst.slots) {
      if (!slot.recipeId) continue
      if (inst.outputStockLimit === undefined) advanceMining(inst, slot)
      else limitedOutputQueue.push({ slot, advance: () => advanceMining(inst, slot) })
    }
  }

  // 3. 排空阀：按槽位指定的流体持续排放
  const ventMultiplier = speedContext.fluidMultiplier ?? fluidThroughput(state) / 100
  for (const inst of state.buildings) {
    if (!inst.enabled || inst.type !== 'ventValve') continue
    const def = BUILDINGS.ventValve
    for (const slot of inst.slots) {
      if (!slot.recipeId) {
        slot.status = 'idle'
        continue
      }
      const fluid = slot.recipeId as MaterialId
      if (!MATERIALS[fluid]?.fluid) {
        slot.recipeId = null
        slot.status = 'idle'
        continue
      }
      const current = state.fluids[fluid] ?? 0
      if (current <= 0) {
        slot.status = 'starved'
        continue
      }
      const amount = (def.ventPerSlot ?? 5) * inst.level * ventMultiplier * dt
      state.fluids[fluid] = Math.max(0, current - amount)
      consumed[fluid] = (consumed[fluid] ?? 0) + Math.min(amount, current)
      slot.status = 'running'
    }
  }

  // 4~5. 配方槽位推进
  // 收集可生产槽位，按「物品 → 配方」配给顺序排序；同一 tick 内先结算高优先配方。
  const recipeSlots: Array<{
    inst: BuildingInstance
    slot: Slot
    recipe: RecipeDef
    order: number
    slotIndex: number
  }> = []
  let slotOrder = 0
  for (const inst of state.buildings) {
    if (!inst.enabled) continue
    const def = BUILDINGS[inst.type]
    if (!def.categories.length) continue
    // 自定义行为未加载对应插件时，建筑保留但不运行，避免静默退化成 core 配方机。
    if (def.behavior && !def.behavior.startsWith('core:') && !pluginRuntime?.behaviorAvailable(def.behavior)) continue
    for (let slotIndex = 0; slotIndex < inst.slots.length; slotIndex += 1) {
      const slot = inst.slots[slotIndex]!
      if (!slot.recipeId) {
        slot.status = 'idle'
        continue
      }
      const recipe = RECIPE_MAP[slot.recipeId]
      if (!recipe) {
        slot.status = 'idle'
        continue
      }
      recipeSlots.push({ inst, slot, recipe, order: slotOrder++, slotIndex })
    }
  }
  recipeSlots.sort(
    (a, b) =>
      recipePriorityScore(a.recipe, priorityRanks) - recipePriorityScore(b.recipe, priorityRanks) || a.order - b.order
  )

  function advanceRecipe(inst: BuildingInstance, slot: Slot, recipe: RecipeDef, slotIndex: number): void {
    if (inst.outputStockLimit !== undefined && recipe.randomOutput && slot.progress >= 1 && !slot.outputItem) {
      slot.outputItem = pickRandom(recipe.randomOutput)
    }
    if (!hasOutputStockRoom(state, inst, slot)) {
      waitForStockLimit(slot, ctx.now)
      return
    }
    const def = BUILDINGS[inst.type]
    const speedMult = inst.coalMode ? 1 : ratio
    let pluginSpeed = 1
    if (def.behavior && !def.behavior.startsWith('core:')) {
      const multiplier = pluginRuntime?.buildingSpeed(def.behavior, inst.id)
      if (multiplier === undefined) {
        clearStockLimitWait(slot)
        slot.status = 'idle'
        return
      }
      pluginSpeed = multiplier
    }
    if (!inst.coalMode && speedMult <= 0) {
      clearStockLimitWait(slot)
      slot.status = 'undervolt'
      return
    }
    if (def.coalPerSlot) {
      const need = def.coalPerSlot * dt
      if ((state.stock.coal ?? 0) < need) {
        clearStockLimitWait(slot)
        slot.status = 'starved'
        return
      }
      state.stock.coal = (state.stock.coal ?? 0) - need
      consumed.coal = (consumed.coal ?? 0) + need
    }
    if (slot.progress >= 1) {
      // 等待产出，先尝试结算
      if (tryProduce(state, inst, slot, recipe, cap, produced, consumed, fluidLimit, ctx.now)) {
        clearStockLimitWait(slot)
        slot.progress = 0
        slot.status = 'running'
        pluginRuntime?.afterRecipe(state, inst.id, slotIndex, recipe.id, produced)
      }
      return
    }
    slot.progress += (slotSpeed(inst, recipe, ctx, state, speedContext) * speedMult * pluginSpeed * dt) / recipe.time
    if (slot.progress >= 1) {
      slot.progress = 1
      if (tryProduce(state, inst, slot, recipe, cap, produced, consumed, fluidLimit, ctx.now)) {
        clearStockLimitWait(slot)
        slot.progress = 0
        slot.status = 'running'
        pluginRuntime?.afterRecipe(state, inst.id, slotIndex, recipe.id, produced)
      }
    } else {
      clearStockLimitWait(slot)
      slot.status = 'running'
    }
  }

  for (const { inst, slot, recipe, slotIndex } of recipeSlots) {
    if (inst.outputStockLimit === undefined) advanceRecipe(inst, slot, recipe, slotIndex)
    else limitedOutputQueue.push({ slot, advance: () => advanceRecipe(inst, slot, recipe, slotIndex) })
  }
  limitedOutputQueue.sort((a, b) =>
    (a.slot.stockLimitWaitSince ?? Number.MAX_VALUE) - (b.slot.stockLimitWaitSince ?? Number.MAX_VALUE)
  )
  for (const job of limitedOutputQueue) job.advance()

  // 5. 研究
  for (const inst of state.buildings) {
    if (!inst.enabled || inst.type !== 'lab') continue
    for (const slot of inst.slots) {
      const techId = slot.techId
      if (!techId) {
        slot.status = 'idle'
        continue
      }
      const tech = TECH_MAP[techId]
      if (!tech || state.techs.includes(techId)) {
        slot.techId = undefined
        slot.status = 'idle'
        continue
      }
      const packs = packsForLayer(tech.layer)
      const researchPower = state.techs.includes('power') ? ratio : 1
      if (researchPower <= 0) {
        slot.status = 'undervolt'
        continue
      }
      const units = RESEARCH_UNITS_PER_SLOT * dt * labResearchSpeed(inst) * researchPower
      // 科技包不足一个 tick 的需求时，按剩余量推进，避免研究永远卡在 0 进度
      const available = Math.min(...packs.map(p => state.stock[p] ?? 0))
      if (available <= 0) {
        slot.status = 'starved'
        continue
      }
      const consumedUnits = Math.min(units, available)
      for (const pack of packs) {
        state.stock[pack] = Math.max(0, (state.stock[pack] ?? 0) - consumedUnits)
        consumed[pack] = (consumed[pack] ?? 0) + consumedUnits
      }
      const next = (state.researchProgress[techId] ?? 0) + consumedUnits
      if (next >= tech.cost) {
        state.researchProgress[techId] = 0
        state.techs.push(techId)
        researched.push(techId)
        slot.techId = undefined
        slot.status = 'idle'
      } else {
        state.researchProgress[techId] = next
        slot.status = 'running'
      }
    }
  }

  // 5.5 发射井：每个槽位并行装配火箭（火箭部件 ×100 → 火箭 ×1）
  for (const inst of state.buildings) {
    if (!inst.enabled || inst.type !== 'rocketSilo') continue
    const speed = (BUILDINGS.rocketSilo.speed ?? 1) * buildingLevelSpeed(inst) * ratio
    for (const slot of inst.slots) {
      if ((state.stock.rocketPart ?? 0) < ROCKET_PARTS) {
        slot.status = 'starved'
        slot.progress = 0
        continue
      }
      slot.progress += (speed * dt) / ROCKET_ASSEMBLY_SECONDS
      if (slot.progress >= 1) {
        if ((state.stock.rocketPart ?? 0) < ROCKET_PARTS) {
          slot.progress = 0
          slot.status = 'starved'
        } else {
          // 同样按整批结算，避免大 dt 下逐枚循环
          const count = Math.min(Math.floor(slot.progress), Math.floor((state.stock.rocketPart ?? 0) / ROCKET_PARTS))
          state.stock.rocketPart = (state.stock.rocketPart ?? 0) - count * ROCKET_PARTS
          state.rockets = (state.rockets ?? 0) + count
          consumed.rocketPart = (consumed.rocketPart ?? 0) + count * ROCKET_PARTS
          slot.progress -= count
          slot.status = 'running'
        }
      }
    }
  }

  // 累计产量
  let total = 0
  for (const v of Object.values(produced)) total += v ?? 0
  state.lifetimeProduced += total / 10000
  return { powerRatio: ratio, produced, consumed, researched }
}

const LAYER_PACK_IDS: Record<number, MaterialId[]> = {
  1: ['automationPack'],
  2: ['automationPack', 'logisticPack'],
  3: ['automationPack', 'logisticPack', 'chemicalPack'],
  4: ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack'],
  5: ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack', 'productionPack'],
  6: ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack', 'productionPack', 'utilityPack']
}

export function packsForLayer(layer: number): MaterialId[] {
  return LAYER_PACK_IDS[layer] ?? LAYER_PACK_IDS[1]!
}

/** 配给排序分：配方输入在各物品配给表中的排名之和，越小越优先 */
type PriorityRanks = Map<MaterialId, Map<string, number>>

function buildPriorityRanks(priority: Partial<Record<MaterialId, string[]>>): PriorityRanks {
  const ranks: PriorityRanks = new Map()
  for (const [material, order] of Object.entries(priority)) {
    const map = new Map<string, number>()
    order.forEach((recipeId, index) => map.set(recipeId, index))
    ranks.set(material as MaterialId, map)
  }
  return ranks
}

function recipePriorityScore(recipe: RecipeDef, ranks: PriorityRanks): number {
  let score = 0
  for (const [input] of recipeEntriesOf(recipe).inputs) {
    const order = ranks.get(input)
    if (!order) {
      score += 1000
      continue
    }
    score += order.get(recipe.id) ?? 1000
  }
  return score
}

/** 尝试完成一次产出 */
function tryProduce(
  state: PlanetFactory,
  inst: BuildingInstance,
  slot: Slot,
  recipe: RecipeDef,
  cap: number,
  produced: Partial<Record<MaterialId, number>>,
  consumed: Partial<Record<MaterialId, number>>,
  fluidLimit: number,
  now: number
): boolean {
  const entries = recipeEntriesOf(recipe)
  for (const [material, amount] of entries.inputs) {
    if (!hasInput(state, material, amount)) {
      clearStockLimitWait(slot)
      slot.status = 'starved'
      return false
    }
  }
  // 先判定产出是否放得下
  const outputs: Partial<Record<MaterialId, number>> = {}
  for (const [id, amount] of entries.outputs) outputs[id] = amount
  const productivityMods = inst.modules.filter(m => m === 'productivity').length
  const bonus = 1 + productivityMods * MODULE_PRODUCTIVITY_BONUS
  let randomOre: MaterialId | null = null
  if (recipe.randomOutput) {
    if (!slot.outputItem) slot.outputItem = pickRandom(recipe.randomOutput)
    randomOre = slot.outputItem!
    outputs[randomOre!] = 400 * bonus
  }
  for (const [id, amount] of Object.entries(outputs)) {
    if (inst.outputStockLimit !== undefined && !fitsOutputStockLimit(state, inst.outputStockLimit, id as MaterialId, amount)) {
      waitForStockLimit(slot, now)
      return false
    }
    if (!MATERIALS[id as MaterialId].fluid && (state.stock[id as MaterialId] ?? 0) + amount > cap) {
      clearStockLimitWait(slot)
      slot.status = 'blocked'
      return false
    }
    if (MATERIALS[id as MaterialId].fluid && (state.fluids[id as MaterialId] ?? 0) + amount > fluidLimit) {
      clearStockLimitWait(slot)
      slot.status = 'blocked'
      return false
    }
  }
  for (const [material, amount] of entries.inputs) {
    takeInput(state, material, amount)
    consumed[material] = (consumed[material] ?? 0) + amount
  }
  for (const [id, amount] of Object.entries(outputs)) {
    if (MATERIALS[id as MaterialId].fluid)
      state.fluids[id as MaterialId] = (state.fluids[id as MaterialId] ?? 0) + amount
    else state.stock[id as MaterialId] = (state.stock[id as MaterialId] ?? 0) + amount
    produced[id as MaterialId] = (produced[id as MaterialId] ?? 0) + amount
  }
  if (recipe.payloadOutput) {
    const id: PayloadId = recipe.payloadOutput
    state.payloads[id] = (state.payloads[id] ?? 0) + 1
  }
  if (recipe.equipmentOutput) {
    const id: EquipmentId = recipe.equipmentOutput
    state.equipment[id] = (state.equipment[id] ?? 0) + 1
  }
  if (recipe.suitOutput) {
    state.suit = recipe.suitOutput as SuitTier
  }
  if (randomOre) slot.outputItem = undefined
  return true
}

function pickRandom(pool: { pool: MaterialId[]; weights: number[] }): MaterialId {
  const total = pool.weights.reduce((a, b) => a + b, 0)
  let roll = Math.random() * total
  for (let i = 0; i < pool.pool.length; i++) {
    roll -= pool.weights[i]!
    if (roll <= 0) return pool.pool[i]!
  }
  return pool.pool[pool.pool.length - 1]!
}

/** 离线批量结算 */
export function simulateOffline(state: PlanetFactory, ctx: FactoryContext, seconds: number, step = 60): TickReport[] {
  const reports: TickReport[] = []
  let left = seconds
  while (left > 0) {
    const dt = Math.min(step, left)
    reports.push(tickFactory(state, { ...ctx, now: ctx.now + (seconds - left) }, dt))
    left -= dt
  }
  return reports
}

/** 可分配的配方列表，按建筑类别 */
export function availableRecipes(state: PlanetFactory, type: BuildingId): RecipeDef[] {
  const def = BUILDINGS[type]
  if (!def.categories.length) return []
  return RECIPES.filter(r => def.categories.includes(r.category) && isRecipeUnlocked(state, r.id))
}

/** 单类型的槽位总数上限检查 */
export function slotsUsage(state: PlanetFactory, type: BuildingId): number {
  return state.buildings.filter(b => b.type === type).reduce((a, b) => a + b.slots.length, 0)
}

export function exceedsSlotLimit(state: PlanetFactory, type: BuildingId): boolean {
  return slotsUsage(state, type) > MAX_SLOTS_PER_TYPE
}
