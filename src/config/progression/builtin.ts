import { ACHIEVEMENTS, type AchievementDef } from '@/config/factory/achievements'
import { CAMPAIGN_CHAPTERS, CAMPAIGN_QUESTS, CAMPAIGN_REWARD_SCALE } from '@/config/factory/campaign'
import type { CampaignQuest, CampaignReward } from '@/types/factory'
import type { AchievementRule } from '@/logic/progression/contracts'
import { achievementDefinitionHash, normalizeCatalog, questDefinitionHash } from '@/logic/progression/catalog'
import type { AchievementDefV2, CampaignChapterDef, CampaignQuestDef, ProgressionCatalog } from '@/logic/progression/contracts'

const CREATED_AT = '2026-12-08T00:00:00.000Z'

/** 旧配置里 6-6a/6-6b 没有数字后缀，历史排序为 0；Catalog 固化时给它们稳定小数顺序。 */
const LEGACY_ORDER: Record<string, number> = { '6-6a': 6.5, '6-6b': 6.6 }

const orderOfQuest = (quest: CampaignQuest): number => {
  if (typeof quest.order === 'number' && Number.isFinite(quest.order) && quest.order > 0) return quest.order
  if (LEGACY_ORDER[quest.id]) return LEGACY_ORDER[quest.id]!
  const suffix = quest.id.match(/-(\d+)$/)?.[1]
  const value = suffix ? Number(suffix) : 0
  return Number.isFinite(value) ? value : 0
}

/** 12 个内置成就的数据规则映射；calculator/bankrupt 只保留参数 */
const BUILTIN_RULES: Record<string, AchievementRule> = {
  firstMine: { kind: 'stat', key: 'builtMine', op: 'eq', value: true },
  fullLoad: { kind: 'stat', key: 'fullLoadSeconds', op: 'gte', value: 600 },
  zeroLoss: { kind: 'stat', key: 'zeroLoss', op: 'eq', value: true },
  minimal: { kind: 'stat', key: 'minimalLaunch', op: 'eq', value: true },
  collector: { kind: 'collection', what: 'allMaterials', min: 1 },
  powerOut: { kind: 'stat', key: 'powerOut', op: 'eq', value: true },
  salvager: { kind: 'stat', key: 'salvagedWreck', op: 'gte', value: 1000 },
  miner: { kind: 'predicate', key: 'outpostsActive', gte: 5 },
  cycler: { kind: 'counter', key: 'launch.count', gte: 12 },
  rustSlayer: { kind: 'stat', key: 'rustHpKilled', op: 'gte', value: 1_000_000 },
  calculator: { kind: 'builtin', evaluator: 'calculator', params: { ratio: 0.99 } },
  bankrupt: { kind: 'builtin', evaluator: 'bankrupt', params: { minTotal: 100_000, windowSeconds: 3600 } }
}

const cloneReward = (reward: CampaignReward): CampaignReward => ({
  ...reward,
  materials: reward.materials ? { ...reward.materials } : undefined,
  payloads: reward.payloads ? { ...reward.payloads } : undefined,
  equipment: reward.equipment ? { ...reward.equipment } : undefined,
  ships: reward.ships ? { ...reward.ships } : undefined,
  buildings: reward.buildings ? { ...reward.buildings } : undefined,
  buildingLevels: reward.buildingLevels ? { ...reward.buildingLevels } : undefined,
  unlockRecipes: reward.unlockRecipes ? [...reward.unlockRecipes] : undefined,
  recipeBonus: reward.recipeBonus ? { ...reward.recipeBonus } : undefined
})

export const builtinQuestDef = (quest: CampaignQuest): CampaignQuestDef => {
  const def: CampaignQuestDef = {
    ...quest,
    order: orderOfQuest(quest),
    enabled: true,
    source: 'builtin',
    version: 1,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    reward: cloneReward(quest.reward)
  }
  def.builtinHash = questDefinitionHash(def)
  return def
}

const builtinAchievementDef = (definition: AchievementDef, index: number): AchievementDefV2 => ({
  id: definition.id,
  name: definition.name,
  desc: definition.desc,
  reward: cloneReward(definition.reward),
  rule: BUILTIN_RULES[definition.id] ?? { kind: 'flag', key: `achievement.${definition.id}`, value: true },
  enabled: true,
  order: index + 1,
  source: 'builtin',
  version: 1,
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT
})

/** 从现有 132 条任务 + 12 个成就构建内置 Catalog；每次返回新对象，不修改源常量 */
export const buildBuiltinCatalog = (): ProgressionCatalog => {
  const chapters: CampaignChapterDef[] = CAMPAIGN_CHAPTERS.map((chapter, index) => ({
    number: chapter.number,
    name: chapter.name,
    order: index + 1,
    enabled: true
  }))
  const quests = CAMPAIGN_QUESTS.map(builtinQuestDef).map(quest => {
    const withHash = { ...quest }
    withHash.builtinHash = questDefinitionHash(withHash)
    return withHash
  })
  const achievements = ACHIEVEMENTS.map(builtinAchievementDef).map((achievement, index) => {
    const next = { ...achievement, order: index + 1 }
    next.builtinHash = achievementDefinitionHash(next)
    return next
  })
  return normalizeCatalog(
    {
      schemaVersion: 1,
      version: 1,
      rewardScale: CAMPAIGN_REWARD_SCALE,
      chapters,
      quests,
      achievements,
      retired: { quests: {}, achievements: {} }
    },
    1
  )
}

export const BUILTIN_CATALOG = buildBuiltinCatalog()
