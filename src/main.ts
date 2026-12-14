import { createApp, watch } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import './style.css'
import './styles/shell/tokens.css'
import './styles/shell/tailwind-bridge.css'
import './styles/shell/shell.css'
import App from './App.vue'
import router from './router'
import { gameSessionMode } from './core/gameSession'
import { hasLocalSave, useGameStore } from './stores/gameStore'
import { bindFactoryGameStore } from './stores/factoryStore'
import { useNetStore } from './stores/netStore'
import { usePrefsStore } from './stores/prefsStore'
import { useProfileStore } from './stores/profileStore'
import { useUiStore } from './stores/uiStore'
import { setupBackgroundRuntime } from './features/background/runtime'
import { initSaveStorage } from './services/saveStorage'
import { loadLocalGame, setupGamePersistence } from './services/gamePersistence'
import { bootstrapBrowserContent, installedPluginPackages } from './content/loaderBrowser'
import { setActiveContent } from './content/active'
import { getActiveContent } from './content/active'
import { provideContent } from './content/vue'
import { loadBuiltinPlugin } from './plugins/loaderBrowser'
import { PluginSupervisor } from './plugins/supervisor'
import { setActivePlugins } from './plugins/active'
import { readDisabledPlugins } from './plugins/preferences'
import { createBrowserSandbox } from './plugins/sandbox/browser'

const app = createApp(App)
const pinia = createPinia()

pinia.use(piniaPluginPersistedstate)

app.use(pinia)
app.use(router)
setActivePinia(pinia)

// 存档层初始化（IndexedDB 预载）必须在挂载前完成：
// 这样 Pinia 的持久化插件仍能同步水合，不会出现"先渲染默认状态再被覆盖"的闪烁。
initSaveStorage()
void (async () => {
  try {
    const builtin = await loadBuiltinPlugin()
    const activeContent = await bootstrapBrowserContent(builtin ? [builtin.bundle] : [])
    setActiveContent(activeContent)
    const packages = builtin ? [builtin.plugin, ...(await installedPluginPackages())] : await installedPluginPackages()
    const supervisor = await PluginSupervisor.create(packages, {
      content: activeContent,
      gameVersion: '2.0.0',
      source: 'browser',
      disabledPlugins: readDisabledPlugins(),
      // 单机默认保留旧存档内容；官方服务端默认 strict。需要彻底隔离时显式切 strict。
      contentPolicy: 'compat',
      sandboxFactory: () => createBrowserSandbox()
    })
    setActivePlugins(supervisor)
    const errors = supervisor.errorsList()
    if (errors.length) console.warn('[plugin] 部分插件未加载', errors)
    provideContent(app, activeContent)
  } catch (error) {
    console.error('[content] 内容包初始化失败，使用 core', error)
    provideContent(app, getActiveContent())
  }
  try {
    await initSaveStorage()
  } catch (error) {
    console.error('[save] 存档层初始化失败，回退到 localStorage', error)
  }
  const gameStore = useGameStore(pinia)
  bindFactoryGameStore(gameStore)
  // 只预载当前登录账号自己的存档；没有本地登录会话时不提前读取任何存档
  const { accountSession } = await import('./features/arrival/app/state')
  const sessionAccount = accountSession()
  if (sessionAccount) {
    loadLocalGame(gameStore, undefined, {
      callsign: sessionAccount.callsign,
      email: sessionAccount.email
    })
  }
  hasLocalSave.value = !gameStore.isUnstartedLocalGame && gameStore.player.planets.length > 0
  // 恢复联机配置但不自动连接：登录页必须由用户点击后才加载游戏
  const netStore = useNetStore(pinia)
  netStore.init()
  // 本机资料 ↔ 联机账号关联：账号登录/改名后同步资料缓存
  const profile = useProfileStore(pinia)
  profile.init()
  watch(
    () =>
      [
        netStore.account?.id,
        netStore.account?.name,
        netStore.account?.profile.displayName,
        netStore.account?.profile.bio,
        netStore.account?.profile.avatarUrl
      ] as const,
    () => {
      if (!netStore.enabled || !netStore.account) return
      profile.syncFromAccount()
      profile.syncAccountLink(netStore.account.id, netStore.account.name)
    },
    { immediate: true }
  )
  // 单机每 10 秒节流保存；联机进度由服务端负责，不写本地单机存档
  setupGamePersistence(gameStore, () => !netStore.enabled && gameSessionMode.value === 'single')
  const prefs = usePrefsStore(pinia)
  prefs.init()
  const ui = useUiStore(pinia)
  ui.initMedia()
  setupBackgroundRuntime()
  app.mount('#app')
})()
