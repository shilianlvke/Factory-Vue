import type {
  BuildingDef,
  BuildingId,
  MaterialId,
  MaterialTier,
  PlanetFactory,
  RecipeCategory,
  RecipeDef,
  TechDef
} from '@/types/factory'
import { RECIPE_MAP } from '@/config/legacyGameConfig'
import { MATERIALS } from '@/config/legacyGameConfig'
import { BUILDINGS, BUILDING_IDS } from '@/config/legacyGameConfig'
import { EQUIPMENT_ICON, EQUIPMENT_META, SUIT_ICON, SUIT_NAME } from '@/config/legacyGameConfig'
import { PAYLOAD_ICON, PAYLOAD_NAME } from '@/config/legacyGameConfig'
import { TECH_MAP } from '@/config/legacyGameConfig'
import { getActiveContent } from '@/content/active'
import { liveArray, liveRecord } from '@/content/compat'

/**
 * 配方图鉴的派生数据层。
 *
 * 只做“配方 → 可展示事实”的纯计算：产物/原料视图、制作站、解锁条件、
 * 正反向索引与递归上游原料。游戏规则仍以 config + engine 为准，这里不复制
 * 任何产能或成本常量。
 */

export const RECIPE_CATEGORY_ORDER = liveArray(() => getActiveContent().categoryOrder) as RecipeCategory[]

export const RECIPE_CATEGORY_NAME = liveRecord(() => getActiveContent().categoryName) as Record<RecipeCategory, string>

/** 配方的“工艺”说明，用于详情页区别于制作站名 */
export const RECIPE_CATEGORY_PROCESS = liveRecord(() => getActiveContent().categoryProcess) as Record<
  RecipeCategory,
  string
>

export type CodexProductKind = 'material' | 'payload' | 'equipment' | 'suit'

export interface CodexProduct {
  key: string
  kind: CodexProductKind
  materialId?: MaterialId
  name: string
  icon: string
  amount: number
  fluid: boolean
}

export interface CodexIngredient {
  materialId: MaterialId
  name: string
  icon: string
  amount: number
  fluid: boolean
  raw: boolean
  drop: boolean
  tier: MaterialTier
}

export interface CodexUnlock {
  unlocked: boolean
  kind: 'default' | 'tech' | 'reward'
  tech: TechDef | null
  label: string
}

export interface CodexRawMaterial {
  materialId: MaterialId
  name: string
  icon: string
  amount: number
  fluid: boolean
}

/** 每个配方只对应一个主产物（第一个产出或特殊产出） */
export function recipeProducts(recipe: RecipeDef): CodexProduct[] {
  const products: CodexProduct[] = []
  for (const [id, amount] of Object.entries(recipe.outputs)) {
    if (!amount || amount <= 0) continue
    const materialId = id as MaterialId
    const material = MATERIALS[materialId]
    products.push({
      key: `material:${materialId}`,
      kind: 'material',
      materialId,
      name: material?.name ?? materialId,
      icon: materialId,
      amount,
      fluid: material?.fluid ?? false
    })
  }
  if (recipe.payloadOutput) {
    products.push({
      key: `payload:${recipe.payloadOutput}`,
      kind: 'payload',
      name: PAYLOAD_NAME[recipe.payloadOutput],
      icon: PAYLOAD_ICON[recipe.payloadOutput],
      amount: 1,
      fluid: false
    })
  }
  if (recipe.equipmentOutput) {
    products.push({
      key: `equipment:${recipe.equipmentOutput}`,
      kind: 'equipment',
      name: EQUIPMENT_META[recipe.equipmentOutput]?.name ?? recipe.equipmentOutput,
      icon: EQUIPMENT_ICON[recipe.equipmentOutput] ?? 'placeholder',
      amount: 1,
      fluid: false
    })
  }
  if (recipe.suitOutput) {
    products.push({
      key: `suit:${recipe.suitOutput}`,
      kind: 'suit',
      name: SUIT_NAME[recipe.suitOutput],
      icon: SUIT_ICON[recipe.suitOutput],
      amount: 1,
      fluid: false
    })
  }
  return products
}

export function recipePrimaryProduct(recipe: RecipeDef): CodexProduct | null {
  return recipeProducts(recipe)[0] ?? null
}

/** 配方主图标：优先显式图标，再回退到主产物 */
export function recipePrimaryIcon(recipe: RecipeDef): string {
  if (recipe.icon) return recipe.icon
  if (recipe.equipmentOutput) return EQUIPMENT_ICON[recipe.equipmentOutput] ?? 'placeholder'
  if (recipe.payloadOutput) return PAYLOAD_ICON[recipe.payloadOutput] ?? 'placeholder'
  if (recipe.suitOutput) return SUIT_ICON[recipe.suitOutput] ?? 'placeholder'
  if (recipe.randomOutput?.pool.length) return recipe.randomOutput.pool[0]!
  const product = recipePrimaryProduct(recipe)
  return product?.materialId ?? product?.icon ?? 'placeholder'
}

export function recipeIngredients(recipe: RecipeDef): CodexIngredient[] {
  const list: CodexIngredient[] = []
  for (const [id, amount] of Object.entries(recipe.inputs)) {
    if (!amount || amount <= 0) continue
    const materialId = id as MaterialId
    const material = MATERIALS[materialId]
    if (!material) continue
    list.push({
      materialId,
      name: material.name,
      icon: materialId,
      amount,
      fluid: material.fluid ?? false,
      raw: material.raw ?? false,
      drop: material.drop ?? false,
      tier: material.tier
    })
  }
  return list
}

/** 能运行该配方的建筑，速度高的排前面，便于先看最优制作站 */
export function recipeStations(recipe: RecipeDef): BuildingDef[] {
  return BUILDING_IDS.map(id => BUILDINGS[id])
    .filter(def => def.categories.includes(recipe.category))
    .sort((a, b) => (b.speed ?? 1) - (a.speed ?? 1) || a.name.localeCompare(b.name, 'zh-CN'))
}

export function isBuildingUnlocked(state: PlanetFactory, id: BuildingId): boolean {
  const def = BUILDINGS[id]
  if (!def) return false
  return Boolean(def.defaultUnlocked) || !def.unlockedBy || state.techs.includes(def.unlockedBy)
}

export function recipeUnlockInfo(recipe: RecipeDef, state: PlanetFactory): CodexUnlock {
  if (!recipe.unlockedBy) {
    return { unlocked: true, kind: 'default', tech: null, label: '默认解锁' }
  }
  const tech = TECH_MAP[recipe.unlockedBy] ?? null
  const techDone = state.techs.includes(recipe.unlockedBy)
  if (techDone) {
    return { unlocked: true, kind: 'tech', tech, label: tech?.name ?? recipe.unlockedBy }
  }
  if (state.unlockedRecipes?.includes(recipe.id)) {
    return { unlocked: true, kind: 'reward', tech, label: '任务奖励' }
  }
  return { unlocked: false, kind: 'tech', tech, label: tech?.name ?? recipe.unlockedBy }
}

export function stockOf(state: PlanetFactory, id: MaterialId): number {
  return MATERIALS[id]?.fluid ? (state.fluids[id] ?? 0) : (state.stock[id] ?? 0)
}

/** 当前库存最多能支撑几轮；没有输入时返回 Infinity */
export function craftableRounds(state: PlanetFactory, recipe: RecipeDef): number {
  let rounds = Number.POSITIVE_INFINITY
  for (const [id, amount] of Object.entries(recipe.inputs)) {
    if (!amount || amount <= 0) continue
    rounds = Math.min(rounds, Math.floor(stockOf(state, id as MaterialId) / amount))
  }
  return Number.isFinite(rounds) ? rounds : Number.POSITIVE_INFINITY
}

/* -------------------------------- 正反向索引 -------------------------------- */

let producers = new Map<MaterialId, RecipeDef[]>()
let consumers = new Map<MaterialId, RecipeDef[]>()
let indexHash = ''

function ensureRecipeIndexes(): void {
  const hash = getActiveContent().hash
  if (hash === indexHash) return
  indexHash = hash
  producers = new Map<MaterialId, RecipeDef[]>()
  consumers = new Map<MaterialId, RecipeDef[]>()
  for (const recipe of getActiveContent().recipeList) {
    for (const [id, amount] of Object.entries(recipe.outputs)) {
      if (!amount || amount <= 0) continue
      const materialId = id as MaterialId
      const list = producers.get(materialId) ?? []
      list.push(recipe)
      producers.set(materialId, list)
    }
    for (const [id, amount] of Object.entries(recipe.inputs)) {
      if (!amount || amount <= 0) continue
      const materialId = id as MaterialId
      const list = consumers.get(materialId) ?? []
      list.push(recipe)
      consumers.set(materialId, list)
    }
  }
  rawCache.clear()
  searchIndex.clear()
}

/** 能生产该材料的全部配方，按图鉴顺序 */
export function recipesProducing(materialId: MaterialId): RecipeDef[] {
  ensureRecipeIndexes()
  return producers.get(materialId) ?? []
}

/** 消耗该材料的全部配方，按图鉴顺序 */
export function recipesConsuming(materialId: MaterialId): RecipeDef[] {
  ensureRecipeIndexes()
  return consumers.get(materialId) ?? []
}

/** 主生产途径：优先非副产物配方，再按图鉴顺序 */
export function primaryProducerOf(materialId: MaterialId): RecipeDef | null {
  const list = recipesProducing(materialId)
  if (!list.length) return null
  return list.find(recipe => !recipe.byproduct) ?? list[0] ?? null
}

export function salvageWeightOf(materialId: MaterialId): number | null {
  const random = RECIPE_MAP.salvageWreck?.randomOutput
  if (!random) return null
  const index = random.pool.indexOf(materialId)
  return index >= 0 ? (random.weights[index] ?? 0) : null
}

/* ------------------------------- 递归上游原料 ------------------------------- */

const rawCache = new Map<string, CodexRawMaterial[]>()

/**
 * 单个配方一轮所需的上游原料。
 *
 * 递归展开到“无生产配方 / 原料 / 掉落”为止；遇到配方环（如铀增殖）时把当前
 * 材料当作上游输入，避免无限递归。结果按数量降序，缓存到本模块生命周期。
 */
export function totalRawOf(recipeId: string): CodexRawMaterial[] {
  const cacheKey = `${getActiveContent().hash}:${recipeId}`
  const cached = rawCache.get(cacheKey)
  if (cached) return cached
  const recipe = getActiveContent().recipeMap[recipeId]
  if (!recipe) return []

  const totals = new Map<MaterialId, number>()
  const expand = (materialId: MaterialId, amount: number, stack: Set<string>) => {
    const material = MATERIALS[materialId]
    const producer = primaryProducerOf(materialId)
    const producedAmount = producer?.outputs[materialId] ?? 0
    if (!material || material.raw || material.drop || !producer || producedAmount <= 0 || stack.has(producer.id)) {
      totals.set(materialId, (totals.get(materialId) ?? 0) + amount)
      return
    }
    const batches = amount / producedAmount
    stack.add(producer.id)
    for (const [id, inputAmount] of Object.entries(producer.inputs)) {
      if (!inputAmount || inputAmount <= 0) continue
      expand(id as MaterialId, inputAmount * batches, stack)
    }
    stack.delete(producer.id)
  }

  const stack = new Set<string>([recipe.id])
  for (const [id, amount] of Object.entries(recipe.inputs)) {
    if (!amount || amount <= 0) continue
    expand(id as MaterialId, amount, stack)
  }

  const result = [...totals.entries()]
    .map(([materialId, amount]) => {
      const material = MATERIALS[materialId]
      return {
        materialId,
        name: material?.name ?? materialId,
        icon: materialId,
        amount: Math.round(amount * 1000) / 1000,
        fluid: material?.fluid ?? false
      }
    })
    .sort((a, b) => b.amount - a.amount)
  rawCache.set(cacheKey, result)
  return result
}

/* --------------------------------- 搜索索引 --------------------------------- */

const searchIndex = new Map<string, string>()

export function recipeSearchText(recipe: RecipeDef): string {
  const cacheKey = `${getActiveContent().hash}:${recipe.id}`
  const cached = searchIndex.get(cacheKey)
  if (cached) return cached
  const parts = [
    recipe.name,
    recipe.id,
    RECIPE_CATEGORY_NAME[recipe.category],
    RECIPE_CATEGORY_PROCESS[recipe.category],
    ...recipeProducts(recipe).map(product => product.name),
    ...recipeIngredients(recipe).map(ingredient => ingredient.name),
    ...recipeStations(recipe).map(station => station.name),
    recipe.unlockedBy ? (TECH_MAP[recipe.unlockedBy]?.name ?? recipe.unlockedBy) : ''
  ]
  const text = parts.join(' ').toLowerCase()
  searchIndex.set(cacheKey, text)
  return text
}

/** 0 表示不匹配；数值只用于结果排序，不对外暴露权重 */
export function recipeSearchScore(recipe: RecipeDef, query: string): number {
  const keyword = query.trim().toLowerCase()
  if (!keyword) return 0
  const name = recipe.name.toLowerCase()
  const products = recipeProducts(recipe)
  const ingredients = recipeIngredients(recipe)
  let score = 0
  if (name === keyword) score = 1000
  else if (name.startsWith(keyword)) score = 700
  else if (name.includes(keyword)) score = 500
  if (products.some(product => product.name.toLowerCase() === keyword)) score = Math.max(score, 450)
  if (products.some(product => product.name.toLowerCase().includes(keyword))) score = Math.max(score, 300)
  if (ingredients.some(ingredient => ingredient.name.toLowerCase().includes(keyword))) score = Math.max(score, 220)
  if (recipe.id.toLowerCase().includes(keyword)) score = Math.max(score, 160)
  const techName = recipe.unlockedBy ? (TECH_MAP[recipe.unlockedBy]?.name.toLowerCase() ?? '') : ''
  if (techName.includes(keyword)) score = Math.max(score, 130)
  if (recipeStations(recipe).some(station => station.name.toLowerCase().includes(keyword))) {
    score = Math.max(score, 90)
  }
  if (recipeSearchText(recipe).includes(keyword)) score = Math.max(score, 50)
  return score
}
