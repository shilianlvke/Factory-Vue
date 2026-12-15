/**
 * 战役任务表与判定、奖励校验。
 * 运行：pnpm run smoke:factory-campaign
 */
import assert from 'node:assert/strict'
import { PROGRESSION_CONTENT } from '@/config/progression/content'

const CAMPAIGN_QUESTS = PROGRESSION_CONTENT.quests
const CAMPAIGN_CHAPTERS = PROGRESSION_CONTENT.chapters
const QUEST_MAP = Object.fromEntries(CAMPAIGN_QUESTS.map(quest => [quest.id, quest]))
import { createFactoryAccount } from '@/logic/factory/account'
import { claimQuestRewardAccount, launchRocketAccount } from '@/logic/factory/actions'
import { createFactoryState, grantBuilding, isRecipeUnlocked } from '@/logic/factory/engine'
import { ProductionWindow } from '@/logic/factory/diagnostics'
import {
  applyReward,
  goalProgress,
  isChapterUnlocked,
  isGoalMet,
  isQuestComplete,
  questGuidance,
  questStatus,
  type CampaignAccount,
  type CampaignContext
} from '@/logic/factory/campaign'
import { normalizeCampaignAnchorAccount, resolveCampaignAnchor } from '@/logic/factory/campaignProgress'
import type { CampaignQuest } from '@/types/factory'

const emptyCtx = (factory = createFactoryState('standard')): CampaignContext => ({
  factory,
  clearCounts: {},
  outposts: 0,
  routeCapacity: 0,
  ships: {},
  cycle: 1,
  launchCount: 0
})

// ---------- 表规模 ----------
assert.equal(CAMPAIGN_QUESTS.length, 132, `任务总数应为 132，实际 ${CAMPAIGN_QUESTS.length}`)
assert.deepEqual(
  CAMPAIGN_CHAPTERS.map(c => c.quests.length),
  [16, 18, 20, 18, 18, 22, 20],
  '各章任务数应为 16/18/20/18/18/22/20'
)
const ids = new Set(CAMPAIGN_QUESTS.map(q => q.id))
assert.equal(ids.size, 132, '任务 id 应唯一')
assert.equal(QUEST_MAP['1-2']!.reward.materials?.ironPlate, 200, '奖励放大应只发生一次，且不修改原始定义')

// ---------- 目标判定 ----------
{
  const factory = createFactoryState('standard')
  const ctx = emptyCtx(factory)
  assert.ok(!isGoalMet({ type: 'building', target: 'mine', amount: 1 }, ctx), '无矿井时目标未达成')
  grantBuilding(factory, 'mine')
  assert.ok(isGoalMet({ type: 'building', target: 'mine', amount: 1 }, ctx), '建成矿井后达成')
  factory.stock.ironOre = 60
  assert.ok(isGoalMet({ type: 'material', target: 'ironOre', amount: 50 }, ctx), '持有材料判定')
  assert.ok(!isGoalMet({ type: 'research', target: 'power', amount: 1 }, ctx), '未研究科技')
  factory.techs.push('power')
  assert.ok(isGoalMet({ type: 'research', target: 'power', amount: 1 }, ctx), '完成科技判定')
}

// ---------- 产能目标：短窗口使用真实秒数，而不是固定除以 60 ----------
{
  const factory = createFactoryState('standard')
  const window = new ProductionWindow()
  window.add(factory, { powerRatio: 1, produced: { ironPlate: 6.3 }, consumed: {}, researched: [] }, 10)
  const ctx: CampaignContext = { ...emptyCtx(factory), productionWindow: window }
  assert.ok(isGoalMet({ type: 'produce', target: 'ironPlate', amount: 0.6 }, ctx), '10 秒产 6.3 铁板应为 0.63/s')
  assert.ok(!isGoalMet({ type: 'produce', target: 'ironPlate', amount: 0.7 }, ctx), '0.63/s 不应满足 0.7/s')
}

// ---------- 流体材料目标读取 fluids，而不是固体 stock ----------
{
  const factory = createFactoryState('standard')
  factory.fluids.heavyOil = 2000
  const ctx = emptyCtx(factory)
  assert.ok(isGoalMet({ type: 'material', target: 'heavyOil', amount: 2000 }, ctx), '重油任务应读取流体库存')
  assert.equal(
    goalProgress({ type: 'material', target: 'heavyOil', amount: 2000 }, ctx).current,
    2000,
    '重油任务进度应为 2000'
  )
}

// ---------- 流体产能目标读取材料产能而不是配方 id ----------
{
  const factory = createFactoryState('standard')
  const ctx = { ...emptyCtx(factory), productionMaterialRates: { petroleumGas: 12 } }
  assert.ok(isGoalMet({ type: 'produce', target: 'petroleumGas', amount: 10 }, ctx), '石油气产能目标应读取材料产能')
  assert.equal(
    goalProgress({ type: 'produce', target: 'petroleumGas', amount: 10 }, ctx).current,
    12,
    '石油气任务进度应为 12/s'
  )
}

// ---------- 3-19 前哨目标：不应再被大型货船需求卡死 ----------
{
  const ctx = { ...emptyCtx(), outposts: 1, ships: {} }
  assert.ok(isQuestComplete(QUEST_MAP['3-19']!, ctx), '拥有前哨后 3-19 应完成')
  const progress = goalProgress(QUEST_MAP['3-19']!.main, ctx)
  assert.equal(progress.current, 1, '前哨进度应为 1')
}

// ---------- 发电机械任务目标 ----------
{
  const factory = createFactoryState('standard')
  grantBuilding(factory, 'boiler')
  const goal = { type: 'powerMachine' as const, target: 'steamEngine', amount: 1 }
  assert.ok(!isGoalMet(goal, emptyCtx(factory)), '未安装蒸汽机时任务不应完成')
  factory.buildings.find(b => b.type === 'boiler')!.slots[0]!.powerMachine = 'steamEngine'
  assert.ok(isGoalMet(goal, emptyCtx(factory)), '安装蒸汽机后任务应完成')
  assert.equal(goalProgress(goal, emptyCtx(factory)).current, 1, '蒸汽机进度应为 1')
}

// ---------- 引导：1-4 通电前应先研究电力 ----------
{
  const ctx = emptyCtx()
  const guidance = questGuidance(QUEST_MAP['1-4']!, ctx)
  assert.equal(guidance?.techId, 'power', '1-4 应引导先研究电力系统')
}

// ---------- 波次目标按“具体波号”判定，不能用已通过的低波次冒充 ----------
{
  const ctx: CampaignContext = { ...emptyCtx(), clearCounts: { 1: 1 } }
  assert.ok(isGoalMet({ type: 'wave', target: 1, amount: 1 }, ctx), '通过第 1 波应满足第 1 波目标')
  assert.ok(!isGoalMet({ type: 'wave', target: 3, amount: 1 }, ctx), '通过第 1 波不应满足第 3 波目标')
  assert.equal(goalProgress({ type: 'wave', target: 3, amount: 1 }, ctx).current, 0, '第 3 波进度应仍为 0')
}

// ---------- 完成态锁存：产能回落后不应退回进行中 ----------
{
  const factory = createFactoryState('standard')
  const ctx: CampaignContext = {
    ...emptyCtx(factory),
    readyQuests: new Set(CAMPAIGN_QUESTS.filter(quest => quest.chapter === 1).map(quest => quest.id))
  }
  assert.equal(questStatus(QUEST_MAP['1-1']!, ctx, new Set()), 'ready', '已锁存的完成态不应被实时产能回退')
  assert.equal(questStatus(QUEST_MAP['1-2']!, ctx, new Set()), 'locked', '当前任务未领取时，后续任务不能提前解锁')
  assert.ok(!isChapterUnlocked(2, ctx), '当前任务仍 ready 时第 2 章不应解锁')
}

// ---------- 状态机与章节解锁 ----------
{
  const factory = createFactoryState('standard')
  const ctx = emptyCtx(factory)
  assert.equal(questStatus(QUEST_MAP['1-1']!, ctx, new Set()), 'active', '1-1 初始应为进行中')
  assert.equal(questStatus(QUEST_MAP['1-2']!, ctx, new Set()), 'locked', '1-2 前序未完成应锁定')
  assert.equal(questStatus(QUEST_MAP['2-1']!, ctx, new Set()), 'locked', '第 2 章未解锁')
  // 完成 1-1：矿井 + 铁矿石 50
  grantBuilding(factory, 'mine')
  factory.stock.ironOre = 60
  assert.ok(isQuestComplete(QUEST_MAP['1-1']!, ctx), '1-1 目标达成')
  assert.equal(questStatus(QUEST_MAP['1-1']!, ctx, new Set()), 'ready', '1-1 达成可领取')
  assert.equal(questStatus(QUEST_MAP['1-2']!, ctx, new Set()), 'locked', '1-1 未领取时 1-2 仍锁定')
  assert.ok(!isChapterUnlocked(2, ctx), '第 1 章未领取完第 2 章锁')
  // 领取 1-1 后，1-2 才成为当前任务
  assert.equal(questStatus(QUEST_MAP['1-2']!, ctx, new Set(['1-1'])), 'active', '领取 1-1 后 1-2 才进行中')
  assert.equal(questStatus(QUEST_MAP['1-3']!, ctx, new Set(['1-1'])), 'locked', '1-3 仍应锁定')
}

// ---------- 奖励发放 ----------
{
  const factory = createFactoryState('standard')
  const account: CampaignAccount = { ships: {}, darkMatter: 0 }
  const r3 = QUEST_MAP['3-3']!.reward // 塑料配方解锁
  applyReward(r3, factory, account)
  assert.ok(isRecipeUnlocked(factory, 'plastic'), '任务解锁塑料配方')
  assert.ok(!isRecipeUnlocked(factory, 'sulfuricAcid'), '未解锁的硫酸配方仍锁')

  const r2 = QUEST_MAP['1-2']!.reward // 铁板 ×100
  applyReward(r2, factory, account)
  assert.ok((factory.stock.ironPlate ?? 0) >= 140, '材料奖励入仓')

  applyReward({ buildings: { stoneFurnace: 1 } }, factory, account)
  assert.ok(
    factory.buildings.some(b => b.type === 'stoneFurnace'),
    '建筑实例奖励'
  )

  applyReward({ buildingLevels: { electricFurnace: 1 } }, factory, account)
  const ef = factory.buildings.find(b => b.type === 'electricFurnace')
  assert.ok(ef && ef.level >= 2, '无实例时新建并给等级')

  applyReward({ recipeBonus: { copperCable: 0.1 } }, factory, account)
  assert.equal(factory.recipeBonus?.copperCable, 0.1, '配方产能加成')

  applyReward({ moduleSlotBonus: 1 }, factory, account)
  assert.equal(factory.moduleSlotBonus, 1, '模块槽位加成')

  applyReward({ suit: 'reinforced' }, factory, account)
  assert.equal(factory.suit, 'reinforced', '工程服解锁')

  applyReward({ darkMatter: 500, ships: { 大型货船: 2 } }, factory, account)
  assert.equal(account.darkMatter, 500, '暗物质奖励')
  assert.equal(account.ships['大型货船'], 2, '舰船奖励')
}

// ---------- 锚点与顺序锁：当前任务删除/前置插入/重写/后续提前达标 ----------
{
  const quest = (id: string, chapter: number, order: number): CampaignQuest => ({
    id,
    chapter,
    order,
    name: id,
    main: { type: 'material', target: 'ironOre', amount: 1 },
    sub: [],
    reward: {}
  })

  const base = [quest('1-1', 1, 1), quest('1-2', 1, 2), quest('1-3', 1, 3), quest('1-4', 1, 4)]

  // 老存档没有锚点：按 claimed 推导第一个未领取，不回第一个
  const legacy = resolveCampaignAnchor({ claimed: ['1-1'] }, base)
  assert.equal(legacy.anchor?.id, '1-2', '老存档应按 claimed 推导到 1-2')

  // 当前任务之前插入新任务：新任务 skipped，锚点不变
  const insertedBefore = [quest('1-1', 1, 1), quest('1-2', 1, 2), quest('1-2b', 1, 2.5), quest('1-3', 1, 3)]
  const before = resolveCampaignAnchor(
    { claimed: ['1-1', '1-2'], anchorId: '1-3', anchorChapter: 1, anchorOrder: 3 },
    insertedBefore
  )
  assert.equal(before.anchor?.id, '1-3', '前置插入不能把锚点顶回新任务')
  assert.ok(before.skipped.includes('1-2b'), '前置插入的新任务应标记 skipped')

  // 当前任务被删除：按保存的 chapter/order 找后继，不回第一个
  const deleted = resolveCampaignAnchor(
    { claimed: ['1-1', '1-2'], anchorId: '1-3', anchorChapter: 1, anchorOrder: 3 },
    [quest('1-1', 1, 1), quest('1-2', 1, 2), quest('1-4', 1, 4)]
  )
  assert.equal(deleted.anchor?.id, '1-4', '当前任务删除后应找到 1-4，而不是回到 1-1')
  assert.ok(deleted.skipped.includes('1-3'), '被删除的当前任务应进入 skipped')

  // 当前任务之后新增任务：领取当前任务后才成为后继
  const insertedAfter = [...base, quest('1-3b', 1, 3.5)]
  assert.equal(
    resolveCampaignAnchor({ claimed: ['1-1', '1-2'], anchorId: '1-3', anchorChapter: 1, anchorOrder: 3 }, insertedAfter)
      .anchor?.id,
    '1-3',
    '当前任务之后的新任务不能立即成为当前任务'
  )
  assert.equal(
    resolveCampaignAnchor(
      { claimed: ['1-1', '1-2', '1-3'], anchorId: '1-3', anchorChapter: 1, anchorOrder: 3 },
      insertedAfter
    ).anchor?.id,
    '1-3b',
    '领取当前任务后应推进到其后继 1-3b'
  )

  // 当前任务被重写：同 id 保留锚点，readyHash 变化时只清 ready
  const account = createFactoryAccount()
  account.campaignAnchorId = '1-1'
  account.campaignAnchorChapter = 1
  account.campaignAnchorOrder = 1
  account.campaignReady = ['1-1']
  account.campaignReadyHash = { '1-1': 'old-definition' }
  normalizeCampaignAnchorAccount(account)
  assert.equal(account.campaignAnchorId, '1-1', '重写后锚点 id 不变')
  assert.deepEqual(account.campaignReady, [], 'readyHash 变化应清掉旧 ready')

  // 领取只能作用于当前锚点，未来任务即使残留在 ready 也不能领
  const claimAccount = createFactoryAccount()
  claimAccount.campaignAnchorId = '1-1'
  claimAccount.campaignAnchorChapter = 1
  claimAccount.campaignAnchorOrder = 1
  claimAccount.campaignReady = ['1-2']
  assert.equal(claimQuestRewardAccount(claimAccount, '1-2'), false, '未来任务不能提前领取')
  normalizeCampaignAnchorAccount(claimAccount)
  assert.deepEqual(claimAccount.campaignReady, [], '非锚点的 ready 应在归一化时清掉')

  // 发射周目切换：ready/anchor/skipped 必须一起清掉
  const launchAccount = createFactoryAccount()
  launchAccount.factory.rockets = 1
  launchAccount.factory.payloads.seedPod = 1
  launchAccount.campaignReady = ['1-1']
  launchAccount.campaignSkipped = ['1-2']
  launchAccount.campaignAnchorId = '1-3'
  const launch = launchRocketAccount(launchAccount, {})
  assert.ok(launch.ok, '有火箭和种子舱时应能发射')
  assert.deepEqual(launchAccount.campaignReady, [], '发射后不能保留上一周目 ready')
  assert.deepEqual(launchAccount.campaignSkipped, [], '发射后不能保留上一周目 skipped')
  assert.equal(launchAccount.campaignAnchorId, '1-1', '新周目应重新锚定到第一个任务')
}

console.log('战役冒烟通过：132 条任务表、目标判定、状态机、锚点顺序锁、奖励发放')
