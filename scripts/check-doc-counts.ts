/**
 * 文档计数校验（R19 / C8）
 *
 * 从 core 内容包读取真实数量，校验 README 的对外口径。
 * 进度任务/成就数量由 `smoke:progression-content` 输出，不要求 README 固定数量，
 * 这样新增/删除任务只需要改 JSON。
 * 运行：pnpm check:docs
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(process.cwd())
const readJson = (path: string): any => JSON.parse(readFileSync(resolve(root, path), 'utf8'))

const items = readJson('src/content/packs/core/items.json')
const recipes = readJson('src/content/packs/core/recipes.json')
const buildings = readJson('src/content/packs/core/buildings.json')
const techs = readJson('src/content/packs/core/techs.json')
const categories = readJson('src/content/packs/core/categories.json')

const counts = {
  items: items.length,
  materials: items.filter((item: any) => item.kind === 'material').length,
  recipes: recipes.length,
  buildings: buildings.length,
  techs: techs.length,
  categories: categories.length
}

const readme = readFileSync(resolve(root, 'README.md'), 'utf8')
const expectations = [
  `${counts.items} 个内容条目（${counts.materials} 种材料）`,
  `${counts.recipes} 条配方`,
  `${counts.buildings} 座建筑`,
  `${counts.techs} 项科技`,
  `${counts.categories} 个分类`
]

const missing = expectations.filter((text: string) => !readme.includes(text))
if (missing.length > 0) {
  console.error('❌ README 计数与内容包不一致，缺少以下口径：')
  for (const text of missing) console.error(`  - ${text}`)
  console.error(`\n当前真实数量：${JSON.stringify(counts)}`)
  console.error('请更新 README.md 后重试。')
  process.exit(1)
}

console.log(`✅ 文档计数一致：${expectations.join('、')}`)
