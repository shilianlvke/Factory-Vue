<template>
  <FactoryStatsDialog v-model:open="statsOpen" />

  <FloatingPanel id="equipment" label="工程服装备" title="工程服装备" :icon="Backpack">
    <FactoryEquipment bare />
  </FloatingPanel>

  <FloatingPanel
    id="progress"
    :shortcut="panelKey('progress')"
    label="进度"
    title="进度"
    :icon="ListChecks"
    :badge="progressBadge || undefined"
  >
    <template #toolbar>
      <div class="progress-tabs">
        <button
          v-for="tab in progressTabs"
          :key="tab.id"
          type="button"
          class="progress-tab"
          :class="{ active: progressTab === tab.id }"
          @click="progressTab = tab.id"
        >
          <component :is="tab.icon" />
          {{ tab.label }}
          <span v-if="tab.badge" class="progress-badge">{{ tab.badge }}</span>
        </button>
      </div>
    </template>
    <FactoryCampaign v-if="progressTab === 'campaign'" bare />
    <FactoryAchievements v-else-if="progressTab === 'achievements'" bare />
    <FactoryLeaderboard v-else bare />
  </FloatingPanel>

  <FloatingPanel id="recipes" :shortcut="panelKey('recipes')" label="配方" title="配方图鉴" :icon="BookOpen">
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
  import { useFactoryShortcuts, PANEL_SHORTCUTS } from '@/composables/useFactoryShortcuts'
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
  const { preferences } = useFactoryShortcuts()

  const progressTab = ref<'campaign' | 'achievements' | 'leaderboard'>('campaign')
  const chatRef = ref<{ setOpen: (value: boolean) => void } | null>(null)

  const statsOpen = computed({
    get: () => ui.activeTool === 'statistics',
    set: value => { if (!value) ui.closeTool() }
  })

  const campaignBadge = computed(() => factoryStore.campaignReady.filter(id => !factoryStore.campaignClaimed.includes(id)).length)
  const achievementBadge = computed(() => Math.max(0, factoryStore.achievements.length - (gameStore.achievementSeen ?? 0)))
  const progressBadge = computed(() => campaignBadge.value + achievementBadge.value)

  const progressTabs = computed(() => [
    { id: 'campaign' as const, label: '任务', icon: ScrollText, badge: campaignBadge.value || undefined },
    { id: 'achievements' as const, label: '成就', icon: Award, badge: achievementBadge.value || undefined },
    { id: 'leaderboard' as const, label: '排行', icon: Trophy, badge: undefined }
  ])

  function panelKey(id: typeof PANEL_SHORTCUTS[number]['id']): string {
    return preferences.value.panelsEnabled ? preferences.value.keys[id] : ''
  }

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

  watch(progressTab, tab => {
    if (tab === 'achievements') gameStore.achievementSeen = factoryStore.achievements.length
  })
</script>

<style scoped>
  .progress-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
  }

  .progress-tab {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 30px;
    border-radius: var(--r-ctl);
    color: var(--text-3);
    font-size: 11px;
    cursor: pointer;
  }

  .progress-tab:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .progress-tab.active {
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-weight: 600;
  }

  .progress-tab svg {
    width: 14px;
    height: 14px;
  }

  .progress-badge {
    min-width: 15px;
    height: 15px;
    padding: 0 3px;
    border-radius: 999px;
    background: var(--danger);
    color: #fff;
    font-size: 9px;
    font-weight: 700;
    display: grid;
    place-items: center;
  }
</style>
