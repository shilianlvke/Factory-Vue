<template>
  <div ref="rootEl" class="codex" :class="{ 'has-selection': Boolean(selectedRecipe) }" @keydown="onKeydown">
    <div class="codex-toolbar">
      <!-- 搜索与结果计数 -->
      <div class="codex-search-row">
        <label class="codex-search">
          <Search class="h-3.5 w-3.5 shrink-0" />
          <input
            ref="searchInput"
            v-model="search"
            type="search"
            autocomplete="off"
            spellcheck="false"
            placeholder="搜索配方、材料、制作站或科技"
            aria-label="搜索配方、材料、制作站或科技"
            @keydown.esc.stop="clearSearch()"
          />
          <kbd v-if="!search" class="codex-kbd" aria-hidden="true">/</kbd>
          <button v-else type="button" class="codex-icon-btn" title="清除搜索" aria-label="清除搜索" @click="clearSearch()">
            <X class="h-3 w-3" />
          </button>
        </label>
        <span class="codex-count" aria-live="polite">
          <strong>{{ visibleRecipes.length }}</strong>
          <span>/ {{ RECIPES.length }}</span>
        </span>
      </div>

      <!-- 解锁 / 库存 / 排序 -->
      <div class="codex-controls">
        <div class="codex-seg" role="group" aria-label="按解锁状态筛选">
          <button
            v-for="filter in unlockFilters"
            :key="filter.value"
            type="button"
            :class="{ active: unlockFilter === filter.value }"
            :aria-pressed="unlockFilter === filter.value"
            @click="unlockFilter = filter.value"
          >
            {{ filter.label }}
          </button>
        </div>
        <button
          type="button"
          class="codex-toggle"
          :class="{ active: onlyCraftable }"
          :aria-pressed="onlyCraftable"
          title="只显示当前库存足够开工一轮的配方"
          @click="onlyCraftable = !onlyCraftable"
        >
          <PackageCheck class="h-3 w-3" />
          库存可做
        </button>
        <div class="codex-seg codex-sort" role="group" aria-label="排序方式">
          <button type="button" :class="{ active: sortMode === 'codex' }" :aria-pressed="sortMode === 'codex'" @click="setSort('codex')">
            默认
          </button>
          <button type="button" :class="{ active: sortMode === 'name' }" :aria-pressed="sortMode === 'name'" @click="setSort('name')">
            名称
          </button>
          <button
            type="button"
            :class="{ active: sortMode === 'time' }"
            :aria-pressed="sortMode === 'time'"
            title="按制作时间排序，再次点击切换方向"
            @click="setSort('time')"
          >
            <ArrowUpDown class="h-3 w-3" />
            时间{{ timeDesc ? '↓' : '↑' }}
          </button>
        </div>
      </div>

      <!-- 类别页签 -->
      <div class="codex-cats" role="tablist" aria-label="配方类别">
        <button
          v-for="tab in categoryTabs"
          :key="tab.value"
          type="button"
          role="tab"
          class="codex-cat"
          :class="{ active: activeCategory === tab.value }"
          :aria-selected="activeCategory === tab.value"
          @click="setCategory(tab.value)"
        >
          {{ tab.label }}
          <span>{{ tab.count }}</span>
        </button>
      </div>
    </div>

    <div class="codex-body" :class="{ 'has-detail': Boolean(selectedRecipe) }">
      <!-- 图标墙 -->
      <div v-show="isWide || !selectedRecipe" class="codex-browser">
        <section v-for="section in sections" :key="section.key" class="codex-section">
          <header class="codex-section-head">
            <span class="codex-section-dot" aria-hidden="true" />
            <h3>{{ section.label }}</h3>
            <span class="codex-section-count">{{ section.items.length }}</span>
          </header>
          <div class="codex-grid">
            <button
              v-for="recipe in section.items"
              :key="recipe.id"
              type="button"
              class="codex-tile"
              :class="{
                'is-selected': selectedId === recipe.id,
                'is-locked': !unlockedMap[recipe.id],
                'is-craftable': (craftRoundsMap[recipe.id] ?? 0) > 0
              }"
              :data-recipe-id="recipe.id"
              :aria-pressed="selectedId === recipe.id"
              :aria-label="tileLabel(recipe)"
              :title="tileLabel(recipe)"
              @click="selectRecipe(recipe.id)"
            >
              <span class="codex-tile-icon">
                <FactoryIcon :id="RECIPE_ICON[recipe.id] ?? 'placeholder'" :size-px="34" />
                <Lock v-if="!unlockedMap[recipe.id]" class="codex-tile-lock" aria-hidden="true" />
                <span v-else-if="(craftRoundsMap[recipe.id] ?? 0) > 0" class="codex-tile-ready" aria-hidden="true" />
              </span>
              <span class="codex-tile-name">
                <template v-for="(part, index) in highlightParts(recipe.name)" :key="index">
                  <mark v-if="part.hit" class="codex-hit">{{ part.text }}</mark>
                  <template v-else>{{ part.text }}</template>
                </template>
              </span>
              <span class="codex-tile-meta">{{ tileMeta(recipe) }}</span>
            </button>
          </div>
        </section>

        <div v-if="!visibleRecipes.length" class="codex-empty">
          <SearchX class="h-6 w-6" />
          <p>没有匹配的配方</p>
          <button type="button" class="codex-reset" @click="resetFilters">清除筛选</button>
        </div>
      </div>

      <!-- 详情 -->
      <aside v-if="selectedRecipe && detail" ref="inspectorEl" class="codex-inspector" aria-label="配方详情">
        <button v-if="!isWide" type="button" class="codex-back" @click="closeDetail">
          <ChevronLeft class="h-3.5 w-3.5" />
          返回图鉴
        </button>

        <header class="codex-detail-head">
          <span class="codex-detail-icon">
            <FactoryIcon :id="RECIPE_ICON[selectedRecipe.id] ?? 'placeholder'" :size-px="42" />
          </span>
          <div class="codex-detail-title">
            <div class="codex-detail-name">
              <h3>{{ selectedRecipe.name }}</h3>
              <span class="codex-badge muted">{{ detail.categoryName }}</span>
            </div>
            <p>{{ detail.categoryProcess }} · {{ detail.stationNames || '无制作站' }}</p>
            <div class="codex-badges">
              <span class="codex-badge" :class="detail.unlock.unlocked ? 'ok' : 'locked'">
                <component :is="detail.unlock.unlocked ? Unlock : Lock" class="h-2.5 w-2.5" />
                {{ detail.unlock.unlocked ? '已解锁' : '未解锁' }}
              </span>
              <span v-if="selectedRounds > 0" class="codex-badge ok">
                <PackageCheck class="h-2.5 w-2.5" />
                库存可做 {{ formatRounds(selectedRounds) }} 轮
              </span>
            </div>
          </div>
          <button type="button" class="codex-icon-btn" title="关闭详情" aria-label="关闭详情" @click="closeDetail">
            <X class="h-3.5 w-3.5" />
          </button>
        </header>

        <!-- 输入 → 产出 -->
        <div class="codex-flow">
          <div class="codex-flow-label">输入材料</div>
          <ul class="codex-flow-list">
            <li v-for="ingredient in detail.ingredients" :key="ingredient.materialId">
              <component
                :is="ingredient.producerId ? 'button' : 'div'"
                :type="ingredient.producerId ? 'button' : undefined"
                class="codex-line"
                :class="{ 'is-action': ingredient.producerId }"
                :title="ingredient.producerId ? `查看「${ingredient.name}」的生产配方` : `${ingredient.name} 是采掘或掉落材料`"
                @click="ingredient.producerId ? openLinkedRecipe(ingredient.producerId) : undefined"
              >
                <FactoryIcon :id="ingredient.icon" :size-px="18" />
                <span class="codex-line-text">
                  <span class="codex-line-name">{{ ingredient.name }}</span>
                  <span class="codex-line-sub">
                    库存 {{ formatRounds(ingredient.stock) }}
                    <template v-if="ingredient.rounds > 0"> · 可做 {{ formatRounds(ingredient.rounds) }} 轮</template>
                    <template v-else> · 不足一轮</template>
                  </span>
                </span>
                <span class="codex-line-amount">×{{ formatAmount(ingredient.amount) }}</span>
                <ChevronRight v-if="ingredient.producerId" class="codex-line-chev" />
              </component>
            </li>
          </ul>

          <div class="codex-flow-mid">
            <span class="codex-flow-pill"><Clock class="h-3 w-3" />{{ formatTime(selectedRecipe.time) }} s / 轮</span>
          </div>

          <div class="codex-flow-label">产出</div>
          <ul class="codex-flow-list">
            <li v-for="product in detail.products" :key="product.key">
              <div class="codex-line">
                <FactoryIcon :id="product.icon" :size-px="18" />
                <span class="codex-line-text">
                  <span class="codex-line-name">{{ product.name }}</span>
                  <span class="codex-line-sub">{{ formatRate(product.perMinute) }}/分 · 单槽基准</span>
                </span>
                <span class="codex-line-amount">×{{ formatAmount(product.amount) }}</span>
              </div>
            </li>
            <li v-if="!detail.products.length">
              <div class="codex-line">
                <Sparkles class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span class="codex-line-text">
                  <span class="codex-line-name">随机产出</span>
                  <span class="codex-line-sub">按下方权重随机获得 1 种矿石</span>
                </span>
              </div>
            </li>
          </ul>
        </div>

        <!-- 关键数值 -->
        <dl class="codex-stats">
          <div class="codex-stat">
            <dt>制作时间</dt>
            <dd>{{ formatTime(selectedRecipe.time) }} s</dd>
          </div>
          <div class="codex-stat">
            <dt>电力</dt>
            <dd>{{ selectedRecipe.energy > 0 ? `${selectedRecipe.energy} kW/槽` : '燃煤驱动' }}</dd>
          </div>
          <div class="codex-stat">
            <dt>工艺</dt>
            <dd>{{ detail.categoryName }}</dd>
          </div>
          <div class="codex-stat">
            <dt>主产物产能</dt>
            <dd>{{ detail.products.length ? `${detail.primaryPerMinute}/分` : randomOutputs.length ? '随机产出' : '—' }}</dd>
          </div>
        </dl>

        <!-- 制作站 -->
        <section class="codex-block">
          <div class="codex-block-head"><Hammer />制作站</div>
          <div v-if="detail.stations.length" class="codex-station-list">
            <div
              v-for="station in detail.stations"
              :key="station.id"
              class="codex-station"
              :class="{ 'is-locked': station.locked }"
            >
              <FactoryIcon :id="station.id" :size-px="20" />
              <div class="codex-station-text">
                <div class="codex-station-name">
                  {{ station.name }}
                  <Lock v-if="station.locked" class="h-2.5 w-2.5" />
                </div>
                <div class="codex-station-sub">
                  {{ formatTime(station.seconds) }} s / 轮 · 速度 {{ station.speedPercent }}%
                  <span v-if="station.locked && station.techName"> · 需「{{ station.techName }}」</span>
                </div>
              </div>
            </div>
          </div>
          <p v-else class="codex-muted">该配方通过特殊建筑或发射流程执行。</p>
        </section>

        <!-- 解锁条件 -->
        <section class="codex-block">
          <div class="codex-block-head"><Lock />解锁条件</div>
          <div class="codex-unlock" :class="detail.unlock.unlocked ? 'is-ready' : 'is-locked'">
            <CheckCircle2 v-if="detail.unlock.unlocked" class="codex-unlock-icon" />
            <Lock v-else class="codex-unlock-icon" />
            <div class="codex-unlock-text">
              <div class="codex-unlock-name">
                {{ detail.unlock.kind === 'default' ? '默认解锁' : detail.unlock.tech?.name ?? detail.unlock.label }}
                <span v-if="detail.unlock.kind === 'reward'" class="codex-reward"><Sparkles class="h-2.5 w-2.5" />任务奖励</span>
              </div>
              <div class="codex-unlock-sub">
                <template v-if="detail.unlock.tech">
                  第 {{ detail.unlock.tech.layer }} 层 · {{ detail.unlock.tech.cost }} 研究单位
                  <template v-if="detail.unlock.kind === 'reward'"> · 无需等待科技</template>
                  <template v-else-if="detail.unlock.unlocked"> · 已完成</template>
                  <template v-else> · 尚未研究</template>
                </template>
                <template v-else>无需科技，建造对应制作站即可生产</template>
              </div>
            </div>
          </div>
        </section>

        <!-- 上游原料 -->
        <section v-if="detail.raw.length" class="codex-block">
          <div class="codex-block-head">
            <Layers />上游原料
            <span class="codex-block-note">每轮递归展开</span>
          </div>
          <div class="codex-raw-list">
            <span v-for="raw in displayedRaw" :key="raw.materialId" class="codex-raw">
              <FactoryIcon :id="raw.icon" :size-px="13" />
              {{ raw.name }}
              <strong>{{ formatAmount(raw.amount) }}</strong>
            </span>
            <button
              v-if="detail.raw.length > RAW_LIMIT"
              type="button"
              class="codex-raw codex-raw-more"
              @click="showAllRaw = !showAllRaw"
            >
              {{ showAllRaw ? '收起' : `+${detail.raw.length - RAW_LIMIT}` }}
            </button>
          </div>
        </section>

        <!-- 用途 -->
        <section v-if="detail.products.some(product => product.materialId)" class="codex-block">
          <div class="codex-block-head">
            <ArrowRight />用途
            <span class="codex-block-note">消耗此产物的配方</span>
          </div>
          <div v-if="detail.products.length > 1" class="codex-product-tabs">
            <button
              v-for="product in detail.products.filter(item => item.materialId)"
              :key="product.key"
              type="button"
              class="codex-product-tab"
              :class="{ active: activeProduct?.key === product.key }"
              :aria-pressed="activeProduct?.key === product.key"
              @click="activeProductKey = product.key"
            >
              <FactoryIcon :id="product.icon" :size-px="13" />
              {{ product.name }}
            </button>
          </div>
          <div v-if="productConsumers.length" class="codex-link-list">
            <button
              v-for="consumer in displayedConsumers"
              :key="consumer.recipe.id"
              type="button"
              class="codex-link-row"
              :title="`打开「${consumer.recipe.name}」`"
              @click="openLinkedRecipe(consumer.recipe.id)"
            >
              <FactoryIcon :id="RECIPE_ICON[consumer.recipe.id] ?? 'placeholder'" :size-px="18" />
              <span class="codex-link-name">{{ consumer.recipe.name }}</span>
              <span class="codex-link-amount">×{{ formatAmount(consumer.amount) }}</span>
              <ChevronRight class="codex-link-chev" />
            </button>
            <button
              v-if="productConsumers.length > CONSUMER_LIMIT"
              type="button"
              class="codex-more-link"
              @click="showAllConsumers = !showAllConsumers"
            >
              {{ showAllConsumers ? '收起' : `还有 ${productConsumers.length - CONSUMER_LIMIT} 个用途` }}
            </button>
          </div>
          <p v-else class="codex-muted">该产物当前没有其他配方直接消耗。</p>
        </section>

        <!-- 其他生产途径 -->
        <section v-if="productAlternates.length" class="codex-block">
          <div class="codex-block-head"><Boxes />其他生产途径</div>
          <div class="codex-link-list">
            <button
              v-for="alternate in productAlternates"
              :key="alternate.id"
              type="button"
              class="codex-link-row"
              @click="openLinkedRecipe(alternate.id)"
            >
              <FactoryIcon :id="RECIPE_ICON[alternate.id] ?? 'placeholder'" :size-px="18" />
              <span class="codex-link-name">{{ alternate.name }}</span>
              <span class="codex-link-amount">{{ formatTime(alternate.time) }} s</span>
              <ChevronRight class="codex-link-chev" />
            </button>
          </div>
        </section>

        <!-- 拆解随机产出 -->
        <section v-if="randomOutputs.length" class="codex-block">
          <div class="codex-block-head">
            <Sparkles />随机产出
            <span class="codex-block-note">每轮随机 1 种</span>
          </div>
          <div class="codex-raw-list">
            <span v-for="item in randomOutputs" :key="item.materialId" class="codex-raw">
              <FactoryIcon :id="item.icon" :size-px="13" />
              {{ item.name }}
              <strong>{{ item.weight }}%</strong>
            </span>
          </div>
        </section>

        <!-- 残骸来源 -->
        <section v-if="salvageSources.length" class="codex-block">
          <div class="codex-block-head"><Layers />残骸拆解来源</div>
          <div class="codex-raw-list">
            <span v-for="source in salvageSources" :key="source.materialId" class="codex-raw">
              <FactoryIcon :id="source.icon" :size-px="13" />
              {{ source.name }}
              <strong>{{ source.weight }}%</strong>
            </span>
          </div>
          <p class="codex-muted">拆解锈群残骸时，按权重随机获得上述原料。</p>
        </section>

        <div class="codex-file-id">
          <span>配方 ID</span>
          <code>{{ selectedRecipe.id }}</code>
        </div>

        <div class="codex-hint">
          <span><kbd>/</kbd> 搜索</span>
          <span><kbd>↑↓</kbd> 切换</span>
          <span><kbd>Esc</kbd> 关闭</span>
          <button v-if="history.length" type="button" class="codex-hint-back" @click="goBack">
            <ChevronLeft class="h-3 w-3" />返回上一配方
          </button>
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import {
    ArrowRight,
    ArrowUpDown,
    Boxes,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Hammer,
    Layers,
    Lock,
    PackageCheck,
    Search,
    SearchX,
    Sparkles,
    Unlock,
    X
  } from 'lucide-vue-next'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import { MATERIALS } from '@/config/factory/materials'
  import { RECIPES, RECIPE_MAP } from '@/config/factory/recipes'
  import { TECH_MAP } from '@/config/factory/techs'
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
    RECIPE_CATEGORY_ORDER,
    RECIPE_CATEGORY_PROCESS,
    salvageWeightOf,
    totalRawOf
  } from '@/logic/factory/recipeCodex'
  import type { CodexProduct } from '@/logic/factory/recipeCodex'
  import { useFactoryStore } from '@/stores/factoryStore'
  import type { BuildingId, MaterialId, RecipeCategory, RecipeDef, TechId } from '@/types/factory'

  const RAW_LIMIT = 6
  const CONSUMER_LIMIT = 5
  const WIDE_BREAKPOINT = 700

  const RECIPE_ICON: Record<string, string> = Object.fromEntries(RECIPES.map(recipe => [recipe.id, recipePrimaryIcon(recipe)]))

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

  interface DetailSalvage {
    materialId: MaterialId
    name: string
    icon: string
    weight: number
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

  const search = ref('')
  const activeCategory = ref<RecipeCategory | 'all'>('all')
  const unlockFilter = ref<'all' | 'unlocked' | 'locked'>('all')
  const sortMode = ref<'codex' | 'name' | 'time'>('codex')
  const timeDesc = ref(false)
  const onlyCraftable = ref(false)

  const selectedId = ref<string | null>(null)
  const history = ref<string[]>([])
  const activeProductKey = ref<string | null>(null)
  const showAllRaw = ref(false)
  const showAllConsumers = ref(false)

  const rootEl = ref<HTMLElement | null>(null)
  const inspectorEl = ref<HTMLElement | null>(null)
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

  const categoryCounts = computed(() => {
    const counts: Record<string, number> = { all: filteredBase.value.length }
    for (const category of RECIPE_CATEGORY_ORDER) counts[category] = 0
    for (const recipe of filteredBase.value) counts[recipe.category] = (counts[recipe.category] ?? 0) + 1
    return counts
  })

  const categoryTabs = computed(() => [
    { value: 'all' as const, label: '全部', count: categoryCounts.value.all ?? 0 },
    ...RECIPE_CATEGORY_ORDER.map(category => ({
      value: category,
      label: RECIPE_CATEGORY_NAME[category],
      count: categoryCounts.value[category] ?? 0
    }))
  ])

  const visibleRecipes = computed(() => {
    const list = filteredBase.value.filter(
      recipe => activeCategory.value === 'all' || recipe.category === activeCategory.value
    )
    if (sortMode.value === 'codex' && !search.value.trim()) return list
    return [...list].sort(compareRecipes)
  })

  const sections = computed(() => {
    const keyword = search.value.trim()
    if (activeCategory.value !== 'all' || sortMode.value !== 'codex' || keyword) {
      const title =
        activeCategory.value === 'all'
          ? keyword
            ? '搜索结果'
            : '全部配方'
          : RECIPE_CATEGORY_NAME[activeCategory.value]
      return [{ key: `${activeCategory.value}:${sortMode.value}:${keyword}`, label: title, items: visibleRecipes.value }]
    }
    return RECIPE_CATEGORY_ORDER.map(category => ({
      key: category,
      label: RECIPE_CATEGORY_NAME[category],
      items: visibleRecipes.value.filter(recipe => recipe.category === category)
    })).filter(group => group.items.length > 0)
  })

  const selectedRecipe = computed(() => RECIPES.find(recipe => recipe.id === selectedId.value) ?? null)

  const selectedRounds = computed(() => (selectedRecipe.value ? craftRoundsMap.value[selectedRecipe.value.id] ?? 0 : 0))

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
        techName: techId ? TECH_MAP[techId]?.name ?? techId : null,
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
      icon: MATERIALS[id]?.icon ?? 'placeholder',
      weight: random.weights[index] ?? 0
    }))
  })

  const salvageSources = computed<DetailSalvage[]>(() => {
    const ingredients = detail.value?.ingredients ?? []
    return ingredients.flatMap(ingredient => {
      const weight = salvageWeightOf(ingredient.materialId)
      return weight === null
        ? []
        : [
            {
              materialId: ingredient.materialId,
              name: ingredient.name,
              icon: ingredient.icon,
              weight
            }
          ]
    })
  })

  const displayedRaw = computed(() => (showAllRaw.value ? detail.value?.raw ?? [] : (detail.value?.raw ?? []).slice(0, RAW_LIMIT)))
  const displayedConsumers = computed(() =>
    showAllConsumers.value ? productConsumers.value : productConsumers.value.slice(0, CONSUMER_LIMIT)
  )

  watch(selectedId, () => {
    activeProductKey.value = null
    showAllRaw.value = false
    showAllConsumers.value = false
    void nextTick(() => inspectorEl.value?.scrollTo({ top: 0 }))
  })

  watch(isWide, wide => {
    if (!wide && selectedId.value) {
      void nextTick(() => rootEl.value?.scrollIntoView({ block: 'start' }))
    }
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
    const tech = recipe.unlockedBy ? TECH_MAP[recipe.unlockedBy]?.name ?? '' : ''
    if (tech.toLowerCase().includes(keyword)) return tech
    const station = recipeStations(recipe).find(item => item.name.toLowerCase().includes(keyword))
    return station?.name ?? ''
  }

  function tileMeta(recipe: RecipeDef): string {
    const hint = matchHint(recipe)
    if (hint) return `${hint} · ${formatTime(recipe.time)}s`
    const product = recipePrimaryProduct(recipe)
    const amount = product && product.amount !== 1 ? ` ×${formatAmount(product.amount)}` : ''
    return `${formatTime(recipe.time)}s${amount}`
  }

  function tileLabel(recipe: RecipeDef): string {
    const product = recipePrimaryProduct(recipe)
    const state = unlockedMap.value[recipe.id] ? '已解锁' : '未解锁'
    const ready = (craftRoundsMap.value[recipe.id] ?? 0) > 0 ? ' · 库存可做' : ''
    const hint = matchHint(recipe)
    return `${recipe.name} · ${RECIPE_CATEGORY_NAME[recipe.category]} · ${formatTime(recipe.time)} 秒${product ? ` · 产出 ${product.name} ×${formatAmount(product.amount)}` : ''} · ${state}${ready}${hint ? ` · 匹配 ${hint}` : ''}`
  }

  function highlightParts(text: string): Array<{ text: string; hit: boolean }> {
    const keyword = search.value.trim()
    if (!keyword) return [{ text, hit: false }]
    const index = text.toLowerCase().indexOf(keyword.toLowerCase())
    if (index < 0) return [{ text, hit: false }]
    return [
      { text: text.slice(0, index), hit: false },
      { text: text.slice(index, index + keyword.length), hit: true },
      { text: text.slice(index + keyword.length), hit: false }
    ].filter(part => part.text.length > 0)
  }

  function selectRecipe(id: string): void {
    selectedId.value = id
    history.value = []
    void nextTick(() => {
      if (isWide.value) scrollToTile(id)
      else rootEl.value?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    })
  }

  function openLinkedRecipe(id: string): void {
    if (!RECIPE_MAP[id]) return
    if (selectedId.value && selectedId.value !== id) history.value.push(selectedId.value)
    if (!visibleRecipes.value.some(recipe => recipe.id === id)) {
      search.value = ''
      activeCategory.value = 'all'
      unlockFilter.value = 'all'
      onlyCraftable.value = false
    }
    selectedId.value = id
    void nextTick(() => {
      if (isWide.value) scrollToTile(id)
      else rootEl.value?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    })
  }

  function goBack(): void {
    const previous = history.value.pop()
    if (!previous) return
    selectedId.value = previous
    void nextTick(() => {
      if (isWide.value) scrollToTile(previous)
      else rootEl.value?.scrollIntoView({ block: 'start', behavior: 'auto' })
    })
  }

  function closeDetail(): void {
    const previous = selectedId.value
    selectedId.value = null
    history.value = []
    void nextTick(() => {
      if (!previous) return
      rootEl.value?.querySelector<HTMLElement>(`[data-recipe-id="${previous}"]`)?.focus()
    })
  }

  function scrollToTile(id: string): void {
    const tile = rootEl.value?.querySelector<HTMLElement>(`[data-recipe-id="${id}"]`)
    tile?.scrollIntoView({
      block: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth'
    })
  }

  function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  }

  function setSort(mode: 'codex' | 'name' | 'time'): void {
    if (mode === 'time' && sortMode.value === 'time') timeDesc.value = !timeDesc.value
    sortMode.value = mode
  }

  function setCategory(category: RecipeCategory | 'all'): void {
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
    const list = visibleRecipes.value
    if (!list.length) return
    const current = list.findIndex(recipe => recipe.id === selectedId.value)
    const nextIndex =
      current < 0
        ? delta > 0
          ? 0
          : list.length - 1
        : Math.min(list.length - 1, Math.max(0, current + delta))
    const next = list[nextIndex]
    if (!next) return
    selectedId.value = next.id
    history.value = []
    void nextTick(() => scrollToTile(next.id))
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null
    const typing =
      target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || Boolean(target?.isContentEditable)
    if (event.key === '/' && !typing) {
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
</script>

<style scoped>
  .codex {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  /* ------------------------------- 搜索与控制 ------------------------------- */

  .codex-toolbar {
    position: sticky;
    top: -12px;
    z-index: 3;
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: -12px -12px 0;
    padding: 12px 12px 6px;
    background: var(--surface-solid);
    border-bottom: 1px solid var(--line);
    box-shadow: 0 10px 14px -14px rgba(0, 0, 0, 0.55);
  }

  /* 宽屏详情为独立粘性栏，工具栏不再吸顶，避免盖住详情头部 */
  @container (min-width: 700px) {
    .codex.has-selection .codex-toolbar {
      position: static;
      box-shadow: none;
    }
  }

  /* 搜索与控制区结束 */

  .codex-search-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .codex-search {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 32px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-2);
    color: var(--text-3);
    transition: border-color var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
  }

  .codex-search:focus-within {
    border-color: color-mix(in oklab, var(--accent) 58%, transparent);
    box-shadow: 0 0 0 2px var(--accent-soft);
    color: var(--accent-ink);
  }

  .codex-search input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--text-1);
    font-family: var(--font-ui);
    font-size: 11px;
    outline: none;
  }

  .codex-search input::placeholder {
    color: var(--text-3);
  }

  .codex-search input::-webkit-search-cancel-button {
    display: none;
  }

  .codex-kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 15px;
    height: 16px;
    padding: 0 3px;
    border: 1px solid var(--line);
    border-radius: 3px;
    background: var(--surface-solid);
    color: var(--text-3);
    font-family: var(--font-ui);
    font-size: 9px;
    line-height: 1;
  }

  .codex-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: 4px;
    color: var(--text-3);
    transition: background-color var(--dur) var(--ease), color var(--dur) var(--ease);
  }

  .codex-icon-btn:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .codex-count {
    flex-shrink: 0;
    color: var(--text-3);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
  }

  .codex-count strong {
    color: var(--text-1);
    font-weight: 600;
  }

  .codex-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
  }

  .codex-seg {
    display: flex;
    gap: 1px;
    padding: 2px;
    border-radius: 6px;
    background: var(--surface-3);
  }

  .codex-seg button {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 21px;
    padding: 0 6px;
    border-radius: 4px;
    color: var(--text-2);
    font-size: 10px;
    line-height: 1;
    white-space: nowrap;
    transition: background-color var(--dur) var(--ease), color var(--dur) var(--ease);
  }

  .codex-seg button:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .codex-seg button.active {
    background: var(--surface-solid);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14);
    color: var(--text-1);
    font-weight: 600;
  }

  .codex-sort {
    margin-left: auto;
  }

  .codex-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 25px;
    padding: 0 7px;
    border: 1px solid transparent;
    border-radius: 6px;
    color: var(--text-2);
    font-size: 10px;
    white-space: nowrap;
    transition: background-color var(--dur) var(--ease), color var(--dur) var(--ease), border-color var(--dur) var(--ease);
  }

  .codex-toggle:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .codex-toggle.active {
    border-color: color-mix(in oklab, var(--success) 34%, transparent);
    background: var(--success-soft);
    color: var(--success);
    font-weight: 600;
  }

  .codex-cats {
    display: flex;
    gap: 3px;
    overflow-x: auto;
    padding-bottom: 1px;
    scrollbar-width: none;
  }

  .codex-cats::-webkit-scrollbar {
    display: none;
  }

  .codex-cat {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: 6px;
    color: var(--text-2);
    font-size: 10.5px;
    white-space: nowrap;
    transition: background-color var(--dur) var(--ease), color var(--dur) var(--ease), border-color var(--dur) var(--ease);
  }

  .codex-cat span {
    color: var(--text-3);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
  }

  .codex-cat:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .codex-cat.active {
    border-color: color-mix(in oklab, var(--accent) 38%, transparent);
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-weight: 600;
  }

  .codex-cat.active span {
    color: var(--accent-ink);
    opacity: 0.7;
  }

  /* --------------------------------- 图标墙 --------------------------------- */

  .codex-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: 10px;
    min-width: 0;
  }

  @container (min-width: 700px) {
    .codex-body.has-detail {
      grid-template-columns: minmax(0, 1fr) 318px;
    }
  }

  .codex-browser {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }

  .codex-section-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 16px;
    margin-bottom: 5px;
  }

  .codex-section-dot {
    width: 2px;
    height: 10px;
    border-radius: 1px;
    background: var(--accent);
    opacity: 0.8;
  }

  .codex-section-head h3 {
    color: var(--text-1);
    font-size: 10.5px;
    font-weight: 600;
  }

  .codex-section-count {
    color: var(--text-3);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
  }

  .codex-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(78px, 1fr));
    gap: 5px;
  }

  .codex-tile {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    padding: 6px 5px 5px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: color-mix(in srgb, var(--surface-solid) 62%, transparent);
    text-align: center;
    transition: border-color var(--dur) var(--ease), background-color var(--dur) var(--ease),
      transform var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
  }

  .codex-tile:hover {
    border-color: var(--line-strong);
    background: var(--surface-2);
    transform: translateY(-1px);
  }

  .codex-tile.is-selected {
    border-color: color-mix(in oklab, var(--accent) 62%, transparent);
    background: var(--accent-softer);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 38%, transparent);
  }

  .codex-tile-icon {
    position: relative;
    display: grid;
    place-items: center;
    height: 39px;
  }

  .codex-tile.is-locked .codex-tile-icon :deep(img) {
    filter: grayscale(0.7) brightness(0.86);
    opacity: 0.72;
  }

  .codex-tile-lock {
    position: absolute;
    top: -1px;
    right: 0;
    width: 13px;
    height: 13px;
    padding: 2px;
    border-radius: 50%;
    background: var(--surface-solid);
    box-shadow: 0 0 0 1px var(--line);
    color: var(--text-3);
  }

  .codex-tile-ready {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--success);
    box-shadow: 0 0 0 2px var(--surface-solid);
  }

  .codex-tile-name {
    display: -webkit-box;
    min-height: 27px;
    overflow: hidden;
    color: var(--text-1);
    font-size: 10.5px;
    line-height: 1.3;
    word-break: break-word;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .codex-tile.is-locked .codex-tile-name {
    color: var(--text-2);
  }

  .codex-hit {
    padding: 0 0.5px;
    border-radius: 2px;
    background: color-mix(in oklab, var(--accent) 24%, transparent);
    color: inherit;
  }

  .codex-tile-meta {
    overflow: hidden;
    color: var(--text-3);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 28px 12px;
    border: 1px dashed var(--line);
    border-radius: 9px;
    color: var(--text-3);
    font-size: 11px;
  }

  .codex-reset {
    height: 24px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: 5px;
    background: var(--surface-2);
    color: var(--text-1);
    font-size: 10px;
  }

  .codex-reset:hover {
    background: var(--hover);
  }

  /* --------------------------------- 详情 --------------------------------- */

  .codex-inspector {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }

  @container (min-width: 700px) {
    .codex-inspector {
      position: sticky;
      top: 0;
      max-height: calc(100svh - 10rem);
      padding-top: 0;
      padding-left: 12px;
      border-top: 0;
      border-left: 1px solid var(--line);
      overflow-y: auto;
      scrollbar-width: thin;
    }
  }

  .codex-back {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    align-self: flex-start;
    height: 22px;
    padding: 0 5px 0 2px;
    border-radius: 4px;
    color: var(--text-2);
    font-size: 10px;
  }

  .codex-back:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .codex-detail-head {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
  }

  .codex-detail-icon {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 46px;
    height: 46px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface-2);
  }

  .codex-detail-title {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .codex-detail-name {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .codex-detail-name h3 {
    overflow: hidden;
    color: var(--text-1);
    font-size: 13px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-detail-title > p {
    overflow: hidden;
    color: var(--text-3);
    font-size: 9.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    margin-top: 1px;
  }

  .codex-badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 17px;
    padding: 0 5px;
    border-radius: 4px;
    font-size: 9px;
    font-weight: 600;
    white-space: nowrap;
  }

  .codex-badge.muted {
    background: var(--surface-3);
    color: var(--text-2);
    font-weight: 500;
  }

  .codex-badge.ok {
    background: var(--success-soft);
    color: var(--success);
  }

  .codex-badge.locked {
    background: var(--surface-3);
    color: var(--text-3);
  }

  .codex-flow {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 6px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface-2);
  }

  .codex-flow-label {
    padding: 1px 5px;
    color: var(--text-3);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.04em;
  }

  .codex-flow-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .codex-line {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-height: 30px;
    padding: 3px 5px;
    border-radius: 5px;
    text-align: left;
  }

  .codex-line.is-action {
    cursor: pointer;
    transition: background-color var(--dur) var(--ease);
  }

  .codex-line.is-action:hover {
    background: var(--hover);
  }

  .codex-line-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .codex-line-name {
    overflow: hidden;
    color: var(--text-1);
    font-size: 11px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-line-sub {
    overflow: hidden;
    color: var(--text-3);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-line-amount {
    flex-shrink: 0;
    color: var(--text-1);
    font-size: 10.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .codex-line-chev {
    flex-shrink: 0;
    width: 11px;
    height: 11px;
    color: var(--text-3);
  }

  .codex-flow-mid {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 2px 2px;
  }

  .codex-flow-mid::before,
  .codex-flow-mid::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--line);
  }

  .codex-flow-pill {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    height: 18px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface-solid);
    color: var(--text-2);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
  }

  .codex-stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }

  .codex-stat {
    min-width: 0;
    padding: 5px 7px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface-2);
  }

  .codex-stat dt {
    color: var(--text-3);
    font-size: 9px;
  }

  .codex-stat dd {
    margin: 0;
    overflow: hidden;
    color: var(--text-1);
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .codex-block-head {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--text-3);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .codex-block-head :deep(svg) {
    width: 11px;
    height: 11px;
  }

  .codex-block-note {
    margin-left: auto;
    color: var(--text-3);
    font-size: 9px;
    font-weight: 400;
  }

  .codex-station-list {
    display: flex;
    flex-direction: column;
  }

  .codex-station {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 3px 4px;
    border-radius: 5px;
  }

  .codex-station + .codex-station {
    border-top: 1px dashed var(--line);
    border-radius: 0;
  }

  .codex-station.is-locked {
    opacity: 0.66;
  }

  .codex-station-text {
    min-width: 0;
  }

  .codex-station-name {
    display: flex;
    align-items: center;
    gap: 3px;
    color: var(--text-1);
    font-size: 10.5px;
  }

  .codex-station-sub {
    color: var(--text-3);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
  }

  .codex-unlock {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 6px 7px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface-2);
  }

  .codex-unlock.is-ready {
    border-color: color-mix(in oklab, var(--success) 32%, transparent);
    background: var(--success-soft);
  }

  .codex-unlock.is-locked {
    border-style: dashed;
  }

  .codex-unlock-icon {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    margin-top: 1px;
    color: var(--success);
  }

  .codex-unlock.is-locked .codex-unlock-icon {
    color: var(--text-3);
  }

  .codex-unlock-text {
    min-width: 0;
  }

  .codex-unlock-name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    color: var(--text-1);
    font-size: 10.5px;
    font-weight: 600;
  }

  .codex-reward {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--accent-ink);
    font-size: 9px;
    font-weight: 500;
  }

  .codex-unlock-sub {
    margin-top: 1px;
    color: var(--text-3);
    font-size: 9px;
    line-height: 1.45;
  }

  .codex-raw-list {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }

  .codex-raw {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 20px;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--surface-3);
    color: var(--text-2);
    font-size: 9.5px;
    white-space: nowrap;
  }

  .codex-raw strong {
    color: var(--text-1);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .codex-raw-more {
    border: 1px dashed var(--line);
    background: transparent;
  }

  .codex-raw-more:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .codex-product-tabs {
    display: flex;
    gap: 3px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .codex-product-tabs::-webkit-scrollbar {
    display: none;
  }

  .codex-product-tab {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 3px;
    height: 21px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 5px;
    color: var(--text-2);
    font-size: 9.5px;
    white-space: nowrap;
  }

  .codex-product-tab:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .codex-product-tab.active {
    border-color: color-mix(in oklab, var(--accent) 45%, transparent);
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-weight: 600;
  }

  .codex-link-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .codex-link-row {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-height: 28px;
    padding: 3px 4px;
    border-radius: 5px;
    text-align: left;
    transition: background-color var(--dur) var(--ease);
  }

  .codex-link-row:hover {
    background: var(--hover);
  }

  .codex-link-name {
    flex: 1;
    overflow: hidden;
    color: var(--text-1);
    font-size: 10.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-link-amount {
    flex-shrink: 0;
    color: var(--text-3);
    font-size: 9px;
    font-variant-numeric: tabular-nums;
  }

  .codex-link-chev {
    flex-shrink: 0;
    width: 11px;
    height: 11px;
    color: var(--text-3);
  }

  .codex-more-link {
    align-self: flex-start;
    padding: 2px 4px;
    color: var(--accent-ink);
    font-size: 9.5px;
  }

  .codex-more-link:hover {
    text-decoration: underline;
  }

  .codex-muted {
    color: var(--text-3);
    font-size: 9.5px;
    line-height: 1.5;
  }

  .codex-file-id {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--text-3);
    font-size: 9px;
  }

  .codex-file-id code {
    padding: 1px 4px;
    border-radius: 3px;
    background: var(--surface-3);
    color: var(--text-2);
    font-family: ui-monospace, SFMono-Regular, 'Cascadia Mono', Consolas, monospace;
    font-size: 9px;
  }

  .codex-hint {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--line);
    color: var(--text-3);
    font-size: 9px;
  }

  .codex-hint kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 14px;
    height: 15px;
    margin-right: 2px;
    padding: 0 3px;
    border: 1px solid var(--line);
    border-radius: 3px;
    background: var(--surface-solid);
    font-family: var(--font-ui);
    font-size: 8.5px;
  }

  .codex-hint-back {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-left: auto;
    color: var(--accent-ink);
    font-size: 9px;
  }

  .codex-hint-back:hover {
    text-decoration: underline;
  }

  @media (prefers-reduced-motion: reduce) {
    .codex-tile,
    .codex-search,
    .codex-seg button,
    .codex-toggle,
    .codex-cat,
    .codex-line.is-action,
    .codex-link-row {
      transition: none;
    }

    .codex-tile:hover {
      transform: none;
    }
  }
</style>
