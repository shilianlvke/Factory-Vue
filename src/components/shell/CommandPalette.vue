<template>
  <Teleport to="body">
    <div v-if="ui.paletteOpen" class="app-palette-scrim" @click="ui.closePalette()">
      <section class="app-palette" role="dialog" aria-modal="true" aria-label="命令面板" @click.stop>
        <div class="app-palette-search">
          <Search />
          <input
            ref="inputRef"
            v-model="query"
            class="app-palette-input"
            type="text"
            placeholder="搜索页面、工具或动作…"
            aria-label="搜索命令"
            @keydown.down.prevent="move(1)"
            @keydown.up.prevent="move(-1)"
            @keydown.enter.prevent="runCurrent"
            @keydown.esc.prevent="ui.closePalette()"
          />
          <kbd class="app-kbd">Esc</kbd>
        </div>
        <div class="app-palette-list" role="listbox">
          <button
            v-for="(command, index) in filtered"
            :key="command.id"
            type="button"
            class="app-palette-item"
            :class="{ active: index === activeIndex }"
            role="option"
            :aria-selected="index === activeIndex"
            @mouseenter="activeIndex = index"
            @click="run(command)"
          >
            <component :is="command.icon" class="app-palette-ic" />
            <span class="app-palette-main">
              <b>{{ command.label }}</b>
              <span v-if="command.hint">{{ command.hint }}</span>
            </span>
            <kbd v-if="command.kbd" class="app-kbd">{{ command.kbd }}</kbd>
          </button>
          <p v-if="!filtered.length" class="app-palette-empty">没有匹配的命令</p>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
  import { computed, nextTick, ref, watch, type Component } from 'vue'
  import { useRouter } from 'vue-router'
  import { toast } from 'vue-sonner'
  import {
    Backpack, BookOpen, Compass, Globe2, Image as ImageIcon,
    LayoutDashboard, ListChecks, MessageCircle, Pause, Play, Search, Settings2, Store, Sun
  } from 'lucide-vue-next'
  import { useUiStore } from '@/stores/uiStore'
  import { usePrefsStore } from '@/stores/prefsStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useNetStore } from '@/stores/netStore'
  import { useGuide } from '@/composables/useGuide'
  import { BASE_TABS } from '@/config/nav'

  interface Command {
    id: string
    label: string
    hint?: string
    kbd?: string
    icon: Component
    run: () => void
  }

  const ui = useUiStore()
  const prefs = usePrefsStore()
  const gameStore = useGameStore()
  const netStore = useNetStore()
  const router = useRouter()
  const { isGuideRunning, hasRunningRecord, startGuide, resumeGuide } = useGuide()

  const query = ref('')
  const activeIndex = ref(0)
  const inputRef = ref<HTMLInputElement | null>(null)

  const commands = computed<Command[]>(() => {
    const list: Command[] = [
      { id: 'overview', label: '前往总览', hint: '当前目标、资源与生产概况', icon: LayoutDashboard, run: () => nav('/overview') },
      ...BASE_TABS.map(tab => ({
        id: `base-${tab.key}`,
        label: `基地 · ${tab.label}`,
        hint: '打开基地子页',
        icon: tab.icon,
        run: () => navBase(tab.key)
      })),
      { id: 'galaxy', label: '前往星图', hint: '恒星系 / 星区 / 银河', icon: Globe2, run: () => nav('/galaxy') },
      { id: 'settings', label: '打开设置', hint: '外观、背景、游戏与数据', icon: Settings2, kbd: 'Ctrl ,', run: () => ui.openSettings('appearance') },
      { id: 'appearance', label: '外观设置', hint: '主题、强调色、材质', icon: Sun, run: () => ui.openSettings('appearance') },
      { id: 'background', label: '背景设置', hint: '图片、纯色、幻灯片', icon: ImageIcon, run: () => ui.openSettings('background') },
      { id: 'statistics', label: '生产统计', icon: BookOpen, kbd: 'T', run: () => ui.openTool('statistics') },
      { id: 'equipment', label: '工程服装备', icon: Backpack, run: () => ui.openTool('equipment') },
      { id: 'progress', label: '进度', hint: '任务、成就、排行', icon: ListChecks, kbd: 'L', run: () => ui.openTool('progress') },
      { id: 'recipes', label: '配方图鉴', icon: Store, kbd: 'R', run: () => ui.openTool('recipes') },
      { id: 'theme', label: '切换主题', hint: `当前：${({ light: '浅色', dark: '深色', auto: '自动' })[prefs.saved.theme]}`, icon: Sun, run: () => prefs.cycleTheme() },
      {
        id: 'background-toggle',
        label: prefs.saved['background.enabled'] ? '关闭背景' : '开启背景',
        hint: '背景图片/纯色/幻灯片',
        icon: ImageIcon,
        run: () => prefs.toggleBackground()
      },
      {
        id: 'pause',
        label: gameStore.isPaused ? '继续游戏' : '暂停游戏',
        icon: gameStore.isPaused ? Play : Pause,
        run: () => { gameStore.isPaused = !gameStore.isPaused }
      },
      {
        id: 'guide',
        label: isGuideRunning.value || hasRunningRecord.value ? '继续新手引导' : '开始新手引导',
        icon: Compass,
        run: () => {
          if (isGuideRunning.value || hasRunningRecord.value) void resumeGuide()
          else void startGuide('restart')
        }
      }
    ]
    if (netStore.enabled) {
      list.push({ id: 'chat', label: '星际通讯', hint: '聊天与通讯录', icon: MessageCircle, run: () => ui.openTool('chat') })
    }
    return list
  })

  const filtered = computed(() => {
    const q = query.value.trim().toLowerCase()
    if (!q) return commands.value
    return commands.value.filter(command => `${command.label} ${command.hint || ''}`.toLowerCase().includes(q))
  })

  watch(filtered, () => { activeIndex.value = 0 })
  watch(() => ui.paletteOpen, async open => {
    if (!open) return
    query.value = ''
    activeIndex.value = 0
    await nextTick()
    inputRef.value?.focus()
  }, { immediate: true })

  function move(offset: number): void {
    if (!filtered.value.length) return
    activeIndex.value = (activeIndex.value + offset + filtered.value.length) % filtered.value.length
  }

  function runCurrent(): void {
    const command = filtered.value[activeIndex.value]
    if (command) run(command)
  }

  function run(command: Command): void {
    ui.closePalette()
    command.run()
  }

  function ensureReady(): boolean {
    if (gameStore.player.privacyAgreed) return true
    toast.info('请先在启动台同意隐私协议')
    void router.push('/')
    return false
  }

  function nav(path: string): void {
    if (!ensureReady()) return
    void router.push(path)
  }

  function navBase(tab: string): void {
    if (!ensureReady()) return
    void router.push({ path: '/base', query: { tab } })
  }
</script>

<style scoped>
  .app-palette-scrim {
    position: fixed;
    inset: 0;
    z-index: 260;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 12vh;
    background: var(--scrim);
    backdrop-filter: blur(2px);
  }

  .app-palette {
    width: min(620px, calc(100vw - 32px));
    max-height: min(520px, calc(100svh - 120px));
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-card);
    background: var(--pop-bg);
    box-shadow: var(--shadow-pop);
    backdrop-filter: var(--pop-blur);
  }

  .app-palette-search {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 11px 13px;
    border-bottom: 1px solid var(--line);
    color: var(--text-3);
  }

  .app-palette-search svg {
    width: 16px;
    height: 16px;
  }

  .app-palette-input {
    flex: 1;
    min-width: 0;
    height: 28px;
    border: 0;
    background: transparent;
    color: var(--text-1);
    font-size: var(--fs-13);
    outline: none;
  }

  .app-palette-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 6px;
  }

  .app-palette-item {
    width: 100%;
    min-height: 42px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 9px;
    border-radius: var(--r-nav);
    color: var(--text-2);
    text-align: left;
    cursor: pointer;
  }

  .app-palette-item.active {
    background: var(--accent-soft);
    color: var(--accent-ink);
  }

  .app-palette-ic {
    width: 17px;
    height: 17px;
    flex: none;
  }

  .app-palette-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .app-palette-main b {
    font-size: var(--fs-12);
    font-weight: 600;
  }

  .app-palette-main span {
    font-size: 10px;
    color: var(--text-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .app-palette-item.active .app-palette-main span {
    color: var(--accent-ink);
  }

  .app-palette-empty {
    padding: 20px;
    text-align: center;
    color: var(--text-2);
    font-size: var(--fs-12);
  }
</style>

