import type {
  BuildingId,
  BuildingPasteOptions,
  EquipmentId,
  FactoryAccount,
  FactoryTemplate,
  InfiniteResearchId,
  LaunchSelection,
  MaterialId,
  ModuleType,
  PowerFuel,
  PowerMachine,
  PowerSourceKey,
  TechId
} from '@/types/factory'
import type { CampaignContext } from './campaign'
import {
  createFactoryState,
  addBuilding,
  updateZone,
  applyConfigToBuildings,
  assignRecipe,
  batchBuildings,
  batchSetModules,
  batchSetOre,
  batchSetRecipe,
  batchUpgradeBuildings,
  buildBuildingsAt,
  createZone,
  deleteZone,
  layoutBuildings,
  moveBuilding,
  normalizePowerPriority,
  removeBuilding,
  setModuleCount,
  setOreSlot,
  setSlot,
  setOutputStockLimit,
  storageCap,
  swapBuildingGroups,
  swapBuildingPositions,
  upgradeBuilding,
  type BuildingBatchAction,
  type SlotConfigSnapshot
} from './engine'
import { shipCargoCapacity } from './ships'
import {
  BUILDINGS,
  MATERIALS,
  SHIP_COSTS,
  INFINITE_RESEARCH,
  TECH_MAP,
  RECIPE_MAP,
  SOLAR_SATELLITE_MAX_COUNT
} from '@/config/gameConfig'
import { COLONY_BUILDINGS, type ColonyAction, outpostStockCap, type OutpostControl, createOutpost, MAX_OUTPOSTS, OUTPOST_ORES, OUTPOST_UPGRADES, type OutpostUpgrade } from './outposts'
import {
  cancelAllOrders as cancelAllMarketOrders,
  cancelOrder as cancelMarketOrder,
  guildTrade as guildTradeMarket,
  placeOrder as placeMarketOrder,
  type OrderSide
} from './market'
import { createBattle, maxWave, stepBattle, waveHp } from './waves'
import { nextCycle, resetFactory, resetMarket } from './cycle'
import { activeCampaignQuestMap } from '@/logic/progression/runtime'
import { progressionBus } from '@/logic/progression/bus'
import { normalizeProgression } from '@/logic/progression/state'
import { applyReward, questStatus } from './campaign'
import { normalizeCampaignAnchorAccount } from './campaignProgress'
import {
  blueprintPrice,
  BLUEPRINT_TOTAL,
  COUNCIL_REP_PER_DARK_MATTER,
  createEvent,
  EVENT_COOLDOWN_SECONDS,
  EVENT_MAX_ACTIVE,
  FACTION_OTHERS,
  halfRep,
  hasCombatShip,
  type FreeFleetEvent,
  type FreeFleetEventType
} from './factions'
import { addFactionRepAccount, repOfAccount, settleWaveAccount } from './account'
import { productionWindowOf } from './diagnostics'
import { equipAccount, unequipAccount } from './equipment'

/**
 * 工厂账户的可变更操作。
 *
 * 所有函数只操作 `FactoryAccount`，由 `core/commands.ts` 与 Pinia action 共用，
 * 保证单机与联机走同一套校验/副作用。
 */

export const grantMaterialsAccount = (
  account: FactoryAccount,
  materials: Partial<Record<MaterialId, number>>
): void => {
  const cap = storageCap(account.factory)
  for (const [k, v] of Object.entries(materials)) {
    const id = k as MaterialId
    account.factory.stock[id] = Math.min(cap, (account.factory.stock[id] ?? 0) + (v as number))
  }
}

export const buildShipAccount = (account: FactoryAccount, name: string): boolean => {
  return buildShipBatchAccount(account, name, 1)
}

/** 批量建造舰船：一次性校验并扣除全部组件 */
export const buildShipBatchAccount = (account: FactoryAccount, name: string, count = 1): boolean => {
  const def = SHIP_COSTS[name]
  const amount = count
  if (!def || !Number.isSafeInteger(amount) || amount < 1) return false
  if (name === '太阳能卫星' && (account.ships[name] ?? 0) + amount > SOLAR_SATELLITE_MAX_COUNT) return false
  const parts: Partial<Record<MaterialId, number>> = {
    hullFrame: def.hull * amount,
    thrusterAssembly: def.thruster * amount,
    weaponAssembly: def.weapon * amount,
    shieldAssembly: def.shield * amount
  }
  for (const [k, v] of Object.entries(parts)) {
    if ((account.factory.stock[k as MaterialId] ?? 0) < (v as number)) return false
  }
  for (const [k, v] of Object.entries(parts)) {
    account.factory.stock[k as MaterialId] = (account.factory.stock[k as MaterialId] ?? 0) - (v as number)
  }
  account.ships[name] = (account.ships[name] ?? 0) + amount
  return true
}

/** 拆除舰船，返还 50% 组件 */
export const dismantleShipAccount = (account: FactoryAccount, name: string, count = 1): boolean => {
  const def = SHIP_COSTS[name]
  if (!def) return false
  const have = account.ships[name] ?? 0
  const amount = count
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > have) return false
  const reservedCargo = account.outposts.reduce((sum, op) => sum + (op.shipment?.capacity ?? 0), 0)
  if (def.cargo > 0 && shipCargoCapacity(account.ships) - def.cargo * amount < reservedCargo) return false
  account.ships[name] = have - amount
  if (account.ships[name] <= 0) delete account.ships[name]
  if (def.cargo > 0) clampOutpostCargo(account)
  const cap = storageCap(account.factory)
  const refund: Partial<Record<MaterialId, number>> = {
    hullFrame: Math.floor(def.hull * amount * 0.5),
    thrusterAssembly: Math.floor(def.thruster * amount * 0.5),
    weaponAssembly: Math.floor(def.weapon * amount * 0.5),
    shieldAssembly: Math.floor(def.shield * amount * 0.5)
  }
  for (const [k, v] of Object.entries(refund)) {
    if ((v as number) <= 0) continue
    const id = k as MaterialId
    account.factory.stock[id] = Math.min(cap, (account.factory.stock[id] ?? 0) + (v as number))
  }
  return true
}

export const colonizeAccount = (account: FactoryAccount, name: string, ore: MaterialId, site?: { systemKey: string; position: number; seconds: number; distance: number }): boolean => {
  if (!OUTPOST_ORES.includes(ore) || account.outposts.length >= MAX_OUTPOSTS) return false
  if ((account.ships['殖民船'] ?? 0) < 1) return false
  const fleet = { ...account.ships, 殖民船: (account.ships['殖民船'] ?? 0) - 1 }
  if (site && shipCargoCapacity(fleet) < account.outposts.reduce((sum, op) => sum + Math.max(op.cargo, op.shipment?.capacity ?? 0), 0)) return false
  account.ships['殖民船'] = (account.ships['殖民船'] ?? 0) - 1
  const op = createOutpost(name, ore, account.preset, site?.distance)
  if (site) {
    op.site = { systemKey: site.systemKey, position: site.position, seconds: site.seconds, remaining: site.seconds }
    const free = shipCargoCapacity(fleet) - account.outposts.reduce((sum, item) => sum + item.cargo, 0)
    op.cargo = Math.min(30, free)
  }
  account.outposts.push(op)
  clampOutpostCargo(account)
  return true
}

/** 殖民船消耗后重新压紧各前哨的运力分配，避免总分配超过舰队货舱 */
const clampOutpostCargo = (account: FactoryAccount): void => {
  let remaining = shipCargoCapacity(account.ships)
  for (const op of account.outposts) {
    op.cargo = Math.max(0, Math.min(op.cargo, remaining))
    remaining -= op.cargo
  }
}

function upgradeOutpost(account: FactoryAccount, id: string, upgrade: OutpostUpgrade, levels: number): boolean {
  const op = account.outposts.find(outpost => outpost.id === id)
  if (!op || !Number.isSafeInteger(levels) || levels < 1 || !Number.isSafeInteger(op[upgrade] + levels)) return false
  const costs = Object.entries(OUTPOST_UPGRADES[upgrade].cost) as [MaterialId, number][]
  if (!costs.every(([material, count]) => (account.factory.stock[material] ?? 0) >= count * levels)) return false
  for (const [material, count] of costs) {
    account.factory.stock[material] = (account.factory.stock[material] ?? 0) - count * levels
  }
  op[upgrade] += levels
  return true
}

export const buildOutpostMineAccount = (account: FactoryAccount, id: string, levels = 1): boolean =>
  upgradeOutpost(account, id, 'mineSlots', levels)

export const buildOutpostWarehouseAccount = (account: FactoryAccount, id: string, levels = 1): boolean =>
  upgradeOutpost(account, id, 'warehouseLevel', levels)

export const buildOutpostSolarAccount = (account: FactoryAccount, id: string, levels = 1): boolean =>
  upgradeOutpost(account, id, 'solarLevel', levels)

/** 前哨建造投入的 50% 返还 */
export const outpostRefund = (op: {
  mineSlots: number
  warehouseLevel: number
  solarLevel: number
}): Partial<Record<MaterialId, number>> => {
  return {
    ironPlate: Math.floor(op.mineSlots * 20 * 0.5 + op.warehouseLevel * 50 * 0.5),
    stone: Math.floor(op.mineSlots * 10 * 0.5),
    stoneBrick: Math.floor(op.warehouseLevel * 20 * 0.5),
    solarPanel: Math.floor(op.solarLevel * 10 * 0.5)
  }
}

/** 退料和设施数量必须一起结算，避免仓满时损失建材。 */
function refundFacilities(account: FactoryAccount, facilities: Parameters<typeof outpostRefund>[0]): boolean {
  const refund = Object.entries(outpostRefund(facilities)) as [MaterialId, number][]
  const cap = storageCap(account.factory)
  const stock = account.factory.stock
  if (refund.some(([id, amount]) => amount > 0 && (stock[id] ?? 0) + amount > cap)) return false
  for (const [id, amount] of refund) if (amount) stock[id] = (stock[id] ?? 0) + amount
  return true
}

/** 校验开工数量、仓容和拆除数量后再变更前哨。 */
export function controlOutpost(account: FactoryAccount, id: string, control: OutpostControl): string | undefined {
  const op = account.outposts.find(item => item.id === id)
  if (!op || !control) return '前哨不存在'
  const { action, value } = control
  if (action === 'paused' || action === 'miningPaused' || action === 'transportPaused') {
    if (typeof value !== 'boolean') return '无效的开关状态'
    op[action] = value
    return
  }
  if (action === 'activeMines') {
    if (!Number.isSafeInteger(value) || value < 0 || value > op.mineSlots) return '开工数超出矿井数量'
    op.activeMines = value === op.mineSlots ? undefined : value
    return
  }
  if (control.action !== 'remove' || !Object.prototype.hasOwnProperty.call(OUTPOST_UPGRADES, control.facility)) return '无效设施'
  const key = control.facility
  const count = control.value
  if (!Number.isSafeInteger(count) || count < 1 || count > op[key]) return '拆除数量超出可用数量'
  if (key === 'warehouseLevel') {
    const excess = op.stock - outpostStockCap({ ...op, warehouseLevel: op.warehouseLevel - count })
    if (excess > 0) return `请先运走 ${Math.ceil(excess)} 单位库存`
  }
  const parts = { mineSlots: 0, warehouseLevel: 0, solarLevel: 0 }
  parts[key] = count
  if (!refundFacilities(account, parts)) return '基地仓库没有足够空间接收返还材料'
  op[key] -= count
  if ((op.activeMines ?? 0) >= op.mineSlots) op.activeMines = undefined
}

export const deleteOutpostAccount = (account: FactoryAccount, id: string): boolean => {
  const index = account.outposts.findIndex(o => o.id === id)
  if (index < 0) return false
  const op = account.outposts[index]!
  if (op.colony || (op.site && op.shipment) || !refundFacilities(account, op)) return false
  account.outposts.splice(index, 1)
  clampOutpostCargo(account)
  return true
}

export const assignCargoAccount = (account: FactoryAccount, id: string, cargo: number): boolean => {
  const op = account.outposts.find(o => o.id === id)
  if (!op || !Number.isSafeInteger(cargo) || cargo < 0) return false
  const used = account.outposts.filter(o => o.id !== id).reduce((a, o) => a + o.cargo, 0)
  const totalCargo = shipCargoCapacity(account.ships)
  op.cargo = Math.max(0, Math.min(cargo, totalCargo - used))
  return true
}

export const buildBuildingAccount = (account: FactoryAccount, type: BuildingId, level = 1, x?: number, y?: number) => {
  if (!BUILDINGS[type]) return null
  return addBuilding(account.factory, type, level, x, y)
}

export const buildBuildingsAtAccount = (
  account: FactoryAccount,
  type: BuildingId,
  cells: Array<{ x: number; y: number }>,
  level = 1
) => {
  if (!BUILDINGS[type]) return { built: 0, skipped: cells.length }
  return buildBuildingsAt(account.factory, type, cells, level)
}

export const moveBuildingAccount = (account: FactoryAccount, instanceId: string, x: number, y: number): boolean =>
  moveBuilding(account.factory, instanceId, x, y)

export const swapBuildingsAccount = (account: FactoryAccount, firstId: string, secondId: string): boolean =>
  swapBuildingPositions(account.factory, firstId, secondId)

export const layoutBuildingsAccount = (
  account: FactoryAccount,
  placements: Array<{ instanceId: string; x: number; y: number }>
): boolean => layoutBuildings(account.factory, placements)

export const batchBuildingsAccount = (account: FactoryAccount, ids: string[], action: BuildingBatchAction): number =>
  batchBuildings(account.factory, ids, action)

export const applyConfigToBuildingsAccount = (
  account: FactoryAccount,
  ids: string[],
  type: BuildingId,
  slots: SlotConfigSnapshot[],
  options?: BuildingPasteOptions
) => applyConfigToBuildings(account.factory, ids, type, slots, options)

export const batchUpgradeBuildingsAccount = (account: FactoryAccount, ids: string[], max = false) => {
  const first = batchUpgradeBuildings(account.factory, ids)
  if (max && first.buildings > 0) {
    while (batchUpgradeBuildings(account.factory, ids).buildings > 0) {
      // 每轮沿用引擎的材料和等级上限校验。
    }
  }
  return first
}

export const batchSetRecipeAccount = (
  account: FactoryAccount,
  ids: string[],
  recipeId: string,
  slotMode: 'all' | 'empty'
) => batchSetRecipe(account.factory, ids, recipeId, slotMode)

export const batchSetOreAccount = (account: FactoryAccount, ids: string[], ore: MaterialId | null) =>
  batchSetOre(account.factory, ids, ore)

export const batchSetModulesAccount = (account: FactoryAccount, ids: string[], type: ModuleType, count: number) =>
  batchSetModules(account.factory, ids, type, count)

export const swapBuildingGroupsAccount = (
  account: FactoryAccount,
  placements: Array<{ instanceId: string; x: number; y: number }>
) => swapBuildingGroups(account.factory, placements)

export const createZoneAccount = (
  account: FactoryAccount,
  cells: string[],
  name: string,
  color: string,
  icon?: string,
  mergeInto?: string
) => createZone(account.factory, cells, name, color, icon, mergeInto)

export const updateZoneAccount = (account: FactoryAccount, id: string, change: Parameters<typeof updateZone>[2]) =>
  updateZone(account.factory, id, change)

export const deleteZoneAccount = (account: FactoryAccount, zoneId: string) => deleteZone(account.factory, zoneId)

export const upgradeBuildingAccount = (account: FactoryAccount, instanceId: string) =>
  upgradeBuilding(account.factory, instanceId)

export const demolishBuildingAccount = (account: FactoryAccount, instanceId: string) =>
  removeBuilding(account.factory, instanceId)

export const assignRecipeAccount = (account: FactoryAccount, instanceId: string, recipeId: string, count: number) =>
  assignRecipe(account.factory, instanceId, recipeId, count)

export const assignOreAccount = (
  account: FactoryAccount,
  instanceId: string,
  slotIndex: number,
  ore: MaterialId | null
) => setOreSlot(account.factory, instanceId, slotIndex, ore)

/** 设置指定机器的产物库存上限。 */
export const setOutputStockLimitAccount = (account: FactoryAccount, instanceId: string, limit: number | null) =>
  setOutputStockLimit(account.factory, instanceId, limit)

export const setSlotAccount = (
  account: FactoryAccount,
  instanceId: string,
  slotIndex: number,
  recipeId: string | null
) => setSlot(account.factory, instanceId, slotIndex, recipeId)

export const setModuleAccount = (account: FactoryAccount, instanceId: string, type: ModuleType, count: number) =>
  setModuleCount(account.factory, instanceId, type, count)

/** 给火电/核电槽位安装或移除蒸汽机/汽轮机 */
export const setPowerMachineAccount = (
  account: FactoryAccount,
  instanceId: string,
  slotIndex: number,
  machine: PowerMachine | null
): boolean => {
  const inst = account.factory.buildings.find(b => b.id === instanceId)
  const def = inst ? BUILDINGS[inst.type] : undefined
  const slot = inst?.slots[slotIndex]
  if (!inst || !def?.powerSlots || !slot) return false
  if (machine && machine !== def.powerSlots) return false
  slot.powerMachine = machine ?? undefined
  slot.recipeId = null
  slot.status = 'idle'
  if (inst.type === 'boiler' && !inst.fuelType) inst.fuelType = 'coal'
  inst.powerConfigured = true
  return true
}

/** 切换火力发电厂燃料 */
export const setPowerFuelAccount = (account: FactoryAccount, instanceId: string, fuel: PowerFuel): boolean => {
  const inst = account.factory.buildings.find(b => b.id === instanceId)
  if (!inst) return false
  const def = BUILDINGS[inst.type]
  if (!def?.powerFuels?.includes(fuel)) return false
  inst.fuelType = fuel
  return true
}

/** 设置供电优先顺序 */
export const setPowerPriorityAccount = (account: FactoryAccount, order: PowerSourceKey[]): boolean => {
  const valid: PowerSourceKey[] = ['solar', 'thermal', 'nuclear']
  if (order.length !== valid.length) return false
  if (new Set(order).size !== valid.length) return false
  if (!order.every(item => valid.includes(item))) return false
  account.factory.powerPriority = normalizePowerPriority(order)
  return true
}

export const bindTechAccount = (
  account: FactoryAccount,
  instanceId: string,
  slotIndex: number,
  techId: TechId | null
): boolean => {
  const inst = account.factory.buildings.find(b => b.id === instanceId)
  const slot = inst?.slots[slotIndex]
  if (!slot) return false
  slot.techId = techId ?? undefined
  slot.status = techId ? 'running' : 'idle'
  return true
}

export const toggleBuildingAccount = (account: FactoryAccount, instanceId: string): boolean => {
  const inst = account.factory.buildings.find(b => b.id === instanceId)
  if (!inst) return false
  inst.enabled = !inst.enabled
  return true
}

/** 建筑卡片批量操作：清空同类型全部槽位 / 全部启用 / 全部停用 */
export const batchBuildingAccount = (
  account: FactoryAccount,
  type: BuildingId,
  action: 'clearSlots' | 'enable' | 'disable'
): boolean => {
  const list = account.factory.buildings.filter(building => building.type === type)
  if (list.length === 0) return false
  for (const inst of list) {
    if (action === 'enable') {
      inst.enabled = true
      continue
    }
    if (action === 'disable') {
      inst.enabled = false
      continue
    }
    for (const slot of inst.slots) {
      if (slot.techId) delete account.factory.researchProgress[slot.techId]
      slot.recipeId = null
      slot.powerMachine = undefined
      slot.techId = undefined
      slot.outputItem = undefined
      slot.progress = 0
      slot.productivityCarry = 0
      slot.status = 'idle'
    }
  }
  return true
}

export const toggleCoalAccount = (account: FactoryAccount, instanceId: string): boolean => {
  const inst = account.factory.buildings.find(b => b.id === instanceId)
  if (!inst) return false
  const def = BUILDINGS[inst.type]
  if (!def.canElectrify) return false
  inst.coalMode = !inst.coalMode
  return true
}

/* -------------------------------- 装备 -------------------------------- */
export const equipEquipmentAccount = (account: FactoryAccount, equipmentId: EquipmentId): boolean =>
  equipAccount(account.factory, equipmentId)

export const unequipEquipmentAccount = (account: FactoryAccount, equippedId: string): boolean =>
  unequipAccount(account.factory, equippedId)

/* ------------------------------ 产线模板 ------------------------------ */
export const saveTemplateAccount = (account: FactoryAccount, name: string): { ok: boolean; reason?: string } => {
  const entries = account.factory.buildings
    .filter(inst => inst.type !== 'lab')
    .map(inst => ({ buildingType: inst.type, recipes: inst.slots.map(slot => slot.recipeId) }))
  if (entries.length === 0) return { ok: false, reason: '没有可保存的生产建筑' }
  const templates = account.factory.templates ?? []
  if (templates.length >= 5) return { ok: false, reason: '最多保存 5 套模板' }
  const template: FactoryTemplate = {
    id: `tpl_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: name.trim().slice(0, 20) || `模板 ${templates.length + 1}`,
    entries
  }
  account.factory.templates = [...templates, template]
  return { ok: true }
}

export const applyTemplateAccount = (account: FactoryAccount, id: string): boolean => {
  const template = (account.factory.templates ?? []).find(item => item.id === id)
  if (!template) return false
  const counters = new Map<BuildingId, number>()
  for (const entry of template.entries) {
    const index = counters.get(entry.buildingType) ?? 0
    counters.set(entry.buildingType, index + 1)
    const instances = account.factory.buildings.filter(inst => inst.type === entry.buildingType && inst.type !== 'lab')
    const inst = instances[index]
    if (!inst) continue
    inst.slots.forEach((_, slotIndex) => {
      setSlotAccount(account, inst.id, slotIndex, entry.recipes[slotIndex] ?? null)
    })
  }
  return true
}

export const deleteTemplateAccount = (account: FactoryAccount, id: string): boolean => {
  const templates = account.factory.templates ?? []
  const index = templates.findIndex(item => item.id === id)
  if (index < 0) return false
  templates.splice(index, 1)
  return true
}

export const placeMarketOrderAccount = (
  account: FactoryAccount,
  side: OrderSide,
  material: MaterialId,
  price: number,
  amount: number,
  expiresIn?: number
) => placeMarketOrder(account.market, account.factory, side, material, price, amount, account.lastTickAt, expiresIn)

export const guildTradeAccount = (account: FactoryAccount, side: OrderSide, material: MaterialId, amount: number) =>
  guildTradeMarket(account.market, account.factory, side, material, amount, account.lastTickAt)

export const cancelMarketOrderAccount = (account: FactoryAccount, orderId: string) =>
  cancelMarketOrder(account.market, account.factory, orderId)

export const cancelAllMarketOrdersAccount = (account: FactoryAccount) =>
  cancelAllMarketOrders(account.market, account.factory)

/** 设置某物品的消费配方顺序（只保留真实消费该物品的配方） */
export const setPriorityAccount = (account: FactoryAccount, material: MaterialId, recipeIds: string[]): boolean => {
  const valid = recipeIds.filter(id => {
    const recipe = RECIPE_MAP[id]
    return Boolean(recipe && (recipe.inputs[material] ?? 0) > 0)
  })
  if (valid.length === 0) return false
  account.factory.priority = { ...(account.factory.priority ?? {}), [material]: valid }
  return true
}

export const campaignContextOf = (account: FactoryAccount): CampaignContext => ({
  factory: account.factory,
  clearCounts: account.wave.clearCounts,
  outposts: account.outposts.length,
  routeCapacity: account.outposts.reduce((a, o) => a + o.cargo, 0),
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
})

export const claimQuestRewardAccount = (account: FactoryAccount, questId: string): boolean => {
  normalizeCampaignAnchorAccount(account)
  const quest = activeCampaignQuestMap().get(questId)
  if (!quest || account.campaignClaimed.includes(questId)) return false
  // 只允许领取当前锚点，且必须已达成；未来任务即使 complete 也不能领
  if (account.campaignAnchorId !== questId) return false
  const ctx = campaignContextOf(account)
  if (questStatus(quest, ctx, new Set(account.campaignClaimed)) !== 'ready') return false
  const rewardAccount = { ships: account.ships, darkMatter: account.darkMatter }
  applyReward(quest.reward, account.factory, rewardAccount)
  account.ships = rewardAccount.ships
  account.darkMatter = rewardAccount.darkMatter
  account.campaignClaimed.push(questId)
  account.campaignReady = account.campaignReady.filter(id => id !== questId)
  if (account.campaignReadyHash) delete account.campaignReadyHash[questId]
  normalizeCampaignAnchorAccount(account)
  normalizeProgression(account)
  return true
}

export const buyBlueprintAccount = (account: FactoryAccount): { ok: boolean; price?: number; reason?: string } => {
  const price = blueprintPrice(repOfAccount(account, 'deepCouncil'))
  if (account.blueprintsPurchased >= BLUEPRINT_TOTAL) return { ok: false, reason: '蓝图已售罄' }
  if (account.darkMatter < price) return { ok: false, reason: '暗物质不足' }
  account.darkMatter -= price
  account.blueprintsPurchased += 1
  account.factory.stock.damagedBlueprint = (account.factory.stock.damagedBlueprint ?? 0) + 1
  addFactionRepAccount(account, 'deepCouncil', Math.floor(price / COUNCIL_REP_PER_DARK_MATTER))
  return { ok: true, price }
}

export const useBlueprintAccount = (account: FactoryAccount, techId: TechId): boolean => {
  if ((account.factory.stock.damagedBlueprint ?? 0) < 1) return false
  const tech = TECH_MAP[techId]
  if (!tech || account.factory.techs.includes(techId)) return false
  if (!tech.requires.every(r => account.factory.techs.includes(r))) return false
  account.factory.stock.damagedBlueprint = (account.factory.stock.damagedBlueprint ?? 0) - 1
  account.factory.techs.push(techId)
  return true
}

export const startEventAccount = (
  account: FactoryAccount,
  type: FreeFleetEventType
): { ok: boolean; reason?: string } => {
  if (account.freeFleetEvents.length >= EVENT_MAX_ACTIVE) return { ok: false, reason: '同时最多 3 个事件' }
  if (account.lastTickAt < account.eventCooldownUntil) return { ok: false, reason: '领取冷却中' }
  if ((type === 'caravan' || type === 'raid') && !hasCombatShip(account.ships)) {
    return { ok: false, reason: '需要战斗舰' }
  }
  account.eventCooldownUntil = account.lastTickAt + EVENT_COOLDOWN_SECONDS
  const ev = createEvent(type, account.lastTickAt)
  if (type === 'raid') {
    grantEventRewardAccount(account, ev)
    return { ok: true }
  }
  account.freeFleetEvents.push(ev)
  return { ok: true }
}

export const claimEventAccount = (account: FactoryAccount, id: string): boolean => {
  const idx = account.freeFleetEvents.findIndex(e => e.id === id)
  if (idx < 0) return false
  const ev = account.freeFleetEvents[idx]!
  if (account.lastTickAt < ev.doneAt) return false
  account.freeFleetEvents.splice(idx, 1)
  grantEventRewardAccount(account, ev)
  return true
}

export const grantEventRewardAccount = (account: FactoryAccount, ev: FreeFleetEvent): void => {
  const bonus = 1 + repOfAccount(account, 'freeFleet') / 100
  for (const [k, v] of Object.entries(ev.reward)) {
    const id = k as MaterialId
    account.factory.stock[id] = (account.factory.stock[id] ?? 0) + Math.round((v as number) * bonus)
  }
  addFactionRepAccount(account, 'freeFleet', ev.repDelta)
}

export const launchRocketAccount = (
  account: FactoryAccount,
  selection: LaunchSelection
): { ok: boolean; reason?: string } => {
  const factory = account.factory
  if ((factory.rockets ?? 0) < 1) return { ok: false, reason: '缺少火箭，需在发射井装配' }
  if ((factory.payloads.seedPod ?? 0) < 1) return { ok: false, reason: '缺少种子舱' }
  if (factory.buildings.length <= 20) account.achStats.minimalLaunch = true
  const carryDataCore =
    Boolean(selection.tech) && factory.techs.includes(selection.tech!) && (factory.payloads.dataCore ?? 0) >= 1
  const carryIndustrial =
    Boolean(selection.buildingInstanceId) &&
    factory.buildings.some(b => b.id === selection.buildingInstanceId) &&
    (factory.payloads.industrialSeed ?? 0) >= 1
  const carryCargoPod = (factory.payloads.cargoPod ?? 0) >= 1
  progressionBus.emit({
    type: 'factory.launch',
    account,
    launches: account.cycle.launchCount + 1,
    buildings: factory.buildings.length
  })
  resetMarket(account.market, factory)
  const next = nextCycle(account.cycle.cycle)
  account.factory = resetFactory(factory, account.preset, next, carryCargoPod, {
    tech: carryDataCore ? selection.tech : undefined,
    buildingInstanceId: carryIndustrial ? selection.buildingInstanceId : undefined
  })
  account.outposts = []
  account.wave = { clearCounts: {}, cooldownUntil: {}, dailyKey: '', battle: null, lastResult: null }
  account.campaignClaimed = []
  account.campaignReady = []
  account.campaignReadyHash = {}
  account.campaignSkipped = []
  account.campaignAnchorId = undefined
  account.campaignAnchorChapter = undefined
  account.campaignAnchorOrder = undefined
  normalizeCampaignAnchorAccount(account)
  normalizeProgression(account)
  account.freeFleetEvents = []
  account.eventCooldownUntil = 0
  for (const id of FACTION_OTHERS) account.factionRep[id] = halfRep(account.factionRep[id] ?? 0)
  account.cycle.cycle = next
  account.cycle.launchCount += 1
  productionWindowOf(account).reset()
  return { ok: true }
}

export const waveCapAccount = (account: FactoryAccount): number => maxWave(account.factory)

export const previewHpAccount = (account: FactoryAccount, n: number): number => waveHp(n, 1, account.cycle.cycle)

export const waveCooldownLeftAccount = (account: FactoryAccount, n: number): number =>
  Math.max(0, (account.wave.cooldownUntil[n] ?? 0) - Date.now())

/** 在线自动锈群攻击选择：优先挑战已通关最高波次的下一波，跳过冷却中的波次 */
export const nextAutoWaveAccount = (account: FactoryAccount): number | null => {
  if (account.wave.battle && !account.wave.battle.finished) return null
  const cap = waveCapAccount(account)
  if (cap < 1) return null
  let cleared = 0
  for (const [wave, count] of Object.entries(account.wave.clearCounts)) {
    const n = Number(wave)
    if (Number.isFinite(n) && n <= cap && count > 0) cleared = Math.max(cleared, n)
  }
  const preferred = Math.min(cap, Math.max(1, cleared + 1))
  const forward = Array.from({ length: cap - preferred + 1 }, (_, index) => preferred + index)
  const wrap = Array.from({ length: preferred - 1 }, (_, index) => index + 1)
  for (const wave of [...forward, ...wrap]) {
    if (waveCooldownLeftAccount(account, wave) <= 0) return wave
  }
  return null
}

export const startWaveAccount = (account: FactoryAccount, n: number, overload = false): boolean => {
  if (account.wave.battle && !account.wave.battle.finished) return false
  if (n > waveCapAccount(account)) return false
  if (waveCooldownLeftAccount(account, n) > 0) return false
  account.wave.battle = createBattle(account.factory, n, account.cycle.cycle, overload)
  account.wave.lastResult = null
  return true
}

export const autoWaveAccount = (account: FactoryAccount, n: number): boolean => {
  if (!startWaveAccount(account, n, false)) return false
  const battle = account.wave.battle
  if (!battle) return false
  let guard = 0
  while (!battle.finished && guard < 100000) {
    stepBattle(account.factory, battle, 1)
    guard++
  }
  if (!battle.finished) return false
  settleWaveAccount(account, 0.8)
  return true
}

export const abandonWaveAccount = (account: FactoryAccount): void => {
  const battle = account.wave.battle
  if (!battle) return
  battle.finished = true
  battle.won = false
  settleWaveAccount(account)
}

export const startResearchAccount = (account: FactoryAccount, techId: TechId): boolean => {
  const tech = TECH_MAP[techId]
  if (!tech || account.factory.techs.includes(techId)) return false
  if (!tech.requires.every(r => account.factory.techs.includes(r))) return false
  for (const inst of account.factory.buildings) {
    if (inst.type !== 'lab' || !inst.enabled) continue
    const index = inst.slots.findIndex(s => !s.techId)
    if (index >= 0) return bindTechAccount(account, inst.id, index, techId)
  }
  return false
}

export const cancelResearchAccount = (account: FactoryAccount, instanceId: string, slotIndex: number): boolean => {
  const inst = account.factory.buildings.find(b => b.id === instanceId)
  const slot = inst?.slots[slotIndex]
  if (!slot) return false
  const techId = slot.techId
  const cancelled = bindTechAccount(account, instanceId, slotIndex, null)
  if (cancelled && techId) delete account.factory.researchProgress[techId]
  return cancelled
}

export const buyInfiniteAccount = (account: FactoryAccount, id: InfiniteResearchId): boolean => {
  const meta = INFINITE_RESEARCH.find(x => x.id === id)
  if (!meta) return false
  const level = account.factory.infiniteResearch[id]
  const cost = Math.round(meta.baseCost * Math.pow(meta.growth, level))
  const packs: MaterialId[] = [
    'automationPack',
    'logisticPack',
    'chemicalPack',
    'militaryPack',
    'productionPack',
    'utilityPack'
  ]
  for (const p of packs) {
    if ((account.factory.stock[p] ?? 0) < cost) return false
  }
  for (const p of packs) account.factory.stock[p] = (account.factory.stock[p] ?? 0) - cost
  account.factory.infiniteResearch[id] = level + 1
  return true
}


/** 殖民地只使用本地仓库建造，母星补给必须先走运输。 */
export function manageColony(account: FactoryAccount, id: string, task: ColonyAction): string | undefined {
  const op = account.outposts.find(item => item.id === id)
  if (!op?.site || op.site.remaining || !task) return '请先完成着陆'
  if (task.action === 'settle') {
    if (op.colony) return '已建立殖民地'
    if ((account.ships['殖民船'] ?? 0) < 1) return '升级需要一艘殖民船'
    const fleet = { ...account.ships, 殖民船: (account.ships['殖民船'] ?? 0) - 1 }
    if (shipCargoCapacity(fleet) < account.outposts.reduce((n, item) => n + Math.max(item.cargo, item.shipment?.capacity ?? 0), 0))
      return '请先减少航线运力分配或等待卸货'
    const factory = createFactoryState(account.preset)
    factory.stock = {}
    factory.oreReserve = {}
    factory.oreReserveMax = {}
    factory.techs = [...account.factory.techs]
    account.ships['殖民船'] = fleet.殖民船
    op.colony = { factory, send: null, receive: op.ore, keep: 0, limit: 500, nextOutbound: true }
    return
  }
  const colony = op.colony
  if (!colony) return '请先升级为殖民地'
  const local = colony.factory
  if (task.action === 'supply' && (task.building === null || COLONY_BUILDINGS.includes(task.building))) {
    colony.supply = task.building
    colony.nextOutbound = true
    return
  }
  if (task.action === 'build' && COLONY_BUILDINGS.includes(task.building)) {
    if (!addBuilding(local, task.building)) return '当地材料不足、科技未解锁或空间不足'
    if (colony.supply === task.building) colony.supply = null
    return
  }
  if (task.action === 'recipe' && (task.recipe === null || typeof task.recipe === 'string')) {
    if (task.recipe !== null && !Object.keys(RECIPE_MAP).includes(task.recipe)) return '未知配方'
    return setSlot(local, task.machine, 0, task.recipe) ? undefined : '无法设置配方'
  }
  if (task.action === 'route') {
    const valid = (m: MaterialId) => typeof m === 'string' && Object.keys(MATERIALS).includes(m) && !MATERIALS[m].fluid
    if ((task.send !== null && !valid(task.send)) || (task.receive !== op.ore && !valid(task.receive)) ||
      task.send === task.receive || !Number.isSafeInteger(task.keep) || task.keep < 0 ||
      !Number.isSafeInteger(task.limit) || task.limit < 1) return '请检查货物、保留量和补给上限'
    Object.assign(colony, { send: task.send, receive: task.receive, keep: task.keep, limit: task.limit, nextOutbound: true })
    return
  }
  return '无效操作'
}
