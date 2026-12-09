<template>
  <div class="achievements-shell flex min-h-0 flex-col">
    <!-- 总览与筛选固定在列表上方；列表独立滚动，避免不透明底块切断浮层材质 -->
    <div class="shrink-0 space-y-3 border-b border-[var(--line)] pb-3">
      <section class="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2.5">
        <div class="flex items-center gap-3">
          <div class="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[var(--accent-soft)] text-[var(--accent-ink)]">
            <Award class="h-4 w-4" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline justify-between gap-2">
              <div class="text-xs font-semibold">已解锁 {{ unlockedCount }} / {{ achievements.length }}</div>
              <div class="shrink-0 text-2xs font-semibold tabular-nums text-[var(--accent-ink)]">
                {{ Math.round(totalPercent) }}%
              </div>
            </div>
            <Progress class="mt-2 h-1" :model-value="totalPercent" />
            <div class="mt-1 text-3xs text-muted-foreground">达成条件后自动判定，奖励即时发放</div>
          </div>
        </div>
      </section>

      <!-- 筛选：只切换展示，不改目录顺序 -->
      <div class="flex flex-wrap items-center gap-2">
        <div
          class="inline-flex items-center gap-0.5 rounded-md bg-[var(--surface-3)] p-0.5"
          role="group"
          aria-label="筛选成就"
        >
          <button
            v-for="option in filters"
            :key="option.id"
            type="button"
            class="h-6 rounded px-2 text-2xs transition-colors"
            :class="
              filter === option.id
                ? 'bg-[var(--surface-solid)] font-semibold text-[var(--text-1)]'
                : 'text-[var(--text-2)] hover:bg-[var(--hover)] hover:text-[var(--text-1)]'
            "
            :aria-pressed="filter === option.id"
            @click="filter = option.id"
          >
            {{ option.label }}
            <span class="tabular-nums" :class="filter === option.id ? 'text-[var(--accent-ink)]' : 'text-[var(--text-3)]'">
              {{ option.count }}
            </span>
          </button>
        </div>
      </div>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto pt-3">
      <div class="achievement-grid">
        <article
          v-for="achievement in visibleAchievements"
          :key="achievement.id"
          class="flex flex-col rounded-lg border border-[var(--line)] p-2.5"
          :class="isUnlocked(achievement) ? 'bg-[var(--surface-2)]' : 'bg-[var(--surface-3)]'"
        >
          <div class="flex items-start gap-2">
            <div
              class="grid h-7 w-7 shrink-0 place-items-center rounded-md"
              :class="
                isUnlocked(achievement)
                  ? 'bg-[var(--success-soft)] text-[var(--success)]'
                  : 'bg-[var(--surface-3)] text-[var(--text-3)]'
              "
            >
              <Award class="h-3.5 w-3.5" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-start gap-2">
                <h3 class="min-w-0 flex-1 truncate text-xs font-semibold" :title="achievement.name">
                  {{ achievement.name }}
                </h3>
                <Badge :variant="isUnlocked(achievement) ? 'secondary' : 'outline'" class="shrink-0 text-3xs">
                  {{ isUnlocked(achievement) ? '已解锁' : '未解锁' }}
                </Badge>
              </div>
              <p class="mt-0.5 line-clamp-2 text-3xs leading-relaxed text-muted-foreground" :title="achievement.desc">
                {{ achievement.desc }}
              </p>
            </div>
          </div>

          <template v-if="progressOf(achievement)">
            <Progress
              v-if="progressOf(achievement)!.measured"
              class="mt-2 h-1"
              :model-value="progressOf(achievement)!.percent"
            />
            <div
              class="flex items-center justify-between gap-2 text-3xs tabular-nums"
              :class="progressOf(achievement)!.measured ? 'mt-1 text-muted-foreground' : 'mt-2 text-[var(--text-2)]'"
            >
              <span class="min-w-0 truncate">{{ progressOf(achievement)!.text }}</span>
              <span v-if="progressOf(achievement)!.measured" class="shrink-0">
                {{ Math.floor(progressOf(achievement)!.percent) }}%
              </span>
            </div>
          </template>

          <div
            class="mt-auto flex items-start gap-1.5 border-t border-dashed border-[var(--line)] pt-2 text-3xs text-muted-foreground"
          >
            <Gift class="mt-0.5 h-3 w-3 shrink-0" />
            <div class="flex min-w-0 flex-wrap gap-x-2 gap-y-0.5">
              <span v-for="item in rewardsOf(achievement)" :key="item.key" class="inline-flex min-w-0 items-center gap-1">
                <span class="truncate">{{ item.label }}</span>
                <span v-if="item.amount" class="shrink-0 tabular-nums text-[var(--text-3)]">{{ item.amount }}</span>
              </span>
              <span v-if="!rewardsOf(achievement).length">无奖励</span>
            </div>
          </div>
        </article>
      </div>

      <div
        v-if="!visibleAchievements.length"
        class="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--line)] bg-[var(--surface-2)] p-8 text-center"
      >
        <Award class="h-7 w-7 text-[var(--text-3)]" />
        <span class="text-xs text-muted-foreground">{{ achievements.length ? '当前筛选没有成就' : '暂无成就' }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { Award, Gift } from 'lucide-vue-next'
  import { Badge } from '@/components/ui/badge'
  import { Progress } from '@/components/ui/progress'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { activeAchievements, catalogRevisionTick } from '@/logic/progression/runtime'
  import type { AchievementDefV2 } from '@/logic/progression/contracts'
  import {
    achievementProgress,
    rewardItems,
    type AchievementProgress,
    type AchievementProgressContext
  } from '@/components/factory/progressionDisplay'
  import { MATERIALS, MATERIAL_IDS } from '@/config/legacyGameConfig'

  type AchievementFilter = 'all' | 'locked' | 'unlocked'

  const store = useFactoryStore()
  const filter = ref<AchievementFilter>('all')

  const achievements = computed(() => {
    void catalogRevisionTick.value
    return activeAchievements()
  })
  const unlockedIds = computed(() => new Set(store.achievements))
  const unlockedCount = computed(
    () => achievements.value.filter(achievement => unlockedIds.value.has(achievement.id)).length
  )
  const totalPercent = computed(() =>
    achievements.value.length > 0 ? (unlockedCount.value / achievements.value.length) * 100 : 0
  )

  /** 一次读齐实时数据源，避免每张卡各自遍历库存 */
  const progressContext = computed<AchievementProgressContext>(() => {
    const account = store.accountView
    const factory = store.factory
    let materialCount = 0
    let materialKinds = 0
    for (const id of MATERIAL_IDS) {
      const def = MATERIALS[id]
      const amount = def?.fluid ? (factory.fluids[id] ?? 0) : (factory.stock[id] ?? 0)
      materialCount += amount
      if (amount >= 1) materialKinds += 1
    }
    return {
      stats: store.achStats,
      counters: account.progression?.achievements?.counters ?? {},
      flags: account.progression?.achievements?.flags ?? {},
      launchCount: account.cycle.launchCount,
      cycle: account.cycle.cycle,
      outpostsActive: account.outposts.filter(outpost => outpost.mineSlots > 0).length,
      materialKinds,
      materialCount,
      now: account.lastTickAt
    }
  })

  const progressById = computed(() => {
    const ctx = progressContext.value
    const map = new Map<string, AchievementProgress | null>()
    for (const achievement of achievements.value) {
      map.set(achievement.id, achievementProgress(achievement.rule, ctx))
    }
    return map
  })
  const rewardsById = computed(
    () => new Map(achievements.value.map(achievement => [achievement.id, rewardItems(achievement.reward)]))
  )

  function progressOf(achievement: AchievementDefV2): AchievementProgress | null {
    return progressById.value.get(achievement.id) ?? null
  }
  function rewardsOf(achievement: AchievementDefV2) {
    return rewardsById.value.get(achievement.id) ?? []
  }
  function isUnlocked(achievement: AchievementDefV2): boolean {
    return unlockedIds.value.has(achievement.id)
  }

  const filters = computed(() => [
    { id: 'all' as const, label: '全部', count: achievements.value.length },
    { id: 'locked' as const, label: '未解锁', count: achievements.value.length - unlockedCount.value },
    { id: 'unlocked' as const, label: '已解锁', count: unlockedCount.value }
  ])

  const visibleAchievements = computed(() => {
    if (filter.value === 'all') return achievements.value
    if (filter.value === 'unlocked') {
      return achievements.value.filter(achievement => unlockedIds.value.has(achievement.id))
    }
    return achievements.value.filter(achievement => !unlockedIds.value.has(achievement.id))
  })
</script>

<style scoped>
  /* 固定头部 + 列表滚动；上限同时给移动端浮层留出标题栏、页签和状态栏空间 */
  .achievements-shell {
    max-height: min(720px, calc(100svh - 15.5rem));
  }

  .achievement-grid {
    display: grid;
    gap: 8px;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  }
</style>
