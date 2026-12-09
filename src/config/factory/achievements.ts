/**
 * 成就定义已迁到原生 JSON：`src/content/progression/achievements.json`。
 * 这里保留旧导出名，供运行时与冒烟测试继续使用。
 */
import type { AchievementRule } from '@/logic/progression/contracts'
import type { CampaignReward } from '@/types/factory'
import { PROGRESSION_CONTENT } from '@/config/progression/content'

export interface AchievementDef {
  id: string
  name: string
  desc: string
  reward: CampaignReward
  /** 数据驱动规则；缺省时内置成就回退为 flag */
  rule?: AchievementRule
  /** 展示顺序；缺省按数组顺序 */
  order?: number
  hidden?: boolean
}

export const ACHIEVEMENTS: AchievementDef[] = PROGRESSION_CONTENT.achievements

export const ACHIEVEMENT_MAP: Record<string, AchievementDef> = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a]))
