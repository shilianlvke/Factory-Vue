import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { CatalogStore } from '../server/progression/catalogStore'
import { buildBuiltinCatalog } from '../src/config/progression/builtin'
import { catalogRevision } from '../src/logic/progression/catalog'
import type { ProgressionCatalog } from '../src/logic/progression/contracts'

const assert = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message)
}

const temp = await mkdtemp(path.join(os.tmpdir(), 'factory-progression-'))
const dataDir = path.join(temp, 'data')
const store = new CatalogStore({ dataDir })
await store.init()

const builtin = buildBuiltinCatalog()
assert(store.publishedCatalog.quests.length === builtin.quests.length, '首次发布任务数应与内置一致')
assert(store.publishedCatalog.achievements.length === builtin.achievements.length, '首次发布成就数应与内置一致')
assert(store.baselineCatalog.revision === builtin.revision, '基线 revision 应可重算一致')
assert(store.publishedCatalog.version === 1, '首次发布版本应为 1')

const progressionDir = path.join(dataDir, 'progression')
const baselineFiles = await readdir(path.join(progressionDir, 'baseline')).catch(() => [] as string[])
assert(baselineFiles.length === 0, '原生内容不应在首次启动时生成 baseline 文件')
const bootstrapFiles = await readdir(progressionDir)
assert(!bootstrapFiles.includes('published.json'), '首次启动不应生成 published.json')
assert(!bootstrapFiles.includes('draft.json'), '首次启动不应生成 draft.json')
assert(store.baselineCatalog.revision === builtin.revision, '原生基线 revision 应与内置内容一致')

const draft = store.draftCatalog
const revised: ProgressionCatalog = {
  ...draft,
  quests: draft.quests.map((quest, index) =>
    index === 0 ? { ...quest, name: `${quest.name}（冒烟修改）`, version: quest.version + 1 } : quest
  )
}
assert(catalogRevision(revised) !== revised.revision, '内容变化后未归一化的 revision 应不同')
const saved = await store.saveDraft(revised, 'smoke', 'round-trip', draft.version)
assert(saved.version === draft.version + 1, '保存草稿应递增版本')
assert(store.draftCatalog.quests[0]!.name.endsWith('冒烟修改）'), '草稿应保留修改')
assert(store.draftCatalog.revision === catalogRevision(store.draftCatalog), '草稿 revision 应可重算一致')
assert((await readdir(progressionDir)).includes('draft.json'), '首次保存草稿后才应写入 draft.json')

const published = await store.publish('smoke', '冒烟发布', 1)
assert(published.version === 3, '发布版本应在草稿版本之上递增')
assert(store.publishedCatalog.revision === store.draftCatalog.revision, '发布后草稿与发布 revision 应一致')
assert((await readdir(progressionDir)).includes('published.json'), '首次发布后才应写入 published.json')
const backups = await store.listBackups()
assert(backups.some(item => item.reason === 'publish'), '发布前应生成 publish 备份')

const rotated = await store.rollback(1, 'smoke', '回滚到 v1')
assert(rotated.version === 4, '回滚后版本应保持单调递增')
assert(store.publishedCatalog.revision === builtin.revision, '回滚后应恢复内置 revision')

// 连续发布 70 次，验证备份只保留最近 60 份且 baseline 不参与淘汰
for (let round = 0; round < 70; round += 1) {
  const currentDraft = store.draftCatalog
  const nextDraft: ProgressionCatalog = {
    ...currentDraft,
    quests: currentDraft.quests.map((quest, index) =>
      index === 0 ? { ...quest, name: `${builtin.quests[0]!.name}·r${round}`, version: quest.version + 1 } : quest
    )
  }
  await store.saveDraft(nextDraft, 'smoke', `retention-${round}`, currentDraft.version)
  await store.publish('smoke', `retention-${round}`, store.publishedCatalog.version)
}
const retained = await store.listBackups()
assert(retained.length === 60, `备份应保留 60 份，实际 ${retained.length}`)
let blockedPath = false
try {
  await store.readBackup('../published')
} catch {
  blockedPath = true
}
assert(blockedPath, '备份 id 路径穿越应被拒绝')

// 制造损坏：重新打开时应隔离并回退到最近备份，而不是静默清空
await writeFile(path.join(dataDir, 'progression', 'published.json'), '{ broken', 'utf8')
const recovered = new CatalogStore({ dataDir, logger: () => {} })
await recovered.init()
assert(recovered.publishedCatalog.quests.length > 0, '损坏后应回退到有效备份，而不是空 Catalog')
const files = await readdir(path.join(dataDir, 'progression'))
assert(files.some(name => name.includes('published.json.corrupt-')), '损坏文件应被隔离保留')

const roundTrip = JSON.parse(await readFile(path.join(dataDir, 'progression', 'draft.json'), 'utf8')) as {
  catalog: ProgressionCatalog
}
assert(roundTrip.catalog.quests.length > 0, 'draft.json 应可被 JSON 解析')

await rm(temp, { recursive: true, force: true })
console.log(`[progression-catalog] 通过：baseline、round-trip、发布、备份保留 60、回滚、损坏隔离（${builtin.quests.length} 任务 / ${builtin.achievements.length} 成就）`)
