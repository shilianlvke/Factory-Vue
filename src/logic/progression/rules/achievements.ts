/**
 * 数据驱动成就规则。
 *
 * 只支持注册过的 stat/counter/flag/collection/predicate/builtin 六类；
 * 不执行任意表达式，后台新增规则也只能在这套白名单内选择。
 */
import type { AchievementDefV2, AchievementRule, AchievementStats } from '../contracts'

export interface CatalogAchievementContext {
  stats: AchievementStats
  counters: Record<string, number>
  flags: Record<string, boolean>
  launchCount: number
  cycle: number
  outpostsActive: number
  materialKinds: number
  /** 现有代码实现的 calculator / bankrupt 结果；由旧判定器提供 */
  builtinMet: ReadonlySet<string>
}

const compare = (actual: number | boolean, op: 'gte' | 'eq', expected: number | boolean): boolean => {
  if (op === 'eq') return actual === expected
  return typeof actual === 'number' && typeof expected === 'number' && actual >= expected
}

export const isAchievementRuleMet = (rule: AchievementRule, ctx: CatalogAchievementContext): boolean => {
  switch (rule.kind) {
    case 'stat':
      return compare(ctx.stats[rule.key], rule.op, rule.value)
    case 'counter':
      return (ctx.counters[rule.key] ?? 0) >= rule.gte
    case 'flag':
      return ctx.flags[rule.key] === true
    case 'collection':
      return ctx.materialKinds >= (rule.min ?? 1)
    case 'predicate':
      return ctx.outpostsActive >= rule.gte
    case 'builtin':
      return ctx.builtinMet.has(rule.evaluator)
  }
}

/** 返回当前达成且尚未解锁的成就 id */
export const evaluateCatalogAchievements = (
  definitions: readonly AchievementDefV2[],
  ctx: CatalogAchievementContext,
  unlocked: readonly string[] = []
): string[] => {
  const owned = new Set(unlocked)
  const met: string[] = []
  for (const definition of definitions) {
    if (!definition.enabled || owned.has(definition.id)) continue
    if (isAchievementRuleMet(definition.rule, ctx)) met.push(definition.id)
  }
  return met
}
