import type { CampaignQuest, FactoryAccount } from '@/types/factory'
import { activeCampaignQuests } from '@/logic/progression/runtime'

/**
 * 战役任务锚点与顺序锁。
 *
 * 约束：
 * - 任意时刻最多一个任务处于 active/ready；由锚点决定。
 * - 锚点之后的任务一律 locked，即使目标已经达成也不能提前 ready。
 * - 锚点之前新增的未领取任务写入 skipped，不补做、不回退。
 * - 当前任务被删除时，按保存的 (chapter, order) 找后继，而不是回到第一个任务。
 */

export interface CampaignAnchorInput {
  claimed: readonly string[]
  anchorId?: string
  anchorChapter?: number
  anchorOrder?: number
  skipped?: readonly string[]
}

export interface CampaignAnchorResolution {
  anchor: CampaignQuest | null
  skipped: string[]
}

const orderedQuests = (quests: readonly CampaignQuest[]): CampaignQuest[] =>
  [...quests].sort((a, b) => a.chapter - b.chapter || questOrderOf(a) - questOrderOf(b) || a.id.localeCompare(b.id))

/** 章节内稳定顺序：优先显式 order，其次从 `1-1` 这类 id 的数字后缀推导 */
export const questOrderOf = (quest: CampaignQuest): number => {
  if (typeof quest.order === 'number' && Number.isFinite(quest.order)) return quest.order
  const suffix = quest.id.match(/-(\d+)$/)?.[1]
  const value = suffix ? Number(suffix) : 0
  return Number.isFinite(value) ? value : 0
}

export const campaignPositionOf = (quest: CampaignQuest): { chapter: number; order: number } => ({
  chapter: quest.chapter,
  order: questOrderOf(quest)
})

const isBefore = (quest: CampaignQuest, chapter: number, order: number): boolean =>
  quest.chapter < chapter || (quest.chapter === chapter && questOrderOf(quest) < order)

const isAfter = (quest: CampaignQuest, chapter: number, order: number): boolean =>
  quest.chapter > chapter || (quest.chapter === chapter && questOrderOf(quest) > order)

export const firstUnclaimedQuest = (
  claimed: ReadonlySet<string>,
  skipped: ReadonlySet<string>,
  quests: readonly CampaignQuest[] = activeCampaignQuests()
): CampaignQuest | null => {
  for (const quest of orderedQuests(quests)) {
    if (!claimed.has(quest.id) && !skipped.has(quest.id)) return quest
  }
  return null
}

/** 找 (chapter, order) 之后第一个未领取、未跳过、未退役的任务 */
export const nextUnclaimedAfter = (
  chapter: number,
  order: number,
  claimed: ReadonlySet<string>,
  skipped: ReadonlySet<string>,
  quests: readonly CampaignQuest[] = activeCampaignQuests()
): CampaignQuest | null => {
  for (const quest of orderedQuests(quests)) {
    if (isAfter(quest, chapter, order) && !claimed.has(quest.id) && !skipped.has(quest.id)) {
      return quest
    }
  }
  return null
}

/**
 * 解析当前锚点。不会修改入参；用于判定、UI 和归一化。
 * 规则优先级：现存锚点 > 保存位置的后继 > 第一个未领取。
 */
export const resolveCampaignAnchor = (
  input: CampaignAnchorInput,
  quests: readonly CampaignQuest[] = activeCampaignQuests()
): CampaignAnchorResolution => {
  const claimed = new Set(input.claimed)
  const skipped = new Set(input.skipped ?? [])
  const list = orderedQuests(quests)
  const byId = new Map(list.map(quest => [quest.id, quest]))

  let anchor: CampaignQuest | null = null
  const savedId = input.anchorId
  const savedQuest = savedId ? byId.get(savedId) : undefined
  const savedChapter = Number.isFinite(input.anchorChapter) ? input.anchorChapter : undefined
  const savedOrder = Number.isFinite(input.anchorOrder) ? input.anchorOrder : undefined
  const fallbackPosition =
    savedChapter !== undefined && savedOrder !== undefined
      ? { chapter: savedChapter, order: savedOrder }
      : savedQuest
        ? campaignPositionOf(savedQuest)
        : null

  if (savedQuest && !claimed.has(savedQuest.id) && !skipped.has(savedQuest.id)) {
    anchor = savedQuest
  } else {
    // 旧锚点已领取/被跳过/已被删除：从保存位置找后继，绝不回到第一个任务
    if (savedId && !claimed.has(savedId)) skipped.add(savedId)
    anchor = fallbackPosition
      ? nextUnclaimedAfter(fallbackPosition.chapter, fallbackPosition.order, claimed, skipped, list)
      : firstUnclaimedQuest(claimed, skipped, list)
  }

  if (!anchor) {
    // 无后继时，保存位置之前仍未领取的任务也属于“已越过”，标记 skipped 而不是 locked
    if (fallbackPosition) {
      for (const quest of list) {
        if (isBefore(quest, fallbackPosition.chapter, fallbackPosition.order) && !claimed.has(quest.id)) {
          skipped.add(quest.id)
        }
      }
    }
    return { anchor: null, skipped: [...skipped].sort() }
  }

  // 锚点之前所有未领取任务都视为已越过；后台前置插入时不会把当前任务顶掉
  for (const quest of list) {
    if (isBefore(quest, anchor.chapter, questOrderOf(anchor)) && !claimed.has(quest.id)) {
      skipped.add(quest.id)
    }
  }

  return {
    anchor,
    skipped: [...skipped].sort((a, b) => {
      const qa = byId.get(a)
      const qb = byId.get(b)
      if (!qa || !qb) return a.localeCompare(b)
      return qa.chapter - qb.chapter || questOrderOf(qa) - questOrderOf(qb) || a.localeCompare(b)
    })
  }
}

/** 只取当前锚点，供 questStatus 等热路径使用；不计算 skipped 列表 */
export const currentCampaignQuest = (
  input: CampaignAnchorInput,
  quests: readonly CampaignQuest[] = activeCampaignQuests()
): CampaignQuest | null => {
  const claimed = new Set(input.claimed)
  const skipped = new Set(input.skipped ?? [])
  const list = orderedQuests(quests)
  const byId = new Map(list.map(quest => [quest.id, quest]))

  const savedQuest = input.anchorId ? byId.get(input.anchorId) : undefined
  if (savedQuest && !claimed.has(savedQuest.id) && !skipped.has(savedQuest.id)) return savedQuest

  const savedChapter = Number.isFinite(input.anchorChapter) ? input.anchorChapter : undefined
  const savedOrder = Number.isFinite(input.anchorOrder) ? input.anchorOrder : undefined
  const fallbackPosition =
    savedChapter !== undefined && savedOrder !== undefined
      ? { chapter: savedChapter, order: savedOrder }
      : savedQuest
        ? campaignPositionOf(savedQuest)
        : null

  return fallbackPosition
    ? nextUnclaimedAfter(fallbackPosition.chapter, fallbackPosition.order, claimed, skipped, list)
    : firstUnclaimedQuest(claimed, skipped, list)
}

/** 定义哈希：只用于判断当前 ready 是否由旧定义锁存，不用于内容寻址 */
export const campaignQuestHash = (quest: CampaignQuest): string => {
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalize)
    if (value && typeof value === 'object') {
      const source = value as Record<string, unknown>
      const result: Record<string, unknown> = {}
      for (const key of Object.keys(source).sort()) result[key] = normalize(source[key])
      return result
    }
    return value
  }
  return JSON.stringify(normalize(quest))
}

/**
 * 归一化账户上的锚点、skipped 与 ready。
 * 必须幂等；在加载存档、领取后、发布 Catalog 后调用。
 */
export const normalizeCampaignAnchorAccount = (
  account: FactoryAccount,
  quests: readonly CampaignQuest[] = activeCampaignQuests()
): void => {
  const claimed = new Set(account.campaignClaimed)
  const skipped = new Set(account.campaignSkipped ?? [])
  const ready = new Set(account.campaignReady)
  const readyHash = { ...(account.campaignReadyHash ?? {}) }
  const list = orderedQuests(quests)

  // 旧存档把 6-6a/6-6b 存成了 order=0。Catalog 已给它们 6.5/6.6，
  // 这里先按 id 把锚点位置升级，避免当前任务删除后被误判回 6-1。
  if (account.campaignAnchorOrder === 0 && account.campaignAnchorId) {
    const historicOrder: Record<string, number> = { '6-6a': 6.5, '6-6b': 6.6 }
    const saved = list.find(quest => quest.id === account.campaignAnchorId)
    const upgraded = saved ? questOrderOf(saved) : historicOrder[account.campaignAnchorId]
    if (Number.isFinite(upgraded) && upgraded! > 0) account.campaignAnchorOrder = upgraded
  }

  const { anchor, skipped: nextSkipped } = resolveCampaignAnchor(
    {
      claimed: [...claimed],
      anchorId: account.campaignAnchorId,
      anchorChapter: account.campaignAnchorChapter,
      anchorOrder: account.campaignAnchorOrder,
      skipped: [...skipped]
    },
    list
  )

  account.campaignSkipped = nextSkipped
  account.campaignAnchorId = anchor?.id
  // 无当前任务时保留最后位置作为“已越过的边界”：之后新增的任务可以成为新锚点，
  // 在此之前新增的任务仍按 skipped 处理，不会把玩家拉回旧章节。
  account.campaignAnchorChapter = anchor?.chapter ?? account.campaignAnchorChapter
  account.campaignAnchorOrder = anchor ? questOrderOf(anchor) : account.campaignAnchorOrder

  // 同一时刻只允许当前锚点一条 ready；旧周目/旧 bug 留下的未来任务 ready 一律清掉
  const nextReady: string[] = []
  const nextReadyHash: Record<string, string> = {}
  if (anchor && !claimed.has(anchor.id) && ready.has(anchor.id)) {
    const hash = campaignQuestHash(anchor)
    const previous = readyHash[anchor.id]
    if (!previous || previous === hash) {
      nextReady.push(anchor.id)
      nextReadyHash[anchor.id] = hash
    }
  }

  account.campaignReady = nextReady
  account.campaignReadyHash = nextReadyHash
}
