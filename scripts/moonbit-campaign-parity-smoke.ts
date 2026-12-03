/**
 * 战役目标判定对拍：冻结 TS 参考实现 vs MoonBit JS / Native。
 * Wasm 后端暂不覆盖：字符串参数需要额外胶水层。
 * 运行：pnpm run smoke:moonbit-campaign
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import * as mb from '@moonbit/core'
import { campaignContextJson, type CampaignContext } from '@/logic/factory/campaign'
import { ProductionWindow } from '@/logic/factory/diagnostics'
import { createFactoryState, grantBuilding } from '@/logic/factory/engine'
import type { CampaignGoal, CampaignQuest, PlanetFactory } from '@/types/factory'
import { referenceGoalProgress, referenceIsGoalMet, referenceIsQuestComplete } from './moonbit-campaign-reference'

const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9

const normalize = (goal: CampaignGoal) => ({
  type: goal.type,
  target: String(goal.target ?? ''),
  amount: goal.amount
})

function makeFactory(): PlanetFactory {
  const factory = createFactoryState('standard')
  assert.equal(grantBuilding(factory, 'mine'), true, '生成矿井')
  assert.equal(grantBuilding(factory, 'mine'), true, '生成第二座矿井')
  assert.equal(grantBuilding(factory, 'boiler'), true, '生成锅炉')
  const boiler = factory.buildings[factory.buildings.length - 1]!
  if (boiler.slots.length > 0) boiler.slots[0]!.powerMachine = 'steamEngine'
  factory.stock.ironOre = 60
  factory.fluids.heavyOil = 2000
  factory.payloads.seedPod = 1
  if (!factory.techs.includes('power')) factory.techs.push('power')
  return factory
}

function makeContext(factory: PlanetFactory = makeFactory()): CampaignContext {
  return {
    factory,
    clearCounts: { 1: 2 },
    outposts: 1,
    routeCapacity: 120,
    ships: { '殖民船': 1 },
    cycle: 2,
    launchCount: 3,
    productionMaterialRates: { ironPlate: 0.7 },
    productionRates: { ironPlate: 0.5 }
  }
}

function moonBitGoal(ctx: CampaignContext, goal: CampaignGoal): { met: boolean; current: number; target: number } {
  const output = mb.campaign_eval_goals(campaignContextJson(ctx), JSON.stringify([normalize(goal)])).trim()
  const [met, current, target] = output.split(',')
  return { met: met === '1', current: Number(current), target: Number(target) }
}

let checks = 0

const goals: CampaignGoal[] = [
  { type: 'building', target: 'mine', amount: 2 },
  { type: 'buildingLevel', target: 'mine', amount: 2 },
  { type: 'buildingTotal', amount: 3 },
  { type: 'material', target: 'ironOre', amount: 60 },
  { type: 'material', target: 'heavyOil', amount: 2000 },
  { type: 'payload', target: 'seedPod', amount: 1 },
  { type: 'ship', target: '殖民船', amount: 1 },
  { type: 'research', target: 'power', amount: 1 },
  { type: 'wave', target: 1, amount: 2 },
  { type: 'outpost', amount: 1 },
  { type: 'routeCapacity', amount: 120 },
  { type: 'cycle', amount: 2 },
  { type: 'launch', amount: 3 },
  { type: 'powerMachine', target: 'steamEngine', amount: 1 },
  { type: 'produce', target: 'ironPlate', amount: 0.7 },
  { type: 'produce', target: 'copperPlate', amount: 1 }
]

const ctx = makeContext()
for (const goal of goals) {
  const actual = moonBitGoal(ctx, goal)
  const expected = referenceGoalProgress(goal, ctx)
  assert.equal(actual.met, referenceIsGoalMet(goal, ctx), `${goal.type}/${String(goal.target)} met`)
  assert.ok(approx(actual.current, expected.current), `${goal.type}/${String(goal.target)} current ${actual.current} != ${expected.current}`)
  assert.ok(approx(actual.target, expected.target), `${goal.type}/${String(goal.target)} target`)
  checks += 3
}

// 停用建筑不计入等级目标，但仍计入实例数
{
  const factory = makeFactory()
  factory.buildings[0]!.enabled = false
  const disabledCtx = makeContext(factory)
  for (const goal of [
    { type: 'building', target: 'mine', amount: 2 },
    { type: 'buildingLevel', target: 'mine', amount: 2 },
    { type: 'buildingLevel', target: 'mine', amount: 1 }
  ] as CampaignGoal[]) {
    const actual = moonBitGoal(disabledCtx, goal)
    const expected = referenceGoalProgress(goal, disabledCtx)
    assert.equal(actual.met, referenceIsGoalMet(goal, disabledCtx), `停用建筑 ${goal.type} met`)
    assert.ok(approx(actual.current, expected.current), `停用建筑 ${goal.type} current`)
    checks += 2
  }
}

// 生产窗口回退
{
  const factory = makeFactory()
  const window = new ProductionWindow()
  window.add(factory, { powerRatio: 1, produced: { ironPlate: 6.3 }, consumed: {}, researched: [] }, 10)
  const windowCtx: CampaignContext = {
    ...makeContext(factory),
    productionMaterialRates: undefined,
    productionRates: undefined,
    productionWindow: window
  }
  for (const goal of [
    { type: 'produce', target: 'ironPlate', amount: 0.6 },
    { type: 'produce', target: 'ironPlate', amount: 0.7 }
  ] as CampaignGoal[]) {
    const actual = moonBitGoal(windowCtx, goal)
    const expected = referenceGoalProgress(goal, windowCtx)
    assert.equal(actual.met, referenceIsGoalMet(goal, windowCtx), `窗口 ${String(goal.target)} met`)
    assert.ok(approx(actual.current, expected.current), `窗口 ${String(goal.target)} current`)
    checks += 2
  }
}

// productionRates 回退
{
  const ratesCtx: CampaignContext = {
    ...makeContext(makeFactory()),
    productionMaterialRates: undefined,
    productionRates: { ironPlate: 0.4 }
  }
  const goal: CampaignGoal = { type: 'produce', target: 'ironPlate', amount: 0.4 }
  const actual = moonBitGoal(ratesCtx, goal)
  const expected = referenceGoalProgress(goal, ratesCtx)
  assert.equal(actual.met, referenceIsGoalMet(goal, ratesCtx), 'productionRates met')
  assert.ok(approx(actual.current, expected.current), 'productionRates current')
  checks += 2
}

// 任务批处理
{
  const quests: CampaignQuest[] = [
    {
      id: 'q1',
      chapter: 1,
      name: 'q1',
      main: { type: 'building', target: 'mine', amount: 2 },
      sub: [{ type: 'material', target: 'ironOre', amount: 50 }],
      reward: {}
    },
    {
      id: 'q2',
      chapter: 1,
      name: 'q2',
      main: { type: 'produce', target: 'copperPlate', amount: 1 },
      sub: [],
      reward: {}
    }
  ]
  const questsJson = JSON.stringify(quests.map(quest => ({ id: quest.id, main: normalize(quest.main), sub: quest.sub.map(normalize) })))
  const lines = mb.campaign_complete_quests(campaignContextJson(ctx), questsJson).trim().split('\n')
  quests.forEach((quest, index) => {
    const flag = lines[index]!.split(',')[1]
    assert.equal(flag === '1', referenceIsQuestComplete(quest, ctx), `任务 ${quest.id}`)
    checks += 1
  })
}

// Native 固定夹具：验证字符串 / JSON 在原生后端同样工作
{
  const nativePath = path.resolve(
    'moonbit/_build/native/release/build/cmd/parity',
    process.platform === 'win32' ? 'parity.exe' : 'parity'
  )
  assert.ok(fs.existsSync(nativePath), `缺少 ${nativePath}，请先运行 pnpm run moon:build`)
  const native = new Map<string, number>()
  for (const line of execFileSync(nativePath, [], { encoding: 'utf8' }).trim().split(/\r?\n/)) {
    const parts = line.split(',')
    const value = Number(parts.pop())
    native.set(parts.join(','), value)
  }

  const nativeContext =
    '{"buildingCounts":{"mine":1},"materials":{"ironOre":60},"techs":["power"],"productionMaterialRates":{"ironPlate":0.5}}'
  const nativeGoals = [
    '{"type":"building","target":"mine","amount":1}',
    '{"type":"material","target":"ironOre","amount":50}',
    '{"type":"research","target":"power","amount":1}',
    '{"type":"produce","target":"ironPlate","amount":0.5}',
    '{"type":"produce","target":"copperPlate","amount":1}'
  ]
  nativeGoals.forEach((goal, index) => {
    const nativeMet = native.get(`cm,${index}`)
    const nativeCurrent = native.get(`cc,${index}`)
    assert.notEqual(nativeMet, undefined, `Native cm,${index}`)
    assert.notEqual(nativeCurrent, undefined, `Native cc,${index}`)
    assert.equal(Number(mb.campaign_goal_met(nativeContext, goal)) === 1, nativeMet === 1, `Native met ${index}`)
    assert.ok(approx(mb.campaign_goal_current(nativeContext, goal), nativeCurrent!), `Native current ${index}`)
    checks += 2
  })
}

console.log(`战役目标判定对拍通过：${checks} 项，冻结参考 / JS / Native 一致`)
