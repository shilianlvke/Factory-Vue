/**
 * 进度面板的展示层工具：只负责把进度领域数据翻译成用户能读懂的短文案。
 *
 * 任务目标 / 奖励字段来自 `src/content/progression/README.md` 的全字段说明；
 * 这里刻意只保留“做什么、还差多少、给什么”，不把 desc、tags、内部 id 整体铺开。
 */

import {
  BUILDINGS,
  EQUIPMENT_ICON,
  EQUIPMENT_META,
  MATERIAL_IDS,
  MATERIALS,
  PAYLOAD_ICON,
  PAYLOAD_NAME,
  RECIPE_MAP,
  SUIT_ICON,
  SUIT_NAME,
  TECH_MAP
} from '@/config/legacyGameConfig'
import type { AchievementRule, AchievementStats } from '@/logic/progression/contracts'
import type {
  BuildingId,
  CampaignGoal,
  CampaignReward,
  EquipmentId,
  MaterialId,
  PayloadId,
  SuitTier,
  TechId
} from '@/types/factory'

export function formatAmount(n: number): string {
  if (!Number.isFinite(n)) return '0'
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(1)
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, value))
}

function materialName(id: string): string {
  return MATERIALS[id as MaterialId]?.name ?? id
}

function buildingName(id: string): string {
  return BUILDINGS[id as BuildingId]?.name ?? id
}

function techName(id: string): string {
  return TECH_MAP[id as TechId]?.name ?? id
}

function recipeName(id: string): string {
  return RECIPE_MAP[id]?.name ?? id
}

/** 任务目标的“做什么”部分 */
export function goalTitle(goal: CampaignGoal): string {
  const target = String(goal.target ?? '')
  switch (goal.type) {
    case 'produce':
      return `生产 ${target === 'automationPack' ? '红色科技包（装配机）' : materialName(target)}`
    case 'building':
      return `建造 ${buildingName(target)}`
    case 'buildingLevel':
      return `${buildingName(target)} 等级`
    case 'buildingTotal':
      return '全星球建筑实例'
    case 'material':
      return `持有 ${materialName(target)}`
    case 'payload':
      return `装载 ${PAYLOAD_NAME[target as PayloadId] ?? target}`
    case 'ship':
      return `拥有 ${target || '舰船'}`
    case 'research':
      return `研究「${techName(target)}」`
    case 'wave':
      return `通过防线战第 ${target} 波`
    case 'outpost':
      return '建立前哨'
    case 'routeCapacity':
      return '前哨航线总运力'
    case 'cycle':
      return '当前周目'
    case 'launch':
      return '累计发射火箭'
    case 'powerMachine':
      return `安装 ${target === 'steamTurbine' ? '汽轮机' : '蒸汽机'}`
    default:
      return '完成目标'
  }
}

/** 任务目标的阈值部分 */
export function goalRequirement(goal: CampaignGoal): string {
  switch (goal.type) {
    case 'produce':
      return `≥ ${goal.amount}/s`
    case 'building':
    case 'payload':
    case 'ship':
    case 'powerMachine':
      return `× ${goal.amount}`
    case 'buildingLevel':
      return `合计等级 ≥ ${goal.amount}`
    case 'buildingTotal':
      return `≥ ${goal.amount} 座`
    case 'material':
      return `≥ ${formatAmount(goal.amount)}`
    case 'research':
      return '完成研究'
    case 'wave':
      return `通关 ${goal.amount} 次`
    case 'outpost':
      return `≥ ${goal.amount} 个`
    case 'routeCapacity':
      return `≥ ${formatAmount(goal.amount)}`
    case 'cycle':
      return `≥ 第 ${goal.amount} 周目`
    case 'launch':
      return `≥ ${goal.amount} 次`
    default:
      return `≥ ${goal.amount}`
  }
}

/** 当前值短文案，不重复阈值 */
export function goalValueLabel(goal: CampaignGoal, current: number): string {
  switch (goal.type) {
    case 'produce':
      return `${current.toFixed(2)}/s`
    case 'research':
      return current >= 1 ? '已完成' : '未完成'
    case 'wave':
      return `${Math.floor(current)} 次`
    case 'cycle':
      return `第 ${Math.floor(current)} 周目`
    case 'buildingTotal':
      return `${Math.floor(current)} 座`
    case 'outpost':
      return `${Math.floor(current)} 个`
    case 'launch':
      return `${Math.floor(current)} 次`
    default:
      return formatAmount(current)
  }
}

export function goalPercent(current: number, target: number): number {
  return target > 0 ? clampPercent((current / target) * 100) : 0
}

export type RewardKind =
  | 'material'
  | 'building'
  | 'payload'
  | 'equipment'
  | 'ship'
  | 'darkMatter'
  | 'recipe'
  | 'bonus'
  | 'module'
  | 'suit'

export interface RewardItem {
  key: string
  kind: RewardKind
  label: string
  /** FactoryIcon 资源 id；为空时由组件按 kind 选 lucide 图标 */
  icon?: string
  /** 数量短文案；配方解锁这类没有数量时为空 */
  amount: string
}

/** 把奖励的 11 类字段折叠成一组短标签 */
export function rewardItems(reward: CampaignReward): RewardItem[] {
  const out: RewardItem[] = []
  for (const [id, amount] of Object.entries(reward.materials ?? {})) {
    out.push({
      key: `material:${id}`,
      kind: 'material',
      icon: id,
      label: materialName(id),
      amount: `×${formatAmount(amount ?? 0)}`
    })
  }
  for (const [id, amount] of Object.entries(reward.payloads ?? {})) {
    const key = id as PayloadId
    out.push({
      key: `payload:${id}`,
      kind: 'payload',
      icon: PAYLOAD_ICON[key],
      label: PAYLOAD_NAME[key] ?? id,
      amount: `×${amount ?? 0}`
    })
  }
  for (const [id, amount] of Object.entries(reward.equipment ?? {})) {
    const key = id as EquipmentId
    out.push({
      key: `equipment:${id}`,
      kind: 'equipment',
      icon: EQUIPMENT_ICON[key],
      label: EQUIPMENT_META[key]?.name ?? id,
      amount: `×${amount ?? 0}`
    })
  }
  for (const [id, amount] of Object.entries(reward.ships ?? {})) {
    out.push({ key: `ship:${id}`, kind: 'ship', label: id, amount: `×${amount ?? 0}` })
  }
  for (const [id, amount] of Object.entries(reward.buildings ?? {})) {
    out.push({
      key: `building:${id}`,
      kind: 'building',
      icon: id,
      label: buildingName(id),
      amount: `×${amount ?? 0}`
    })
  }
  for (const [id, amount] of Object.entries(reward.buildingLevels ?? {})) {
    out.push({
      key: `buildingLevel:${id}`,
      kind: 'building',
      icon: id,
      label: buildingName(id),
      amount: `+${amount ?? 0} 级`
    })
  }
  if (reward.darkMatter)
    out.push({ key: 'darkMatter', kind: 'darkMatter', label: '暗物质', amount: `×${formatAmount(reward.darkMatter)}` })
  for (const id of reward.unlockRecipes ?? []) {
    out.push({ key: `recipe:${id}`, kind: 'recipe', label: `解锁 ${recipeName(id)}`, amount: '' })
  }
  for (const [id, ratio] of Object.entries(reward.recipeBonus ?? {})) {
    out.push({
      key: `bonus:${id}`,
      kind: 'bonus',
      label: `${recipeName(id)} 产能`,
      amount: `+${Math.round((ratio ?? 0) * 100)}%`
    })
  }
  if (reward.moduleSlotBonus)
    out.push({ key: 'moduleSlot', kind: 'module', label: '模块槽位', amount: `+${reward.moduleSlotBonus}` })
  if (reward.suit) {
    out.push({
      key: `suit:${reward.suit}`,
      kind: 'suit',
      icon: SUIT_ICON[reward.suit as SuitTier],
      label: SUIT_NAME[reward.suit as SuitTier] ?? reward.suit,
      amount: ''
    })
  }
  return out
}

export interface AchievementProgressContext {
  stats: AchievementStats
  counters: Record<string, number>
  flags: Record<string, boolean>
  launchCount: number
  cycle: number
  outpostsActive: number
  materialKinds: number
  materialCount: number
  /** 工厂世界秒 */
  now: number
}

export interface AchievementProgress {
  percent: number
  /** 一行读数，例如“440 / 600 秒” */
  text: string
  /** 是否有可比较的数值；false 时只展示状态文字，不画进度条 */
  measured: boolean
}

type StatRule = Extract<AchievementRule, { kind: 'stat' }>
type CounterRule = Extract<AchievementRule, { kind: 'counter' }>

function statText(key: keyof AchievementStats, current: number, target: number): string {
  if (key === 'fullLoadSeconds') return `${formatAmount(Math.floor(current))} / ${formatAmount(target)} 秒`
  if (key === 'salvagedWreck') return `${formatAmount(Math.floor(current))} / ${formatAmount(target)} 残骸`
  if (key === 'rustHpKilled') return `${formatAmount(current)} / ${formatAmount(target)} HP`
  return `${formatAmount(current)} / ${formatAmount(target)}`
}

function statProgress(rule: StatRule, ctx: AchievementProgressContext): AchievementProgress {
  if (rule.key === 'bankruptAt') {
    if (ctx.stats.bankruptAt <= 0) return { percent: 0, text: '尚未触发破产', measured: false }
    const remaining = Math.max(0, 3600 - (ctx.now - ctx.stats.bankruptAt))
    if (remaining <= 0) return { percent: 0, text: '恢复窗口已结束', measured: false }
    const target = 100000
    return {
      percent: clampPercent((ctx.materialCount / target) * 100),
      text: `库存 ${formatAmount(ctx.materialCount)} / 10 万 · 剩 ${Math.ceil(remaining / 60)} 分钟`,
      measured: true
    }
  }

  const value = ctx.stats[rule.key]
  if (typeof value === 'boolean' || typeof rule.value === 'boolean') {
    const met = rule.op === 'eq' && value === rule.value
    return { percent: met ? 100 : 0, text: met ? '已达成' : '未达成', measured: false }
  }
  const current = typeof value === 'number' ? value : 0
  const target = typeof rule.value === 'number' ? rule.value : 0
  return {
    percent: rule.op === 'eq' ? (current === target ? 100 : 0) : clampPercent((current / target) * 100),
    text: statText(rule.key, current, target),
    measured: true
  }
}

function counterValue(rule: CounterRule, ctx: AchievementProgressContext): number | undefined {
  const explicit = ctx.counters[rule.key]
  if (typeof explicit === 'number') return explicit
  if (rule.key === 'launch.count') return ctx.launchCount
  if (rule.key === 'cycle.max') return ctx.cycle
  if (rule.key.startsWith('wave.clear.')) return 0
  return undefined
}

function counterText(rule: CounterRule, value: number): string {
  if (rule.key === 'launch.count') return `已发射 ${formatAmount(value)} / ${rule.gte} 次`
  if (rule.key === 'cycle.max') return `最高周目 ${formatAmount(value)} / ${rule.gte}`
  if (rule.key === 'outpost.max') return `历史前哨 ${formatAmount(value)} / ${rule.gte} 个`
  if (rule.key.startsWith('wave.clear.'))
    return `第 ${rule.key.slice('wave.clear.'.length)} 波 ${formatAmount(value)} / ${rule.gte} 次`
  if (rule.key.startsWith('building.built.')) {
    return `建造 ${buildingName(rule.key.slice('building.built.'.length))} ${formatAmount(value)} / ${rule.gte}`
  }
  if (rule.key.startsWith('research.completed.')) {
    return `完成「${techName(rule.key.slice('research.completed.'.length))}」${formatAmount(value)} / ${rule.gte}`
  }
  if (rule.key === 'market.trade.count') return `交易 ${formatAmount(value)} / ${rule.gte} 次`
  return `${formatAmount(value)} / ${rule.gte}`
}

function counterProgress(rule: CounterRule, ctx: AchievementProgressContext): AchievementProgress | null {
  const value = counterValue(rule, ctx)
  if (value === undefined) return null
  return { percent: clampPercent((value / rule.gte) * 100), text: counterText(rule, value), measured: true }
}

/**
 * 数据驱动规则的实时进度；`builtin`（calculator / bankrupt 的旧判定器）不在这里估算。
 * 未写入运行时的 counter key 返回 null，避免展示恒为 0 的假进度。
 */
export function achievementProgress(
  rule: AchievementRule,
  ctx: AchievementProgressContext
): AchievementProgress | null {
  switch (rule.kind) {
    case 'stat':
      return statProgress(rule, ctx)
    case 'counter':
      return counterProgress(rule, ctx)
    case 'flag': {
      const met = ctx.flags[rule.key] === true
      return { percent: met ? 100 : 0, text: met ? '已触发' : '未触发', measured: false }
    }
    case 'collection': {
      const total = MATERIAL_IDS.length
      return {
        percent: total > 0 ? clampPercent((ctx.materialKinds / total) * 100) : 0,
        text: `已收集 ${ctx.materialKinds} / ${total} 种`,
        measured: true
      }
    }
    case 'predicate':
      return {
        percent: clampPercent((ctx.outpostsActive / rule.gte) * 100),
        text: `运转前哨 ${ctx.outpostsActive} / ${rule.gte}`,
        measured: true
      }
    case 'builtin':
      return { percent: 0, text: '按运行时条件判定', measured: false }
    default:
      return null
  }
}
