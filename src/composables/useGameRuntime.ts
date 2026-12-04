/* 游戏运行时：从 App.vue 抽出的引擎、循环、联机与通知逻辑。 */

import { onMounted, onUnmounted, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { useGameStore } from '@/stores/gameStore'
import { useUniverseStore } from '@/stores/universeStore'
import { useFactoryStore } from '@/stores/factoryStore'
import { useNetStore } from '@/stores/netStore'
import { usePrefsStore } from '@/stores/prefsStore'
import { useFeedStore } from '@/stores/feedStore'
import { useLogStore } from '@/stores/logStore'
import { useI18n } from '@/composables/useI18n'
import { useGameConfig } from '@/composables/useGameConfig'
import { useAppUpdate } from '@/composables/useAppUpdate'
import { createWorld } from '@/core/world'
import { tick } from '@/core/engine'
import { createEngineContext } from '@/core/types'
import type { EngineEvent } from '@/core/types'
import { setGameRuntime } from '@/core/runtime'
import { describeNetError } from '@/net/messages'
import { createFactoryAccount, normalizeFactoryAccount } from '@/logic/factory/account'
import { ACHIEVEMENT_MAP } from '@/config/factory/achievements'
import * as gameLogic from '@/logic/gameLogic'
import * as planetLogic from '@/logic/planetLogic'
import type { BuildingType, TechnologyType } from '@/types/game'

export function useGameRuntime(): void {
  const gameStore = useGameStore()
  const universeStore = useUniverseStore()
  const factoryStore = useFactoryStore()
  const netStore = useNetStore()
  const prefsStore = usePrefsStore()
  const feed = useFeedStore()
  const log = useLogStore()
  const { t } = useI18n()
  const { BUILDINGS, TECHNOLOGIES } = useGameConfig()
  const appUpdate = useAppUpdate()

  if (!gameStore.player.factory) gameStore.player.factory = createFactoryAccount()
  normalizeFactoryAccount(gameStore.player.factory)

  const gameLoop = ref<ReturnType<typeof setInterval> | null>(null)
  const konamiCleanup = ref<(() => void) | null>(null)

  const notificationEnabled = (key: 'browser' | 'inApp' | 'suppressInFocus') => {
    return prefsStore.saved[`notification.${key}`] !== false
  }
  const notificationType = (key: 'construction' | 'research' | 'unlock') => {
    return prefsStore.saved[`notification.types.${key}`] !== false
  }

  const handleNotification = (type: string, itemType: string, level?: number): void => {
    if (!notificationEnabled('browser') && !notificationEnabled('inApp')) return
    let typeKey: 'construction' | 'research'
    let title = ''
    let body = ''
    if (type === 'building') {
      typeKey = 'construction'
      const buildingType = itemType as BuildingType
      const name = BUILDINGS.value[buildingType]?.name || itemType
      title = t('notifications.constructionComplete')
      body = `${name} Lv ${level}`
    } else if (type === 'technology') {
      typeKey = 'research'
      const technologyType = itemType as TechnologyType
      const name = TECHNOLOGIES.value[technologyType]?.name || itemType
      title = t('notifications.researchComplete')
      body = `${name} Lv ${level}`
    } else {
      return
    }
    if (!notificationType(typeKey)) return
    if (notificationEnabled('browser') && 'Notification' in window && Notification.permission === 'granted') {
      const suppress = notificationEnabled('suppressInFocus') && document.hasFocus()
      if (!suppress) new Notification(title, { body })
    }
    if (notificationEnabled('inApp')) toast.success(title, { description: body })
  }

  const handleUnlockNotification = (items: Array<{ type: 'building' | 'technology'; id: string; name: string }>): void => {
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
      case 'queueComplete': {
        handleNotification(event.category, event.itemType, event.level)
        const isBuilding = event.category === 'building'
        feed.addEvent({
          kind: 'ok',
          title: t(isBuilding ? 'notifications.constructionComplete' : 'notifications.researchComplete'),
          desc: `${event.itemType} Lv ${event.level ?? 1}`,
          category: isBuilding ? 'production' : 'tech',
          target: { path: '/base', query: { tab: isBuilding ? 'factory' : 'tech' } }
        })
        log.log('ok', `${isBuilding ? '建造' : '研究'}完成：${event.itemType} Lv ${event.level ?? 1}`)
        break
      }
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
          kind: event.variant === 'success' ? 'ok' : event.variant === 'error' ? 'err' : event.variant === 'warning' ? 'warn' : 'info',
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
        const summary = Object.entries(event.materials).map(([id, n]) => `${id} ×${n}`).join('、')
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
    world.player = gameStore.player
    world.locale = gameStore.locale
    world.gameSpeed = gameStore.gameSpeed
  }

  const world = createWorld({
    player: gameStore.player,
    planets: universeStore.planets,
    debrisFields: universeStore.debrisFields,
    locale: gameStore.locale,
    gameSpeed: gameStore.gameSpeed
  })
  const engineContext = createEngineContext({ t, emit: handleEngineEvent })
  setGameRuntime({ world, ctx: engineContext, sync: syncWorldFromStores })

  netStore.setHandlers({
    onEvent: handleEngineEvent,
    onReject: reason => toast.error(t(reason ?? 'errors.unknown')),
    onError: message => toast.error(describeNetError(message, t, netStore.serverUrl))
  })

  let isTicking = false

  const maybeAutoWave = (): void => {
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
      factoryStore.touchActivity()
    } finally {
      isTicking = false
    }
  }

  const startGameLoop = (): void => {
    if (gameStore.isPaused) return
    if (gameLoop.value) clearInterval(gameLoop.value)
    gameLoop.value = setInterval(() => { void updateGame() }, 1000)
  }

  const stopGameLoop = (): void => {
    if (gameLoop.value) {
      clearInterval(gameLoop.value)
      gameLoop.value = null
    }
  }

  const setupKonamiCode = (): (() => void) => {
    const konamiCode = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowRight', 'ArrowRight', 'b', 'a']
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

  const initGame = async (): Promise<void> => {
    if (netStore.enabled) return
    const shouldInit = gameLogic.shouldInitializeGame(gameStore.player.planets)
    if (!shouldInit) {
      normalizeFactoryAccount(gameStore.player.factory)
      return
    }
    gameStore.isUnstartedLocalGame = true
    gameStore.player = gameLogic.initializePlayer(gameStore.player.id, t('common.playerName'))
    const initialPlanet = planetLogic.createInitialPlanet(gameStore.player.id, t('planet.homePlanet'))
    gameStore.player.planets = [initialPlanet]
    gameStore.currentPlanetId = initialPlanet.id
  }

  const handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible' && !netStore.enabled) factoryStore.checkOffline()
  }

  watch(() => gameStore.isPaused, paused => {
    if (paused) stopGameLoop()
    else startGameLoop()
  })

  watch(
    () => factoryStore.market.notices?.length ?? 0,
    (next, previous) => {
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
      if (next <= previous) return
      for (const id of factoryStore.achievements.slice(previous)) {
        const achievement = ACHIEVEMENT_MAP[id]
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
      if (next > previous) toast.info(`有 ${next} 个任务可以领取奖励`)
    }
  )

  onMounted(async () => {
    try {
      gameStore.locale = 'zh-CN'
      const online = netStore.init()
      if (!online) await initGame()
      if (!netStore.enabled) factoryStore.checkOffline()
      document.addEventListener('visibilitychange', handleVisibilityChange)
      startGameLoop()
      appUpdate.start()
      konamiCleanup.value = setupKonamiCode()
      log.log('info', '游戏运行时已启动')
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
  })

  onUnmounted(() => {
    if (gameLoop.value) clearInterval(gameLoop.value)
    if (konamiCleanup.value) konamiCleanup.value()
    appUpdate.stop()
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  })
}
