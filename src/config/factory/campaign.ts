/**
 * 战役任务定义已迁到原生 JSON：`src/content/progression/quests/chapter-*.json`。
 * 这里保留旧导出名，供运行时、UI 与冒烟测试继续使用。
 */
import { PROGRESSION_CONTENT } from '@/config/progression/content'
import type { CampaignChapter, CampaignQuest } from '@/types/factory'

/** 只记录源配置的奖励放大系数；JSON 中已经是放大后的最终值，运行时不再二次放大 */
export const CAMPAIGN_REWARD_SCALE = PROGRESSION_CONTENT.rewardScale

export const CAMPAIGN_QUESTS: CampaignQuest[] = PROGRESSION_CONTENT.quests

export const CAMPAIGN_CHAPTERS: CampaignChapter[] = PROGRESSION_CONTENT.chapters

export const QUEST_MAP: Record<string, CampaignQuest> = Object.fromEntries(CAMPAIGN_QUESTS.map(q => [q.id, q]))
