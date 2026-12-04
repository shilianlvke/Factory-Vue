<template>
  <div class="flex h-full min-h-0 w-full flex-col overflow-hidden p-2 sm:p-3">
    <div class="min-h-0 w-full flex-1 overflow-hidden">
      <KeepAlive>
        <component :is="activeComponent" :embedded="true" />
      </KeepAlive>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { computed, type Component } from 'vue'
  import { useRoute } from 'vue-router'
  import FactoryView from '@/views/FactoryView.vue'
  import FactoryTechView from '@/views/FactoryTechView.vue'
  import FactoryCombatView from '@/views/FactoryCombatView.vue'
  import FactoryOutpostView from '@/views/FactoryOutpostView.vue'
  import FactoryMarketView from '@/views/FactoryMarketView.vue'
  import FactoryLaunchView from '@/views/FactoryLaunchView.vue'

  type BaseTab = 'factory' | 'tech' | 'combat' | 'outpost' | 'market' | 'launch'

  interface TabDefinition {
    key: BaseTab
    component: Component
  }

  const tabs: TabDefinition[] = [
    { key: 'factory', component: FactoryView },
    { key: 'tech', component: FactoryTechView },
    { key: 'combat', component: FactoryCombatView },
    { key: 'outpost', component: FactoryOutpostView },
    { key: 'market', component: FactoryMarketView },
    { key: 'launch', component: FactoryLaunchView }
  ]

  const route = useRoute()

  const activeTab = computed<BaseTab>(() => {
    const value = String(route.query.tab ?? 'factory')
    return tabs.some(tab => tab.key === value) ? (value as BaseTab) : 'factory'
  })

  const activeComponent = computed(() => tabs.find(tab => tab.key === activeTab.value)!.component)
</script>
