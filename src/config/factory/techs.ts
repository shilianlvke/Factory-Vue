import type { TechDef, TechId } from '@/types/factory'
import { getActiveContent } from '@/content/active'
import { liveArray, liveRecord } from '@/content/liveViews'

/**
 * 科技定义由当前内容包提供。
 * 第 N 层的科技每个研究单位消耗 N 种科技包各 1 个。
 */
export const TECHS = liveArray(() => getActiveContent().techList) as TechDef[]

export const TECH_MAP = liveRecord(() => getActiveContent().techMap) as Record<TechId, TechDef>

/** 每层对应的科技包构成 */
export const LAYER_PACKS: Record<number, string[]> = {
  1: ['automationPack'],
  2: ['automationPack', 'logisticPack'],
  3: ['automationPack', 'logisticPack', 'chemicalPack'],
  4: ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack'],
  5: ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack', 'productionPack'],
  6: ['automationPack', 'logisticPack', 'chemicalPack', 'militaryPack', 'productionPack', 'utilityPack']
}

/** 无限研究四项，等级跨周目保留 */
export const INFINITE_RESEARCH = [
  { id: 'mining', name: '采矿产能', effect: '矿脉产出 +2%', baseCost: 2000, growth: 1.5 },
  { id: 'smelting', name: '冶炼速度', effect: '冶炼速度 +5%', baseCost: 2500, growth: 1.5 },
  { id: 'logistics', name: '物流吞吐', effect: '物流吞吐 +5%', baseCost: 2200, growth: 1.4 },
  { id: 'weapon', name: '武器伤害', effect: '炮塔与支援 DPS +10%', baseCost: 3000, growth: 1.6 }
] as const
