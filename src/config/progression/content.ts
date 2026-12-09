/**
 * 进度内容源加载器。
 *
 * 任务、章节、成就都以原生 JSON 文件存放在 `src/content/progression/`，
 * 这里只做装配与默认值归一化，不再从 TS 常量生成，也不在服务端首次启动时落盘。
 */
import manifestJson from '@/content/progression/manifest.json'
import chaptersJson from '@/content/progression/chapters.json'
import chapter1Json from '@/content/progression/quests/chapter-1.json'
import chapter2Json from '@/content/progression/quests/chapter-2.json'
import chapter3Json from '@/content/progression/quests/chapter-3.json'
import chapter4Json from '@/content/progression/quests/chapter-4.json'
import chapter5Json from '@/content/progression/quests/chapter-5.json'
import chapter6Json from '@/content/progression/quests/chapter-6.json'
import chapter7Json from '@/content/progression/quests/chapter-7.json'
import achievementsJson from '@/content/progression/achievements.json'
import type { AchievementDef } from '@/config/factory/achievements'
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

const rawQuests: ProgressionQuestContent[] = [
  ...(chapter1Json as ProgressionQuestContent[]),
  ...(chapter2Json as ProgressionQuestContent[]),
  ...(chapter3Json as ProgressionQuestContent[]),
  ...(chapter4Json as ProgressionQuestContent[]),
  ...(chapter5Json as ProgressionQuestContent[]),
  ...(chapter6Json as ProgressionQuestContent[]),
  ...(chapter7Json as ProgressionQuestContent[])
]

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

const achievements: AchievementDef[] = achievementsJson as AchievementDef[]

export const PROGRESSION_CONTENT = {
  manifest,
  chapterEntries,
  chapters,
  quests,
  achievements,
  rewardScale: manifest.rewardScale
} as const
