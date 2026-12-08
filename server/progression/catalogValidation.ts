import { getActiveContent } from '@/content/active'
import { createAchievementStats } from '@/logic/factory/achievements'
import { SHIP_NAMES } from '@/config/factory/ships'
import { CAMPAIGN_GOAL_TYPES } from '@/logic/progression/contracts'
import type { AchievementRule, CampaignQuestDef, ProgressionCatalog, RetiredEntry } from '@/logic/progression/contracts'
import type { CampaignGoal, CampaignReward, SuitTier } from '@/types/factory'

export interface ValidationIssue {
  path: string
  code: string
  message: string
  level: 'error' | 'warning'
}

export interface ValidationResult {
  ok: boolean
  issues: ValidationIssue[]
}

const SUITS: SuitTier[] = ['basic', 'reinforced', 'modular']

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const text = (value: unknown, max = 200): boolean => typeof value === 'string' && value.trim().length > 0 && value.length <= max

const positive = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && value > 0

const numberKey = (value: unknown): boolean => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value < 1000

const knownMaterial = (id: string): boolean => Boolean(getActiveContent().itemById(id))
const knownBuilding = (id: string): boolean => Boolean(getActiveContent().buildingById(id))
const knownTech = (id: string): boolean => Boolean(getActiveContent().techById(id))
const knownRecipe = (id: string): boolean => Boolean(getActiveContent().recipeById(id))
const knownPayload = (id: string): boolean => Object.prototype.hasOwnProperty.call(getActiveContent().payloadName, id)

const validateGoal = (goal: CampaignGoal, path: string, issues: ValidationIssue[]): void => {
  if (!isObject(goal)) {
    issues.push({ path, code: 'goal_not_object', message: '目标必须是对象', level: 'error' })
    return
  }
  if (!CAMPAIGN_GOAL_TYPES.includes(goal.type)) {
    issues.push({ path: `${path}.type`, code: 'goal_type_unknown', message: `未知目标类型：${String(goal.type)}`, level: 'error' })
    return
  }
  if (!positive(goal.amount)) {
    issues.push({ path: `${path}.amount`, code: 'goal_amount_invalid', message: '目标阈值必须是正数', level: 'error' })
  }
  const target = goal.target
  switch (goal.type) {
    case 'produce':
    case 'material':
      if (typeof target !== 'string' || !knownMaterial(target)) {
        issues.push({ path: `${path}.target`, code: 'goal_target_unknown', message: `未知材料：${String(target)}`, level: 'error' })
      }
      break
    case 'building':
    case 'buildingLevel':
      if (typeof target !== 'string' || !knownBuilding(target)) {
        issues.push({ path: `${path}.target`, code: 'goal_target_unknown', message: `未知建筑：${String(target)}`, level: 'error' })
      }
      break
    case 'buildingTotal':
    case 'outpost':
    case 'routeCapacity':
    case 'cycle':
    case 'launch':
      break
    case 'payload':
      if (typeof target !== 'string' || !knownPayload(target)) {
        issues.push({ path: `${path}.target`, code: 'goal_target_unknown', message: `未知载荷：${String(target)}`, level: 'error' })
      }
      break
    case 'ship':
      if (typeof target !== 'string' || !SHIP_NAMES.includes(target)) {
        issues.push({ path: `${path}.target`, code: 'goal_target_unknown', message: `未知舰船：${String(target)}`, level: 'error' })
      }
      break
    case 'research':
      if (typeof target !== 'string' || !knownTech(target)) {
        issues.push({ path: `${path}.target`, code: 'goal_target_unknown', message: `未知科技：${String(target)}`, level: 'error' })
      }
      break
    case 'wave':
      if (!numberKey(target)) {
        issues.push({ path: `${path}.target`, code: 'goal_wave_invalid', message: '波次必须是正整数', level: 'error' })
      }
      break
    case 'powerMachine':
      if (target !== 'steamEngine' && target !== 'steamTurbine') {
        issues.push({ path: `${path}.target`, code: 'goal_power_unknown', message: '发电机械只能是 steamEngine/steamTurbine', level: 'error' })
      }
      break
  }
}

const validateReward = (reward: CampaignReward, path: string, issues: ValidationIssue[]): void => {
  if (!isObject(reward)) {
    issues.push({ path, code: 'reward_not_object', message: '奖励必须是对象', level: 'error' })
    return
  }
  const positiveMap = (value: unknown, keyPath: string, check: (id: string) => boolean): void => {
    if (!isObject(value)) return
    for (const [id, amount] of Object.entries(value)) {
      if (!positive(amount)) {
        issues.push({ path: `${keyPath}.${id}`, code: 'reward_amount_invalid', message: '奖励数量必须是正数', level: 'error' })
      }
      if (!check(id)) {
        issues.push({ path: `${keyPath}.${id}`, code: 'reward_target_unknown', message: `奖励目标不存在：${id}`, level: 'error' })
      }
    }
  }
  positiveMap(reward.materials, `${path}.materials`, knownMaterial)
  positiveMap(reward.payloads, `${path}.payloads`, knownPayload)
  positiveMap(reward.buildings, `${path}.buildings`, knownBuilding)
  positiveMap(reward.buildingLevels, `${path}.buildingLevels`, knownBuilding)
  positiveMap(reward.ships, `${path}.ships`, id => SHIP_NAMES.includes(id))
  if (reward.darkMatter !== undefined && !positive(reward.darkMatter)) {
    issues.push({ path: `${path}.darkMatter`, code: 'reward_amount_invalid', message: '暗物质奖励必须是正数', level: 'error' })
  }
  if (reward.unlockRecipes) {
    for (const [index, id] of (reward.unlockRecipes as string[]).entries()) {
      if (!knownRecipe(id)) issues.push({ path: `${path}.unlockRecipes.${index}`, code: 'reward_target_unknown', message: `配方不存在：${id}`, level: 'error' })
    }
  }
  positiveMap(reward.recipeBonus, `${path}.recipeBonus`, knownRecipe)
  const moduleSlotBonus = reward.moduleSlotBonus as unknown
  if (moduleSlotBonus !== undefined && (typeof moduleSlotBonus !== 'number' || moduleSlotBonus < 1 || moduleSlotBonus > 10)) {
    issues.push({ path: `${path}.moduleSlotBonus`, code: 'reward_module_slot_invalid', message: '模块槽奖励必须在 1–10', level: 'error' })
  }
  const suit = reward.suit as unknown
  if ((suit !== undefined && typeof suit !== 'string') || (typeof suit === 'string' && !SUITS.includes(suit as SuitTier))) {
    issues.push({ path: `${path}.suit`, code: 'reward_suit_invalid', message: '工程服只能是 basic/reinforced/modular', level: 'error' })
  }
}

const COUNTER_PATTERN =
  /^(wave\.clear\.\d+|launch\.count|outpost\.max|building\.built\.[a-z0-9_]+|research\.completed\.[a-z0-9_]+|market\.trade\.count|cycle\.max)$/

const validateRule = (rule: AchievementRule, path: string, issues: ValidationIssue[]): void => {
  if (!isObject(rule) || typeof rule.kind !== 'string') {
    issues.push({ path, code: 'rule_not_object', message: '成就规则必须是对象', level: 'error' })
    return
  }
  const statKeys = new Set(Object.keys(createAchievementStats()))
  switch (rule.kind) {
    case 'stat':
      if (!statKeys.has(rule.key)) issues.push({ path: `${path}.key`, code: 'rule_key_unknown', message: `未知统计字段：${rule.key}`, level: 'error' })
      if (rule.op !== 'gte' && rule.op !== 'eq') issues.push({ path: `${path}.op`, code: 'rule_op_unknown', message: '比较符只能是 gte/eq', level: 'error' })
      break
    case 'counter':
      if (!COUNTER_PATTERN.test(rule.key)) issues.push({ path: `${path}.key`, code: 'rule_key_unknown', message: `未注册计数器：${rule.key}`, level: 'error' })
      if (!positive(rule.gte)) issues.push({ path: `${path}.gte`, code: 'rule_threshold_invalid', message: '计数器阈值必须是正数', level: 'error' })
      break
    case 'flag':
      if (!text(rule.key, 180)) issues.push({ path: `${path}.key`, code: 'rule_key_unknown', message: 'flag key 非法', level: 'error' })
      if (rule.value !== true) issues.push({ path: `${path}.value`, code: 'rule_value_invalid', message: 'flag 只能为 true', level: 'error' })
      break
    case 'collection':
      if (rule.what !== 'allMaterials') issues.push({ path: `${path}.what`, code: 'rule_collection_unknown', message: '集合只支持 allMaterials', level: 'error' })
      if (rule.min !== undefined && !positive(rule.min)) issues.push({ path: `${path}.min`, code: 'rule_threshold_invalid', message: '集合阈值必须是正数', level: 'error' })
      break
    case 'predicate':
      if (rule.key !== 'outpostsActive') issues.push({ path: `${path}.key`, code: 'rule_key_unknown', message: '谓词只支持 outpostsActive', level: 'error' })
      if (!positive(rule.gte)) issues.push({ path: `${path}.gte`, code: 'rule_threshold_invalid', message: '谓词阈值必须是正数', level: 'error' })
      break
    case 'builtin':
      if (rule.evaluator !== 'calculator' && rule.evaluator !== 'bankrupt') {
        issues.push({ path: `${path}.evaluator`, code: 'rule_builtin_unknown', message: '内置判定只支持 calculator/bankrupt', level: 'error' })
      }
      if (!isObject(rule.params)) issues.push({ path: `${path}.params`, code: 'rule_params_invalid', message: '内置参数必须是对象', level: 'error' })
      if (rule.evaluator === 'calculator') {
        const ratio = (rule.params as { ratio?: unknown }).ratio
        if (ratio !== undefined && (typeof ratio !== 'number' || ratio <= 0 || ratio > 1)) {
          issues.push({ path: `${path}.params.ratio`, code: 'rule_param_out_of_range', message: 'ratio 必须在 0–1', level: 'error' })
        }
      }
      if (rule.evaluator === 'bankrupt') {
        const params = rule.params as { minTotal?: unknown; windowSeconds?: unknown }
        if (params.minTotal !== undefined && !positive(params.minTotal)) {
          issues.push({ path: `${path}.params.minTotal`, code: 'rule_param_out_of_range', message: 'minTotal 必须是正数', level: 'error' })
        }
        if (params.windowSeconds !== undefined && !positive(params.windowSeconds)) {
          issues.push({ path: `${path}.params.windowSeconds`, code: 'rule_param_out_of_range', message: 'windowSeconds 必须是正数', level: 'error' })
        }
      }
      break
    default:
      issues.push({ path: `${path}.kind`, code: 'rule_kind_unknown', message: `未知规则类型：${String((rule as { kind?: string }).kind)}`, level: 'error' })
  }
}

const validateQuest = (quest: CampaignQuestDef, index: number, catalog: ProgressionCatalog, issues: ValidationIssue[]): void => {
  const path = `quests[${index}]`
  if (!text(quest.id, 64) || !/^[a-z0-9][a-z0-9-]{1,63}$/i.test(quest.id)) {
    issues.push({ path: `${path}.id`, code: 'quest_id_invalid', message: '任务 id 非法', level: 'error' })
  }
  if (quest.source === 'admin' && !quest.id.startsWith('admin-')) {
    issues.push({ path: `${path}.id`, code: 'quest_admin_prefix', message: '后台任务 id 必须以 admin- 开头', level: 'error' })
  }
  const chapter = catalog.chapters.find(item => item.number === quest.chapter && item.enabled)
  if (!chapter) issues.push({ path: `${path}.chapter`, code: 'quest_chapter_unknown', message: `章节不存在或未启用：${quest.chapter}`, level: 'error' })
  if (!Number.isFinite(quest.order) || quest.order <= 0) {
    issues.push({ path: `${path}.order`, code: 'quest_order_invalid', message: '章节内顺序必须是正数', level: 'error' })
  }
  if (!text(quest.name, 80)) issues.push({ path: `${path}.name`, code: 'quest_name_invalid', message: '任务名称不能为空且不超过 80 字', level: 'error' })
  if (quest.desc !== undefined && quest.desc !== '' && !text(quest.desc, 300)) {
    issues.push({ path: `${path}.desc`, code: 'quest_desc_invalid', message: '任务描述不超过 300 字', level: 'error' })
  }
  validateGoal(quest.main, `${path}.main`, issues)
  if (!Array.isArray(quest.sub)) {
    issues.push({ path: `${path}.sub`, code: 'quest_sub_invalid', message: '子目标必须是数组', level: 'error' })
  } else {
    quest.sub.forEach((goal, subIndex) => validateGoal(goal, `${path}.sub[${subIndex}]`, issues))
  }
  validateReward(quest.reward, `${path}.reward`, issues)
  if (quest.tags && (!Array.isArray(quest.tags) || quest.tags.some(tag => !text(tag, 32)))) {
    issues.push({ path: `${path}.tags`, code: 'quest_tags_invalid', message: '标签必须是不超过 32 字的字符串数组', level: 'error' })
  }
}

const validateAchievement = (achievement: ProgressionCatalog['achievements'][number], index: number, issues: ValidationIssue[]): void => {
  const path = `achievements[${index}]`
  if (!text(achievement.id, 64) || !/^[a-z0-9][a-z0-9-]{1,63}$/i.test(achievement.id)) {
    issues.push({ path: `${path}.id`, code: 'achievement_id_invalid', message: '成就 id 非法', level: 'error' })
  }
  if (achievement.source === 'admin' && !achievement.id.startsWith('admin-')) {
    issues.push({ path: `${path}.id`, code: 'achievement_admin_prefix', message: '后台成就 id 必须以 admin- 开头', level: 'error' })
  }
  if (!text(achievement.name, 80)) issues.push({ path: `${path}.name`, code: 'achievement_name_invalid', message: '成就名称不能为空且不超过 80 字', level: 'error' })
  if (!text(achievement.desc, 300)) issues.push({ path: `${path}.desc`, code: 'achievement_desc_invalid', message: '成就描述不能为空且不超过 300 字', level: 'error' })
  if (!Number.isInteger(achievement.order) || achievement.order <= 0) {
    issues.push({ path: `${path}.order`, code: 'achievement_order_invalid', message: '成就顺序必须是正整数', level: 'error' })
  }
  validateReward(achievement.reward, `${path}.reward`, issues)
  validateRule(achievement.rule, `${path}.rule`, issues)
}

const validateRetired = (retired: Record<string, RetiredEntry>, path: string, issues: ValidationIssue[]): void => {
  for (const [id, entry] of Object.entries(retired ?? {})) {
    if (!isObject(entry) || entry.mode !== 'retire' && entry.mode !== 'purge') {
      issues.push({ path: `${path}.${id}`, code: 'retired_entry_invalid', message: '退役墓碑结构非法', level: 'error' })
    }
  }
}

/** Catalog 结构校验；不做跨存档引用扫描（purge 时由管理服务补充） */
export const validateCatalog = (catalog: ProgressionCatalog): ValidationResult => {
  const issues: ValidationIssue[] = []
  if (!catalog || !Array.isArray(catalog.chapters) || !Array.isArray(catalog.quests) || !Array.isArray(catalog.achievements)) {
    return { ok: false, issues: [{ path: '', code: 'catalog_shape_invalid', message: 'Catalog 结构缺字段', level: 'error' }] }
  }
  if (!Number.isFinite(catalog.version) || catalog.version < 1) {
    issues.push({ path: 'version', code: 'catalog_version_invalid', message: 'Catalog version 必须是正整数', level: 'error' })
  }
  if (!(catalog.rewardScale > 0)) {
    issues.push({ path: 'rewardScale', code: 'catalog_reward_scale_invalid', message: 'rewardScale 必须大于 0', level: 'error' })
  }
  const chapterNumbers = new Set<number>()
  catalog.chapters.forEach((chapter, index) => {
    if (!Number.isInteger(chapter.number) || chapter.number < 1) {
      issues.push({ path: `chapters[${index}].number`, code: 'chapter_number_invalid', message: '章节号必须是正整数', level: 'error' })
    }
    if (chapterNumbers.has(chapter.number)) {
      issues.push({ path: `chapters[${index}].number`, code: 'chapter_duplicate', message: `章节号重复：${chapter.number}`, level: 'error' })
    }
    chapterNumbers.add(chapter.number)
    if (!text(chapter.name, 40)) issues.push({ path: `chapters[${index}].name`, code: 'chapter_name_invalid', message: '章节名称不能为空', level: 'error' })
  })
  const questIds = new Set<string>()
  const questOrders = new Set<string>()
  catalog.quests.forEach((quest, index) => {
    if (questIds.has(quest.id)) issues.push({ path: `quests[${index}].id`, code: 'quest_duplicate', message: `任务 id 重复：${quest.id}`, level: 'error' })
    questIds.add(quest.id)
    const key = `${quest.chapter}:${quest.order}`
    if (questOrders.has(key)) issues.push({ path: `quests[${index}].order`, code: 'quest_order_duplicate', message: `章节内顺序重复：${key}`, level: 'error' })
    questOrders.add(key)
    validateQuest(quest, index, catalog, issues)
    if (catalog.retired.quests[quest.id] && quest.enabled) {
      issues.push({ path: `quests[${index}].enabled`, code: 'quest_retired_enabled', message: `任务 ${quest.id} 仍有退役墓碑但处于启用状态`, level: 'warning' })
    }
  })
  const achievementIds = new Set<string>()
  catalog.achievements.forEach((achievement, index) => {
    if (achievementIds.has(achievement.id)) {
      issues.push({ path: `achievements[${index}].id`, code: 'achievement_duplicate', message: `成就 id 重复：${achievement.id}`, level: 'error' })
    }
    achievementIds.add(achievement.id)
    validateAchievement(achievement, index, issues)
    if (catalog.retired.achievements[achievement.id] && achievement.enabled) {
      issues.push({ path: `achievements[${index}].enabled`, code: 'achievement_retired_enabled', message: `成就 ${achievement.id} 仍有退役墓碑但处于启用状态`, level: 'warning' })
    }
  })
  validateRetired(catalog.retired.quests, 'retired.quests', issues)
  validateRetired(catalog.retired.achievements, 'retired.achievements', issues)
  return { ok: issues.every(issue => issue.level !== 'error'), issues }
}
