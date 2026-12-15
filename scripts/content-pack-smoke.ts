/**
 * 内容包冒烟：core + example 装配、哈希稳定性、补丁、非法包拒绝、示例机器实际生产。
 * 运行：pnpm run smoke:content
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { zipSync } from 'fflate'
import type { MaterialId } from '@/types/factory'
import { setActiveContent } from '@/content/active'
import { ContentValidationError, createContentIndex, type ContentPackBundle } from '@/content/runtime'
import { readPackDirectory } from '../server/contentNode'
import { addBuilding, createFactoryState, grantBuilding, setSlot, tickFactory } from '@/logic/factory/engine'
import { sanitizePlanetFactory } from '@/content/saveSanitize'
import { parseContentPackZip } from '@/content/loaderBrowser'
import { parseState, STATE_VERSION } from '../server/state'
import { BUILDINGS } from '@/config/factory/buildings'
import { MATERIALS } from '@/config/factory/materials'
import { RECIPES } from '@/config/factory/recipes'

const core = createContentIndex()
assert.equal(core.materialIds.length, 63, 'core 材料数量')
assert.equal(core.recipeList.length, 67, 'core 配方数量')
assert.equal(core.buildingIds.length, 23, 'core 建筑数量')
assert.equal(core.techList.length, 44, 'core 科技数量')
assert.equal(core.categoryOrder.length, 10, 'core 分类数量')

const example = readPackDirectory('mods/example')
const withExample = createContentIndex([example])
assert.equal(withExample.materialIds.length, 65, '示例包应新增 2 种材料')
assert.equal(withExample.recipeList.length, 68, '示例包应新增 1 条配方')
assert.equal(withExample.buildingIds.length, 24, '示例包应新增 1 座建筑')
assert.notEqual(withExample.hash, core.hash, '内容哈希应随内容包变化')
assert.equal(createContentIndex([example]).hash, withExample.hash, '相同内容必须得到相同哈希')
assert.equal(withExample.recipeMap['example:smeltOre']?.category, 'example:smelt', '示例配方分类')
assert.equal(withExample.buildingMap['example:furnace']?.baseCost.ironPlate, 10, '示例建筑成本应规范化为 core 旧 ID')

// 浏览器 zip 导入路径：打包产物必须能被解析并装配出同一哈希
const zipBytes = readFileSync('public/content-packs/example-pack.zip')
const zipFile = new File([zipBytes], 'example-pack.zip', { type: 'application/zip' })
const parsedZip = await parseContentPackZip(zipFile)
assert.equal(createContentIndex([parsedZip.bundle]).hash, withExample.hash, 'zip 导入结果应与目录加载一致')

// 浏览器插件包：同一 zip 解析出 manifest/WASM/声明式面板
const pluginZip = new File([readFileSync('public/plugins/example-arc-furnace.zip')], 'example-arc-furnace.zip', {
  type: 'application/zip'
})
const parsedPluginZip = await parseContentPackZip(pluginZip)
assert.equal(parsedPluginZip.plugin?.manifest.id, 'example-arc-furnace', '插件 zip 应解析出 manifest')
assert.ok((parsedPluginZip.plugin?.wasm?.byteLength ?? 0) > 0, '插件 zip 应解析出 WASM')
assert.equal(Object.keys(parsedPluginZip.plugin?.panels ?? {}).length, 2, '插件 zip 应解析出声明式与 iframe 面板')

// 路径穿越必须在解压前被拒绝
const traversalZip = new File([zipSync({ '../evil.txt': new Uint8Array([1]) })], 'evil.zip', {
  type: 'application/zip'
})
await assert.rejects(parseContentPackZip(traversalZip), /非法路径/, 'zip 路径穿越应被拒绝')

// 数据补丁：按稳定 ID 合并，不影响其它字段
const patched: ContentPackBundle = {
  manifest: {
    id: 'patchdemo',
    name: 'Patch Demo',
    version: '1.0.0',
    schemaVersion: 1,
    dependencies: ['core'],
    content: []
  },
  items: [],
  recipes: [],
  buildings: [],
  techs: [],
  categories: [],
  patches: [{ target: 'item', id: 'core:ironPlate', op: 'merge', value: { icon: 'stone' } }]
}
const patchedIndex = createContentIndex([patched])
assert.equal(patchedIndex.materials.ironPlate?.icon, 'stone', '补丁应覆盖图标字段')

// 非法引用必须被拒绝，并带可定位错误码
const invalid: ContentPackBundle = {
  manifest: {
    id: 'broken',
    name: 'Broken',
    version: '1.0.0',
    schemaVersion: 1,
    dependencies: ['core'],
    content: []
  },
  items: [],
  recipes: [
    {
      id: 'broken:ghost',
      name: '幽灵配方',
      category: 'smelt',
      inputs: [{ item: 'broken:missing', amount: 1 }],
      outputs: [{ item: 'core:ironPlate', amount: 1 }],
      duration: 1,
      power: 0,
      unlock: { type: 'always' }
    }
  ],
  buildings: [],
  techs: [],
  categories: []
}
assert.throws(
  () => createContentIndex([invalid]),
  (error: unknown) =>
    error instanceof ContentValidationError && error.issues.some(issue => issue.code === 'REF_NOT_FOUND'),
  '非法引用应被 ContentValidationError 拒绝'
)

// 切换活动内容后，旧兼容视图和引擎必须立即使用同一份快照
setActiveContent(withExample)
assert.equal(MATERIALS['example:ore' as MaterialId]?.name, '示例矿', '兼容材料视图应读取活动内容')
assert.equal(
  RECIPES.some(recipe => recipe.id === 'example:smeltOre'),
  true,
  '兼容配方视图应读取活动内容'
)
assert.equal(BUILDINGS['example:furnace' as keyof typeof BUILDINGS]?.name, '示例熔炉', '兼容建筑视图应读取活动内容')

const state = createFactoryState()
state.stock.ironPlate = 200
state.stock['example:ore' as MaterialId] = 100
assert.ok(grantBuilding(state, 'solarArray', 1, 0, 0), '应能放置太阳能板')
const furnace = addBuilding(state, 'example:furnace' as never, 1, 2, 0)
assert.ok(furnace, '应能放置示例熔炉')
assert.equal(setSlot(state, furnace!.id, 0, 'example:smeltOre'), true, '示例熔炉应接受示例配方')
const report = tickFactory(
  state,
  { now: 0, preset: 'standard', techs: [], infinite: { mining: 0, smelting: 0, logistics: 0, weapon: 0 } },
  10
)
assert.ok((state.stock['example:ingot' as MaterialId] ?? 0) > 0, '示例熔炉应实际产出示例锭')
assert.ok((report.produced['example:ingot' as MaterialId] ?? 0) > 0, 'tick 报告应记录示例锭产出')

// 旧存档清洗：未知材料进 orphaned，未知配方槽位清空，未知建筑移除
const legacy = createFactoryState()
legacy.stock['gone:material' as MaterialId] = 42
legacy.techs = ['gone:tech' as never]
legacy.buildings.push({
  id: 'legacy-ghost',
  type: 'gone:building' as never,
  level: 1,
  enabled: true,
  slots: [],
  modules: [],
  x: 0,
  y: 0
})
const legacyReport = sanitizePlanetFactory(legacy, withExample)
assert.equal(legacy.stock['gone:material' as MaterialId], undefined, '未知材料应从库存移除')
assert.equal(legacy.orphaned?.['material:gone:material'], 42, '未知材料应保留在 orphaned')
assert.equal(
  legacy.buildings.some(building => building.type === ('gone:building' as never)),
  false,
  '未知建筑应移除'
)
assert.equal(legacy.techs.includes('gone:tech' as never), false, '未知科技应移除')
assert.ok(
  legacyReport.orphaned >= 1 && legacyReport.removedBuildings === 1 && legacyReport.removedTechs === 1,
  '清洗报告应记录变更'
)

// 服务端 v1 世界存档迁移：补写当前内容元数据
const migrated = parseState(
  JSON.stringify({
    version: 1,
    createdAt: Date.now(),
    gameSpeed: 1,
    locale: 'zh-CN',
    accounts: {},
    players: {},
    planets: {},
    debrisFields: {}
  })
)
assert.ok(migrated, 'v1 世界存档应能迁移')
assert.equal(migrated!.version, STATE_VERSION, '迁移后版本应升级')
assert.equal(migrated!.content?.hash, withExample.hash, '迁移后应补写当前内容哈希')

// 回到 core，避免影响后续同进程测试
setActiveContent(createContentIndex())
console.log(
  '内容包冒烟通过：core、example、插件 zip、补丁、非法包/路径穿越拒绝、示例熔炉生产、旧存档清洗、服务端 v1 迁移'
)
