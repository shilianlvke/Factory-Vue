import type { BuildingDef, BuildingId } from '@/types/factory'
import { getActiveContent } from '@/content/active'
import { liveArray, liveRecord } from '@/content/liveViews'

/**
 * 建筑定义由当前内容包提供。
 * baseCost 为 Lv1 新建成本；升到 Lv N 的成本为 baseCost × 1.35^(N-1)。
 */
export const BUILDINGS = liveRecord(() => getActiveContent().buildingMap) as Record<BuildingId, BuildingDef>

export const BUILDING_IDS = liveArray(() => getActiveContent().buildingIds) as BuildingId[]

/** 默认解锁的建筑 */
export const DEFAULT_BUILDINGS = liveArray(() => getActiveContent().defaultBuildings) as BuildingId[]

/** 可插模块的建筑 */
export const MODULE_BUILDINGS = liveArray(() => getActiveContent().moduleBuildings) as BuildingId[]

const CORE_BUILDING_GROUP: Record<string, string> = {
  mine: '采掘',
  waterPump: '采掘',
  oilWell: '采掘',
  stoneFurnace: '冶炼',
  electricFurnace: '冶炼',
  assembler: '制造',
  chemicalPlant: '制造',
  oilRefinery: '制造',
  centrifuge: '制造',
  salvager: '制造',
  boiler: '电力',
  solarArray: '电力',
  accumulatorBank: '电力',
  nuclearReactor: '电力',
  lab: '科研',
  turret: '军事',
  wall: '军事',
  radar: '军事',
  warehouse: '物流',
  logisticsTower: '物流',
  fluidTank: '物流',
  rocketSilo: '特殊',
  ventValve: '特殊'
}

/** 建筑类别，用于界面分组；模组新增建筑缺省归入“特殊” */
export const BUILDING_GROUP = liveRecord(() => {
  const out: Record<string, string> = {}
  for (const id of getActiveContent().buildingIds) out[id] = CORE_BUILDING_GROUP[id] ?? '特殊'
  return out
}) as Record<BuildingId, string>
