import type {
  BuildingDef,
  BuildingId,
  EquipmentId,
  MaterialDef,
  MaterialId,
  MaterialTier,
  PayloadId,
  RecipeDef,
  SuitTier,
  TechDef,
  TechId
} from '@/types/factory'
import { sha256Hex } from '@/core/sha256'
import { GAME_VERSION, satisfiesVersion } from '@/core/version'
import type {
  ContentAssetManifest,
  ContentBuildingDef,
  ContentCategoryDef,
  ContentItemDef,
  ContentPackBundle,
  ContentPackManifest,
  ContentPatch,
  ContentRecipeDef,
  ContentTechDef,
  ContentValidationIssue,
  ContentValidationResult
} from './schema'
import coreManifest from './packs/core/pack.json'
import coreCategories from './packs/core/categories.json'
import coreItems from './packs/core/items.json'
import coreRecipes from './packs/core/recipes.json'
import coreBuildings from './packs/core/buildings.json'
import coreTechs from './packs/core/techs.json'
import coreAssets from './packs/core/assets.json'
import coreZhCN from './packs/core/locales/zh-CN.json'

export type {
  ContentAssetManifest,
  ContentBuildingDef,
  ContentCategoryDef,
  ContentItemDef,
  ContentPackBundle,
  ContentPackManifest,
  ContentPatch,
  ContentRecipeDef,
  ContentTechDef,
  ContentValidationIssue,
  ContentValidationResult
} from './schema'

interface CompiledEquipment {
  id: string
  name: string
  description: string
  width: number
  height: number
  power: number
  storage?: number
}

interface CompiledSuit {
  width: number
  height: number
}

export interface ContentIndex {
  readonly manifest: ContentPackManifest
  readonly packs: ContentPackManifest[]
  readonly items: Record<string, ContentItemDef>
  readonly recipes: Record<string, ContentRecipeDef>
  readonly buildings: Record<string, ContentBuildingDef>
  readonly techs: Record<string, ContentTechDef>
  readonly categories: Record<string, ContentCategoryDef>
  readonly assets: ContentAssetManifest
  readonly locales: Record<string, Record<string, string>>
  readonly hash: string

  readonly materials: Record<string, MaterialDef>
  readonly materialIds: string[]
  readonly mineable: string[]
  readonly fluids: string[]
  readonly drops: string[]
  readonly recipeList: RecipeDef[]
  readonly recipeMap: Record<string, RecipeDef>
  readonly buildingMap: Record<string, BuildingDef>
  readonly buildingIds: string[]
  readonly defaultBuildings: string[]
  readonly moduleBuildings: string[]
  readonly techList: TechDef[]
  readonly techMap: Record<string, TechDef>
  readonly payloadName: Record<string, string>
  readonly payloadIcon: Record<string, string>
  readonly equipmentMeta: Record<string, CompiledEquipment>
  readonly equipmentIds: string[]
  readonly equipmentIcon: Record<string, string>
  readonly suitGrid: Record<string, CompiledSuit>
  readonly suitIcon: Record<string, string>
  readonly suitName: Record<string, string>
  readonly categoryOrder: string[]
  readonly categoryName: Record<string, string>
  readonly categoryProcess: Record<string, string>

  itemById(id: string): ContentItemDef | undefined
  recipeById(id: string): ContentRecipeDef | undefined
  buildingById(id: string): ContentBuildingDef | undefined
  techById(id: string): ContentTechDef | undefined
  categoryById(id: string): ContentCategoryDef | undefined
  recipesProducing(itemId: string): ContentRecipeDef[]
  recipesConsuming(itemId: string): ContentRecipeDef[]
  recipesForBuilding(buildingId: string): ContentRecipeDef[]
  recipesForCategory(categoryId: string): ContentRecipeDef[]
  recipesUnlockedBy(techId: string): ContentRecipeDef[]
  assetUrl(ref: string): string | undefined
  iconCandidates(ref: string): string[]
  iconFiles(): string[]
  text(key: string, locale?: string): string | undefined
}

/** 内容包哈希 allowlist 条目（P-05 默认方案：先哈希，签名接口预留） */
export interface ContentPackAllowlistEntry {
  id: string
  version?: string
  /** contentPackHash(bundle) 的 SHA-256 */
  hash: string
}

export interface ContentLoadOptions {
  /** 插件宿主注册的自定义建筑行为；只允许已加载插件声明的前缀 */
  allowedBehaviors?: string[]
  /** 允许外部包声明命名空间化的行为；未加载插件的建筑会在引擎中跳过 */
  allowExternalBehaviors?: boolean
  /** 当前游戏版本；用于校验 manifest.gameVersion，默认 GAME_VERSION */
  gameVersion?: string
  /** 允许的外部资源前缀（http/https）；默认全部拒绝 */
  allowedExternalAssets?: string[]
  /** 内容包哈希 allowlist；非空时未列出的包会被拒绝 */
  allowedPackHashes?: ContentPackAllowlistEntry[]
}

export class ContentValidationError extends Error {
  readonly issues: ContentValidationIssue[]

  constructor(issues: ContentValidationIssue[]) {
    const first = issues.find(issue => issue.level === 'error')
    super(first ? `内容包校验失败：${first.code} ${first.message}` : '内容包校验失败')
    this.name = 'ContentValidationError'
    this.issues = issues
  }
}

const coreBundle: ContentPackBundle = {
  manifest: coreManifest as ContentPackManifest,
  items: coreItems as ContentItemDef[],
  recipes: coreRecipes as ContentRecipeDef[],
  buildings: coreBuildings as unknown as ContentBuildingDef[],
  techs: coreTechs as ContentTechDef[],
  categories: coreCategories as ContentCategoryDef[],
  assets: coreAssets as ContentAssetManifest,
  locales: { 'zh-CN': coreZhCN as Record<string, string> }
}

/** 核心包必须始终是第一个内容包；其它包按依赖顺序追加。 */
export const CORE_PACK_ID = 'core'

const ALLOWED_BUILDING_BEHAVIORS = new Set([
  'core:crafter',
  'core:miner',
  'core:extractor',
  'core:power',
  'core:lab',
  'core:logistics',
  'core:defense',
  'core:silo',
  'core:vent'
])

function allowedBehaviorSet(options: ContentLoadOptions = {}): Set<string> {
  return new Set([...ALLOWED_BUILDING_BEHAVIORS, ...(options.allowedBehaviors ?? [])])
}

const ICON_EXTENSIONS = ['png', 'svg', 'webp', 'jpg', 'jpeg', 'avif', 'gif'] as const

function qualify(packId: string, id: string): string {
  return id.includes(':') ? id : `${packId}:${id}`
}

export function canonicalToRuntimeId(canonicalId: string): string {
  return canonicalId.startsWith(`${CORE_PACK_ID}:`) ? canonicalId.slice(CORE_PACK_ID.length + 1) : canonicalId
}

function runtimeToCanonical(id: string): string {
  return id.includes(':') ? id : `${CORE_PACK_ID}:${id}`
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeManifest(manifest: ContentPackManifest): ContentPackManifest {
  return {
    ...manifest,
    dependencies: manifest.dependencies ?? [],
    loadAfter: manifest.loadAfter ?? [],
    content: manifest.content ?? [],
    locales: manifest.locales ?? [],
    assets: manifest.assets ?? []
  }
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const next = (value as Record<string, unknown>)[key]
      if (next !== undefined) out[key] = stableValue(next)
    }
    return out
  }
  return value
}

function stableStringify(value: unknown): string {
  return JSON.stringify(stableValue(value))
}

/** 单个内容包的稳定 SHA-256：用于 allowlist 与安装审计 */
export function contentPackHash(bundle: ContentPackBundle): string {
  return hashString(
    stableStringify({
      manifest: normalizeManifest(bundle.manifest),
      items: bundle.items,
      recipes: bundle.recipes,
      buildings: bundle.buildings,
      techs: bundle.techs,
      categories: bundle.categories,
      patches: bundle.patches ?? [],
      assets: bundle.assets ?? null,
      locales: bundle.locales ?? null
    })
  )
}

/** 深拷贝内容包：装配补丁只作用于克隆，失败/取消安装不会污染模块级 core。 */
function cloneBundle(bundle: ContentPackBundle): ContentPackBundle {
  if (typeof structuredClone === 'function') return structuredClone(bundle)
  return JSON.parse(JSON.stringify(bundle)) as ContentPackBundle
}

/** 内容信任锚：同步 SHA-256；客户端和服务端必须得到同一结果。 */
function hashString(input: string): string {
  return sha256Hex(input)
}

function uniquePush<T>(map: Record<string, T>, id: string, value: T, issues: ContentValidationIssue[]): void {
  if (map[id]) {
    issues.push({ level: 'error', code: 'PACK_DUPLICATE_ID', message: `重复的内容 ID：${id}`, id })
    return
  }
  map[id] = value
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
}

function basename(value: string): string {
  const normalized = normalizePath(value)
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

function stripExtension(value: string): string {
  return value.replace(/\.[a-z0-9]+$/i, '')
}

function iconFileName(id: string): string {
  return id
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .split('_')
    .map((part, index) =>
      index === 0 ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part.toLowerCase()
    )
    .join('_')
}

function coreAssetCandidates(ref: string): string[] {
  const base = `${import.meta.env.BASE_URL}icons/factory/`
  const raw = basename(ref)
  const converted = iconFileName(stripExtension(raw))
  const direct = stripExtension(raw)
  const names = [...new Set([converted, direct])]
  const urls: string[] = []
  for (const name of names) for (const ext of ICON_EXTENSIONS) urls.push(`${base}${name}.${ext}`)
  if (converted !== 'Placeholder') {
    for (const ext of ICON_EXTENSIONS) urls.push(`${base}Placeholder.${ext}`)
  }
  return urls
}

/** core 先固定，其余包按依赖与 loadAfter 做稳定拓扑排序。 */
function sortBundles(bundles: ContentPackBundle[]): ContentPackBundle[] {
  const byId = new Map(bundles.map(bundle => [bundle.manifest.id, bundle]))
  const core = byId.get(CORE_PACK_ID)
  if (!core) throw new ContentValidationError([{ level: 'error', code: 'CORE_MISSING', message: '缺少 core 内容包' }])

  const remaining = new Map(byId)
  remaining.delete(CORE_PACK_ID)
  const ordered: ContentPackBundle[] = [core]
  const placed = new Set([CORE_PACK_ID])
  let guard = 0
  while (remaining.size && guard++ <= byId.size * byId.size + 1) {
    let progressed = false
    for (const [id, bundle] of [...remaining]) {
      const deps = (bundle.manifest.dependencies ?? []).map(dep => (typeof dep === 'string' ? dep : dep.id))
      // loadAfter 只是排序提示：引用不存在的包时忽略，不阻塞装配
      const after = (bundle.manifest.loadAfter ?? []).filter(dep => byId.has(dep))
      if ([...deps, ...after].every(dep => placed.has(dep))) {
        ordered.push(bundle)
        placed.add(id)
        remaining.delete(id)
        progressed = true
      }
    }
    if (!progressed) break
  }
  if (remaining.size) {
    const issues: ContentValidationIssue[] = []
    for (const [id, bundle] of remaining) {
      const deps = (bundle.manifest.dependencies ?? []).map(dep => (typeof dep === 'string' ? dep : dep.id))
      const missing = deps.filter(dep => dep !== CORE_PACK_ID && !byId.has(dep))
      if (missing.length > 0) {
        issues.push({
          level: 'error',
          code: 'PACK_MISSING_DEP',
          message: `缺少依赖包：${missing.join(', ')}`,
          packId: id
        })
      } else {
        issues.push({
          level: 'error',
          code: 'PACK_DEPENDENCY_CYCLE',
          message: `内容包依赖成环或排序无法完成：${id}`,
          packId: id
        })
      }
    }
    throw new ContentValidationError(issues)
  }
  return ordered
}

function applyPatches(bundles: ContentPackBundle[], issues: ContentValidationIssue[]): void {
  const listKey = {
    item: 'items',
    recipe: 'recipes',
    building: 'buildings',
    tech: 'techs',
    category: 'categories'
  } as const

  const find = (target: ContentPatch['target'], id: string): Record<string, unknown> | undefined => {
    for (const bundle of bundles) {
      const list = bundle[listKey[target]] as unknown as Array<Record<string, unknown>>
      const hit = list.find(item => item.id === id || `${bundle.manifest.id}:${item.id}` === id)
      if (hit) return hit
    }
    return undefined
  }

  for (const bundle of bundles) {
    for (const patch of bundle.patches ?? []) {
      const target = find(patch.target, patch.id)
      if (!target) {
        issues.push({
          level: 'error',
          code: 'PATCH_TARGET_NOT_FOUND',
          message: `补丁目标不存在：${patch.target} ${patch.id}`,
          packId: bundle.manifest.id,
          id: patch.id
        })
        continue
      }
      if (patch.op === 'replace') {
        const id = target.id
        for (const key of Object.keys(target)) delete target[key]
        Object.assign(target, patch.value, { id })
      } else {
        Object.assign(target, patch.value)
      }
    }
  }
}

function validateBundle(
  bundle: ContentPackBundle,
  packVersions: Map<string, string>,
  ids: {
    items: Set<string>
    recipes: Set<string>
    buildings: Set<string>
    techs: Set<string>
    categories: Set<string>
  },
  locales: Record<string, Record<string, string>>,
  allowedBehaviors: Set<string> = ALLOWED_BUILDING_BEHAVIORS,
  allowExternalBehaviors = false,
  gameVersion: string = GAME_VERSION,
  allowedExternalAssets: string[] = []
): ContentValidationResult {
  const issues: ContentValidationIssue[] = []
  const manifest = normalizeManifest(bundle.manifest)
  if (!manifest.id) issues.push({ level: 'error', code: 'PACK_ID_MISSING', message: 'pack.json 缺少 id' })
  if (!manifest.version)
    issues.push({ level: 'error', code: 'PACK_VERSION_MISSING', message: 'pack.json 缺少 version' })
  if (manifest.schemaVersion !== 1) {
    issues.push({
      level: 'error',
      code: 'PACK_SCHEMA_VERSION',
      message: `不支持的 schemaVersion：${String(manifest.schemaVersion)}`,
      packId: manifest.id
    })
  }
  if (manifest.gameVersion && !satisfiesVersion(gameVersion, manifest.gameVersion)) {
    issues.push({
      level: 'error',
      code: 'PACK_GAME_VERSION',
      message: `内容包要求游戏版本 ${manifest.gameVersion}，当前为 ${gameVersion}`,
      packId: manifest.id
    })
  }
  if (manifest.id !== CORE_PACK_ID && !manifest.id.includes('.')) {
    // 允许字母数字、下划线、短横线；点号用于作者命名空间
    if (!/^[a-z0-9_-]+$/i.test(manifest.id)) {
      issues.push({
        level: 'error',
        code: 'PACK_ID_INVALID',
        message: `内容包 id 含非法字符：${manifest.id}`,
        packId: manifest.id
      })
    }
  }
  for (const dependency of manifest.dependencies ?? []) {
    const id = typeof dependency === 'string' ? dependency : dependency.id
    const range = typeof dependency === 'string' ? undefined : dependency.version
    const actual = packVersions.get(id)
    if (!actual) {
      issues.push({ level: 'error', code: 'PACK_MISSING_DEP', message: `缺少依赖包：${id}`, packId: manifest.id })
      continue
    }
    if (range && !satisfiesVersion(actual, range)) {
      issues.push({
        level: 'error',
        code: 'PACK_DEP_VERSION',
        message: `依赖版本不满足：${id}@${actual}，需要 ${range}`,
        packId: manifest.id
      })
    }
  }

  const issue = (code: string, message: string, id?: string) =>
    issues.push({ level: 'error', code, message, packId: manifest.id, id })
  const warn = (code: string, message: string, id?: string) =>
    issues.push({ level: 'warning', code, message, packId: manifest.id, id })

  for (const item of bundle.items) {
    if (!item.id) issue('ITEM_ID_MISSING', '物品缺少 id')
    if (!['material', 'fluid', 'payload', 'equipment', 'suit'].includes(item.kind)) {
      issue('ITEM_KIND_INVALID', `物品 ${item.id} 的 kind 非法：${String(item.kind)}`, item.id)
    }
    if (!item.name && !item.nameKey) warn('ITEM_NAME_MISSING', `物品 ${item.id} 没有名称`, item.id)
    if (item.nameKey && !locales['zh-CN']?.[item.nameKey]) {
      warn('LOCALE_KEY_MISSING', `物品 ${item.id} 的本地化 key 缺失：${item.nameKey}`, item.id)
    }
  }
  for (const category of bundle.categories) {
    if (!category.id) issue('CATEGORY_ID_MISSING', '分类缺少 id')
    if (!Number.isFinite(category.order))
      warn('CATEGORY_ORDER_INVALID', `分类 ${category.id} 没有有效排序`, category.id)
  }
  for (const recipe of bundle.recipes) {
    if (!recipe.inputs?.length && !recipe.outputs?.length) {
      warn('RECIPE_EMPTY', `配方 ${recipe.id} 没有输入或产出`, recipe.id)
    }
    if (!Number.isFinite(recipe.duration) || recipe.duration <= 0) {
      issue('RECIPE_DURATION_INVALID', `配方 ${recipe.id} 的 duration 必须大于 0`, recipe.id)
    }
    if (!Number.isFinite(recipe.power) || recipe.power < 0) {
      issue('RECIPE_POWER_INVALID', `配方 ${recipe.id} 的 power 不能为负`, recipe.id)
    }
    const categoryId = qualify(manifest.id, recipe.category)
    if (!ids.categories.has(categoryId)) {
      issue('CATEGORY_NOT_FOUND', `配方 ${recipe.id} 引用了不存在的分类：${recipe.category}`, recipe.id)
    }
    for (const input of recipe.inputs ?? []) {
      if (!ids.items.has(qualify(manifest.id, input.item))) {
        issue('REF_NOT_FOUND', `配方 ${recipe.id} 引用了不存在的物品：${input.item}`, recipe.id)
      }
      if (!Number.isFinite(input.amount) || input.amount <= 0) {
        issue('AMOUNT_INVALID', `配方 ${recipe.id} 的输入数量非法：${input.item}`, recipe.id)
      }
    }
    let probabilitySum = 0
    for (const output of recipe.outputs ?? []) {
      if (!ids.items.has(qualify(manifest.id, output.item))) {
        issue('REF_NOT_FOUND', `配方 ${recipe.id} 引用了不存在的产物：${output.item}`, recipe.id)
      }
      if (!Number.isFinite(output.amount) || output.amount <= 0) {
        issue('AMOUNT_INVALID', `配方 ${recipe.id} 的产出数量非法：${output.item}`, recipe.id)
      }
      if (output.probability !== undefined) {
        if (output.probability < 0 || output.probability > 1) {
          issue('PROBABILITY_INVALID', `配方 ${recipe.id} 的概率超出 0..1：${output.probability}`, recipe.id)
        }
        probabilitySum += output.probability
      }
    }
    if (probabilitySum > 1.000001) {
      issue('PROBABILITY_SUM_INVALID', `配方 ${recipe.id} 的随机产出概率合计超过 1：${probabilitySum}`, recipe.id)
    }
    if (recipe.unlock?.type === 'tech') {
      if (!recipe.unlock.tech || !ids.techs.has(qualify(manifest.id, recipe.unlock.tech))) {
        issue('REF_NOT_FOUND', `配方 ${recipe.id} 解锁科技不存在：${recipe.unlock.tech ?? 'null'}`, recipe.id)
      }
    }
  }
  for (const building of bundle.buildings) {
    if (!allowedBehaviors.has(building.behavior) && !(allowExternalBehaviors && building.behavior.includes(':'))) {
      issue('BUILDING_BEHAVIOR_INVALID', `建筑 ${building.id} 的行为原型未实现：${building.behavior}`, building.id)
    }
    for (const category of building.categories ?? []) {
      if (!ids.categories.has(qualify(manifest.id, category))) {
        issue('CATEGORY_NOT_FOUND', `建筑 ${building.id} 引用了不存在的分类：${category}`, building.id)
      }
    }
    for (const material of Object.keys(building.cost ?? {})) {
      if (!ids.items.has(qualify(manifest.id, material))) {
        issue('REF_NOT_FOUND', `建筑 ${building.id} 成本引用了不存在的物品：${material}`, building.id)
      }
    }
    if (building.unlock?.type === 'tech') {
      if (!building.unlock.tech || !ids.techs.has(qualify(manifest.id, building.unlock.tech))) {
        issue('REF_NOT_FOUND', `建筑 ${building.id} 解锁科技不存在：${building.unlock.tech ?? 'null'}`, building.id)
      }
    }
  }
  for (const tech of bundle.techs) {
    for (const require of tech.requires ?? []) {
      if (!ids.techs.has(qualify(manifest.id, require))) {
        issue('REF_NOT_FOUND', `科技 ${tech.id} 的前置不存在：${require}`, tech.id)
      }
    }
    for (const building of tech.unlockBuildings ?? []) {
      if (!ids.buildings.has(qualify(manifest.id, building))) {
        issue('REF_NOT_FOUND', `科技 ${tech.id} 解锁的建筑不存在：${building}`, tech.id)
      }
    }
  }
  for (const patch of bundle.patches ?? []) {
    if (!['item', 'recipe', 'building', 'tech', 'category'].includes(patch.target)) {
      issue('PATCH_TARGET_INVALID', `未知补丁目标：${String(patch.target)}`)
    }
  }

  // 外部资源默认拒绝：只允许显式前缀（CDN allowlist），包内相对路径/blob 不受影响
  const externalAllowed = (url: string): boolean => allowedExternalAssets.some(prefix => url.startsWith(prefix))
  const checkAsset = (ref: string | undefined, where: string): void => {
    if (!ref || !/^https?:\/\//i.test(ref)) return
    if (!externalAllowed(ref)) warn('ASSET_EXTERNAL', `${where} 引用了外部资源（默认拒绝）：${ref}`)
  }
  checkAsset(bundle.assets?.base, 'assets.base')
  for (const [key, url] of Object.entries(bundle.assets?.urls ?? {})) checkAsset(url, `assets.urls.${key}`)
  for (const item of bundle.items) checkAsset(item.icon, `物品 ${item.id}`)
  for (const building of bundle.buildings) checkAsset(building.icon, `建筑 ${building.id}`)
  for (const recipe of bundle.recipes) checkAsset(recipe.icon, `配方 ${recipe.id}`)

  return { ok: !issues.some(item => item.level === 'error'), issues }
}

function resolveName(
  nameKey: string | undefined,
  locales: Record<string, Record<string, string>>,
  fallback: string
): string {
  return nameKey ? (locales['zh-CN']?.[nameKey] ?? fallback) : fallback
}

function buildContentIndex(rawBundles: ContentPackBundle[], options: ContentLoadOptions = {}): ContentIndex {
  // 深拷贝后再装配：补丁只修改克隆，安装失败/取消不会污染模块级 core
  const ordered = sortBundles(
    rawBundles.map(bundle => {
      const cloned = cloneBundle(bundle)
      cloned.manifest = normalizeManifest(cloned.manifest)
      return cloned
    })
  )
  const packVersions = new Map(ordered.map(bundle => [bundle.manifest.id, bundle.manifest.version]))
  const issues: ContentValidationIssue[] = []
  const allowedBehaviors = allowedBehaviorSet(options)
  const externalAssetAllowed = (url: string): boolean =>
    (options.allowedExternalAssets ?? []).some(prefix => url.startsWith(prefix))

  // 内容包哈希 allowlist：非空时未列出或哈希不符的包直接拒绝
  const allowlist = options.allowedPackHashes ?? []
  if (allowlist.length > 0) {
    for (const bundle of ordered) {
      if (bundle.manifest.id === CORE_PACK_ID) continue
      const entry = allowlist.find(item => item.id === bundle.manifest.id)
      if (!entry) {
        issues.push({
          level: 'error',
          code: 'PACK_NOT_ALLOWED',
          message: `内容包不在 allowlist：${bundle.manifest.id}`,
          packId: bundle.manifest.id
        })
        continue
      }
      if (entry.version && entry.version !== bundle.manifest.version) {
        issues.push({
          level: 'error',
          code: 'PACK_ALLOWLIST_VERSION',
          message: `内容包版本与 allowlist 不匹配：${bundle.manifest.id}@${bundle.manifest.version}，需要 ${entry.version}`,
          packId: bundle.manifest.id
        })
        continue
      }
      if (entry.hash !== contentPackHash(bundle)) {
        issues.push({
          level: 'error',
          code: 'PACK_HASH_MISMATCH',
          message: `内容包哈希与 allowlist 不匹配：${bundle.manifest.id}@${bundle.manifest.version}`,
          packId: bundle.manifest.id
        })
      }
    }
    if (issues.some(issue => issue.level === 'error')) throw new ContentValidationError(issues)
  }

  applyPatches(ordered, issues)
  if (issues.some(issue => issue.level === 'error')) throw new ContentValidationError(issues)

  const ids = {
    items: new Set<string>(),
    recipes: new Set<string>(),
    buildings: new Set<string>(),
    techs: new Set<string>(),
    categories: new Set<string>()
  }
  for (const bundle of ordered) {
    for (const item of bundle.items) ids.items.add(qualify(bundle.manifest.id, item.id))
    for (const recipe of bundle.recipes) ids.recipes.add(qualify(bundle.manifest.id, recipe.id))
    for (const building of bundle.buildings) ids.buildings.add(qualify(bundle.manifest.id, building.id))
    for (const tech of bundle.techs) ids.techs.add(qualify(bundle.manifest.id, tech.id))
    for (const category of bundle.categories) ids.categories.add(qualify(bundle.manifest.id, category.id))
  }

  const locales: Record<string, Record<string, string>> = {}
  for (const bundle of ordered) {
    for (const [locale, messages] of Object.entries(bundle.locales ?? {})) {
      locales[locale] = { ...(locales[locale] ?? {}), ...messages }
    }
  }

  for (const bundle of ordered) {
    issues.push(
      ...validateBundle(
        bundle,
        packVersions,
        ids,
        locales,
        allowedBehaviors,
        options.allowExternalBehaviors,
        options.gameVersion ?? GAME_VERSION,
        options.allowedExternalAssets ?? []
      ).issues
    )
  }
  if (issues.some(issue => issue.level === 'error')) throw new ContentValidationError(issues)

  const items: Record<string, ContentItemDef> = {}
  const recipes: Record<string, ContentRecipeDef> = {}
  const buildings: Record<string, ContentBuildingDef> = {}
  const techs: Record<string, ContentTechDef> = {}
  const categories: Record<string, ContentCategoryDef> = {}
  const assets: ContentAssetManifest = { base: 'icons/factory/', files: [], urls: {} }

  for (const bundle of ordered) {
    const packId = bundle.manifest.id
    for (const item of bundle.items)
      uniquePush(items, qualify(packId, item.id), { ...item, id: qualify(packId, item.id) }, issues)
    for (const recipe of bundle.recipes)
      uniquePush(recipes, qualify(packId, recipe.id), { ...recipe, id: qualify(packId, recipe.id) }, issues)
    for (const building of bundle.buildings)
      uniquePush(buildings, qualify(packId, building.id), { ...building, id: qualify(packId, building.id) }, issues)
    for (const tech of bundle.techs)
      uniquePush(techs, qualify(packId, tech.id), { ...tech, id: qualify(packId, tech.id) }, issues)
    for (const category of bundle.categories)
      uniquePush(categories, qualify(packId, category.id), { ...category, id: qualify(packId, category.id) }, issues)
    if (bundle.assets) {
      if (bundle.assets.base) assets.base = bundle.assets.base
      assets.files.push(...bundle.assets.files)
      for (const [key, url] of Object.entries(bundle.assets.urls ?? {})) {
        // 外部资源在合并阶段就过滤掉，避免通过 assets.urls 直接绕过限制
        if (/^https?:\/\//i.test(url) && !externalAssetAllowed(url)) continue
        assets.urls![key] = url
      }
    }
  }
  if (issues.some(issue => issue.level === 'error')) throw new ContentValidationError(issues)

  const allItems = Object.values(items).sort((a, b) => a.id.localeCompare(b.id))
  const allRecipes = Object.values(recipes).sort((a, b) => a.id.localeCompare(b.id))
  const allBuildings = Object.values(buildings).sort((a, b) => a.id.localeCompare(b.id))
  const allTechs = Object.values(techs).sort((a, b) => a.index - b.index || a.id.localeCompare(b.id))
  const allCategories = Object.values(categories).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))

  const materials: Record<string, MaterialDef> = {}
  const payloadName: Record<string, string> = {}
  const payloadIcon: Record<string, string> = {}
  const equipmentMeta: Record<string, CompiledEquipment> = {}
  const equipmentIcon: Record<string, string> = {}
  const suitGrid: Record<string, CompiledSuit> = {}
  const suitIcon: Record<string, string> = {}
  const suitName: Record<string, string> = {}

  for (const item of allItems) {
    const id = canonicalToRuntimeId(item.id)
    const name = resolveName(item.nameKey, locales, item.name)
    if (item.kind === 'material' || item.kind === 'fluid' || item.fluid) {
      materials[id] = {
        id: id as MaterialId,
        name,
        tier: (item.tier ?? 'T0') as MaterialTier,
        fluid: item.fluid || item.kind === 'fluid',
        raw: item.raw,
        drop: item.drop,
        icon: item.icon ?? id
      }
    } else if (item.kind === 'payload') {
      payloadName[id] = name
      payloadIcon[id] = item.icon ?? id
    } else if (item.kind === 'equipment') {
      equipmentMeta[id] = {
        id,
        name,
        description: item.description ?? '',
        width: numberOr(item.width, 1),
        height: numberOr(item.height, 1),
        power: numberOr(item.power, 0),
        storage: item.storage
      }
      equipmentIcon[id] = item.icon ?? id
    } else if (item.kind === 'suit') {
      suitGrid[id] = { width: numberOr(item.width, 5), height: numberOr(item.height, 5) }
      suitIcon[id] = item.icon ?? id
      suitName[id] = name
    }
  }

  const recipeMap: Record<string, RecipeDef> = {}
  for (const recipe of allRecipes) {
    const id = canonicalToRuntimeId(recipe.id)
    const recipePackId = recipe.id.includes(':') ? recipe.id.slice(0, recipe.id.indexOf(':')) : CORE_PACK_ID
    const inputs: Partial<Record<MaterialId, number>> = {}
    const outputs: Partial<Record<MaterialId, number>> = {}
    let payloadOutput: PayloadId | undefined
    let equipmentOutput: EquipmentId | undefined
    let suitOutput: SuitTier | undefined
    const randomPool: string[] = []
    const randomWeights: number[] = []
    for (const input of recipe.inputs) inputs[canonicalToRuntimeId(input.item) as MaterialId] = input.amount
    for (const output of recipe.outputs) {
      const outputId = canonicalToRuntimeId(output.item)
      if (output.kind === 'payload') payloadOutput = outputId as PayloadId
      else if (output.kind === 'equipment') equipmentOutput = outputId as EquipmentId
      else if (output.kind === 'suit') suitOutput = outputId as SuitTier
      else if (output.probability !== undefined) {
        randomPool.push(outputId)
        randomWeights.push(Math.round(output.probability * 100))
      } else {
        outputs[outputId as MaterialId] = output.amount
      }
    }
    recipeMap[id] = {
      id,
      name: resolveName(recipe.nameKey, locales, recipe.name),
      icon: recipe.icon,
      category: canonicalToRuntimeId(qualify(recipePackId, recipe.category)) as RecipeDef['category'],
      inputs,
      outputs,
      time: recipe.duration,
      energy: recipe.power,
      coal: recipe.coal,
      coalOnly: recipe.coalOnly,
      unlockedBy:
        recipe.unlock?.type === 'tech' && recipe.unlock.tech
          ? (canonicalToRuntimeId(recipe.unlock.tech) as TechId)
          : undefined,
      byproduct: recipe.byproduct,
      randomOutput: randomPool.length ? { pool: randomPool as MaterialId[], weights: randomWeights } : undefined,
      payloadOutput,
      equipmentOutput,
      suitOutput
    }
  }

  const buildingMap: Record<string, BuildingDef> = {}
  for (const building of allBuildings) {
    const id = canonicalToRuntimeId(building.id)
    const baseCost: Partial<Record<MaterialId, number>> = {}
    for (const [material, amount] of Object.entries(building.cost)) {
      baseCost[canonicalToRuntimeId(material) as MaterialId] = amount
    }
    const packId = building.id.includes(':') ? building.id.slice(0, building.id.indexOf(':')) : CORE_PACK_ID
    buildingMap[id] = {
      id: id as BuildingId,
      name: resolveName(building.nameKey, locales, building.name),
      description: building.description,
      behavior: building.behavior,
      baseCost,
      categories: (building.categories ?? []).map(category =>
        canonicalToRuntimeId(qualify(packId, category))
      ) as BuildingDef['categories'],
      yieldPerSlot: building.yieldPerSlot,
      coalSpeedFactor: building.coalSpeedFactor,
      coalPerSlot: building.coalPerSlot,
      canElectrify: building.canElectrify,
      powerPerSlot: building.powerPerSlot,
      powerPerLevel: building.powerPerLevel,
      powerSlots: building.powerSlots as BuildingDef['powerSlots'],
      powerPerMachine: building.powerPerMachine,
      waterPerMachine: building.waterPerMachine,
      powerFuels: building.powerFuels as BuildingDef['powerFuels'],
      capacityPerLevel: building.capacityPerLevel,
      storagePerLevel: building.storagePerLevel,
      fluidCapacityPerLevel: building.fluidCapacityPerLevel,
      fluidThroughputPerLevel: building.fluidThroughputPerLevel,
      ventPerSlot: building.ventPerSlot,
      dpsPerLevel: building.dpsPerLevel,
      wallSecondsPerLevel: building.wallSecondsPerLevel,
      speed: building.speed,
      moduleSlots: building.moduleSlots,
      defaultUnlocked: building.unlock?.type === 'always',
      unlockedBy:
        building.unlock?.type === 'tech' && building.unlock.tech
          ? (canonicalToRuntimeId(building.unlock.tech) as TechId)
          : undefined
    }
  }

  const techMap: Record<string, TechDef> = {}
  for (const tech of allTechs) {
    const id = canonicalToRuntimeId(tech.id)
    techMap[id] = {
      id: id as TechId,
      name: resolveName(tech.nameKey, locales, tech.name),
      index: tech.index,
      layer: tech.layer,
      cost: tech.cost,
      requires: tech.requires.map(require => canonicalToRuntimeId(require) as TechId),
      unlocks: tech.unlocks,
      unlockBuildings: tech.unlockBuildings?.map(building => canonicalToRuntimeId(building) as BuildingId),
      unlockRecipes: allRecipes
        .filter(
          recipe =>
            recipe.unlock?.type === 'tech' && recipe.unlock.tech && canonicalToRuntimeId(recipe.unlock.tech) === id
        )
        .map(recipe => canonicalToRuntimeId(recipe.id))
    }
  }

  const categoryOrder = allCategories.map(category => canonicalToRuntimeId(category.id))
  const categoryName: Record<string, string> = {}
  const categoryProcess: Record<string, string> = {}
  for (const category of allCategories) {
    const id = canonicalToRuntimeId(category.id)
    categoryName[id] = resolveName(category.nameKey, locales, category.name)
    categoryProcess[id] = category.process
  }

  const materialIds = Object.keys(materials)
  const mineable = allItems
    .filter(item => (item.kind === 'material' || item.kind === 'fluid') && item.raw && !item.fluid && item.mineable)
    .map(item => canonicalToRuntimeId(item.id))
  const fluids = materialIds.filter(id => materials[id]?.fluid)
  const drops = materialIds.filter(id => materials[id]?.drop)

  const assetUrls = assets.urls ?? {}
  const lookupAsset = (ref: string): string | undefined => {
    if (!ref) return undefined
    // 外部 http(s) 资源默认拒绝，只允许显式 allowlist 前缀
    if (/^https?:\/\//i.test(ref)) return externalAssetAllowed(ref) ? ref : undefined
    if (/^(blob:|data:|\/)/.test(ref)) return ref
    const normalized = normalizePath(ref)
    const base = basename(normalized)
    const candidates = [ref, normalized, base, stripExtension(normalized), stripExtension(base)]
    for (const key of candidates) {
      const mapped = assetUrls[key]
      if (!mapped) continue
      if (/^https?:\/\//i.test(mapped) && !externalAssetAllowed(mapped)) continue
      return mapped
    }
    return undefined
  }

  const packageHash = hashString(
    stableStringify({
      manifests: ordered.map(bundle => normalizeManifest(bundle.manifest)),
      items: allItems,
      recipes: allRecipes,
      buildings: allBuildings,
      techs: allTechs,
      categories: allCategories,
      assets: { base: assets.base, files: [...new Set(assets.files)].sort() }
    })
  )

  const index: ContentIndex = {
    manifest: ordered[0]!.manifest,
    packs: ordered.map(bundle => normalizeManifest(bundle.manifest)),
    items,
    recipes,
    buildings,
    techs,
    categories,
    assets: { base: assets.base, files: [...new Set(assets.files)].sort(), urls: assetUrls },
    locales,
    hash: packageHash,
    materials,
    materialIds,
    mineable,
    fluids,
    drops,
    recipeList: allRecipes.map(recipe => recipeMap[canonicalToRuntimeId(recipe.id)]!).filter(Boolean),
    recipeMap,
    buildingMap,
    buildingIds: Object.keys(buildingMap),
    defaultBuildings: Object.keys(buildingMap).filter(id => buildingMap[id]?.defaultUnlocked),
    moduleBuildings: Object.keys(buildingMap).filter(id => buildingMap[id]?.moduleSlots),
    techList: allTechs.map(tech => techMap[canonicalToRuntimeId(tech.id)]!).filter(Boolean),
    techMap,
    payloadName,
    payloadIcon,
    equipmentMeta,
    equipmentIds: Object.keys(equipmentMeta),
    equipmentIcon,
    suitGrid,
    suitIcon,
    suitName,
    categoryOrder,
    categoryName,
    categoryProcess,
    itemById: id => items[runtimeToCanonical(id)] ?? items[id],
    recipeById: id => recipes[runtimeToCanonical(id)] ?? recipes[id],
    buildingById: id => buildings[runtimeToCanonical(id)] ?? buildings[id],
    techById: id => techs[runtimeToCanonical(id)] ?? techs[id],
    categoryById: id => categories[runtimeToCanonical(id)] ?? categories[id],
    recipesProducing: itemId =>
      allRecipes.filter(recipe =>
        recipe.outputs.some(output => output.item === runtimeToCanonical(itemId) || output.item === itemId)
      ),
    recipesConsuming: itemId =>
      allRecipes.filter(recipe =>
        recipe.inputs.some(input => input.item === runtimeToCanonical(itemId) || input.item === itemId)
      ),
    recipesForBuilding: buildingId => {
      const building = buildings[runtimeToCanonical(buildingId)] ?? buildings[buildingId]
      if (!building) return []
      const accepted = new Set(building.categories.map(category => canonicalToRuntimeId(category)))
      return allRecipes.filter(recipe => accepted.has(canonicalToRuntimeId(recipe.category)))
    },
    recipesForCategory: categoryId => {
      const canonical = runtimeToCanonical(categoryId)
      return allRecipes.filter(recipe => recipe.category === canonical || recipe.category === categoryId)
    },
    recipesUnlockedBy: techId => {
      const canonical = runtimeToCanonical(techId)
      return allRecipes.filter(
        recipe => recipe.unlock?.type === 'tech' && (recipe.unlock.tech === canonical || recipe.unlock.tech === techId)
      )
    },
    assetUrl: lookupAsset,
    iconCandidates: ref => {
      const direct = lookupAsset(ref)
      if (direct) {
        const base = `${import.meta.env.BASE_URL}icons/factory/`
        return [direct, ...ICON_EXTENSIONS.map(ext => `${base}Placeholder.${ext}`)]
      }
      if (ref.includes(':')) {
        const base = `${import.meta.env.BASE_URL}icons/factory/`
        return ICON_EXTENSIONS.map(ext => `${base}Placeholder.${ext}`)
      }
      return coreAssetCandidates(ref)
    },
    iconFiles: () => index.assets.files,
    // 内容 locale fallback：目标语言缺失时回退 zh-CN，模组只需提供自身翻译。
    text: (key, locale = 'zh-CN') => locales[locale]?.[key] ?? locales['zh-CN']?.[key]
  }
  return Object.freeze(index)
}

/** 默认加载 core + 传入内容包；core 固定在第一位。 */
export function createContentIndex(bundles: ContentPackBundle[] = [], options: ContentLoadOptions = {}): ContentIndex {
  return buildContentIndex([coreBundle, ...bundles], options)
}

/** 公共加载入口：所有内容包（包括 core）走同一条装配管线。 */
export const loadContent = createContentIndex

export function getCoreContentBundle(): ContentPackBundle {
  return coreBundle
}

export function validateContentBundle(
  bundle: ContentPackBundle,
  knownPacks: Array<string | { id: string; version?: string }> = [CORE_PACK_ID],
  options: ContentLoadOptions = {}
): ContentValidationResult {
  if (bundle.manifest.id === CORE_PACK_ID) {
    return {
      ok: false,
      issues: [
        {
          level: 'error',
          code: 'PACK_ID_RESERVED',
          message: 'core 是内置内容包，不能作为外部包导入',
          packId: CORE_PACK_ID
        }
      ]
    }
  }
  const packVersions = new Map<string, string>([[CORE_PACK_ID, coreBundle.manifest.version]])
  for (const pack of knownPacks) {
    const id = typeof pack === 'string' ? pack : pack.id
    if (id === CORE_PACK_ID) continue
    packVersions.set(id, typeof pack === 'string' ? '0.0.0' : (pack.version ?? '0.0.0'))
  }
  const checkBundle = { ...bundle, manifest: normalizeManifest(bundle.manifest) }
  const ids = {
    items: new Set<string>(),
    recipes: new Set<string>(),
    buildings: new Set<string>(),
    techs: new Set<string>(),
    categories: new Set<string>()
  }
  for (const core of coreBundle.items) ids.items.add(qualify(CORE_PACK_ID, core.id))
  for (const core of coreBundle.recipes) ids.recipes.add(qualify(CORE_PACK_ID, core.id))
  for (const core of coreBundle.buildings) ids.buildings.add(qualify(CORE_PACK_ID, core.id))
  for (const core of coreBundle.techs) ids.techs.add(qualify(CORE_PACK_ID, core.id))
  for (const core of coreBundle.categories) ids.categories.add(qualify(CORE_PACK_ID, core.id))
  for (const item of checkBundle.items) ids.items.add(qualify(checkBundle.manifest.id, item.id))
  for (const recipe of checkBundle.recipes) ids.recipes.add(qualify(checkBundle.manifest.id, recipe.id))
  for (const building of checkBundle.buildings) ids.buildings.add(qualify(checkBundle.manifest.id, building.id))
  for (const tech of checkBundle.techs) ids.techs.add(qualify(checkBundle.manifest.id, tech.id))
  for (const category of checkBundle.categories) ids.categories.add(qualify(checkBundle.manifest.id, category.id))
  const locales: Record<string, Record<string, string>> = {
    'zh-CN': coreZhCN as Record<string, string>,
    ...(checkBundle.locales ?? {})
  }
  return validateBundle(
    checkBundle,
    packVersions,
    ids,
    locales,
    allowedBehaviorSet(options),
    Boolean(options.allowExternalBehaviors),
    options.gameVersion ?? GAME_VERSION,
    options.allowedExternalAssets ?? []
  )
}

/** 当前活动内容索引的启动默认值；会话/服务端可用 setActiveContent 替换。 */
export const content = createContentIndex()
