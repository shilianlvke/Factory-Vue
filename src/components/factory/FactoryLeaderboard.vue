<template>
  <div class="space-y-3">
    <section class="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2.5">
      <div class="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[var(--accent-soft)] text-[var(--accent-ink)]">
        <Trophy class="h-4 w-4" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="text-xs font-semibold">工厂排行榜</div>
        <div class="mt-0.5 text-3xs text-muted-foreground">第 {{ store.cycle.cycle }} 周目 · 60 秒缓存</div>
      </div>
      <div class="shrink-0 text-right">
        <div class="text-3xs text-muted-foreground">我的排名</div>
        <div class="text-sm font-semibold tabular-nums">第 {{ selfRank }} 名</div>
      </div>
    </section>

    <div class="flex flex-wrap items-center gap-2">
      <div class="inline-flex items-center gap-0.5 rounded-md bg-[var(--surface-3)] p-0.5" role="group" aria-label="排行维度">
        <button
          v-for="category in categories"
          :key="category.key"
          type="button"
          class="h-6 rounded px-2 text-2xs transition-colors"
          :class="
            active === category.key
              ? 'bg-[var(--surface-solid)] font-semibold text-[var(--text-1)]'
              : 'text-[var(--text-2)] hover:bg-[var(--hover)] hover:text-[var(--text-1)]'
          "
          :aria-pressed="active === category.key"
          @click="active = category.key"
        >
          {{ category.label }}
        </button>
      </div>
      <span class="text-3xs text-muted-foreground">{{ activeHint }}</span>
    </div>

    <div class="overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--surface-2)]">
      <div
        v-for="(entry, index) in visible"
        :key="entry.id"
        class="flex items-center gap-2 border-b border-[var(--line)] px-2.5 py-1.5 text-xs transition-colors last:border-b-0"
        :class="entry.isSelf ? 'bg-[var(--accent-softer)]' : 'hover:bg-[var(--hover)]'"
      >
        <span
          class="w-5 shrink-0 text-center tabular-nums"
          :class="index < 3 ? 'font-semibold text-[var(--accent-ink)]' : 'text-[var(--text-3)]'"
        >
          {{ index + 1 }}
        </span>
        <span class="min-w-0 flex-1 truncate font-medium" :title="entry.name">{{ entry.name }}</span>
        <span class="shrink-0 tabular-nums">{{ formatValue(entry.value) }}</span>
        <Badge v-if="entry.isSelf" variant="secondary" class="shrink-0 text-3xs">我</Badge>
      </div>
      <div
        v-if="visible.length === 0"
        class="flex flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground"
      >
        <Trophy class="h-7 w-7 text-[var(--text-3)]" />
        <span>暂无排行数据</span>
      </div>
    </div>

    <div v-if="selfRank > visible.length" class="text-2xs text-muted-foreground">
      我的排名：第 {{ selfRank }} 名 · {{ formatValue(selfEntry.value) }}
    </div>

    <p class="text-3xs leading-relaxed text-muted-foreground">
      {{ netStore.enabled ? '联机模式：同周目玩家合并排名。' : '单机模式：仅显示本地记录，联机后并入其他玩家。' }}
      产能按最近 60 秒平均秒产 × 基础价折算。
    </p>
  </div>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { Trophy } from 'lucide-vue-next'
  import { Badge } from '@/components/ui/badge'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useNetStore } from '@/stores/netStore'
  import { useGameStore } from '@/stores/gameStore'
  import { factoryScoreOf, type FactoryScore } from '@/logic/factory/leaderboard'
  import { formatNumber } from '@/utils/format'

  const store = useFactoryStore()
  const netStore = useNetStore()
  const gameStore = useGameStore()

  type Category = 'production' | 'launchCount' | 'maxWave' | 'outposts'

  const categories: Array<{ key: Category; label: string; hint: string }> = [
    { key: 'production', label: '产能', hint: '最近 60 秒均产 × 基础价' },
    { key: 'launchCount', label: '发射', hint: '跨周目累计发射次数' },
    { key: 'maxWave', label: '波次', hint: '历史最高通过波次' },
    { key: 'outposts', label: '前哨', hint: '当前前哨数量' }
  ]
  const active = ref<Category>('production')
  const activeHint = computed(() => categories.find(category => category.key === active.value)?.hint ?? '')

  interface Entry {
    id: string
    name: string
    isSelf: boolean
    value: number
  }

  const selfScore = computed<FactoryScore>(() => factoryScoreOf(store.accountView))

  const entries = computed<Entry[]>(() => {
    const list: Entry[] = [
      { id: 'self', name: gameStore.player.name || '我', isSelf: true, value: selfScore.value[active.value] }
    ]
    for (const profile of netStore.players) {
      if (profile.id === gameStore.player.id) continue
      const score = profile.factory
      if (!score || score.cycle !== selfScore.value.cycle) continue
      list.push({ id: profile.id, name: profile.name, isSelf: false, value: score[active.value] })
    }
    return list.sort((a, b) => b.value - a.value)
  })

  const visible = computed(() => entries.value.slice(0, 50))
  const selfEntry = computed(() => entries.value.find(entry => entry.isSelf) ?? ({ value: 0 } as Entry))
  const selfRank = computed(() => entries.value.findIndex(entry => entry.isSelf) + 1)

  function formatValue(value: number): string {
    if (active.value === 'production') return formatNumber(Math.round(value))
    return formatNumber(value)
  }
</script>
