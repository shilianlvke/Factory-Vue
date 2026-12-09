<template>
  <div class="space-y-3">
    <!-- 主线总览：章节上下文 + 全局进度 -->
    <section class="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2.5">
      <div class="flex items-start gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge variant="secondary" class="text-3xs">{{ current ? `第 ${current.chapter} 章` : '主线任务' }}</Badge>
            <span class="text-sm font-semibold">{{ current ? chapterNameOf(current.chapter) : '全部章节' }}</span>
            <span v-if="readyCount" class="text-2xs font-medium text-[var(--accent-ink)]">{{ readyCount }} 条可领取</span>
          </div>
          <div class="mt-2 flex items-center gap-2">
            <Progress class="h-1" :model-value="globalPercent" />
            <span class="shrink-0 text-2xs tabular-nums text-muted-foreground">已完成 {{ settledCount }} / {{ campaignTotal }}</span>
          </div>
          <div class="mt-1 flex flex-wrap gap-x-3 text-3xs tabular-nums text-muted-foreground">
            <span v-if="current">本章 {{ chapterDone }} / {{ chapterTotal }}</span>
            <span v-if="skippedCount">已跳过 {{ skippedCount }}</span>
            <span v-if="!campaignTotal">暂无任务</span>
          </div>
        </div>
        <div class="shrink-0 text-right">
          <div class="text-3xs text-muted-foreground">任务进度</div>
          <div class="text-sm font-semibold tabular-nums">{{ Math.round(globalPercent) }}%</div>
        </div>
      </div>
    </section>

    <div class="quest-grid">
      <!-- 当前任务：主目标、子目标、引导、奖励、领取 -->
      <section
        v-if="current"
        class="overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--surface-solid)]"
      >
        <div class="flex items-start justify-between gap-2 border-b border-[var(--line)] px-3 py-2.5">
          <div class="min-w-0">
            <div class="text-3xs text-muted-foreground">
              当前任务 · 第 {{ current.chapter }} 章 · {{ chapterNameOf(current.chapter) }}
            </div>
            <h3 class="mt-1 text-sm font-semibold leading-tight">{{ current.name }}</h3>
          </div>
          <Badge :variant="statusVariant(currentStatus ?? 'active')" class="shrink-0">
            {{ statusLabel(currentStatus ?? 'active') }}
          </Badge>
        </div>

        <div class="space-y-3 p-3">
          <p v-if="current.desc" class="text-2xs leading-relaxed text-muted-foreground">{{ current.desc }}</p>

          <div>
            <div class="mb-1 flex items-center justify-between gap-2 text-2xs">
              <span class="flex min-w-0 items-center gap-1.5">
                <Flag class="h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />
                <span class="truncate">主目标 · {{ goalTitle(current.main) }}</span>
                <span class="shrink-0 text-[var(--text-3)]">· {{ goalRequirement(current.main) }}</span>
              </span>
              <span
                class="shrink-0 tabular-nums"
                :class="met(current.main) ? 'text-[var(--success)]' : 'text-muted-foreground'"
              >
                {{ goalValueLabel(current.main, goalProgressOf(current.main).current) }}
              </span>
            </div>
            <Progress class="h-1.5" :model-value="mainPercent" />
          </div>

          <ul v-if="current.sub.length" class="space-y-1">
            <li
              v-for="(goal, index) in current.sub"
              :key="index"
              class="flex items-center gap-2 rounded px-1 py-0.5 text-2xs"
              :class="met(goal) ? 'text-muted-foreground' : 'text-[var(--text-1)]'"
            >
              <CheckCircle2 v-if="met(goal)" class="h-3.5 w-3.5 shrink-0 text-[var(--success)]" />
              <Circle v-else class="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
              <span class="min-w-0 flex-1 truncate">
                子目标 · {{ goalTitle(goal) }}
                <span class="text-[var(--text-3)]">· {{ goalRequirement(goal) }}</span>
              </span>
              <span class="shrink-0 tabular-nums text-[var(--text-3)]">
                {{ goalValueLabel(goal, goalProgressOf(goal).current) }}
              </span>
            </li>
          </ul>

          <div
            v-if="guidance"
            class="flex items-center gap-2 rounded-md border border-[color-mix(in_srgb,var(--warn)_32%,var(--line))] bg-[var(--warn-soft)] px-2 py-1.5 text-2xs text-[var(--warn)]"
          >
            <Lock class="h-3.5 w-3.5 shrink-0" />
            <span class="min-w-0 flex-1">{{ guidance.text }}</span>
            <Button variant="outline" size="sm" class="h-6 shrink-0 px-2 text-3xs" @click="goTech">去科技</Button>
          </div>

          <div
            v-if="current.id === '1-4'"
            class="flex items-start gap-2 rounded-md bg-[var(--surface-3)] px-2 py-1.5 text-2xs leading-relaxed text-muted-foreground"
          >
            <Info class="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
            <span>红色科技包就是自动化包：用装配机消耗铁齿轮 + 铜板生产，研究电力系统前需要先备好。</span>
          </div>
        </div>

        <div class="border-t border-[var(--line)] px-3 py-2.5">
          <div class="flex items-start gap-2">
            <span class="shrink-0 pt-1 text-3xs font-medium text-[var(--text-3)]">奖励</span>
            <div class="flex min-w-0 flex-1 flex-wrap gap-1">
              <span v-for="item in currentRewards" :key="item.key" class="reward-chip">
                <FactoryIcon v-if="item.icon" :id="item.icon" size="xs" />
                <component :is="fallbackIcon(item.kind)" v-else class="h-3 w-3 text-[var(--text-3)]" />
                <span class="truncate">{{ item.label }}</span>
                <span v-if="item.amount" class="shrink-0 tabular-nums text-[var(--text-3)]">{{ item.amount }}</span>
              </span>
              <span v-if="!currentRewards.length" class="text-3xs text-muted-foreground">无奖励</span>
            </div>
          </div>
          <div class="mt-2 flex items-center justify-between gap-2">
            <span class="text-3xs leading-relaxed text-muted-foreground">
              {{ currentStatus === 'ready' ? '目标已达成，可领取奖励。' : '达成主目标与全部子目标后可领取。' }}
            </span>
            <Button size="sm" :disabled="currentStatus !== 'ready'" @click="claimCurrent">
              <Gift class="h-3.5 w-3.5" />
              领取奖励
            </Button>
          </div>
        </div>
      </section>

      <section
        v-else
        class="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--line)] bg-[var(--surface-2)] p-6 text-center"
      >
        <CheckCircle2 class="h-8 w-8 text-[var(--success)]" />
        <div class="text-sm font-semibold">暂无可进行任务</div>
        <p class="text-2xs text-muted-foreground">全部主线任务已完成或已跳过。</p>
      </section>

      <!-- 只预告紧随其后的两条，避免把 132 条任务全铺开 -->
      <aside class="self-start rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-3">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-xs font-semibold">接下来</h3>
          <span class="text-3xs text-muted-foreground">单线推进</span>
        </div>
        <ol v-if="nextQuests.length" class="mt-2 space-y-2">
          <li
            v-for="(quest, index) in nextQuests"
            :key="quest.id"
            class="rounded-md border border-[var(--line)] bg-[var(--surface-3)] px-2 py-1.5"
          >
            <div class="flex items-center gap-1.5">
              <span class="text-3xs tabular-nums text-[var(--text-3)]">{{ index + 1 }}</span>
              <span class="min-w-0 flex-1 truncate text-xs font-medium">{{ quest.name }}</span>
              <Lock class="h-3 w-3 shrink-0 text-[var(--text-3)]" />
            </div>
            <div class="mt-1 truncate text-3xs text-muted-foreground">
              第 {{ quest.chapter }} 章 · {{ goalTitle(quest.main) }} {{ goalRequirement(quest.main) }}
            </div>
          </li>
        </ol>
        <p v-else class="mt-2 text-2xs leading-relaxed text-muted-foreground">
          {{ current ? '当前已是最后一条主线任务。' : '已到达主线末尾。' }}
        </p>
        <p class="mt-3 border-t border-[var(--line)] pt-2 text-3xs leading-relaxed text-muted-foreground">
          只有当前任务会累计进度；后续任务需依次解锁，不会提前完成。
        </p>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, onUnmounted, ref, type Component } from 'vue'
  import { useRouter } from 'vue-router'
  import { toast } from 'vue-sonner'
  import {
    Boxes,
    CheckCircle2,
    Circle,
    Flag,
    FlaskConical,
    Gift,
    Info,
    Lock,
    Rocket,
    Shirt,
    Sparkles,
    TrendingUp
  } from 'lucide-vue-next'
  import { Badge } from '@/components/ui/badge'
  import { Button } from '@/components/ui/button'
  import { Progress } from '@/components/ui/progress'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useNetStore } from '@/stores/netStore'
  import { activeCampaignQuests, activeProgressionCatalog, catalogRevisionTick } from '@/logic/progression/runtime'
  import type { CampaignQuestDef } from '@/logic/progression/contracts'
  import { goalProgress, isGoalMet, questGuidance, questStatus, type QuestStatus } from '@/logic/factory/campaign'
  import {
    goalPercent,
    goalRequirement,
    goalTitle,
    goalValueLabel,
    rewardItems,
    type RewardKind
  } from '@/components/factory/progressionDisplay'

  const store = useFactoryStore()
  const net = useNetStore()
  const router = useRouter()

  /** 产能窗口不是响应式对象，用秒级 tick 驱动目标状态重算 */
  const refresh = ref(0)
  let refreshTimer: ReturnType<typeof setInterval> | null = null
  onMounted(() => {
    refreshTimer = setInterval(() => {
      refresh.value += 1
    }, 1000)
  })
  onUnmounted(() => {
    if (refreshTimer) clearInterval(refreshTimer)
  })

  const catalog = computed(() => {
    void catalogRevisionTick.value
    return activeProgressionCatalog()
  })
  const quests = computed(() => {
    void catalogRevisionTick.value
    return activeCampaignQuests()
  })
  const chapters = computed(() =>
    [...catalog.value.chapters]
      .filter(chapter => chapter.enabled)
      .sort((a, b) => a.order - b.order || a.number - b.number)
  )

  const campaignCtx = computed(() => {
    void refresh.value
    return store.campaignContext
  })
  const claimed = computed(() => new Set(store.campaignClaimed))

  const statusById = computed<Map<string, QuestStatus>>(() => {
    void refresh.value
    const ctx = campaignCtx.value
    const claimedIds = claimed.value
    const map = new Map<string, QuestStatus>()
    for (const quest of quests.value) map.set(quest.id, questStatus(quest, ctx, claimedIds))
    return map
  })

  function statusOf(quest: CampaignQuestDef): QuestStatus {
    return statusById.value.get(quest.id) ?? 'locked'
  }
  function isSettled(status: QuestStatus): boolean {
    return status === 'claimed' || status === 'ready' || status === 'skipped'
  }

  const current = computed(
    () => quests.value.find(quest => statusOf(quest) === 'active' || statusOf(quest) === 'ready') ?? null
  )
  const currentStatus = computed<QuestStatus | null>(() => (current.value ? statusOf(current.value) : null))

  const campaignTotal = computed(() => quests.value.length)
  const settledCount = computed(() => quests.value.filter(quest => isSettled(statusOf(quest))).length)
  const readyCount = computed(() => quests.value.filter(quest => statusOf(quest) === 'ready').length)
  const skippedCount = computed(() => quests.value.filter(quest => statusOf(quest) === 'skipped').length)
  const globalPercent = computed(() =>
    campaignTotal.value > 0 ? (settledCount.value / campaignTotal.value) * 100 : 0
  )

  const chapterNumber = computed(
    () => current.value?.chapter ?? chapters.value[chapters.value.length - 1]?.number ?? 1
  )
  const chapterTotal = computed(
    () => quests.value.filter(quest => quest.chapter === chapterNumber.value).length
  )
  const chapterDone = computed(
    () =>
      quests.value.filter(quest => quest.chapter === chapterNumber.value && isSettled(statusOf(quest))).length
  )

  function chapterNameOf(chapter: number): string {
    return chapters.value.find(item => item.number === chapter)?.name ?? '未知章节'
  }

  const nextQuests = computed(() => {
    const anchor = current.value
    if (!anchor) return []
    const index = quests.value.findIndex(quest => quest.id === anchor.id)
    return index >= 0 ? quests.value.slice(index + 1, index + 3) : []
  })

  const guidance = computed(() => (current.value ? questGuidance(current.value, campaignCtx.value) : null))
  const currentRewards = computed(() => (current.value ? rewardItems(current.value.reward) : []))

  function goalProgressOf(goal: Parameters<typeof goalProgress>[0]): { current: number; target: number } {
    return goalProgress(goal, campaignCtx.value)
  }

  const mainPercent = computed(() => {
    if (!current.value) return 0
    const progress = goalProgressOf(current.value.main)
    return goalPercent(progress.current, progress.target)
  })

  function met(goal: Parameters<typeof isGoalMet>[0]): boolean {
    return isGoalMet(goal, campaignCtx.value)
  }

  const REWARD_FALLBACK: Partial<Record<RewardKind, Component>> = {
    ship: Rocket,
    darkMatter: Sparkles,
    recipe: FlaskConical,
    bonus: TrendingUp,
    module: Boxes,
    suit: Shirt
  }

  function fallbackIcon(kind: RewardKind): Component {
    return REWARD_FALLBACK[kind] ?? Gift
  }

  function statusLabel(status: QuestStatus): string {
    return { locked: '未解锁', active: '进行中', ready: '可领取', claimed: '已领取', skipped: '已跳过' }[status]
  }
  function statusVariant(status: QuestStatus): 'default' | 'secondary' | 'outline' {
    if (status === 'ready') return 'default'
    if (status === 'active') return 'secondary'
    return 'outline'
  }

  function claimCurrent(): void {
    if (!current.value || currentStatus.value !== 'ready') return
    if (store.claimReward(current.value.id)) {
      toast.info(net.enabled ? '已发送领取请求' : '奖励已领取')
    } else {
      toast.error('领取失败，请稍后重试')
    }
  }

  function goTech(): void {
    router.push({ path: '/base', query: { tab: 'tech' } })
  }
</script>

<style scoped>
  .quest-grid {
    display: grid;
    gap: 12px;
    grid-template-columns: minmax(0, 1fr);
  }

  /* 面板约 720px 宽；桌面双栏，窄屏/移动端上下排列 */
  @media (min-width: 800px) {
    .quest-grid {
      grid-template-columns: minmax(0, 1fr) 260px;
      align-items: start;
    }
  }

  .reward-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 22px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-3);
    color: var(--text-2);
    font-size: var(--fs-10);
    line-height: 1.4;
    max-width: 100%;
  }
</style>
