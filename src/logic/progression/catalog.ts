import { sha256Hex } from '@/core/sha256'
import type {
  AchievementDefV2,
  AchievementRule,
  CampaignChapterDef,
  CampaignQuestDef,
  ProgressionCatalog
} from './contracts'

/** 稳定序列化：对象键排序、数组保序，用于 revision 与定义哈希 */
export const stableStringify = (value: unknown): string => {
  const normalize = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(normalize)
    if (input && typeof input === 'object') {
      const source = input as Record<string, unknown>
      const result: Record<string, unknown> = {}
      for (const key of Object.keys(source).sort()) result[key] = normalize(source[key])
      return result
    }
    return input
  }
  return JSON.stringify(normalize(value))
}

/** Catalog 内容寻址：不包含版本号、更新时间与文件头元数据 */
export const catalogRevision = (catalog: ProgressionCatalog | Omit<ProgressionCatalog, 'revision' | 'version'>): string => {
  const source = catalog as ProgressionCatalog
  return sha256Hex(
    stableStringify({
      schemaVersion: source.schemaVersion,
      rewardScale: source.rewardScale,
      chapters: source.chapters,
      quests: source.quests,
      achievements: source.achievements,
      retired: source.retired
    })
  )
}

export const questDefinitionHash = (quest: CampaignQuestDef): string =>
  sha256Hex(stableStringify({ ...quest, updatedAt: undefined, version: undefined, builtinHash: undefined }))

export const achievementDefinitionHash = (achievement: AchievementDefV2): string =>
  sha256Hex(
    stableStringify({ ...achievement, updatedAt: undefined, version: undefined, builtinHash: undefined })
  )

const DEFAULT_CREATED_AT = '2026-12-08T00:00:00.000Z'

/** 把任意来源的 Catalog 归一化成可判定结构；幂等，不修改入参 */
export const normalizeCatalog = (
  catalog: Omit<ProgressionCatalog, 'revision'> & { revision?: string },
  version = 1
): ProgressionCatalog => {
  const chapters = [...(catalog.chapters ?? [])].map((chapter, index) => ({
    number: chapter.number,
    name: chapter.name,
    order: Number.isFinite(chapter.order) ? chapter.order : index + 1,
    enabled: chapter.enabled !== false
  }))
  const quests = [...(catalog.quests ?? [])].map((quest, index) => ({
    ...quest,
    order: Number.isFinite(quest.order) ? quest.order : index + 1,
    enabled: quest.enabled !== false,
    source: quest.source === 'admin' ? 'admin' : 'builtin',
    version: Number.isFinite(quest.version) ? quest.version : 1,
    createdAt: quest.createdAt || DEFAULT_CREATED_AT,
    updatedAt: quest.updatedAt || DEFAULT_CREATED_AT
  })) as CampaignQuestDef[]
  const achievements = [...(catalog.achievements ?? [])].map((achievement, index) => ({
    ...achievement,
    enabled: achievement.enabled !== false,
    order: Number.isFinite(achievement.order) ? achievement.order : index + 1,
    source: achievement.source === 'admin' ? 'admin' : 'builtin',
    version: Number.isFinite(achievement.version) ? achievement.version : 1,
    createdAt: achievement.createdAt || DEFAULT_CREATED_AT,
    updatedAt: achievement.updatedAt || DEFAULT_CREATED_AT
  })) as AchievementDefV2[]
  const next = {
    schemaVersion: 1 as const,
    revision: '',
    version: version,
    rewardScale: typeof catalog.rewardScale === 'number' ? catalog.rewardScale : 1,
    chapters,
    quests,
    achievements,
    retired: {
      quests: { ...(catalog.retired?.quests ?? {}) },
      achievements: { ...(catalog.retired?.achievements ?? {}) }
    }
  }
  next.revision = catalogRevision(next)
  return next
}

export const chapterDefsOf = (chapters: { number: number; name: string }[]): CampaignChapterDef[] =>
  chapters.map((chapter, index) => ({
    number: chapter.number,
    name: chapter.name,
    order: index + 1,
    enabled: true
  }))

export const isBuiltinRule = (rule: AchievementRule): boolean =>
  rule.kind === 'builtin' || rule.kind === 'stat' || rule.kind === 'collection' || rule.kind === 'predicate'
