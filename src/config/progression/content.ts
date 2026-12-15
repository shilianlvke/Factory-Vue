/**
 * 进度内容源加载器。
 *
 * 任务、章节、成就都以原生 JSON 文件存放在 `src/content/progression/`。
 * `quests/` 目录由 Vite 的 import.meta.glob 自动发现：新增/删除章节 JSON 不需要改 TS，
 * 只要在 `chapters.json` 里登记章节元数据即可。
 */
import manifestJson from '@/content/progression/manifest.json'
import chaptersJson from '@/content/progression/chapters.json'
import achievementsJson from '@/content/progression/achievements.json'
import type { BuiltinAchievementDef } from '@/logic/progression/contracts'
import type { CampaignChapter, CampaignQuest } from '@/types/factory'

export interface ProgressionContentManifest {
  schemaVersion: 1
  name: string
  version: number
  /** 只记录源配置的奖励放大系数；JSON 中的奖励已经是最终值 */
  rewardScale: number
  createdAt: string
  updatedAt: string
}

export interface ProgressionChapterContent {
  number: number
  name: string
  order: number
  enabled?: boolean
}

/** JSON 任务允许额外携带展示字段；运行时仍按 CampaignQuest 消费 */
export interface ProgressionQuestContent extends CampaignQuest {
  desc?: string
  enabled?: boolean
  tags?: string[]
}

const manifest = manifestJson as ProgressionContentManifest
const chapterEntries = chaptersJson as ProgressionChapterContent[]

// 目录自动发现：新增 `chapter-8.json` 后无需修改本文件，重新构建即可生效。
const questModules = import.meta.glob<ProgressionQuestContent[]>('../../content/progression/quests/*.json', {
  eager: true,
  import: 'default'
})

const rawQuests: ProgressionQuestContent[] = Object.values(questModules).flat()

const enabledChapterNumbers = new Set(
  chapterEntries.filter(chapter => chapter.enabled !== false).map(chapter => chapter.number)
)

const quests: ProgressionQuestContent[] = rawQuests
  .filter(quest => enabledChapterNumbers.has(quest.chapter) && quest.enabled !== false)
  .slice()
  .sort((a, b) => a.chapter - b.chapter || (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))

const chapters: CampaignChapter[] = chapterEntries
  .filter(chapter => chapter.enabled !== false)
  .slice()
  .sort((a, b) => a.order - b.order || a.number - b.number)
  .map(chapter => ({
    number: chapter.number,
    name: chapter.name,
    quests: quests.filter(quest => quest.chapter === chapter.number)
  }))

const achievements: BuiltinAchievementDef[] = achievementsJson as BuiltinAchievementDef[]

export const PROGRESSION_CONTENT = {
  manifest,
  chapterEntries,
  chapters,
  quests,
  achievements,
  rewardScale: manifest.rewardScale
} as const
