<template>
  <div class="app-tool-dock" data-tutorial="floating-tools" aria-label="工具坞">
    <button
      v-for="tool in tools"
      :key="tool.id"
      type="button"
      class="app-tool-btn app-tool-full"
      :aria-label="tool.label"
      :title="tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label"
      :aria-expanded="ui.activeTool === tool.id"
      @click="ui.toggleTool(tool.id)"
    >
      <component :is="tool.icon" />
      <span v-if="badgeOf(tool.id)" class="app-tool-badge">{{ badgeOf(tool.id) }}</span>
    </button>

    <button
      type="button"
      class="app-tool-btn app-tool-compact"
      aria-label="更多工具"
      title="更多工具"
      :aria-expanded="menuOpen"
      @click="menuOpen = !menuOpen"
    >
      <Wrench />
      <span v-if="totalBadge" class="app-tool-badge">{{ totalBadge }}</span>
    </button>

    <div v-if="menuOpen" class="app-tool-menu" role="menu">
      <button
        v-for="tool in tools"
        :key="tool.id"
        type="button"
        class="app-tool-menu-item"
        role="menuitem"
        @click="select(tool.id)"
      >
        <component :is="tool.icon" />
        <span>{{ tool.label }}</span>
        <span v-if="badgeOf(tool.id)" class="app-tool-badge static">{{ badgeOf(tool.id) }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { computed, ref, type Component } from 'vue'
  import { Backpack, BookOpen, ListChecks, MessageCircle, Wrench, ChartSpline } from 'lucide-vue-next'
  import { useUiStore } from '@/stores/uiStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useNetStore } from '@/stores/netStore'

  type ToolId = 'statistics' | 'equipment' | 'progress' | 'recipes' | 'chat'

  const ui = useUiStore()
  const gameStore = useGameStore()
  const factoryStore = useFactoryStore()
  const netStore = useNetStore()
  const menuOpen = ref(false)

  const tools = computed(() => {
    const list: Array<{ id: ToolId; label: string; icon: Component; shortcut?: string }> = [
      { id: 'statistics', label: '生产统计', icon: ChartSpline, shortcut: 'T' },
      { id: 'equipment', label: '工程服装备', icon: Backpack },
      { id: 'progress', label: '进度', icon: ListChecks, shortcut: 'J' },
      { id: 'recipes', label: '配方图鉴', icon: BookOpen, shortcut: 'R' }
    ]
    if (netStore.enabled) list.push({ id: 'chat', label: '星际通讯', icon: MessageCircle })
    return list
  })

  const progressBadge = computed(() => {
    const campaign = factoryStore.campaignReady.filter(id => !factoryStore.campaignClaimed.includes(id)).length
    const achievements = Math.max(0, factoryStore.achievements.length - (gameStore.achievementSeen ?? 0))
    return campaign + achievements
  })

  const totalBadge = computed(() => {
    const sum = tools.value.reduce((total, tool) => total + (badgeOf(tool.id) || 0), 0)
    return sum > 0 ? sum : 0
  })

  function badgeOf(id: ToolId): number {
    if (id === 'progress') return progressBadge.value
    if (id === 'chat') return ui.chatUnread
    return 0
  }

  function select(id: ToolId): void {
    ui.toggleTool(id)
    menuOpen.value = false
  }
</script>

<style scoped>
  .app-tool-dock {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    padding-left: 6px;
    margin-left: 2px;
    border-left: 1px solid var(--line);
  }

  .app-tool-full {
    display: grid;
  }

  .app-tool-compact {
    display: none;
  }

  .app-tool-menu {
    position: absolute;
    right: 0;
    bottom: calc(100% + 8px);
    z-index: 80;
    width: 190px;
    padding: 5px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-card);
    background: var(--pop-bg);
    box-shadow: var(--shadow-pop);
    backdrop-filter: var(--pop-blur);
  }

  .app-tool-menu-item {
    width: 100%;
    min-height: 32px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: var(--r-nav);
    color: var(--text-2);
    font-size: var(--fs-12);
    text-align: left;
    cursor: pointer;
  }

  .app-tool-menu-item:hover {
    background: var(--hover);
    color: var(--text-1);
  }

  .app-tool-menu-item svg {
    width: 15px;
    height: 15px;
  }

  .app-tool-badge.static {
    position: static;
    margin-left: auto;
  }

  @media (max-width: 1100px) {
    .app-tool-full {
      display: none;
    }

    .app-tool-compact {
      display: grid;
    }
  }
</style>
