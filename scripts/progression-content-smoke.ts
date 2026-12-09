/**
 * 原生进度内容校验：确认 `src/content/progression/` 的分章节 JSON 能装配成合法 Catalog。
 * 只校验结构与引用一致性，不锁死具体数量，便于后续在 JSON 中增删任务/成就。
 * 运行：pnpm smoke:progression-content
 */
import assert from 'node:assert/strict'
import { buildBuiltinCatalog } from '@/config/progression/builtin'
import { PROGRESSION_CONTENT } from '@/config/progression/content'
import { validateCatalog } from '../server/progression/catalogValidation'

const builtin = buildBuiltinCatalog()

assert.equal(PROGRESSION_CONTENT.manifest.schemaVersion, 1, 'manifest schemaVersion 应为 1')
assert.ok(PROGRESSION_CONTENT.manifest.rewardScale > 0, 'rewardScale 应大于 0')

assert.ok(PROGRESSION_CONTENT.chapterEntries.length > 0, '章节不能为空')
const chapterNumbers = new Set(PROGRESSION_CONTENT.chapterEntries.map(chapter => chapter.number))
assert.equal(chapterNumbers.size, PROGRESSION_CONTENT.chapterEntries.length, '章节号应唯一')

assert.ok(PROGRESSION_CONTENT.quests.length > 0, '任务不能为空')
assert.equal(
  new Set(PROGRESSION_CONTENT.quests.map(quest => quest.id)).size,
  PROGRESSION_CONTENT.quests.length,
  '任务 id 应唯一'
)
for (const quest of PROGRESSION_CONTENT.quests) {
  assert.ok(Number.isFinite(quest.order) && quest.order! > 0, `${quest.id} 缺少显式 order`)
  assert.ok(chapterNumbers.has(quest.chapter), `${quest.id} 指向不存在的章节 ${quest.chapter}`)
}
assert.equal(PROGRESSION_CONTENT.quests.length, builtin.quests.length, '章节过滤后任务数量应与 Catalog 一致')

assert.ok(PROGRESSION_CONTENT.achievements.length > 0, '成就不能为空')
assert.equal(
  new Set(PROGRESSION_CONTENT.achievements.map(achievement => achievement.id)).size,
  PROGRESSION_CONTENT.achievements.length,
  '成就 id 应唯一'
)
for (const achievement of PROGRESSION_CONTENT.achievements) {
  assert.ok(achievement.rule, `${achievement.id} 缺少数据驱动规则`)
  assert.ok(Number.isFinite(achievement.order) && achievement.order! > 0, `${achievement.id} 缺少显式 order`)
}
assert.equal(PROGRESSION_CONTENT.achievements.length, builtin.achievements.length, '成就数量应与 Catalog 一致')

const validation = validateCatalog(builtin)
assert.ok(
  validation.ok,
  `原生内容校验失败：${validation.issues.filter(issue => issue.level === 'error').map(issue => issue.code).join(', ')}`
)

console.log(
  `[progression-content] 通过：${builtin.chapters.length} 章节 / ${builtin.quests.length} 任务 / ${builtin.achievements.length} 成就，revision=${builtin.revision.slice(0, 12)}`
)
