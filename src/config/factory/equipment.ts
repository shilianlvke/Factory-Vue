import type { EquipmentId, SuitTier } from '@/types/factory'
import { getActiveContent } from '@/content/active'
import { liveArray, liveRecord } from '@/content/liveViews'

/** 工程服网格尺寸（§11.1） */
export const SUIT_GRID = liveRecord(() => getActiveContent().suitGrid) as Record<
  SuitTier,
  { width: number; height: number }
>

export interface EquipmentMeta {
  id: EquipmentId
  name: string
  description: string
  width: number
  height: number
  /** 个人电网：正数为发电 kW，负数为耗电 kW */
  power: number
  /** 储能 MJ（电池） */
  storage?: number
}

/** 装备定义（§11.2），由当前内容包提供 */
export const EQUIPMENT_META = liveRecord(() => getActiveContent().equipmentMeta) as Record<EquipmentId, EquipmentMeta>

export const EQUIPMENT_IDS = liveArray(() => getActiveContent().equipmentIds) as EquipmentId[]

/** 工程服等级图标 */
export const SUIT_ICON = liveRecord(() => getActiveContent().suitIcon) as Record<SuitTier, string>

/** 工程服等级名称 */
export const SUIT_NAME = liveRecord(() => getActiveContent().suitName) as Record<SuitTier, string>

/** 装备使用独立图标；找不到的装备会回退到 Placeholder */
export const EQUIPMENT_ICON = liveRecord(() => getActiveContent().equipmentIcon) as Record<EquipmentId, string>
