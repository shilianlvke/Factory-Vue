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

      <div class="codex-browse-bar">
        <!-- 类别页签 -->
        <div v-if="!lookup" class="codex-cats" role="group" aria-label="配方类别">
          <button
            v-for="tab in categoryTabs"
            :key="tab.value"
            type="button"
            class="codex-cat"
            :class="{ active: activeCategory === tab.value }"
            :aria-pressed="activeCategory === tab.value"
            :aria-label="tab.label"
            :title="tab.label"
            @click="setCategory(tab.value)"
          >
            <FactoryIcon v-if="groupIcons[tab.value]" :id="groupIcons[tab.value]!" :size-px="30" />
            <Layers v-else class="size-5" aria-hidden="true" />
          </button>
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
      </div>
    </div>

    <div class="codex-body">
      <!-- 图标墙 -->
      <div v-show="!selectedRecipe" class="codex-browser">
        <div v-if="visibleRows.length" class="codex-rows">
          <div v-for="row in visibleRows" :key="row.key" class="codex-row" :role="row.label ? 'group' : undefined" :aria-label="row.label || undefined">
            <div class="codex-grid">
              <Tooltip
                v-for="tip in row.tips"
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
                      'is-craftable': tip.rounds > 0,
                      'is-reorderable': Boolean(row.label),
                      'is-dragging': dragSource?.id === tip.recipe.id,
                      'is-drop-target': dropTarget === tip.recipe.id
                    }"
                    :data-recipe-id="tip.recipe.id"
                    :data-recipe-material="tip.products[0]?.materialId"
                    :aria-pressed="selectedId === tip.recipe.id"
                    :aria-label="tileLabel(tip.recipe)"
                    :draggable="Boolean(row.label)"
                    @dragstart="handleDragStart($event, row.key, tip.recipe.id)"
                    @dragover="handleDragOver($event, row.key, tip.recipe.id)"
                    @dragleave="handleDragLeave($event, tip.recipe.id)"
                    @drop="handleDrop($event, row.key, tip.recipe.id)"
                    @dragend="clearDrag"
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
                      <div v-for="ingredient in tip.ingredients.slice(0, 4)" :key="ingredient.materialId" :data-recipe-material="ingredient.materialId" class="codex-tip-row">
                        <FactoryIcon :id="ingredient.icon" :size-px="14" />
                        <span>{{ ingredient.name }}</span>
                        <b :class="{ 'is-short': ingredient.stock < ingredient.amount }">×{{ formatAmount(ingredient.amount) }}</b>
                      </div>
                      <div v-if="tip.ingredients.length > 4" class="codex-tip-more">+{{ tip.ingredients.length - 4 }} 种</div>
                      <div v-if="!tip.ingredients.length" class="codex-tip-more">无输入</div>
                    </div>

                    <div class="codex-tip-col">
                      <div class="codex-tip-label">产出</div>
                      <div v-for="product in tip.products.slice(0, 3)" :key="product.key" :data-recipe-material="product.materialId" class="codex-tip-row">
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
          </div>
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
          <span class="codex-detail-icon" :data-recipe-material="detail.products[0]?.materialId">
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
            <span v-for="raw in displayedRaw" :key="raw.materialId" class="codex-raw" :data-recipe-material="raw.materialId">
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
              class="codex-product-tab" :data-recipe-material="product.materialId"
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
              class="codex-more-link cursor-pointer"
              :aria-expanded="isConsumersExpanded"
              @click="isConsumersExpanded = !isConsumersExpanded"
            >
              {{ isConsumersExpanded ? '收起用途' : '+' + (productConsumers.length - CONSUMER_LIMIT) + ' 个用途' }}
            </button>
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
            <span v-for="item in randomOutputs" :key="item.materialId" class="codex-raw" :data-recipe-material="item.materialId">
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
import { ref } from 'vue'
import { ArrowRight, ArrowUpDown, CheckCircle2, ChevronLeft, ChevronRight, Clock, Hammer, Layers, Lock, PackageCheck, Search, SearchX, Sparkles, Unlock, X } from 'lucide-vue-next'
import FactoryIcon from '@/components/factory/FactoryIcon.vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { MATERIALS, MINEABLE } from '@/config/gameConfig'
import { RECIPES } from '@/config/gameConfig'
import { useFactoryRecipeCatalog } from '../../composables/useFactoryRecipeCatalog'

const { RAW_LIMIT, CONSUMER_LIMIT, RECIPE_ICON, search, activeCategory, unlockFilter, sortMode, timeDesc, onlyCraftable, selectedId, lookup, history, forwardHistory, switchLookupMode, clearLookup, activeProductKey, rootEl, searchInput, isWide, unlockFilters, categoryTabs, visibleRecipes, visibleRows, reorderRow, selectedRecipe, selectedRounds, detail, activeProduct, productConsumers, productAlternates, randomOutputs, displayedRaw, isConsumersExpanded, displayedConsumers, tileLabel, selectRecipe, openLinkedRecipe, goBack, goForward, closeDetail, setSort, setCategory, clearSearch, resetFilters, onKeydown, formatAmount, formatRounds, formatTime, formatRate } = useFactoryRecipeCatalog()
const groupIcons: Record<(typeof categoryTabs.value)[number]['value'], string | null> = {
  all: null,
  materials: 'ironGear',
  energy: 'battery',
  science: 'automationPack',
  combat: 'magazine',
  space: 'thrusterAssembly',
  rust: 'rustWreck',
  extra: null
}
const dragSource = ref<{ row: string; id: string; element: HTMLElement } | null>(null)
const dropTarget = ref<string | null>(null)

function handleDragStart(event: DragEvent, row: string, id: string): void {
  if (!event.dataTransfer || !(event.currentTarget instanceof HTMLElement)) return
  dragSource.value = { row, id, element: event.currentTarget }
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', id)
}

function canDrop(event: DragEvent, row: string, id: string): boolean {
  const source = dragSource.value
  const target = event.currentTarget
  return Boolean(source && source.row === row && source.id !== id &&
    target instanceof HTMLElement && source.element.offsetTop === target.offsetTop)
}

function handleDragOver(event: DragEvent, row: string, id: string): void {
  if (!canDrop(event, row, id)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  dropTarget.value = id
}

function handleDragLeave(event: DragEvent, id: string): void {
  if (event.currentTarget instanceof HTMLElement && event.relatedTarget instanceof Node &&
    event.currentTarget.contains(event.relatedTarget)) return
  if (dropTarget.value === id) dropTarget.value = null
}

function handleDrop(event: DragEvent, row: string, id: string): void {
  const source = dragSource.value
  if (!source || !canDrop(event, row, id)) return
  event.preventDefault()
  reorderRow(source.id, id)
  clearDrag()
}

function clearDrag(): void {
  dragSource.value = null
  dropTarget.value = null
}

// 模板 ref 由 Vue 在挂载时写入；显式引用避免 noUnusedLocals 误报。
void rootEl
void searchInput
</script>

<style scoped src="./FactoryRecipeCatalog.css"></style>
