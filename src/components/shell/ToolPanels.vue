<template>
  <FactoryStatsDialog v-model:open="statsOpen" />

  <FloatingPanel id="equipment" title="工程服装备" :icon="Backpack">
    <FactoryEquipment bare />
  </FloatingPanel>

  <FloatingPanel
    id="progress"
    title="进度"
    :icon="ListChecks"
    width="min(720px, calc(100vw - 5rem))"
    :body-scroll="false"
    flush
  >
    <Tabs :model-value="progressTab" class="flex h-full min-h-0 flex-col gap-0" @update:model-value="setProgressTab">
      <div class="shrink-0 px-3 pt-3 pb-2">
        <TabsList :tab-count="3" class="w-full">
          <TabsTrigger v-for="tab in progressTabs" :key="tab.id" :value="tab.id" class="min-w-0">
            <component :is="tab.icon" />
            <span>{{ tab.label }}</span>
            <Badge v-if="tab.badge" variant="destructive" class="text-3xs">{{ tab.badge }}</Badge>
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="campaign" class="progress-tab-content min-h-0 overflow-y-auto px-3 pb-3">
        <FactoryCampaign />
      </TabsContent>
      <TabsContent value="achievements" class="progress-tab-content min-h-0 overflow-y-auto px-3 pb-3">
        <FactoryAchievements />
      </TabsContent>
      <TabsContent value="leaderboard" class="progress-tab-content min-h-0 overflow-y-auto px-3 pb-3">
        <FactoryLeaderboard />
      </TabsContent>
    </Tabs>
  </FloatingPanel>

  <FloatingPanel
    id="recipes"
    title="配方图鉴"
    :icon="BookOpen"
    width="min(1060px, calc(100vw - 2rem))"
    height="min(720px, calc(100svh - 2rem))"
    :body-scroll="false"
    flush
  >
    <FactoryRecipeCatalog />
  </FloatingPanel>

  <ChatPanel v-if="netStore.enabled" ref="chatRef" hide-trigger />
</template>

<script setup lang="ts">
  import { computed, nextTick, ref, watch } from 'vue'
  import { Award, Backpack, BookOpen, ListChecks, ScrollText, Trophy } from 'lucide-vue-next'
  import { useUiStore } from '@/stores/uiStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useNetStore } from '@/stores/netStore'

  import { Badge } from '@/components/ui/badge'
  import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
  import FloatingPanel from '@/components/factory/FloatingPanel.vue'
  import FactoryStatsDialog from '@/components/factory/FactoryStatsDialog.vue'
  import FactoryEquipment from '@/components/factory/FactoryEquipment.vue'
  import FactoryCampaign from '@/components/factory/FactoryCampaign.vue'
  import FactoryAchievements from '@/components/factory/FactoryAchievements.vue'
  import FactoryLeaderboard from '@/components/factory/FactoryLeaderboard.vue'
  import FactoryRecipeCatalog from '@/components/factory/FactoryRecipeCatalog.vue'
  import ChatPanel from '@/components/chat/ChatPanel.vue'

  const ui = useUiStore()
  const gameStore = useGameStore()
  const factoryStore = useFactoryStore()
  const netStore = useNetStore()
  const progressTab = ref<'campaign' | 'achievements' | 'leaderboard'>('campaign')
  function setProgressTab(value: string | number): void {
    if (value === 'campaign' || value === 'achievements' || value === 'leaderboard') progressTab.value = value
  }
  const chatRef = ref<{ setOpen: (value: boolean) => void } | null>(null)

  const statsOpen = computed({
    get: () => ui.activeTool === 'statistics',
    set: value => { if (!value) ui.closeTool() }
  })

  const campaignBadge = computed(() => factoryStore.campaignReady.filter(id => !factoryStore.campaignClaimed.includes(id)).length)
  const achievementBadge = computed(() => Math.max(0, factoryStore.achievements.length - (gameStore.achievementSeen ?? 0)))

  const progressTabs = computed(() => [
    { id: 'campaign' as const, label: '任务', icon: ScrollText, badge: campaignBadge.value || undefined },
    { id: 'achievements' as const, label: '成就', icon: Award, badge: achievementBadge.value || undefined },
    { id: 'leaderboard' as const, label: '排行', icon: Trophy, badge: undefined }
  ])

  watch(
    () => ui.activeTool,
    async value => {
      if (value === 'chat') {
        await nextTick()
        chatRef.value?.setOpen(true)
      } else {
        chatRef.value?.setOpen(false)
      }
    }
  )

  watch(
    [() => ui.activeTool, progressTab],
    ([tool, tab]) => {
      if (tool === 'progress' && tab === 'achievements') gameStore.achievementSeen = factoryStore.achievements.length
    }
  )

  watch(
    () => factoryStore.achievements.length,
    count => {
      if (ui.activeTool === 'progress' && progressTab.value === 'achievements') gameStore.achievementSeen = count
    }
  )
</script>

<style scoped>
  /* 内容自适应高度；成就等长列表超过此上限时在面板内滚动 */
  .progress-tab-content {
    max-height: min(720px, calc(100svh - 11rem));
  }
</style>
