import { ACHIEVEMENTS, type AchievementDef } from '@/config/factory/achievements'
import { CAMPAIGN_QUESTS } from '@/config/factory/campaign'
import { PROGRESSION_CONTENT } from '@/config/progression/content'
import type { CampaignQuest, CampaignReward } from '@/types/factory'
import type { AchievementRule } from '@/logic/progression/contracts'
import { achievementDefinitionHash, normalizeCatalog, questDefinitionHash } from '@/logic/progression/catalog'
import type { AchievementDefV2, CampaignChapterDef, CampaignQuestDef, ProgressionCatalog } from '@/logic/progression/contracts'

const CREATED_AT = PROGRESSION_CONTENT.manifest.createdAt

/** 任务顺序覆盖：6-6a/6-6b 没有数字后缀，显式给出 6.5/6.6。 */
const QUEST_ORDER_OVERRIDE: Record<string, number> = { '6-6a': 6.5, '6-6b': 6.6 }

const orderOfQuest = (quest: CampaignQuest): number => {
  if (typeof quest.order === 'number' && Number.isFinite(quest.order) && quest.order > 0) return quest.order
  if (QUEST_ORDER_OVERRIDE[quest.id]) return QUEST_ORDER_OVERRIDE[quest.id]!
  const suffix = quest.id.match(/-(\d+)$/)?.[1]
  const value = suffix ? Number(suffix) : 0
  return Number.isFinite(value) ? value : 0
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

const builtinAchievementDef = (definition: AchievementDef, index: number): AchievementDefV2 => {
  const rule: AchievementRule = definition.rule ?? { kind: 'flag', key: `achievement.${definition.id}`, value: true }
  return {
    id: definition.id,
    name: definition.name,
    desc: definition.desc,
    reward: cloneReward(definition.reward),
    rule,
    enabled: true,
    order: definition.order ?? index + 1,
    hidden: definition.hidden,
    source: 'builtin',
    version: 1,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  }
}

/** 从原生 JSON 内容构建内置 Catalog；每次返回新对象，不修改源数据 */
export const buildBuiltinCatalog = (): ProgressionCatalog => {
  const chapters: CampaignChapterDef[] = PROGRESSION_CONTENT.chapterEntries.map(chapter => ({
    number: chapter.number,
    name: chapter.name,
    order: chapter.order,
    enabled: chapter.enabled !== false
  }))
  const quests = CAMPAIGN_QUESTS.map(builtinQuestDef).map(quest => {
    const withHash = { ...quest }
    withHash.builtinHash = questDefinitionHash(withHash)
    return withHash
  })
  const achievements = ACHIEVEMENTS.map(builtinAchievementDef).map(achievement => {
    const next = { ...achievement }
    next.builtinHash = achievementDefinitionHash(next)
    return next
  })
  return normalizeCatalog(
    {
      schemaVersion: 1,
      version: 1,
      rewardScale: PROGRESSION_CONTENT.rewardScale,
      chapters,
      quests,
      achievements,
      retired: { quests: {}, achievements: {} }
    },
    1
  )
}

export const BUILTIN_CATALOG = buildBuiltinCatalog()
