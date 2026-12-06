import type { MaterialDef, MaterialId, MaterialTier } from '@/types/factory'
import { getActiveContent } from '@/content/active'
import { liveArray, liveRecord } from '@/content/compat'

/**
 * 材料清单由当前内容包提供。
 * icon 取值见内容包 assets；旧图标解析逻辑保留在 config/factory/icons.ts。
 */
export const MATERIALS = liveRecord(() => getActiveContent().materials) as Record<MaterialId, MaterialDef>

/** 全部材料 id，按 core 包定义顺序 */
export const MATERIAL_IDS = liveArray(() => getActiveContent().materialIds) as MaterialId[]

/** 采掘类原料，矿井可开采 */
export const MINEABLE = liveArray(() => getActiveContent().mineable) as MaterialId[]

/** 流体材料，走管道，不进仓库 */
export const FLUIDS = liveArray(() => getActiveContent().fluids) as MaterialId[]

/** 掉落材料，不可生产 */
export const DROPS = liveArray(() => getActiveContent().drops) as MaterialId[]

export const TIER_LABEL: Record<MaterialTier, string> = {
  T0: '原料',
  T1: '冶炼',
  T2: '基础零件',
  T3: '中级',
  T4: '模块',
  T5: '高级',
  T6: '铀',
  T7: '科技包',
  T8: '军事',
  T9: '舰船零件',
  T10: '锈群掉落'
}
