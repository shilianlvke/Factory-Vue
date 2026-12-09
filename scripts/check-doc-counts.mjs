/**
 * 文档计数校验（R19 / C8）
 *
 * 从 core 内容包与原生进度内容读取真实数量，校验 README 的对外口径。
 * 运行：pnpm check:docs
 */
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(process.cwd())
const readJson = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'))

const items = readJson('src/content/packs/core/items.json')
const recipes = readJson('src/content/packs/core/recipes.json')
const buildings = readJson('src/content/packs/core/buildings.json')
const techs = readJson('src/content/packs/core/techs.json')
const categories = readJson('src/content/packs/core/categories.json')
const questDir = resolve(root, 'src/content/progression/quests')
const quests = readdirSync(questDir)
  .filter(name => name.endsWith('.json'))
  .reduce((sum, name) => sum + readJson(`src/content/progression/quests/${name}`).length, 0)

const counts = {
  items: items.length,
  materials: items.filter(item => item.kind === 'material').length,
  recipes: recipes.length,
  buildings: buildings.length,
  techs: techs.length,
  categories: categories.length,
  quests
}

const readme = readFileSync(resolve(root, 'README.md'), 'utf8')
const expectations = [
  `${counts.items} 个内容条目（${counts.materials} 种材料）`,
  `${counts.recipes} 条配方`,
  `${counts.buildings} 座建筑`,
  `${counts.techs} 项科技`,
  `${counts.categories} 个分类`,
  `${counts.quests} 条战役任务`
]

const missing = expectations.filter(text => !readme.includes(text))
if (missing.length > 0) {
  console.error('❌ README 计数与内容包不一致，缺少以下口径：')
  for (const text of missing) console.error(`  - ${text}`)
  console.error(`\n当前真实数量：${JSON.stringify(counts)}`)
  console.error('请更新 README.md 后重试。')
  process.exit(1)
}

console.log(`✅ 文档计数一致：${expectations.join('、')}`)
