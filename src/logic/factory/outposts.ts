import type { MaterialId, TechId, PlanetFactory } from '@/types/factory'
import { MINEABLE } from '@/config/gameConfig'
import { MAX_OUTPOSTS, MINE_YIELD_PER_SLOT, ORE_PRESETS, TRANSPORT_SPEED } from '@/config/gameConfig'
import type { OrePresetKey } from './waves'

/** 同一恒星系内用轨道间隔估算距离，发射和预览共用。 */
export function flightPlan(home: number, position: number, bias: string) {
  const distance = 1000 + Math.abs(position - home) * 250
  const ores: MaterialId[] = ['coal', 'ironOre', 'copperOre', 'stone']
  const ore = OUTPOST_ORES.find(item => item === bias) ?? ores[(position - 1) % ores.length]!
  return { distance, ore, seconds: Math.ceil(distance / 100) }
}

export const COLONY_BUILDINGS = ['solarArray', 'electricFurnace', 'assembler', 'warehouse'] as const
export type ColonyAction =
  | { action: 'settle' }
  | { action: 'supply'; building: typeof COLONY_BUILDINGS[number] | null }
  | { action: 'build'; building: typeof COLONY_BUILDINGS[number] }
  | { action: 'recipe'; machine: string; recipe: string | null }
  | { action: 'route'; send: MaterialId | null; receive: MaterialId; keep: number; limit: number }

export interface Outpost {
  colony?: {
    factory: PlanetFactory
    supply?: typeof COLONY_BUILDINGS[number] | null
    send: MaterialId | null
    receive: MaterialId
    keep: number
    limit: number
    nextOutbound: boolean
  }
  site?: { systemKey: string; position: number; seconds: number; remaining: number }

  id: string
  name: string
  ore: MaterialId
  /** 矿井合计等级，即槽位数 */
  mineSlots: number
  paused?: boolean
  miningPaused?: boolean
  transportPaused?: boolean
  activeMines?: number
  warehouseLevel: number
  solarLevel: number
  /** 待运回的库存 */
  stock: number
  reserve: number
  reserveMax: number
  /** 分配给该航线的货船货舱容量 */
  cargo: number
  /** 航程距离 */
  distance: number
  shipment?: { material?: MaterialId; outbound?: boolean; cargo: number; capacity: number; remainingSeconds: number }
  deliveries?: { minute: number; amount: number }[]
}

export function createOutpost(name: string, ore: MaterialId, preset: OrePresetKey, distance = 20000): Outpost {
  const reserveMax = Math.round(ORE_PRESETS[preset].outpostReserve * (isOilOutpost(ore) ? 0.5 : 1))
  return {
    id: `op${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    name,
    ore,
    mineSlots: 0,
    warehouseLevel: 0,
    solarLevel: 0,
    stock: 0,
    reserve: reserveMax,
    reserveMax,
    cargo: 0,
    distance
  }
}

export const OUTPOST_UPGRADES = {
  mineSlots: { label: '矿井', cost: { ironPlate: 20, stone: 10 } },
  warehouseLevel: { label: '仓库', cost: { ironPlate: 50, stoneBrick: 20 } },
  solarLevel: { label: '太阳能', cost: { solarPanel: 10 } }
} as const

export type OutpostUpgrade = keyof typeof OUTPOST_UPGRADES

export function isOilOutpost(ore: MaterialId): boolean {
  return ore === 'crudeOil'
}

export const OUTPOST_BASE_POWER = 300
export const OUTPOST_MINE_POWER = 100
export const OUTPOST_SOLAR_POWER = 200

/** 前哨可用电力（kW） */
export function outpostPower(o: Outpost): number {
  return OUTPOST_BASE_POWER + o.solarLevel * OUTPOST_SOLAR_POWER
}

export type OutpostControl =
  | { action: 'paused' | 'miningPaused' | 'transportPaused'; value: boolean }
  | { action: 'activeMines'; value: number }
  | { action: 'remove'; facility: OutpostUpgrade; value: number }

/** 暂停不覆盖原有的开工数量。 */
export function workingMines(o: Outpost): number {
  return o.paused || o.miningPaused ? 0 : Math.min(o.activeMines ?? o.mineSlots, o.mineSlots)
}

/** 前哨矿井用电需求（kW） */
export function outpostPowerDemand(o: Outpost): number {
  return workingMines(o) * OUTPOST_MINE_POWER
}

/** 前哨供电满足率，0~1 */
export function outpostPowerRatio(o: Outpost): number {
  const demand = outpostPowerDemand(o)
  return demand <= 0 ? 1 : Math.max(0, Math.min(1, outpostPower(o) / demand))
}

export function outpostYieldRate(o: Outpost): number {
  if (o.mineSlots <= 0) return 0
  const ratio = o.reserveMax > 0 ? o.reserve / o.reserveMax : 1
  const efficiency = ratio > 0.4 ? 1 : ratio > 0.2 ? 0.5 : 0.2
  return MINE_YIELD_PER_SLOT * workingMines(o) * efficiency * outpostPowerRatio(o)
}

/** 一趟包含货船往返航程。 */
export function outpostTransportMultiplier(techs: readonly TechId[]): number {
  if (techs.includes('robotLogistics')) return 20
  if (techs.includes('advancedLogistics')) return 4
  return 1
}

export function outpostTripSeconds(o: Outpost, multiplier = 1): number {
  return Math.max(1, (2 * o.distance / (TRANSPORT_SPEED * multiplier)) * 60)
}

/** 单趟装货量受已分配货舱和前哨仓容限制。 */
export function outpostLoadCapacity(o: Outpost): number {
  return o.paused || o.transportPaused ? 0 : Math.min(o.cargo, outpostStockCap(o))
}

/** 近一小时入库量，按游戏时间的分钟桶汇总。 */
export function outpostDeliveredLastHour(o: Outpost, now: number): number {
  const minute = Math.floor(now / 60)
  return (o.deliveries ?? []).reduce((sum, delivery) =>
    delivery.minute > minute - 60 && delivery.minute <= minute ? sum + delivery.amount : sum, 0)
}

/** 前哨仓库容量，防止无限堆积 */
export function outpostStockCap(o: Outpost): number {
  return (o.warehouseLevel + 1) * 20000
}

/** 采矿、往返和卸货共用游戏时间；基地只接收有空位的货物。 */
export function tickOutpost(o: Outpost, dt: number, room: number, availableCargo: number, now: number, transportMultiplier = 1): number {
  if (o.site && o.site.remaining > 0) {
    const elapsed = Math.min(dt, o.site.remaining)
    o.site.remaining -= elapsed
    if (o.site.remaining > 0) return 0
    o.mineSlots = 1
    dt -= elapsed
  }
  const rate = outpostYieldRate(o)
  const mined = Math.min(rate * dt, o.reserve, Math.max(0, outpostStockCap(o) - o.stock))
  o.reserve -= mined
  o.stock += mined

  let delivered = 0
  const shipment = o.shipment
  if (shipment) {
    shipment.remainingSeconds = Math.max(0, shipment.remainingSeconds - dt)
    if (shipment.remainingSeconds > 0) return 0
    delivered = Math.min(shipment.cargo, Math.max(0, room))
    if (delivered > 0) {
      shipment.cargo -= delivered
      const minute = Math.floor(now / 60)
      const deliveries = o.deliveries ??= []
      while (deliveries.length && deliveries[0]!.minute <= minute - 60) deliveries.shift()
      const last = deliveries[deliveries.length - 1]
      if (last?.minute === minute) last.amount += delivered
      else deliveries.push({ minute, amount: delivered })
    }
    if (shipment.cargo <= 0) delete o.shipment
    return delivered
  }

  if (o.colony) return 0
  const capacity = Math.min(outpostLoadCapacity(o), availableCargo)
  if (capacity > 0 && o.stock > 0 && (o.stock >= capacity || o.reserve <= 0 || rate <= 0)) {
    const cargo = Math.min(capacity, o.stock)
    o.stock -= cargo
    o.shipment = { cargo, capacity, remainingSeconds: outpostTripSeconds(o, transportMultiplier) }
  }
  return 0
}

export { MAX_OUTPOSTS }

export const OUTPOST_ORES: MaterialId[] = [...MINEABLE.filter(ore => ore !== 'uraniumOre' && !isOilOutpost(ore)), 'crudeOil']
