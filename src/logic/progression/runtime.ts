/**
 * 运行时 Catalog 注册表。
 *
 * 单机：使用内置 Catalog；联机：`welcome.progression` 覆盖它；服务端后台发布后
 * 通过广播再次覆盖。判定函数只从这里取定义，避免“服务端用 JSON、客户端用常量”。
 */
import { shallowRef } from 'vue'
import { BUILTIN_CATALOG } from '@/config/progression/builtin'
import type { AchievementDefV2, CampaignQuestDef, ProgressionCatalog } from './contracts'
import { normalizeCatalog } from './catalog'

let active: ProgressionCatalog = BUILTIN_CATALOG

/** UI 订阅信号：Catalog 替换后递增 */
export const catalogRevisionTick = shallowRef(0)

export const activeProgressionCatalog = (): ProgressionCatalog => active

export const activeCampaignQuests = (): CampaignQuestDef[] =>
  active.quests
    .filter(quest => quest.enabled)
    .slice()
    .sort((a, b) => a.chapter - b.chapter || a.order - b.order || a.id.localeCompare(b.id))

export const activeCampaignQuestMap = (): Map<string, CampaignQuestDef> =>
  new Map(activeCampaignQuests().map(quest => [quest.id, quest]))

export const activeAchievements = (): AchievementDefV2[] =>
  active.achievements.filter(achievement => achievement.enabled).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))

export const activeAchievementMap = (): Map<string, AchievementDefV2> =>
  new Map(activeAchievements().map(achievement => [achievement.id, achievement]))

export const setActiveProgressionCatalog = (catalog: ProgressionCatalog | null | undefined): ProgressionCatalog => {
  active = catalog ? normalizeCatalog(catalog, catalog.version || 1) : BUILTIN_CATALOG
  catalogRevisionTick.value += 1
  return active
}

export const resetActiveProgressionCatalog = (): ProgressionCatalog => setActiveProgressionCatalog(BUILTIN_CATALOG)
