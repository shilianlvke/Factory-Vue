/**
 * useFactoryRecipeCatalog：从视图抽出的状态与交互逻辑。
 *
 * 视图只保留模板与薄绑定；本文件可被单独导入测试。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useStorage } from '@vueuse/core'
import { MATERIALS } from '@/config/legacyGameConfig'
import { RECIPES, RECIPE_MAP } from '@/config/legacyGameConfig'
import { TECH_MAP } from '@/config/legacyGameConfig'
import { useUiStore } from '@/stores/uiStore'
import { isRecipeUnlocked } from '@/logic/factory/engine'
import {
  craftableRounds,
  isBuildingUnlocked,
  primaryProducerOf,
  recipeIngredients,
  recipePrimaryIcon,
  recipePrimaryProduct,
  recipeProducts,
  recipeSearchScore,
  recipeStations,
  recipeUnlockInfo,
  recipesConsuming,
  recipesProducing,
  RECIPE_CATEGORY_NAME,
  RECIPE_CATEGORY_PROCESS,
  stockOf,
  totalRawOf
} from '@/logic/factory/recipeCodex'
import type { CodexProduct } from '@/logic/factory/recipeCodex'
import { useFactoryStore } from '@/stores/factoryStore'
import type { BuildingId, MaterialId, RecipeDef, TechId } from '@/types/factory'

const RECIPE_GROUPS = {
  materials: '材料与零件',
  energy: '能源与化工',
  science: '科研与模块',
  combat: '军事与装备',
  space: '舰船与航天',
  rust: '锈群',
  extra: '扩展配方'
} as const

type RecipeGroup = keyof typeof RECIPE_GROUPS
type RecipeRow = { group: RecipeGroup; label: string }

const CATEGORY_ROWS: Partial<Record<string, RecipeRow>> = {
  smelt: { group: 'materials', label: '冶炼' },
  craft: { group: 'materials', label: '机械零件' },
  chem: { group: 'energy', label: '化工' },
  oil: { group: 'energy', label: '炼油' },
  centrifuge: { group: 'energy', label: '离心与核燃料' },
  science: { group: 'science', label: '科技包' },
  military: { group: 'combat', label: '弹药与防御' },
  equipment: { group: 'combat', label: '个人装备' },
  payload: { group: 'space', label: '发射载荷' },
  salvage: { group: 'rust', label: '残骸拆解' }
}

const CRAFT_ROWS: Record<string, RecipeRow> = {
  circuit: { group: 'materials', label: '电路与线材' },
  advancedCircuit: { group: 'materials', label: '电路与线材' },
  processingUnit: { group: 'materials', label: '电路与线材' },
  copperCable: { group: 'materials', label: '电路与线材' },
  solarPanel: { group: 'energy', label: '发电与储能' },
  accumulator: { group: 'energy', label: '发电与储能' },
  nuclearFuelCell: { group: 'energy', label: '离心与核燃料' },
  speedModule: { group: 'science', label: '生产模块' },
  efficiencyModule: { group: 'science', label: '生产模块' },
  productivityModule: { group: 'science', label: '生产模块' },
  hullFrame: { group: 'space', label: '舰船组件' },
  thrusterAssembly: { group: 'space', label: '舰船组件' },
  weaponAssembly: { group: 'space', label: '舰船组件' },
  shieldAssembly: { group: 'space', label: '舰船组件' },
  rocketFuel: { group: 'space', label: '火箭组件' },
  rocketControlUnit: { group: 'space', label: '火箭组件' },
  rocketPart: { group: 'space', label: '火箭组件' }
}

function recipeRow(recipe: RecipeDef): RecipeRow {
  return (recipe.category === 'craft' ? CRAFT_ROWS[recipe.id] : undefined)
    ?? CATEGORY_ROWS[recipe.category]
    ?? { group: 'extra', label: RECIPE_CATEGORY_NAME[recipe.category] ?? recipe.category }
}

export function useFactoryRecipeCatalog() {
  const RAW_LIMIT = 6
  const CONSUMER_LIMIT = 5
  const WIDE_BREAKPOINT = 700

  const RECIPE_ICON: Record<string, string> = Object.fromEntries(
    RECIPES.map(recipe => [recipe.id, recipePrimaryIcon(recipe)])
  )

  interface DetailStation {
    id: BuildingId
    name: string
    locked: boolean
    techName: TechId | string | null
    seconds: number
    speedPercent: number
  }

  interface DetailIngredient {
    materialId: MaterialId
    name: string
    icon: string
    amount: number
    stock: number
    rounds: number
    producerId: string | null
  }

  interface DetailProduct extends CodexProduct {
    perMinute: number
  }

  interface DetailConsumer {
    recipe: RecipeDef
    amount: number
  }

  interface DetailModel {
    categoryName: string
    categoryProcess: string
    unlock: ReturnType<typeof recipeUnlockInfo>
    stations: DetailStation[]
    stationNames: string
    ingredients: DetailIngredient[]
    products: DetailProduct[]
    raw: ReturnType<typeof totalRawOf>
    primaryPerMinute: string
  }

  const store = useFactoryStore()
  const ui = useUiStore()

  const search = ref('')
  const activeCategory = ref<RecipeGroup | 'all'>('all')
  const unlockFilter = ref<'all' | 'unlocked' | 'locked'>('all')
  const sortMode = ref<'codex' | 'name' | 'time'>('codex')
  const timeDesc = ref(false)
  const onlyCraftable = ref(false)

  const selectedId = ref<string | null>(null)
  type Lookup = typeof ui.recipeLookup
  type Visit = { recipeId: string | null; lookup: Lookup }
  const lookup = ref<Lookup>(null)
  const history = ref<Visit[]>([])
  const forwardHistory = ref<Visit[]>([])
  const lookupRecipes = computed(() => {
    const request = lookup.value
    if (!request) return []
    return request.mode === 'source' ? recipesProducing(request.materialId) : recipesConsuming(request.materialId)
  })
  const visit = (): Visit => ({ recipeId: selectedId.value, lookup: lookup.value })

  function restoreVisit(page: Visit): void {
    selectedId.value = page.recipeId
    lookup.value = page.lookup
  }

  function switchLookupMode(): void {
    if (!lookup.value) return
    ui.recipeLookup = { ...lookup.value, mode: lookup.value.mode === 'source' ? 'uses' : 'source' }
  }

  function clearLookup(): void {
    history.value.push(visit())
    forwardHistory.value = []
    lookup.value = null
    selectedId.value = null
  }

  watch(
    () => ui.recipeLookup,
    request => {
      if (!request) return
      if (lookup.value || selectedId.value) history.value.push(visit())
      forwardHistory.value = []
      lookup.value = request
      selectedId.value = lookupRecipes.value.length === 1 ? lookupRecipes.value[0]!.id : null
    },
    { immediate: true }
  )

  const activeProductKey = ref<string | null>(null)

  const rootEl = ref<HTMLElement | null>(null)
  const searchInput = ref<HTMLInputElement | null>(null)
  const isWide = ref(false)
  let resizeObserver: ResizeObserver | null = null

  const unlockFilters = [
    { value: 'all', label: '全部' },
    { value: 'unlocked', label: '已解锁' },
    { value: 'locked', label: '未解锁' }
  ] as const

  const unlockedMap = computed<Record<string, boolean>>(() => {
    const state = store.factory
    const map: Record<string, boolean> = {}
    for (const recipe of RECIPES) map[recipe.id] = isRecipeUnlocked(state, recipe.id)
    return map
  })

  const craftRoundsMap = computed<Record<string, number>>(() => {
    const state = store.factory
    const map: Record<string, number> = {}
    for (const recipe of RECIPES) map[recipe.id] = craftableRounds(state, recipe)
    return map
  })

  const filteredBase = computed(() => {
    const keyword = search.value.trim()
    return RECIPES.filter(recipe => {
      if (unlockFilter.value === 'unlocked' && !unlockedMap.value[recipe.id]) return false
      if (unlockFilter.value === 'locked' && unlockedMap.value[recipe.id]) return false
      if (onlyCraftable.value && (craftRoundsMap.value[recipe.id] ?? 0) < 1) return false
      if (keyword && recipeSearchScore(recipe, keyword) <= 0) return false
      return true
    })
  })

  const categoryTabs = computed(() => [
    { value: 'all' as const, label: '全部' },
    ...(Object.keys(RECIPE_GROUPS) as RecipeGroup[])
      .filter(group => group !== 'extra' || RECIPES.some(recipe => recipeRow(recipe).group === group))
      .map(group => ({ value: group, label: RECIPE_GROUPS[group] }))
  ])

  const visibleRecipes = computed(() => {
    if (lookup.value) return lookupRecipes.value
    const list = filteredBase.value.filter(
      recipe => activeCategory.value === 'all' || recipeRow(recipe).group === activeCategory.value
    )
    if (sortMode.value === 'codex' && !search.value.trim()) return list
    return [...list].sort(compareRecipes)
  })

  const visibleTips = computed(() =>
    visibleRecipes.value.map(recipe => {
      const stations = recipeStations(recipe)
      const state = store.factory
      return {
        recipe,
        category: RECIPE_CATEGORY_NAME[recipe.category],
        process: RECIPE_CATEGORY_PROCESS[recipe.category],
        ingredients: recipeIngredients(recipe).map(ingredient => ({
          ...ingredient,
          stock: stockOf(state, ingredient.materialId)
        })),
        products: recipeProducts(recipe),
        station: stations.length
          ? `${stations[0]!.name}${stations.length > 1 ? ` 等 ${stations.length} 站` : ''}`
          : '特殊流程',
        unlocked: unlockedMap.value[recipe.id] ?? false,
        rounds: craftRoundsMap.value[recipe.id] ?? 0,
        random: Boolean(recipe.randomOutput)
      }
    })
  )

  const rowOrder = useStorage<Record<string, string[]>>('recipe-catalog-order-v1', {})

  function reorderRow(sourceId: string, targetId: string): void {
    if (sourceId === targetId) return
    const row = visibleRows.value.find(candidate => candidate.label &&
      candidate.tips.some(tip => tip.recipe.id === sourceId) &&
      candidate.tips.some(tip => tip.recipe.id === targetId))
    if (!row) return

    const order = RECIPES.filter(recipe => {
      const { group, label } = recipeRow(recipe)
      return `${group}:${label}` === row.key
    }).map(recipe => recipe.id)
    const savedOrder = rowOrder.value[row.key] ?? []
    const ids = [...savedOrder.filter(id => order.includes(id)), ...order.filter(id => !savedOrder.includes(id))]
    const sourceIndex = ids.indexOf(sourceId)
    const targetIndex = ids.indexOf(targetId)
    ids.splice(sourceIndex, 1)
    ids.splice(targetIndex, 0, sourceId)
    rowOrder.value[row.key] = ids
  }

  const visibleRows = computed(() => {
    if (lookup.value || search.value.trim() || sortMode.value !== 'codex') {
      return visibleTips.value.length ? [{ key: 'results', label: '', tips: visibleTips.value }] : []
    }
    const rows = new Map<string, { key: string; group: RecipeGroup; label: string; tips: typeof visibleTips.value }>()
    for (const tip of visibleTips.value) {
      const { group, label } = recipeRow(tip.recipe)
      const key = `${group}:${label}`
      const row = rows.get(key)
      if (row) row.tips.push(tip)
      else rows.set(key, { key, group, label, tips: [tip] })
    }
    return Object.keys(RECIPE_GROUPS).flatMap(group =>
      [...rows.values()].filter(row => row.group === group).map(row => {
        const order = rowOrder.value[row.key] ?? []
        if (!order.length) return row
        const rank = new Map(order.map((id, index) => [id, index]))
        row.tips.sort((a, b) => (rank.get(a.recipe.id) ?? order.length) - (rank.get(b.recipe.id) ?? order.length))
        return row
      })
    )
  })

  const selectedRecipe = computed(() => RECIPES.find(recipe => recipe.id === selectedId.value) ?? null)

  const selectedRounds = computed(() =>
    selectedRecipe.value ? (craftRoundsMap.value[selectedRecipe.value.id] ?? 0) : 0
  )

  const detail = computed<DetailModel | null>(() => {
    const recipe = selectedRecipe.value
    if (!recipe) return null
    const state = store.factory
    const unlock = recipeUnlockInfo(recipe, state)
    const stations: DetailStation[] = recipeStations(recipe).map(station => {
      const techId = station.unlockedBy ?? null
      return {
        id: station.id,
        name: station.name,
        locked: !isBuildingUnlocked(state, station.id),
        techName: techId ? (TECH_MAP[techId]?.name ?? techId) : null,
        seconds: recipe.time / (station.speed ?? 1),
        speedPercent: Math.round((station.speed ?? 1) * 100)
      }
    })
    const ingredients: DetailIngredient[] = recipeIngredients(recipe).map(ingredient => {
      const stock = state.fluids[ingredient.materialId] ?? state.stock[ingredient.materialId] ?? 0
      return {
        materialId: ingredient.materialId,
        name: ingredient.name,
        icon: ingredient.icon,
        amount: ingredient.amount,
        stock,
        rounds: ingredient.amount > 0 ? Math.floor(stock / ingredient.amount) : 0,
        producerId: primaryProducerOf(ingredient.materialId)?.id ?? null
      }
    })
    const products: DetailProduct[] = recipeProducts(recipe).map(product => ({
      ...product,
      perMinute: (product.amount * 60) / recipe.time
    }))
    const primary = products[0]
    return {
      categoryName: RECIPE_CATEGORY_NAME[recipe.category],
      categoryProcess: RECIPE_CATEGORY_PROCESS[recipe.category],
      unlock,
      stations,
      stationNames: stations.map(station => station.name).join(' / '),
      ingredients,
      products,
      raw: totalRawOf(recipe.id),
      primaryPerMinute: primary ? formatRate(primary.perMinute) : '—'
    }
  })

  const activeProduct = computed<DetailProduct | null>(() => {
    const products = detail.value?.products ?? []
    return products.find(product => product.key === activeProductKey.value) ?? products[0] ?? null
  })

  const productConsumers = computed<DetailConsumer[]>(() => {
    const product = activeProduct.value
    const recipe = selectedRecipe.value
    if (!product?.materialId || !recipe) return []
    return recipesConsuming(product.materialId)
      .filter(consumer => consumer.id !== recipe.id)
      .map(consumer => ({ recipe: consumer, amount: consumer.inputs[product.materialId!] ?? 0 }))
  })

  const productAlternates = computed(() => {
    const product = activeProduct.value
    const recipe = selectedRecipe.value
    if (!product?.materialId || !recipe) return []
    return recipesProducing(product.materialId).filter(alternate => alternate.id !== recipe.id)
  })

  const randomOutputs = computed(() => {
    const random = selectedRecipe.value?.randomOutput
    if (!random) return []
    return random.pool.map((id, index) => ({
      materialId: id,
      name: MATERIALS[id]?.name ?? id,
      icon: id,
      weight: random.weights[index] ?? 0
    }))
  })

  const displayedRaw = computed(() => (detail.value?.raw ?? []).slice(0, RAW_LIMIT))
  const displayedConsumers = computed(() => productConsumers.value.slice(0, CONSUMER_LIMIT))

  watch(selectedId, () => {
    activeProductKey.value = null
  })

  function compareRecipes(a: RecipeDef, b: RecipeDef): number {
    if (sortMode.value === 'name') return a.name.localeCompare(b.name, 'zh-CN')
    if (sortMode.value === 'time') {
      const diff = a.time - b.time
      if (diff) return timeDesc.value ? -diff : diff
      return a.name.localeCompare(b.name, 'zh-CN')
    }
    const keyword = search.value.trim()
    if (keyword) {
      const diff = recipeSearchScore(b, keyword) - recipeSearchScore(a, keyword)
      if (diff) return diff
    }
    return 0
  }

  function matchHint(recipe: RecipeDef): string {
    const keyword = search.value.trim().toLowerCase()
    if (!keyword || recipe.name.toLowerCase().includes(keyword)) return ''
    const product = recipeProducts(recipe).find(item => item.name.toLowerCase().includes(keyword))
    if (product) return product.name
    const ingredient = recipeIngredients(recipe).find(item => item.name.toLowerCase().includes(keyword))
    if (ingredient) return ingredient.name
    const tech = recipe.unlockedBy ? (TECH_MAP[recipe.unlockedBy]?.name ?? '') : ''
    if (tech.toLowerCase().includes(keyword)) return tech
    const station = recipeStations(recipe).find(item => item.name.toLowerCase().includes(keyword))
    return station?.name ?? ''
  }

  function tileLabel(recipe: RecipeDef): string {
    const product = recipePrimaryProduct(recipe)
    const state = unlockedMap.value[recipe.id] ? '已解锁' : '未解锁'
    const ready = (craftRoundsMap.value[recipe.id] ?? 0) > 0 ? ' · 库存可做' : ''
    const hint = matchHint(recipe)
    return `${recipe.name} · ${RECIPE_CATEGORY_NAME[recipe.category]} · ${formatTime(recipe.time)} 秒${product ? ` · 产出 ${product.name} ×${formatAmount(product.amount)}` : ''} · ${state}${ready}${hint ? ` · 匹配 ${hint}` : ''}`
  }

  function selectRecipe(id: string): void {
    if (lookup.value) {
      openLinkedRecipe(id)
      return
    }
    selectedId.value = id
    history.value = []
    forwardHistory.value = []
  }

  function openLinkedRecipe(id: string): void {
    if (!RECIPE_MAP[id]) return
    if (selectedId.value !== id) {
      history.value.push(visit())
      forwardHistory.value = []
    }
    if (!visibleRecipes.value.some(recipe => recipe.id === id)) {
      search.value = ''
      activeCategory.value = 'all'
      unlockFilter.value = 'all'
      onlyCraftable.value = false
    }
    selectedId.value = id
  }

  function goBack(): void {
    const previous = history.value.pop()
    if (!previous) return
    forwardHistory.value.push(visit())
    restoreVisit(previous)
  }

  function goForward(): void {
    const next = forwardHistory.value.pop()
    if (!next) return
    history.value.push(visit())
    restoreVisit(next)
  }

  function closeDetail(): void {
    selectedId.value = null
    history.value = []
    void nextTick(() => {
      rootEl.value?.focus({ preventScroll: true })
    })
  }

  function setSort(mode: 'codex' | 'name' | 'time'): void {
    if (mode === 'time' && sortMode.value === 'time') timeDesc.value = !timeDesc.value
    sortMode.value = mode
  }

  function setCategory(category: RecipeGroup | 'all'): void {
    activeCategory.value = category
  }

  function clearSearch(focus = true): void {
    search.value = ''
    if (focus) void nextTick(() => searchInput.value?.focus())
  }

  function resetFilters(): void {
    search.value = ''
    activeCategory.value = 'all'
    unlockFilter.value = 'all'
    onlyCraftable.value = false
    sortMode.value = 'codex'
  }

  function onKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null
    if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) return
    if (!isWide.value) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault()
      moveSelection(1)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault()
      moveSelection(-1)
    }
  }

  function moveSelection(delta: number): void {
    const list = visibleRows.value.flatMap(row => row.tips.map(tip => tip.recipe))
    if (!list.length) return
    const current = list.findIndex(recipe => recipe.id === selectedId.value)
    const nextIndex =
      current < 0 ? (delta > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, current + delta))
    const next = list[nextIndex]
    if (!next) return
    selectedId.value = next.id
    history.value = []
    forwardHistory.value = []
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (ui.activeTool !== 'recipes' || ui.settingsOpen || ui.paletteOpen || event.defaultPrevented || event.isComposing)
      return
    const target = event.target as HTMLElement | null
    const typing = Boolean(
      target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"]')
    )
    if (event.key === 'Backspace' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      if (event.shiftKey) goForward()
      else goBack()
      return
    }
    if (
      event.key.toLowerCase() === 'f' &&
      !typing &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault()
      searchInput.value?.focus()
      return
    }
    if (event.key === 'Escape' && !typing) {
      if (selectedId.value) {
        event.preventDefault()
        closeDetail()
      } else if (search.value) {
        event.preventDefault()
        clearSearch()
      }
    }
  }

  const integerFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })

  function formatAmount(value: number): string {
    if (!Number.isFinite(value)) return '—'
    if (Math.abs(value) >= 1000) return integerFormat.format(Math.round(value))
    if (Number.isInteger(value)) return String(value)
    return value.toFixed(2).replace(/\.?0+$/, '')
  }

  function formatRounds(value: number): string {
    if (!Number.isFinite(value)) return '∞'
    return integerFormat.format(Math.max(0, Math.floor(value)))
  }

  function formatTime(value: number): string {
    if (!Number.isFinite(value)) return '—'
    const rounded = Math.round(value * 100) / 100
    return String(rounded)
  }

  function formatRate(value: number): string {
    if (!Number.isFinite(value)) return '—'
    if (Math.abs(value) >= 100) return integerFormat.format(Math.round(value))
    if (Math.abs(value) >= 10) return value.toFixed(1)
    if (Math.abs(value) >= 1) return value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
    return value.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  }

  onMounted(() => {
    const element = rootEl.value
    if (element) {
      isWide.value = element.clientWidth >= WIDE_BREAKPOINT
      resizeObserver = new ResizeObserver(entries => {
        const width = entries[0]?.contentRect.width ?? 0
        isWide.value = width >= WIDE_BREAKPOINT
      })
      resizeObserver.observe(element)
    }
    window.addEventListener('keydown', onWindowKeydown)
  })

  onBeforeUnmount(() => {
    resizeObserver?.disconnect()
    resizeObserver = null
    window.removeEventListener('keydown', onWindowKeydown)
  })

  return {
    RAW_LIMIT,
    CONSUMER_LIMIT,
    WIDE_BREAKPOINT,
    RECIPE_ICON,
    store,
    ui,
    search,
    activeCategory,
    unlockFilter,
    sortMode,
    timeDesc,
    onlyCraftable,
    selectedId,
    lookup,
    history,
    forwardHistory,
    lookupRecipes,
    visit,
    restoreVisit,
    switchLookupMode,
    clearLookup,
    activeProductKey,
    rootEl,
    searchInput,
    isWide,
    resizeObserver,
    unlockFilters,
    unlockedMap,
    craftRoundsMap,
    filteredBase,
    categoryTabs,
    visibleRecipes,
    visibleTips,
    visibleRows,
    reorderRow,
    selectedRecipe,
    selectedRounds,
    detail,
    activeProduct,
    productConsumers,
    productAlternates,
    randomOutputs,
    displayedRaw,
    displayedConsumers,
    compareRecipes,
    matchHint,
    tileLabel,
    selectRecipe,
    openLinkedRecipe,
    goBack,
    goForward,
    closeDetail,
    setSort,
    setCategory,
    clearSearch,
    resetFilters,
    onKeydown,
    moveSelection,
    onWindowKeydown,
    integerFormat,
    formatAmount,
    formatRounds,
    formatTime,
    formatRate
  }
}
