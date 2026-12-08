import type { FactoryAccount } from '@/types/factory'
import { createAchievementStats } from '@/logic/factory/achievements'
import { activeProgressionCatalog } from './runtime'
import type { AchievementStats, ProgressionState } from './contracts'

const cloneStats = (stats: Partial<AchievementStats> | undefined): AchievementStats => {
  const defaults = createAchievementStats()
  const source = stats ?? {}
  for (const key of Object.keys(defaults) as (keyof AchievementStats)[]) {
    const value = source[key]
    ;(defaults as unknown as Record<string, unknown>)[key] = typeof value === typeof defaults[key] ? value : defaults[key]
  }
  return defaults
}

/** 从旧扁平字段构造 ProgressionState；不修改 account */
export const createProgressionStateFromAccount = (account: FactoryAccount): ProgressionState => ({
  schemaVersion: 2,
  catalogRevision: activeProgressionCatalog().revision,
  campaign: {
    claimed: [...(account.campaignClaimed ?? [])],
    ready: [...(account.campaignReady ?? [])],
    readyHash: { ...(account.campaignReadyHash ?? {}) },
    readyAt: {},
    anchorId: account.campaignAnchorId,
    anchorChapter: account.campaignAnchorChapter,
    anchorOrder: account.campaignAnchorOrder,
    skipped: [...(account.campaignSkipped ?? [])],
    lastCheckAt: account.lastTickAt ?? 0
  },
  achievements: {
    unlocked: [...(account.achievements ?? [])],
    unlockedAt: {},
    stats: cloneStats(account.achStats),
    counters: {},
    flags: {}
  },
  revision: 0
})

/**
 * 归一化嵌套进度；幂等。
 *
 * 迁移期以扁平字段为准（现有 tick/命令仍写扁平字段），每次归一化把扁平内容
 * 镜像到嵌套结构，供新 UI/后台读取。Phase 5 再把读写方向反过来。
 */
export const normalizeProgression = (account: FactoryAccount): ProgressionState => {
  const existing = account.progression
  const next = existing && typeof existing === 'object' ? existing : createProgressionStateFromAccount(account)
  next.schemaVersion = 2
  next.catalogRevision = activeProgressionCatalog().revision
  if (!next.campaign || typeof next.campaign !== 'object') {
    next.campaign = createProgressionStateFromAccount(account).campaign
  }
  if (!next.achievements || typeof next.achievements !== 'object') {
    next.achievements = createProgressionStateFromAccount(account).achievements
  }
  next.campaign.claimed = [...(account.campaignClaimed ?? next.campaign.claimed ?? [])]
  next.campaign.ready = [...(account.campaignReady ?? next.campaign.ready ?? [])]
  next.campaign.readyHash = { ...(account.campaignReadyHash ?? next.campaign.readyHash ?? {}) }
  if (!next.campaign.readyAt || typeof next.campaign.readyAt !== 'object') next.campaign.readyAt = {}
  const readySet = new Set(next.campaign.ready)
  for (const id of Object.keys(next.campaign.readyAt)) {
    if (!readySet.has(id)) delete next.campaign.readyAt[id]
  }
  for (const id of next.campaign.ready) {
    if (typeof next.campaign.readyAt[id] !== 'number') next.campaign.readyAt[id] = account.lastTickAt ?? 0
  }
  next.campaign.anchorId = account.campaignAnchorId
  next.campaign.anchorChapter = account.campaignAnchorChapter
  next.campaign.anchorOrder = account.campaignAnchorOrder
  next.campaign.skipped = [...(account.campaignSkipped ?? next.campaign.skipped ?? [])]
  next.campaign.lastCheckAt = account.lastTickAt ?? next.campaign.lastCheckAt ?? 0
  next.achievements.unlocked = [...(account.achievements ?? next.achievements.unlocked ?? [])]
  next.achievements.stats = cloneStats(account.achStats ?? next.achievements.stats)
  if (!next.achievements.unlockedAt || typeof next.achievements.unlockedAt !== 'object') {
    next.achievements.unlockedAt = {}
  }
  for (const id of next.achievements.unlocked) {
    if (typeof next.achievements.unlockedAt[id] !== 'number') next.achievements.unlockedAt[id] = account.lastTickAt ?? 0
  }
  next.achievements.counters = { ...(next.achievements.counters ?? {}) }
  next.achievements.flags = { ...(next.achievements.flags ?? {}) }
  next.revision = typeof next.revision === 'number' ? next.revision + 1 : 1
  account.progression = next
  return next
}

/** 把旧扁平字段同步为嵌套镜像；不改变扁平字段 */
export const mirrorProgression = (account: FactoryAccount): ProgressionState => normalizeProgression(account)

/** 读取嵌套状态；缺失时就地生成 */
export const progressionOf = (account: FactoryAccount): ProgressionState => account.progression ?? normalizeProgression(account)

/** 已解锁记录：新规则不回收、不二次发奖，只追加 */
export const markAchievementUnlocked = (account: FactoryAccount, id: string, at = account.lastTickAt): void => {
  if (account.achievements.includes(id)) return
  account.achievements.push(id)
  const state = progressionOf(account)
  if (!state.achievements.unlocked.includes(id)) state.achievements.unlocked.push(id)
  state.achievements.unlockedAt[id] = at
  state.revision += 1
  account.progression = state
}
