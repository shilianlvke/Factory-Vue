/* 游戏运行时：登录页只读取存档做展示，真正进入游戏后才创建世界、启动引擎与循环。 */

import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { toast } from 'vue-sonner'
import { useGameStore } from '@/stores/gameStore'
import { useUniverseStore } from '@/stores/universeStore'
import { useFactoryStore, bumpFactoryRevision } from '@/stores/factoryStore'
import { useNetStore } from '@/stores/netStore'
import { usePrefsStore } from '@/stores/prefsStore'
import { useFeedStore } from '@/stores/feedStore'
import { useLogStore } from '@/stores/logStore'
import { useI18n } from '@/composables/useI18n'
import { detectBrowserLocale, isLocale } from '@/locales'
import { useAppUpdate } from '@/composables/useAppUpdate'
import { createWorld } from '@/core/world'
import { createGameContext } from '@/core/context'
import { tick } from '@/core/engine'
import { createEngineContext } from '@/core/types'
import type { EngineContext, EngineEvent, World } from '@/core/types'
import { setGameRuntime } from '@/core/runtime'
import { markFactoryRaw } from '@/services/factoryState'
import { gameSessionActive, gameSessionMode } from '@/core/gameSession'
import { describeNetError } from '@/net/messages'
import { createFactoryAccount, normalizeFactoryAccount } from '@/logic/factory/account'
import { activeAchievementMap } from '@/logic/progression/runtime'
import * as playerBootstrap from '@/logic/playerBootstrap'
import * as planetLogic from '@/logic/planetLogic'
import type { PlanetVisualId } from '@/config/planetVisualIds'

export interface ArrivalLaunchConfig {
  playerName: string
  bio?: string
  avatarUrl?: string
  planetName: string
  visualId: PlanetVisualId
  position: { galaxy: number; system: number; position: number }
}

/**
 * 抵达协议 → 单机世界的交接参数。
 *
 * 只在“首次建号且没有本地存档”时消费；已有存档继续使用原母星，
 * 不会被新档案覆盖。
 */
let pendingArrivalLaunch: ArrivalLaunchConfig | null = null

export function configureArrivalLaunch(config: ArrivalLaunchConfig | null): void {
  pendingArrivalLaunch = config
}

export function consumeArrivalLaunch(): ArrivalLaunchConfig | null {
  const config = pendingArrivalLaunch
  pendingArrivalLaunch = null
  return config
}

export function useGameRuntime(): void {
  const gameStore = useGameStore()
  const universeStore = useUniverseStore()
  const factoryStore = useFactoryStore()
  const netStore = useNetStore()
  const prefsStore = usePrefsStore()
  const feed = useFeedStore()
  const log = useLogStore()
  const { t } = useI18n()
  const appUpdate = useAppUpdate()
  const route = useRoute()

  const gameLoop = ref<ReturnType<typeof setInterval> | null>(null)
  const konamiCleanup = ref<(() => void) | null>(null)
  let visibilityAttached = false
  let started = false

  /** 世界与上下文只在进入游戏后存在 */
  let world: World | null = null
  let engineContext: EngineContext | null = null
  let isTicking = false

  const notificationEnabled = (key: 'browser' | 'inApp' | 'suppressInFocus') => {
    return prefsStore.saved[`notification.${key}`] !== false
  }
  const notificationType = (key: 'construction' | 'research' | 'unlock') => {
    return prefsStore.saved[`notification.types.${key}`] !== false
  }

  const handleUnlockNotification = (
    items: Array<{ type: 'building' | 'technology'; id: string; name: string }>
  ): void => {
    if (!notificationEnabled('browser') && !notificationEnabled('inApp')) return
    if (!notificationType('unlock')) return
    items.forEach(item => {
      const title = t('notifications.newUnlock')
      const typeLabel = item.type === 'building' ? t('notifications.building') : t('notifications.technology')
      const body = `${typeLabel}: ${item.name}`
      if (notificationEnabled('browser') && 'Notification' in window && Notification.permission === 'granted') {
        const suppress = notificationEnabled('suppressInFocus') && document.hasFocus()
        if (!suppress) new Notification(title, { body })
      }
      if (notificationEnabled('inApp')) toast.info(title, { description: body })
    })
  }

  const handleEngineEvent = (event: EngineEvent): void => {
    switch (event.kind) {
      case 'unlocks': {
        handleUnlockNotification(event.items)
        event.items.forEach(item => {
          feed.addEvent({
            kind: 'info',
            title: t('notifications.newUnlock'),
            desc: `${item.type === 'building' ? t('notifications.building') : t('notifications.technology')}: ${item.name}`,
            category: item.type === 'building' ? 'production' : 'tech',
            target: { path: '/base', query: { tab: item.type === 'building' ? 'factory' : 'tech' } }
          })
        })
        break
      }
      case 'toast': {
        const message = t(event.messageKey, event.messageParams)
        const description = event.descriptionKey ? t(event.descriptionKey, event.descriptionParams) : undefined
        const options = description ? { description } : undefined
        if (event.variant === 'success') toast.success(message, options)
        else if (event.variant === 'error') toast.error(message, options)
        else if (event.variant === 'warning') toast.warning(message, options)
        else toast.info(message, options)
        feed.addEvent({
          kind:
            event.variant === 'success'
              ? 'ok'
              : event.variant === 'error'
                ? 'err'
                : event.variant === 'warning'
                  ? 'warn'
                  : 'info',
          title: message,
          desc: description || '',
          category: 'system'
        })
        break
      }
      case 'achievement': {
        const tierName = t(`achievements.tiers.${event.tier}`)
        const achievementName = t(`achievements.names.${event.id}`)
        toast.success(t('achievements.unlocked'), { description: `${achievementName} (${tierName})` })
        feed.addEvent({
          kind: 'ok',
          title: t('achievements.unlocked'),
          desc: `${achievementName} (${tierName})`,
          category: 'system',
          target: { path: '/overview' }
        })
        log.log('ok', `成就达成：${achievementName}`)
        break
      }
      case 'factoryMaterials': {
        const summary = Object.entries(event.materials)
          .map(([id, n]) => `${id} ×${n}`)
          .join('、')
        toast.success(t('galaxyMap.poiReward'), { description: summary })
        feed.addEvent({
          kind: 'ok',
          title: t('galaxyMap.poiReward'),
          desc: summary,
          category: 'production'
        })
        break
      }
    }
  }

  const syncWorldFromStores = (): void => {
    if (!world) return
    world.player = gameStore.player
    world.locale = gameStore.locale
    world.gameSpeed = gameStore.gameSpeed
  }

  const maybeAutoWave = (): void => {
    if (!gameSessionActive.value) return
    if (gameStore.isPaused) return
    const intervalMinutes = Math.max(1, Math.min(1440, Number(gameStore.autoWaveIntervalMinutes) || 30))
    const now = Date.now()
    if (!gameStore.lastAutoWaveAt) {
      gameStore.lastAutoWaveAt = now
      return
    }
    if (now - gameStore.lastAutoWaveAt < intervalMinutes * 60_000) return
    if (factoryStore.wave.battle && !factoryStore.wave.battle.finished) return
    const wave = factoryStore.nextAutoWave()
    if (wave == null) {
      gameStore.lastAutoWaveAt = now
      return
    }
    gameStore.lastAutoWaveAt = now
    if (factoryStore.startWave(wave)) {
      toast.warning(t('settings.autoWaveAttack', { wave }))
      feed.addEvent({
        kind: 'warn',
        title: t('settings.autoWaveAttack', { wave }),
        category: 'combat',
        target: { path: '/base', query: { tab: 'combat' } }
      })
    }
  }

  const updateGame = async (): Promise<void> => {
    if (!world || !engineContext) return
    // 登录页是主菜单/暂停菜单：世界留在内存里，但不再跑 tick，
    // 避免后台工厂模拟和登录页的 60fps 星空动画抢主线程造成卡顿。
    if (route.path === '/') return
    maybeAutoWave()
    if (netStore.enabled) {
      gameStore.gameTime = Date.now()
      return
    }
    if (gameStore.isPaused || isTicking) return
    isTicking = true
    try {
      const now = Date.now()
      gameStore.gameTime = now
      syncWorldFromStores()
      await tick(world, engineContext, now, 1)
      bumpFactoryRevision()
      factoryStore.touchActivity()
    } finally {
      isTicking = false
    }
  }

  const startGameLoop = (): void => {
    if (!gameSessionActive.value || gameStore.isPaused || route.path === '/') return
    if (gameLoop.value) clearInterval(gameLoop.value)
    gameLoop.value = setInterval(() => {
      void updateGame()
    }, 1000)
  }

  const stopGameLoop = (): void => {
    if (gameLoop.value) {
      clearInterval(gameLoop.value)
      gameLoop.value = null
    }
  }

  const setupKonamiCode = (): (() => void) => {
    const konamiCode = [
      'ArrowUp',
      'ArrowUp',
      'ArrowDown',
      'ArrowDown',
      'ArrowLeft',
      'ArrowLeft',
      'ArrowRight',
      'ArrowRight',
      'b',
      'a'
    ]
    let konamiIndex = 0
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (gameStore.player.isGMEnabled) return
      if (netStore.enabled) return
      const key = event.key.toLowerCase()
      if (key === konamiCode[konamiIndex] || event.key === konamiCode[konamiIndex]) {
        konamiIndex += 1
        if (konamiIndex === konamiCode.length) {
          gameStore.player.isGMEnabled = true
          toast.success(t('common.gmModeActivated'))
          konamiIndex = 0
        }
      } else {
        konamiIndex = 0
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }

  /** 单机：首次进入时创建初始存档（登录页不执行） */
  const initGame = (): void => {
    if (netStore.enabled) return
    const shouldInit = playerBootstrap.needsPlayerInit(gameStore.player.planets)
    if (!shouldInit) {
      consumeArrivalLaunch()
      normalizeFactoryAccount(gameStore.player.factory)
      return
    }
    const agreed = gameStore.player.privacyAgreed
    gameStore.player = playerBootstrap.initializePlayer(gameStore.player.id, t('common.playerName'))
    // initializePlayer 会重建 Player 对象，保留登录页刚记录的隐私协议同意状态，
    // 否则路由守卫会把刚点下“同意并开始”的玩家又送回登录页。
    if (agreed) gameStore.player.privacyAgreed = true
    const launch = consumeArrivalLaunch()
    if (launch) {
      gameStore.player.name = launch.playerName
      gameStore.player.profile = {
        bio: launch.bio || '',
        avatarUrl: launch.avatarUrl || ''
      }
    }
    const initialPlanet = planetLogic.createInitialPlanet(
      gameStore.player.id,
      launch?.planetName || t('planet.homePlanet'),
      launch ? { visualId: launch.visualId, position: launch.position } : {}
    )
    gameStore.player.planets = [initialPlanet]
    gameStore.currentPlanetId = initialPlanet.id
  }

  const handleVisibilityChange = (): void => {
    if (!gameSessionActive.value) return
    if (route.path === '/') return
    if (document.visibilityState === 'visible' && !netStore.enabled) void factoryStore.checkOffline()
  }

  /** 进入游戏后真正启动：创建世界、注入运行时、跑 tick */
  const startRuntime = (): void => {
    if (started) return
    started = true
    try {
      // 进入游戏才补全存档结构，避免登录页读写存档
      if (!gameStore.player.factory) gameStore.player.factory = createFactoryAccount()
      markFactoryRaw()
      normalizeFactoryAccount(gameStore.player.factory)
      // 单机先把初始存档补齐，保证世界与首屏拿到的是同一个 player
      initGame()
      markFactoryRaw()
      world = createWorld({
        player: gameStore.player,
        planets: universeStore.planets,
        debrisFields: universeStore.debrisFields,
        locale: gameStore.locale,
        gameSpeed: gameStore.gameSpeed,
        context: createGameContext()
      })
      engineContext = createEngineContext({ t, emit: handleEngineEvent })
      setGameRuntime({ world, ctx: engineContext, sync: syncWorldFromStores, changed: bumpFactoryRevision })

      netStore.setHandlers({
        onEvent: handleEngineEvent,
        onReject: reason => toast.error(t(reason ?? 'errors.unknown')),
        onError: message => toast.error(describeNetError(message, t, netStore.serverUrl))
      })

      if (!netStore.enabled) void factoryStore.checkOffline()

      document.addEventListener('visibilitychange', handleVisibilityChange)
      visibilityAttached = true
      startGameLoop()
      konamiCleanup.value = setupKonamiCode()
      log.log('info', `游戏运行时已启动（${gameSessionMode.value === 'online' ? '联机' : '单机'}）`)
      feed.addEvent({
        kind: 'info',
        title: '指挥终端已就绪',
        desc: '欢迎回来，指挥官。',
        category: 'system',
        target: { path: '/overview' }
      })
    } catch (error) {
      console.error('Error during game initialization:', error)
      log.log('err', `初始化失败：${String(error)}`)
      startGameLoop()
      appUpdate.start()
    }
  }

  /** 退出登录：停掉循环、注销运行时；下次进入会重新创建世界 */
  const stopRuntime = (): void => {
    if (!started) return
    started = false
    stopGameLoop()
    if (konamiCleanup.value) {
      konamiCleanup.value()
      konamiCleanup.value = null
    }
    if (visibilityAttached) {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      visibilityAttached = false
    }
    setGameRuntime(null)
    world = null
    engineContext = null
  }

  watch(
    () => gameStore.isPaused,
    paused => {
      if (!gameSessionActive.value) return
      if (paused) stopGameLoop()
      else startGameLoop()
    }
  )

  // 回到主菜单（登录页）时暂停本地 tick 和服务端增量补丁；
  // 再进游戏自动恢复，并向服务端要一份新快照。
  // 世界、联机连接和当前存档都保留，属于“暂停菜单”而不是退出。
  watch(
    () => route.path,
    path => {
      if (!started) return
      if (path === '/') {
        stopGameLoop()
        netStore.pausePatches()
      } else {
        netStore.resumePatches()
        startGameLoop()
      }
    }
  )

  watch(
    () => factoryStore.market.notices?.length ?? 0,
    (next, previous) => {
      if (!gameSessionActive.value) return
      if (next <= previous) return
      const notice = factoryStore.market.notices?.[next - 1]
      if (!notice) return
      toast.warning(notice.text)
      feed.addEvent({
        kind: 'warn',
        title: '市场提示',
        desc: notice.text,
        category: 'market',
        target: { path: '/base', query: { tab: 'market' } }
      })
    }
  )

  watch(
    () => factoryStore.achievements.length,
    (next, previous) => {
      if (!gameSessionActive.value) return
      if (next <= previous) return
      for (const id of factoryStore.achievements.slice(previous)) {
        const achievement = activeAchievementMap().get(id)
        if (!achievement) continue
        toast.success(`成就达成：${achievement.name}`, { description: '奖励已发放' })
        feed.addEvent({
          kind: 'ok',
          title: `成就达成：${achievement.name}`,
          desc: '奖励已发放',
          category: 'system',
          target: { path: '/overview' }
        })
      }
    }
  )

  watch(
    () => factoryStore.campaignReady.length,
    (next, previous) => {
      if (!gameSessionActive.value) return
      if (next > previous) toast.info(`有 ${next} 个任务可以领取奖励`)
    }
  )

  // 门禁打开（点击继续单机 / 连接成功 / 进入游戏）后才启动运行时；退出登录则停掉
  watch(
    gameSessionActive,
    active => {
      if (active) startRuntime()
      else stopRuntime()
    },
    { flush: 'sync' }
  )
  if (gameSessionActive.value) startRuntime()

  onMounted(() => {
    // 已有用户选择优先；否则按浏览器语言初始化，可随时在显示设置中切换。
    let saved: string | null = null
    try {
      saved = localStorage.getItem('factory.locale')
    } catch {
      saved = null
    }
    gameStore.locale = isLocale(saved) ? saved : detectBrowserLocale()
    // 更新检查不属于游戏内容，登录页也可以进行
    appUpdate.start()
  })

  onUnmounted(() => {
    stopRuntime()
    appUpdate.stop()
  })
}
