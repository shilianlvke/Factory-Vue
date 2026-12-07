<template>
  <div ref="rootEl" class="codex" tabindex="-1" :class="{ 'has-selection': Boolean(selectedRecipe) }" @keydown="onKeydown">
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
          <kbd v-if="!search" class="codex-kbd" aria-hidden="true">F</kbd>
          <button v-else type="button" class="codex-icon-btn" title="清除搜索" aria-label="清除搜索" @click="clearSearch()">
            <X class="h-3 w-3" />
          </button>
        </label>
        <button v-if="history.length || forwardHistory.length" type="button" class="codex-icon-btn" title="后退" aria-label="后退" :disabled="!history.length" @click="goBack">‹</button>
        <button v-if="history.length || forwardHistory.length" type="button" class="codex-icon-btn" title="前进" aria-label="前进" :disabled="!forwardHistory.length" @click="goForward">›</button>
        <span class="codex-count" aria-live="polite">
          <strong>{{ visibleRecipes.length }}</strong>
          <span>/ {{ RECIPES.length }}</span>
        </span>
      </div>

      <div v-if="lookup" class="flex flex-wrap items-center gap-2 px-3 py-1 text-xs">
        <strong>{{ MATERIALS[lookup.materialId]?.name }} · {{ lookup.mode === 'source' ? '来源' : '用途' }}</strong>
        <button type="button" class="rounded border px-2 py-1" @click="switchLookupMode">{{ lookup.mode === 'source' ? '看用途' : '看来源' }}</button>
        <button type="button" class="rounded border px-2 py-1" @click="clearLookup">全部配方</button>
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

    <div class="codex-body">
      <!-- 图标墙 -->
      <div v-show="!selectedRecipe" class="codex-browser">
        <div v-if="visibleTips.length" class="codex-grid">
          <Tooltip
            v-for="tip in visibleTips"
            :key="tip.recipe.id"
            :delay-duration="120"
            :ignore-non-keyboard-focus="true"
          >
            <TooltipTrigger as-child>
              <button
                type="button"
                class="codex-tile"
                :class="{
                  'is-selected': selectedId === tip.recipe.id,
                  'is-locked': !tip.unlocked,
                  'is-craftable': tip.rounds > 0
                }"
                :data-recipe-id="tip.recipe.id"
                :aria-pressed="selectedId === tip.recipe.id"
                :aria-label="tileLabel(tip.recipe)"
                @click="selectRecipe(tip.recipe.id)"
              >
                <span class="codex-tile-icon">
                  <FactoryIcon
                    :id="RECIPE_ICON[tip.recipe.id] ?? 'placeholder'"
                    :size-px="0"
                    class="codex-tile-img"
                  />
                  <Lock v-if="!tip.unlocked" class="codex-tile-lock" aria-hidden="true" />
                  <span v-else-if="tip.rounds > 0" class="codex-tile-ready" aria-hidden="true" />
                </span>
              </button>
            </TooltipTrigger>

            <TooltipContent
              side="top"
              align="start"
              :side-offset="8"
              :collision-padding="8"
              class="codex-tip !w-[310px] !rounded-lg !border !border-border !bg-card !p-0 !text-foreground"
              arrow-class="!bg-card !fill-card"
            >
              <div class="codex-tip-head">
                <span class="codex-tip-icon">
                  <FactoryIcon :id="RECIPE_ICON[tip.recipe.id] ?? 'placeholder'" :size-px="30" />
                </span>
                <div class="codex-tip-title">
                  <strong>{{ tip.recipe.name }}</strong>
                  <span>{{ tip.category }} · {{ tip.process }}</span>
                </div>
                <span class="codex-tip-state" :class="tip.unlocked ? 'ok' : 'locked'">
                  {{ tip.unlocked ? '已解锁' : '未解锁' }}
                </span>
              </div>

              <div class="codex-tip-cols">
                <div class="codex-tip-col">
                  <div class="codex-tip-label">原料</div>
                  <div v-for="ingredient in tip.ingredients.slice(0, 4)" :key="ingredient.materialId" class="codex-tip-row">
                    <FactoryIcon :id="ingredient.icon" :size-px="14" />
                    <span>{{ ingredient.name }}</span>
                    <b :class="{ 'is-short': ingredient.stock < ingredient.amount }">×{{ formatAmount(ingredient.amount) }}</b>
                  </div>
                  <div v-if="tip.ingredients.length > 4" class="codex-tip-more">+{{ tip.ingredients.length - 4 }} 种</div>
                  <div v-if="!tip.ingredients.length" class="codex-tip-more">无输入</div>
                </div>

                <div class="codex-tip-col">
                  <div class="codex-tip-label">产出</div>
                  <div v-for="product in tip.products.slice(0, 3)" :key="product.key" class="codex-tip-row">
                    <FactoryIcon :id="product.icon" :size-px="14" />
                    <span>{{ product.name }}</span>
                    <b>×{{ formatAmount(product.amount) }}</b>
                  </div>
                  <div v-if="!tip.products.length" class="codex-tip-more">{{ tip.random ? '随机产出' : '无产出' }}</div>
                  <div v-if="tip.products.length > 3" class="codex-tip-more">+{{ tip.products.length - 3 }} 种</div>
                </div>
              </div>

              <div class="codex-tip-foot">
                <span><Clock class="h-3 w-3" />{{ formatTime(tip.recipe.time) }}s</span>
                <span><Hammer class="h-3 w-3" />{{ tip.station }}</span>
                <span v-if="tip.rounds > 0" class="ok">可做 {{ formatRounds(tip.rounds) }} 轮</span>
                <span class="codex-tip-call">点击查看</span>
              </div>
            </TooltipContent>
          </Tooltip>
        </div>

        <div v-else class="codex-empty">
          <SearchX class="h-6 w-6" />
          <p>{{ lookup?.mode === 'source' && MINEABLE.includes(lookup.materialId) ? '通过矿井开采，在矿种分配中选择此矿石。' : '没有匹配的配方' }}</p>
          <button type="button" class="codex-reset" @click="resetFilters">清除筛选</button>
        </div>
      </div>

      <!-- 详情 -->
      <aside v-if="selectedRecipe && detail" class="codex-inspector" aria-label="配方详情">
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

        <div class="codex-detail-grid">
          <div class="codex-detail-col">
            <!-- 输入 → 产出 -->
            <div class="codex-flow">
          <div class="codex-flow-label codex-flow-label--in">输入材料</div>
          <ul class="codex-flow-list codex-flow-list--in">
            <li v-for="ingredient in detail.ingredients" :key="ingredient.materialId">
              <component
                :is="ingredient.producerId ? 'button' : 'div'"
                :type="ingredient.producerId ? 'button' : undefined"
                class="codex-line"
                :data-recipe-material="ingredient.materialId"
                tabindex="0"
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

          <div class="codex-flow-label codex-flow-label--out">产出</div>
          <ul class="codex-flow-list codex-flow-list--out">
            <li v-for="product in detail.products" :key="product.key">
              <div class="codex-line" :data-recipe-material="product.materialId" tabindex="0">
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
          </div>

          <div class="codex-detail-col codex-detail-side">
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
        <section v-if="detail.raw.length" class="codex-block codex-block--raw">
          <div class="codex-block-head">
            <Layers />上游原料
          </div>
          <div class="codex-raw-list">
            <span v-for="raw in displayedRaw" :key="raw.materialId" class="codex-raw">
              <FactoryIcon :id="raw.icon" :size-px="13" />
              {{ raw.name }}
              <strong>{{ formatAmount(raw.amount) }}</strong>
            </span>
            <span v-if="detail.raw.length > RAW_LIMIT" class="codex-raw codex-raw-more">
              +{{ detail.raw.length - RAW_LIMIT }}
            </span>
          </div>
        </section>

        <!-- 用途 -->
        <section v-if="detail.products.some(product => product.materialId)" class="codex-block codex-block--use">
          <div class="codex-block-head">
            <ArrowRight />用途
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
            <span v-if="productConsumers.length > CONSUMER_LIMIT" class="codex-more-link">
              +{{ productConsumers.length - CONSUMER_LIMIT }} 个用途
            </span>
          </div>
          <p v-else class="codex-muted">暂无其他配方直接消耗。</p>
        </section>

        <!-- 其他生产途径：压成一行，避免详情超高 -->
        <div v-if="productAlternates.length" class="codex-alt-line">
          <span class="codex-alt-label">其他途径</span>
          <button
            v-for="alternate in productAlternates.slice(0, 3)"
            :key="alternate.id"
            type="button"
            class="codex-alt-chip"
            :title="`打开「${alternate.name}」`"
            @click="openLinkedRecipe(alternate.id)"
          >
            <FactoryIcon :id="RECIPE_ICON[alternate.id] ?? 'placeholder'" :size-px="13" />
            {{ alternate.name }}
          </button>
          <span v-if="productAlternates.length > 3" class="codex-alt-more">
            +{{ productAlternates.length - 3 }}
          </span>
        </div>

        <!-- 拆解随机产出 -->
        <section v-if="randomOutputs.length" class="codex-block codex-block--random">
          <div class="codex-block-head">
            <Sparkles />随机产出
          </div>
          <div class="codex-raw-list">
            <span v-for="item in randomOutputs" :key="item.materialId" class="codex-raw">
              <FactoryIcon :id="item.icon" :size-px="13" />
              {{ item.name }}
              <strong>{{ item.weight }}%</strong>
            </span>
          </div>
        </section>
          </div>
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
  import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
  import { MATERIALS, MINEABLE } from '@/config/legacyGameConfig'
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
    RECIPE_CATEGORY_ORDER,
    RECIPE_CATEGORY_PROCESS,
    stockOf,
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
  const activeCategory = ref<RecipeCategory | 'all'>('all')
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

  watch(() => ui.recipeLookup, request => {
    if (!request) return
    if (lookup.value || selectedId.value) history.value.push(visit())
    forwardHistory.value = []
    lookup.value = request
    selectedId.value = lookupRecipes.value.length === 1 ? lookupRecipes.value[0]!.id : null
  }, { immediate: true })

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
    if (lookup.value) return lookupRecipes.value
    const list = filteredBase.value.filter(
      recipe => activeCategory.value === 'all' || recipe.category === activeCategory.value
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
    const tech = recipe.unlockedBy ? TECH_MAP[recipe.unlockedBy]?.name ?? '' : ''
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
    forwardHistory.value = []
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (ui.activeTool !== 'recipes' || ui.settingsOpen || ui.paletteOpen || event.defaultPrevented || event.isComposing) return
    const target = event.target as HTMLElement | null
    const typing =
      Boolean(target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"]'))
    if (event.key === 'Backspace' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      if (event.shiftKey) goForward()
      else goBack()
      return
    }
    if (event.key.toLowerCase() === 'f' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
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
    height: 100%;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    background: transparent;
  }

  .codex:focus {
    outline: none;
  }

  /* ------------------------------- 搜索与控制 ------------------------------- */

  .codex-toolbar {
    z-index: 3;
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    gap: 6px;
    padding: 8px 12px 7px;
    background: transparent;
    border-bottom: 1px solid var(--line);
  }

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
    height: 30px;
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
    align-items: center;
    gap: 4px;
    min-height: 24px;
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
    height: 23px;
    padding: 0 6px;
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
    flex-wrap: wrap;
    gap: 2px;
    row-gap: 2px;
    padding-bottom: 0;
    overflow: visible;
  }

  .codex-cat {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 3px;
    height: 24px;
    padding: 0 7px;
    border: 1px solid transparent;
    border-radius: 6px;
    color: var(--text-2);
    font-size: 10px;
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
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }

  .codex-browser {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    padding: 8px 12px 12px;
    overflow: hidden;
  }

  .codex-grid {
    --tile-size: 70px;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--tile-size), var(--tile-size)));
    grid-auto-rows: var(--tile-size);
    justify-content: center;
    align-content: start;
    gap: 4px;
    min-height: 0;
    overflow-y: auto;
  }

  @container (max-width: 760px) {
    .codex-grid {
      --tile-size: 56px;
    }
  }

  @container (max-width: 620px) {
    .codex-grid {
      --tile-size: 48px;
    }
  }

  @container (max-width: 480px) {
    .codex-browser {
      padding: 6px 8px 8px;
    }

    .codex-grid {
      --tile-size: 44px;
      gap: 3px;
    }
  }

  @container (max-width: 400px) {
    .codex-grid {
      --tile-size: 34px;
      gap: 3px;
    }
  }

  .codex-tile {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    padding: 4px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: color-mix(in srgb, var(--surface-solid) 62%, transparent);
    transition: border-color var(--dur) var(--ease), background-color var(--dur) var(--ease),
      transform var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
  }

  .codex-tile:hover {
    border-color: var(--line-strong);
    background: var(--surface-2);
    transform: translateY(-1px);
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.16);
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
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
  }

  .codex-tile-icon :deep(.codex-tile-img) {
    width: 66%;
    height: 66%;
    object-fit: contain;
  }

  .codex-tile.is-locked .codex-tile-icon :deep(img) {
    filter: grayscale(0.7) brightness(0.86);
    opacity: 0.72;
  }

  .codex-tile-lock {
    position: absolute;
    top: 0;
    right: 0;
    width: 12px;
    height: 12px;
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

  .codex-empty {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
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

  /* --------------------------------- 悬浮配方卡 --------------------------------- */

  .codex-tip {
    overflow: hidden;
    box-shadow: 0 16px 38px rgba(0, 0, 0, 0.34);
  }

  .codex-tip-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 10px;
    border-bottom: 1px solid var(--line);
    background: var(--surface-2);
  }

  .codex-tip-icon {
    display: grid;
    flex: 0 0 auto;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface-solid);
  }

  .codex-tip-title {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .codex-tip-title strong {
    overflow: hidden;
    color: var(--text-1);
    font-size: 13px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-tip-title span {
    overflow: hidden;
    color: var(--text-3);
    font-size: 9.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-tip-state {
    flex: 0 0 auto;
    padding: 2px 4px;
    border-radius: 4px;
    font-size: 9px;
    line-height: 1;
  }

  .codex-tip-state.ok {
    background: var(--success-soft);
    color: var(--success);
  }

  .codex-tip-state.locked {
    background: var(--surface-3);
    color: var(--text-3);
  }

  .codex-tip-cols {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 12px;
    padding: 8px 10px;
  }

  .codex-tip-col {
    min-width: 0;
  }

  .codex-tip-label {
    margin-bottom: 3px;
    color: var(--text-3);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
  }

  .codex-tip-row {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    min-width: 0;
    font-size: 10.5px;
  }

  .codex-tip-row span {
    flex: 1;
    overflow: hidden;
    color: var(--text-2);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-tip-row b {
    flex: 0 0 auto;
    color: var(--text-1);
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
  }

  .codex-tip-row b.is-short {
    color: var(--danger);
  }

  .codex-tip-more {
    height: 18px;
    color: var(--text-3);
    font-size: 9.5px;
    line-height: 18px;
  }

  .codex-tip-foot {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 7px 10px;
    border-top: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text-2);
    font-size: 9.5px;
  }

  .codex-tip-foot span {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    white-space: nowrap;
  }

  .codex-tip-foot .ok {
    color: var(--success);
  }

  .codex-tip-call {
    margin-left: auto;
    color: var(--accent-ink) !important;
    font-weight: 600;
  }

  /* --------------------------------- 详情 --------------------------------- */

  .codex-inspector {
    display: flex;
    flex-direction: column;
    gap: 9px;
    height: 100%;
    min-height: 0;
    min-width: 0;
    padding: 9px 13px 13px;
    overflow: hidden;
  }

  .codex-detail-grid {
    display: grid;
    flex: 1;
    grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr);
    align-content: start;
    gap: 9px 16px;
    min-height: 0;
    overflow-y: auto;
  }

  .codex-detail-col {
    display: flex;
    flex-direction: column;
    gap: 9px;
    min-width: 0;
  }

  @container (max-width: 700px) {
    .codex-detail-grid {
      grid-template-columns: minmax(0, 1fr);
      gap: 6px;
    }

    .codex-inspector {
      overflow: hidden;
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
    align-items: center;
    gap: 7px;
    flex: 0 0 auto;
    min-width: 0;
  }

  .codex-detail-icon {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 42px;
    height: 42px;
    border: 1px solid var(--line);
    border-radius: 8px;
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
    font-size: 14px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-detail-title > p {
    overflow: hidden;
    color: var(--text-3);
    font-size: 10px;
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
    height: 18px;
    padding: 0 5px;
    border-radius: 4px;
    font-size: 9.5px;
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
    padding: 7px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface-2);
  }

  .codex-flow-label {
    padding: 1px 5px;
    color: var(--text-3);
    font-size: 10px;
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
    min-height: 27px;
    padding: 2px 5px;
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
    flex-direction: row;
    align-items: baseline;
    gap: 4px;
    min-width: 0;
  }

  .codex-line-name {
    overflow: hidden;
    color: var(--text-1);
    font-size: 11.5px;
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
    font-size: 11.5px;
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
    height: 20px;
    padding: 0 7px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface-solid);
    color: var(--text-2);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
  }

  .codex-stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }

  .codex-stat {
    min-width: 0;
    padding: 6px 8px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface-2);
  }

  .codex-stat dt {
    color: var(--text-3);
    font-size: 9.5px;
  }

  .codex-stat dd {
    margin: 1px 0 0;
    overflow: hidden;
    color: var(--text-1);
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .codex-block-head {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--text-3);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .codex-block-head :deep(svg) {
    width: 12px;
    height: 12px;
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
    min-height: 29px;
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
    font-size: 11.5px;
  }

  .codex-station-sub {
    color: var(--text-3);
    font-size: 9.5px;
    font-variant-numeric: tabular-nums;
  }

  .codex-unlock {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 5px 6px;
    border: 1px solid var(--line);
    border-radius: 6px;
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
    font-size: 11.5px;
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
    font-size: 9.5px;
    line-height: 1.45;
  }

  .codex-raw-list {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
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
    flex-wrap: wrap;
    gap: 3px;
  }

  .codex-product-tab {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 5px;
    color: var(--text-2);
    font-size: 10px;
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
    min-height: 27px;
    padding: 2px 4px;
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
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .codex-link-amount {
    flex-shrink: 0;
    color: var(--text-3);
    font-size: 9.5px;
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
    font-size: 10px;
  }

  .codex-more-link:hover {
    text-decoration: underline;
  }

  .codex-alt-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    min-height: 24px;
    color: var(--text-3);
    font-size: 10px;
  }

  .codex-alt-label {
    margin-right: 1px;
  }

  .codex-alt-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 21px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 4px;
    color: var(--text-2);
    font-size: 9.5px;
    white-space: nowrap;
  }

  .codex-alt-chip:hover {
    border-color: var(--line-strong);
    background: var(--hover);
    color: var(--text-1);
  }

  .codex-alt-more {
    color: var(--text-3);
    font-size: 9.5px;
  }

  .codex-muted {
    color: var(--text-3);
    font-size: 10px;
    line-height: 1.5;
  }

  /* 窄屏详情：输入与产出并排，优先展示关键数值与制作站 */
  @container (max-width: 700px) {
    .codex-flow {
      display: grid;
      grid-template-areas:
        'in-label out-label'
        'in-list out-list';
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 2px 9px;
      padding: 5px 6px;
    }

    .codex-flow-label--in {
      grid-area: in-label;
    }

    .codex-flow-list--in {
      grid-area: in-list;
    }

    .codex-flow-label--out {
      grid-area: out-label;
    }

    .codex-flow-list--out {
      grid-area: out-list;
    }

    .codex-flow-mid {
      display: none;
    }
  }

  /* 窄屏详情：优先展示输入产出、数值与制作站，隐藏次级关联，保证无滚动 */
  @container (max-width: 700px) {
    .codex-block--raw,
    .codex-block--use,
    .codex-block--random,
    .codex-alt-line {
      display: none;
    }
  }

  @container (max-width: 480px) {
    .codex-inspector {
      gap: 5px;
      padding: 7px 10px 9px;
    }

    .codex-back {
      height: 20px;
      font-size: 9.5px;
    }

    .codex-detail-head {
      gap: 6px;
    }

    .codex-detail-title > p {
      display: none;
    }

    .codex-detail-icon {
      width: 36px;
      height: 36px;
    }

    .codex-detail-name h3 {
      font-size: 12.5px;
    }

    .codex-detail-title > p {
      font-size: 9px;
    }

    .codex-badges {
      gap: 2px;
    }

    .codex-badge {
      height: 16px;
      font-size: 8.5px;
    }

    .codex-detail-grid {
      gap: 5px;
    }

    .codex-detail-col {
      gap: 5px;
    }

    .codex-flow-label {
      font-size: 9px;
    }

    .codex-flow-list {
      gap: 0;
    }

    .codex-line {
      gap: 4px;
      min-height: 22px;
      padding: 1px 4px;
    }

    .codex-line-name,
    .codex-line-amount {
      font-size: 10.5px;
    }

    .codex-line-sub {
      font-size: 8px;
    }

    .codex-stats {
      gap: 3px;
    }

    .codex-stat {
      padding: 4px 6px;
    }

    .codex-stat dt {
      font-size: 8.5px;
    }

    .codex-stat dd {
      font-size: 10.5px;
    }

    .codex-block {
      gap: 3px;
    }

    .codex-block-head {
      font-size: 9px;
    }

    .codex-block-head :deep(svg) {
      width: 11px;
      height: 11px;
    }

    .codex-station {
      min-height: 23px;
      padding: 1px 3px;
    }

    .codex-station-name {
      font-size: 10.5px;
    }

    .codex-station-sub {
      font-size: 8.5px;
    }
  }

  @container (max-width: 380px) {
    .codex-detail-side {
      display: none;
    }
  }

  /* 矮窗口：压缩详情，避免固定面板内出现裁切 */
  @media (max-height: 740px) {
    .codex-inspector {
      gap: 6px;
      padding: 7px 11px 9px;
    }

    .codex-detail-head {
      gap: 6px;
    }

    .codex-detail-icon {
      width: 36px;
      height: 36px;
    }

    .codex-detail-name h3 {
      font-size: 12.5px;
    }

    .codex-detail-title > p {
      font-size: 9px;
    }

    .codex-detail-grid {
      gap: 6px 14px;
    }

    .codex-detail-col {
      gap: 6px;
    }

    .codex-flow {
      gap: 2px;
      padding: 5px;
    }

    .codex-flow-label {
      font-size: 9px;
    }

    .codex-flow-mid {
      display: none;
    }

    .codex-line {
      gap: 4px;
      min-height: 22px;
      padding: 1px 4px;
    }

    .codex-line-name,
    .codex-line-amount {
      font-size: 10.5px;
    }

    .codex-line-sub {
      font-size: 8px;
    }

    .codex-stats {
      gap: 3px;
    }

    .codex-stat {
      padding: 4px 6px;
    }

    .codex-stat dt {
      font-size: 8.5px;
    }

    .codex-stat dd {
      font-size: 10.5px;
    }

    .codex-block {
      gap: 3px;
    }

    .codex-block-head {
      font-size: 9px;
    }

    .codex-block-head :deep(svg) {
      width: 11px;
      height: 11px;
    }

    .codex-station {
      min-height: 23px;
      padding: 1px 3px;
    }

    .codex-station-name {
      font-size: 10.5px;
    }

    .codex-station-sub {
      font-size: 8.5px;
    }

    .codex-unlock {
      gap: 5px;
      padding: 4px 5px;
    }

    .codex-unlock-name {
      font-size: 10.5px;
    }

    .codex-unlock-sub {
      font-size: 8.5px;
    }

    .codex-raw {
      height: 18px;
      font-size: 9px;
    }

    .codex-link-row {
      min-height: 23px;
      padding: 1px 3px;
    }

    .codex-link-name {
      font-size: 10.5px;
    }

    .codex-link-amount {
      font-size: 9px;
    }

    .codex-alt-line {
      min-height: 20px;
      font-size: 9px;
    }

    .codex-alt-chip {
      height: 19px;
      font-size: 9px;
    }

    .codex-product-tab {
      height: 20px;
      font-size: 9px;
    }
  }

  @media (max-height: 740px) {
    @container (max-width: 700px) {
      .codex-detail-side {
        display: none;
      }
    }
  }

  @media (hover: none) {
    .codex-tip {
      display: none !important;
    }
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
