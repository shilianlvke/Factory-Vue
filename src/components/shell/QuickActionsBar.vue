<template>
  <section class="app-topdrawer" :hidden="!ui.topOpen" :inert="!ui.topOpen" aria-label="快捷操作">
    <div class="app-hd-head">
      <Zap :size="14" />
      快捷操作
      <span class="sp" />
      <button type="button" class="app-tb-btn" aria-label="收起快捷操作" @click="ui.toggleTop()">
        <X :size="14" />
      </button>
    </div>
    <div class="app-quick-row">
      <button type="button" class="app-quick-act" @click="togglePause">
        <Play v-if="gameStore.isPaused" :size="14" />
        <Pause v-else :size="14" />
        {{ gameStore.isPaused ? '继续' : '暂停' }}
      </button>
      <button type="button" class="app-quick-act" @click="cycleSpeed">
        <Gauge :size="14" />
        速度 x{{ gameStore.gameSpeed }}
      </button>
      <button type="button" class="app-quick-act" @click="prefs.cycleTheme()">
        <Sun v-if="prefs.saved.theme === 'dark'" :size="14" />
        <Moon v-else-if="prefs.saved.theme === 'light'" :size="14" />
        <Laptop v-else :size="14" />
        主题：{{ themeLabel }}
      </button>
      <button type="button" class="app-quick-act" @click="toggleBackground">
        <ImageIcon :size="14" />
        背景：{{ prefs.saved['background.enabled'] ? '开' : '关' }}
      </button>
      <button type="button" class="app-quick-act" @click="autoWave">
        <Swords :size="14" />
        自动锈群
      </button>
      <button type="button" class="app-quick-act" @click="handleGuide">
        <Compass :size="14" />
        {{ guideLabel }}
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { toast } from 'vue-sonner'
  import { Compass, Gauge, Image as ImageIcon, Laptop, Moon, Pause, Play, Sun, Swords, X, Zap } from 'lucide-vue-next'
  import { useUiStore } from '@/stores/uiStore'
  import { usePrefsStore } from '@/stores/prefsStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useGuide } from '@/composables/useGuide'

  const ui = useUiStore()
  const prefs = usePrefsStore()
  const gameStore = useGameStore()
  const factoryStore = useFactoryStore()
  const { isGuideRunning, hasRunningRecord, startGuide, resumeGuide } = useGuide()

  const themeLabel = computed(() => ({ light: '浅色', dark: '深色', auto: '自动' })[prefs.saved.theme])
  const guideLabel = computed(() => (isGuideRunning.value || hasRunningRecord.value ? '继续引导' : '新手引导'))

  function togglePause(): void {
    gameStore.isPaused = !gameStore.isPaused
  }

  function cycleSpeed(): void {
    const order = [1, 2, 4]
    const next = order[(order.indexOf(gameStore.gameSpeed) + 1) % order.length] || 1
    gameStore.gameSpeed = next
  }

  function toggleBackground(): void {
    prefs.toggleBackground()
    toast.info(prefs.saved['background.enabled'] ? '背景已开启' : '背景已关闭')
  }

  function autoWave(): void {
    const wave = factoryStore.nextAutoWave()
    if (wave == null) {
      toast.info('当前没有可自动执行的波次')
      return
    }
    if (factoryStore.startWave(wave)) toast.warning(`自动锈群攻击：第 ${wave} 波`)
    else toast.error('波次启动失败')
    ui.toggleTop()
  }

  function handleGuide(): void {
    if (isGuideRunning.value || hasRunningRecord.value) void resumeGuide()
    else void startGuide('restart')
    ui.toggleTop()
  }
</script>
