/**
 * 插件内容清理冒烟：禁用/失败插件的内容必须从存档移除，已加载插件的内容保留。
 */
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { loadServerContent } from '../server/contentNode'
import { readPluginDirectoryPackages } from '../server/pluginNode'
import { setActiveContent } from '@/content/active'
import { PluginSupervisor } from '@/plugins/supervisor'
import { createFactoryAccount } from '@/logic/factory/account'
import { migratePluginContent } from '@/plugins/contentPolicy'

const root = resolve(process.cwd())
const content = loadServerContent({ contentDir: join(root, 'mods') })
setActiveContent(content.index)
const packages = readPluginDirectoryPackages(join(root, 'mods'))

const loaded = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'content-smoke'
})
const keep = createFactoryAccount()
seed(keep.factory)
loaded.sanitizeFactoryState(keep.factory)
assert.ok(hasArc(keep.factory), '已加载插件的内容应保留')
assert.equal(stock(keep.factory)['example-arc-furnace:arcSlag'], 3, '已加载插件的库存应保留')
assert.equal(slotRecipe(keep.factory, 'core-crafter'), 'example-arc-furnace:arcSmeltOre', '已加载插件配方应保留')

const disabled = await PluginSupervisor.create(packages, {
  content: content.index,
  gameVersion: '2.0.0',
  source: 'content-smoke',
  disabledPlugins: ['example-arc-furnace']
})
const drop = createFactoryAccount()
seed(drop.factory)
const report = disabled.sanitizeFactoryState(drop.factory)
assert.ok(!hasArc(drop.factory), '应移除禁用插件建筑')
assert.equal(stock(drop.factory)['example-arc-furnace:arcSlag'], undefined, '应移除禁用插件库存')
assert.ok(!techs(drop.factory).includes('example-arc-furnace:arcTech'), '应移除禁用插件科技')
assert.ok(
  !(drop.factory.unlockedRecipes as string[] | undefined)?.includes('example-arc-furnace:arcSmeltOre'),
  '应移除禁用插件配方'
)
assert.equal(slotRecipe(drop.factory, 'core-crafter'), null, '应清空核心建筑里的禁用插件配方')
assert.equal(drop.factory.pluginData?.['example-arc-furnace'], undefined, '应移除禁用插件状态')
assert.ok(report.removedBuildings >= 1 && report.removedItems >= 1 && report.removedRecipes >= 1)

const orphan = createFactoryAccount()
stock(orphan.factory)['removed-pack:thing'] = 2
orphan.factory.orphaned = { 'removed-pack:thing': { materialId: 'removed-pack:thing', amount: 2 } } as never
migratePluginContent(orphan.factory, new Set(['example-arc-furnace']))
assert.equal(stock(orphan.factory)['removed-pack:thing'], undefined)
assert.equal((orphan.factory.orphaned as Record<string, unknown>)['removed-pack:thing'], undefined)

loaded.dispose()
disabled.dispose()
console.log('[plugin-content-smoke] 通过：禁用插件内容清理、已加载插件内容白名单')

function hasArc(factory: ReturnType<typeof createFactoryAccount>['factory']): boolean {
  return factory.buildings.some(building => String(building.type) === 'example-arc-furnace:arcFurnace')
}

function stock(factory: ReturnType<typeof createFactoryAccount>['factory']): Record<string, number> {
  return factory.stock as unknown as Record<string, number>
}

function techs(factory: ReturnType<typeof createFactoryAccount>['factory']): string[] {
  return factory.techs as unknown as string[]
}

function slotRecipe(
  factory: ReturnType<typeof createFactoryAccount>['factory'],
  buildingId: string
): string | null | undefined {
  return factory.buildings.find(building => building.id === buildingId)?.slots[0]?.recipeId
}

function seed(factory: ReturnType<typeof createFactoryAccount>['factory']): void {
  factory.buildings.push({
    id: 'arc-legacy',
    type: 'example-arc-furnace:arcFurnace' as never,
    level: 1,
    enabled: true,
    slots: [],
    modules: [],
    x: 0,
    y: 0
  })
  factory.buildings.push({
    id: 'core-crafter',
    type: 'assemblingMachine1' as never,
    level: 1,
    enabled: true,
    slots: [{ recipeId: 'example-arc-furnace:arcSmeltOre', progress: 0.5, status: 'running' }],
    modules: [],
    x: 2,
    y: 0
  })
  stock(factory)['example-arc-furnace:arcSlag'] = 3
  factory.techs = [...techs(factory), 'example-arc-furnace:arcTech'] as never
  factory.unlockedRecipes = [
    ...((factory.unlockedRecipes as string[] | undefined) ?? []),
    'example-arc-furnace:arcSmeltOre'
  ] as never
  factory.pluginData = {
    ...(factory.pluginData ?? {}),
    'example-arc-furnace': { schemaVersion: 1, codeHash: '0000000000000000', data: '{}' }
  }
}
