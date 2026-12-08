import { describe, expect, it } from 'vitest'
import { createFactoryAccount, normalizeFactoryAccount } from '@/logic/factory/account'
import { questStatus } from '@/logic/factory/campaign'
import { normalizeCampaignAnchorAccount, resolveCampaignAnchor } from '@/logic/factory/campaignProgress'
import { createFactoryState } from '@/logic/factory/engine'
import { createAchievementStats } from '@/logic/factory/achievements'
import type { AchievementStats, CampaignQuest } from '@/types/factory'

const quest = (id: string, chapter: number, order: number): CampaignQuest => ({
  id,
  chapter,
  order,
  name: id,
  main: { type: 'building', target: 'mine', amount: 1 },
  sub: [],
  reward: {}
})

const quests = [quest('1-1', 1, 1), quest('1-2', 1, 2), quest('1-3', 1, 3), quest('1-4', 1, 4)]

describe('campaign anchor', () => {
  it('老存档没有锚点时按 claimed 推导第一个未领取任务', () => {
    expect(resolveCampaignAnchor({ claimed: ['1-1'] }, quests).anchor?.id).toBe('1-2')
  })

  it('当前任务之前插入新任务不会把锚点顶回去', () => {
    const inserted = [quest('1-1', 1, 1), quest('1-2', 1, 2), quest('1-2b', 1, 2.5), quest('1-3', 1, 3)]
    const result = resolveCampaignAnchor(
      { claimed: ['1-1', '1-2'], anchorId: '1-3', anchorChapter: 1, anchorOrder: 3 },
      inserted
    )
    expect(result.anchor?.id).toBe('1-3')
    expect(result.skipped).toContain('1-2b')
  })

  it('当前任务被删除时按保存顺序找后继，不回到第一个任务', () => {
    const result = resolveCampaignAnchor(
      { claimed: ['1-1', '1-2'], anchorId: '1-3', anchorChapter: 1, anchorOrder: 3 },
      [quest('1-1', 1, 1), quest('1-2', 1, 2), quest('1-4', 1, 4)]
    )
    expect(result.anchor?.id).toBe('1-4')
    expect(result.skipped).toContain('1-3')
  })

  it('当前任务之后的新任务只能在领取后成为后继', () => {
    const inserted = [...quests, quest('1-3b', 1, 3.5)]
    expect(
      resolveCampaignAnchor({ claimed: ['1-1', '1-2'], anchorId: '1-3', anchorChapter: 1, anchorOrder: 3 }, inserted)
        .anchor?.id
    ).toBe('1-3')
    expect(
      resolveCampaignAnchor(
        { claimed: ['1-1', '1-2', '1-3'], anchorId: '1-3', anchorChapter: 1, anchorOrder: 3 },
        inserted
      ).anchor?.id
    ).toBe('1-3b')
  })

  it('没有后继时保留边界，前置新增任务仍为 skipped', () => {
    const noSuccessor = resolveCampaignAnchor({ claimed: ['1-1', '1-2', '1-3'], anchorChapter: 1, anchorOrder: 3 }, [
      quest('1-1', 1, 1),
      quest('1-2', 1, 2),
      quest('1-2b', 1, 2.5),
      quest('1-3', 1, 3)
    ])
    expect(noSuccessor.anchor).toBeNull()
    expect(noSuccessor.skipped).toContain('1-2b')
  })

  it('没有后继后新增的后续任务仍可以成为当前任务', () => {
    const next = resolveCampaignAnchor({ claimed: ['1-1', '1-2', '1-3'], anchorChapter: 1, anchorOrder: 3 }, [
      quest('1-1', 1, 1),
      quest('1-2', 1, 2),
      quest('1-3', 1, 3),
      quest('1-4', 1, 4)
    ])
    expect(next.anchor?.id).toBe('1-4')
  })

  it('后续任务即使目标达成也不能提前 ready', () => {
    const ctx = {
      factory: createFactoryState('standard'),
      clearCounts: {},
      outposts: 0,
      routeCapacity: 0,
      ships: {},
      cycle: 1,
      launchCount: 0,
      anchorQuestId: '1-1',
      anchorChapter: 1,
      anchorOrder: 1,
      readyQuests: new Set(['1-2'])
    }
    expect(questStatus(quest('1-1', 1, 1), ctx, new Set())).toBe('active')
    expect(questStatus(quest('1-2', 1, 2), ctx, new Set())).toBe('locked')
  })

  it('老存档没有锚点且 ready 含未来任务时，只保留当前锚点一条', () => {
    const account = createFactoryAccount()
    account.campaignAnchorId = undefined
    account.campaignAnchorChapter = undefined
    account.campaignAnchorOrder = undefined
    account.campaignClaimed = ['1-1', '1-2']
    account.campaignReady = ['1-3', '1-4']
    normalizeFactoryAccount(account)
    expect(account.campaignAnchorId).toBe('1-3')
    expect(account.campaignReady).toEqual(['1-3'])
  })

  it('当前任务定义被重写时清 ready 但保留锚点', () => {
    const account = createFactoryAccount()
    account.campaignAnchorId = '1-1'
    account.campaignAnchorChapter = 1
    account.campaignAnchorOrder = 1
    account.campaignReady = ['1-1']
    account.campaignReadyHash = { '1-1': 'old-definition' }
    normalizeCampaignAnchorAccount(account)
    expect(account.campaignAnchorId).toBe('1-1')
    expect(account.campaignReady).toEqual([])
  })

  it('成就统计缺字段时逐字段补默认值，不重置已有累计值', () => {
    const account = createFactoryAccount()
    account.achStats = { salvagedWreck: 7 } as AchievementStats
    normalizeFactoryAccount(account)
    expect(account.achStats.salvagedWreck).toBe(7)
    expect(account.achStats.zeroLoss).toBe(false)
    expect(account.achStats).toEqual({ ...createAchievementStats(), salvagedWreck: 7 })
  })
})
