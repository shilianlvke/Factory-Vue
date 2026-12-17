/**
 * 联机状态 Store
 *
 * 职责：
 * - 管理连接参数（服务器地址 / 昵称 / 令牌），独立持久化到 localStorage，
 *   不污染单机存档；
 * - 连接时备份本地存档，退出联机时可一键恢复；
 * - 把服务端下发的 snapshot / patch 应用到其它 store；
 * - 把 UI 的 dispatchCommand 接到 WebSocket 上。
 */
import { defineStore } from 'pinia'
import { APP_ID } from '@/config/brand'
import { applyModSync, collectLocalModState, fetchModManifest, type ModSyncPlan, planModSync } from '@/content/modSync'
import type { CommandResult, GameCommand } from '@/core/commands'
import { enterGameSession, leaveGameSession } from '@/core/gameSession'
import type {
  AccountProfile,
  AccountResultMessage,
  AccountSummary,
  PlayerPublicProfile,
  ScanMessage,
  ServerInfo,
  ServerPatch,
  SnapshotMessage,
  WelcomeMessage,
  WorldSnapshot
} from '@/core/protocol'
import { setOnlineTransport } from '@/core/runtime'
import type { EngineEvent } from '@/core/types'
import { recordOnlinePower, resetOnlinePowerHistory } from '@/logic/factory/statsHistory'
import { resetActiveProgressionCatalog, setActiveProgressionCatalog } from '@/logic/progression/runtime'
import { applyPatch, applySnapshot } from '@/net/apply'
import type { NetStatus } from '@/net/onlineClient'
import { OnlineClient } from '@/net/onlineClient'
import { markFactoryRaw } from '@/services/factoryState'
import { saveStorage } from '@/services/saveStorage'
import type { FleetMission, Player } from '@/types/game'
import { bumpFactoryRevision } from './factoryStore'
import { useGameStore } from './gameStore'
import { useUniverseStore } from './universeStore'

/** 联机配置的独立存储键（与单机存档完全分开） */
export const NET_STORAGE_KEY = `${APP_ID}-online`
/** 连接时备份单机存档，退出联机时恢复 */
const BACKUP_PREFIX = `${APP_ID}-local-backup:`
const LOCAL_SAVE_KEYS = [APP_ID, `${APP_ID}-universe`]

/**
 * 只属于本地客户的玩家字段：连接/重连时不应被服务端数据覆盖
 * （主题、引导、隐私协议等偏好属于本机）
 */
const LOCAL_PLAYER_FIELDS = [
  'privacyAgreed',
  'hintsEnabled',
  'dismissedHints',
  'backgroundEnabled',
  'tutorialProgress'
] as const

interface NetSettings {
  enabled: boolean
  serverUrl: string
  name: string
  token: string
  /** 令牌所属的账号昵称（用于判断令牌是否适用于当前输入的昵称） */
  accountName: string
}

/**
 * 默认服务器地址
 *
 * - 生产环境：始终使用当前页面的同源地址。
 *   这样经过 Lucky / nginx / SakuraFrp 等反向代理、且外部端口不是 25122 时，
 *   会自动得到 `wss://当前域名:当前端口/ws`，而不是错误地连到 25122。
 * - Vite 开发环境：前端在 25121，后端在 25122，仍然指向当前主机的 25122。
 * - Electron file://：回退到本机 25122。
 */
export const defaultServerUrl = (): string => {
  if (typeof location === 'undefined') return 'ws://localhost:25122/ws'
  if (location.protocol === 'file:') return 'ws://localhost:25122/ws'

  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  // server smoke / 纯 Node 类型检查没有 vite/client 的 ImportMeta 扩展，做一次安全读取
  const viteEnv = (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env
  if (viteEnv?.DEV) {
    return `${protocol}//${location.hostname}:25122/ws`
  }
  return `${protocol}//${location.host}/ws`
}

/**
 * 联机登录令牌单独存放（IndexedDB 优先），不再写入 localStorage 的联机设置。
 */
export const TOKEN_STORAGE_KEY = `${APP_ID}-net-token-v1`

const readPersistedToken = (): string => {
  try {
    return saveStorage.getItem(TOKEN_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

const persistToken = (token: string): void => {
  try {
    if (token) saveStorage.setItem(TOKEN_STORAGE_KEY, token)
    else saveStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    // ignore
  }
}

const readSettings = (): NetSettings => {
  const fallback: NetSettings = { enabled: false, serverUrl: defaultServerUrl(), name: '', token: '', accountName: '' }
  if (typeof localStorage === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(NET_STORAGE_KEY)
    if (!raw) return { ...fallback, token: readPersistedToken() }
    const parsed = JSON.parse(raw) as Partial<NetSettings>
    return {
      enabled: parsed.enabled === true,
      serverUrl: parsed.serverUrl || fallback.serverUrl,
      name: parsed.name ?? '',
      token: readPersistedToken(),
      accountName: parsed.accountName ?? ''
    }
  } catch {
    return { ...fallback, token: readPersistedToken() }
  }
}

const writeSettings = (settings: NetSettings): void => {
  try {
    const persisted: Omit<NetSettings, 'token'> = {
      enabled: settings.enabled,
      serverUrl: settings.serverUrl,
      name: settings.name,
      accountName: settings.accountName
    }
    localStorage.setItem(NET_STORAGE_KEY, JSON.stringify(persisted))
    persistToken(settings.token)
  } catch {
    // 隐私模式/配额不足时忽略
  }
}

/** 备份当前单机存档（已存在则保留最早的一份） */
const backupLocalSave = (): void => {
  try {
    for (const key of LOCAL_SAVE_KEYS) {
      const backupKey = `${BACKUP_PREFIX}${key}`
      if (saveStorage.getItem(backupKey) !== null) continue
      const value = saveStorage.getItem(key)
      if (value !== null) saveStorage.setItem(backupKey, value)
    }
  } catch {
    // ignore
  }
}

/** 恢复单机存档（返回是否真的恢复了内容） */
const restoreLocalSave = (): boolean => {
  let restored = false
  try {
    for (const key of LOCAL_SAVE_KEYS) {
      const value = saveStorage.getItem(`${BACKUP_PREFIX}${key}`)
      if (value === null) continue
      saveStorage.setItem(key, value)
      restored = true
    }
  } catch {
    // ignore
  }
  return restored
}

/* ------------------------- 模块级（非响应式）资源 ------------------------- */

let client: OnlineClient | null = null
/** 回到主菜单后抑制令牌回写：保留当前连接，但刷新后必须重新输密码 */
let suppressTokenPersist = false
let eventHandler: ((event: EngineEvent) => void) | null = null
let rejectHandler: ((reason?: string) => void) | null = null
let errorHandler: ((message: string) => void) | null = null

interface ScanWaiter {
  after: number
  resolve: (fleets: FleetMission[]) => void
  timer: ReturnType<typeof setTimeout>
}

let scanWaiters: ScanWaiter[] = []

export const useNetStore = defineStore('net', {
  state: () => {
    const settings = readSettings()
    return {
      /** 是否处于联机模式（持久化） */
      enabled: settings.enabled,
      serverUrl: settings.serverUrl,
      name: settings.name,
      token: settings.token,
      /** 令牌所属账号昵称 */
      accountName: settings.accountName,
      /** 密码（只存在于内存，不落盘） */
      password: '',
      /** 统一账号邮箱（只存在于内存；用于首次注册/换设备登录） */
      email: '',
      /** 注册邮箱验证票据（只存在于内存；新账号首次 hello 时提交） */
      emailTicket: '',
      /** 本次连接提交的抵达档案（注册时） */
      pendingProfile: null as Partial<AccountProfile> | null,
      /** 当前联机账号（服务端权威资料） */
      accountId: '',
      account: null as AccountSummary | null,
      accountBusy: false,
      accountError: '',
      /** 登录页公开服务器信息 */
      serverInfo: null as ServerInfo | null,
      serverInfoError: '',
      status: 'idle' as NetStatus,
      playerId: '',
      /** 到达会话：账号已登录但本宇宙未落户，没有玩家快照 */
      arrivalPending: false,
      /** 服务端宇宙标识（握手下发），候选/落位/星图都以它为准 */
      universeId: '',
      error: '',
      players: [] as PlayerPublicProfile[],
      /** 最近一次收到补丁的时间 */
      lastPatchAt: 0,
      /** 最近一次传感器阵列扫描结果 */
      lastScan: [] as FleetMission[],
      /** 扫描结果序号（每收到一次 +1，用于等待特定扫描） */
      scanToken: 0,
      /** 服务端可能把旧连接踢掉 */
      kicked: false,
      /** 加入前的模组同步状态；null 表示未在同步流程中 */
      modSync: null as {
        status: 'checking' | 'needed' | 'downloading' | 'error'
        plan?: ModSyncPlan
        progress?: string
        error?: string
      } | null
    }
  },
  getters: {
    isOnline: state => state.enabled && state.status === 'online',
    isBusy: state => state.status === 'connecting' || state.status === 'reconnecting',
    /** 当前令牌是否适用于输入框里的昵称（不适用时需要用密码登录） */
    tokenUsable: state => !!state.token && (!state.accountName || state.accountName === state.name.trim()),
    /** 本设备登录过该昵称、但令牌已被退出登录清除（需要重新输入密码） */
    accountKnown: state => !state.token && !!state.accountName && state.accountName === state.name.trim(),
    statusText: state => {
      switch (state.status) {
        case 'connecting':
          return 'connecting'
        case 'online':
          return 'online'
        case 'reconnecting':
          return 'reconnecting'
        case 'error':
          return 'error'
        default:
          return 'offline'
      }
    },
    /** 在线玩家数（页面展示的“在线玩家”） */
    playerCount: state => state.players.filter(player => player.online).length,
    /** 服务器注册玩家总数 */
    totalPlayerCount: state => state.players.length
  },
  actions: {
    /** 注册 UI 回调（App.vue 在挂载时调用） */
    setHandlers(handlers: {
      onEvent?: (event: EngineEvent) => void
      onReject?: (reason?: string) => void
      onError?: (message: string) => void
    }): void {
      if (handlers.onEvent) eventHandler = handlers.onEvent
      if (handlers.onReject) rejectHandler = handlers.onReject
      if (handlers.onError) errorHandler = handlers.onError
    },

    /**
     * 启动时调用：恢复上次的联机配置，但**不自动连接**。
     *
     * 登录页是进入游戏的门禁：连接必须由用户点击「连接服务器」发起，
     * 否则会在登录页提前拉取世界数据、违背「不提前加载」。
     */
    init(): void {
      const settings = readSettings()
      this.enabled = false
      this.status = 'idle'
      this.serverUrl = settings.serverUrl
      this.name = settings.name
      this.token = settings.token
      this.accountName = settings.accountName
      this.account = null
      this.accountId = ''
      this.accountError = ''
      this.serverInfo = null
      this.serverInfoError = ''
      this.persist()
    },

    /** 连接服务器：先做模组同步预检；旧服务端或预检失败时直接连接。 */
    connect(): void {
      if (client) return
      suppressTokenPersist = false
      const url = this.serverUrl.trim()
      if (!/^wss?:\/\//.test(url)) {
        this.error = 'invalid_url'
        this.status = 'error'
        errorHandler?.(this.error)
        return
      }

      // 第一次进入联机模式：备份单机存档
      if (!this.enabled) {
        backupLocalSave()
      }

      this.error = ''
      this.accountError = ''
      void this.preflightMods(url)
    },

    /** 加入前检查服务端清单；只要有差异就停在确认弹窗，不静默下载。 */
    async preflightMods(url: string): Promise<void> {
      this.modSync = { status: 'checking' }
      this.status = 'connecting'
      try {
        const manifest = await fetchModManifest(url)
        const plan = planModSync(manifest, await collectLocalModState())
        if (plan.upToDate) {
          this.modSync = null
          this.openClient(url)
          return
        }
        this.modSync = { status: 'needed', plan }
        this.status = 'idle'
      } catch (error) {
        // 没有 /api/mods（旧服务端）或 IndexedDB 不可用时保持原有直连行为。
        console.warn('[mods] 同步预检跳过', error)
        this.modSync = null
        this.openClient(url)
      }
    },

    /** 用户确认后下载并安装；安装完成刷新页面以重新装配内容与插件。 */
    async confirmModSync(): Promise<void> {
      const plan = this.modSync?.plan
      if (!plan) return
      this.modSync = { status: 'downloading', plan, progress: '准备下载…' }
      try {
        await applyModSync(this.serverUrl.trim(), plan, progress => {
          const label =
            progress.phase === 'download'
              ? `下载 ${progress.id}（${progress.index}/${progress.total}）`
              : progress.phase === 'install'
                ? `安装 ${progress.id}（${progress.index}/${progress.total}）`
                : progress.phase === 'disable'
                  ? `禁用本地多余内容包 ${progress.id}`
                  : `启用 ${progress.id}`
          this.modSync = { status: 'downloading', plan, progress: label }
        })
        // 安装内容包必须重载页面才能重新装配注册表；重载会清空内存中的通行密钥，
        // 因此留下一次明确的重新验证提示，而不是把用户丢在入口页。
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(
            'factory-vue.arrival.relogin',
            JSON.stringify({ identifier: this.email || this.name || this.accountName })
          )
        }
        if (typeof location !== 'undefined') location.reload()
      } catch (error) {
        this.modSync = { status: 'error', plan, error: error instanceof Error ? error.message : String(error) }
      }
    },

    cancelModSync(): void {
      this.modSync = null
      this.status = 'idle'
    },

    /** 真正建立 WebSocket 连接（同步预检通过后调用）。 */
    openClient(url: string): void {
      if (client) return
      this.enabled = true
      this.error = ''
      this.accountError = ''
      this.status = 'connecting'
      this.arrivalPending = false
      this.persist()

      const gameStore = useGameStore()
      const locale = gameStore.locale

      // 只有「当前输入的昵称」与令牌所属账号一致时才用令牌重连。
      // 否则（例如同一浏览器开了两个窗口、换了昵称）会以新账号登录，
      // 避免两个窗口被服务端当成同一个玩家而互相顶号。
      const typedName = this.name.trim()
      const useToken = this.tokenUsable ? this.token : undefined

      client = new OnlineClient({
        url,
        name: typedName || 'Commander',
        email: this.email || undefined,
        profile: this.pendingProfile ?? undefined,
        password: this.password || undefined,
        emailTicket: this.emailTicket || undefined,
        locale,
        token: useToken,
        onStatus: (status, detail) => {
          this.status = status
          if (status === 'error' && detail) this.error = detail
        },
        onWelcome: message => this.handleWelcome(message),
        onProgressionCatalog: message => {
          setActiveProgressionCatalog(message.progression.catalog)
        },
        onSnapshot: message => this.handleSnapshot(message),
        onPatch: message => this.handlePatch(message),
        onScan: message => this.handleScan(message),
        onAccount: message => this.handleAccountResult(message),
        onReject: message => {
          if (message.reason) rejectHandler?.(message.reason)
          // 有扫描在等待时，拒绝意味着这次扫描不会再有结果（通常是重氢不足）
          if (scanWaiters.length > 0) {
            const waiters = scanWaiters
            scanWaiters = []
            waiters.forEach(waiter => {
              clearTimeout(waiter.timer)
              waiter.resolve([])
            })
          }
        },
        onError: message => {
          this.error = message
          errorHandler?.(message)
          // 认证失败 / 被顶号 / 账号状态变化时不要再无限重连，交给用户处理
          if (message.startsWith('auth:') || message.startsWith('session:')) {
            client?.disconnect()
            client = null
            setOnlineTransport(null)
            this.enabled = false
            this.status = 'error'
            if (message.startsWith('auth:')) {
              // 令牌已失效（例如服务器重置过世界），清掉避免下次仍用旧令牌重试
              this.token = ''
              this.accountName = ''
              this.account = null
              this.accountId = ''
            } else {
              // 顶号 / 设备解绑 / 账号禁用等：当前游戏会话已不再是权威连接。
              // 存档被后台重置/删除/恢复时令牌仍然有效，保留令牌方便玩家手动重连。
              this.account = null
              this.accountId = ''
              if (!message.startsWith('session:save_')) {
                this.token = ''
                this.accountName = ''
              }
            }
            leaveGameSession()
            resetActiveProgressionCatalog()
            this.persist()
          }
        }
      })

      setOnlineTransport({
        sendCommand: (command: GameCommand): CommandResult => {
          const result = client?.sendCommand(command)
          return result ?? { ok: false }
        }
      })

      client.connect()
    },

    async upgradeBuildingsWithResult(ids: string[], max: boolean): Promise<CommandResult> {
      if (!client || !this.isOnline) return { ok: false, reason: 'connection_lost' }
      return client.sendCommandAndWait({ type: 'factory.batchUpgrade', ids, max })
    },

    /**
     * 回到主菜单但不断开当前联机：清掉本机令牌，刷新后必须重新输入密码。
     * 当前 WebSocket 连接仍保留，页面内点「进入游戏」不会中断。
     */
    forgetToken(): void {
      suppressTokenPersist = true
      this.token = ''
      this.password = ''
      this.persist()
    },

    /**
     * 主菜单期间暂停服务端补丁。
     * 登录页不需要工厂/星球数据，继续每秒应用大补丁会拖慢输入和动画。
     */
    pausePatches(): void {
      if (!this.enabled) return
      client?.setPaused(true)
    },

    /** 回到游戏：恢复补丁，服务端会先回一份全量快照 */
    resumePatches(): void {
      if (!this.enabled) return
      client?.setPaused(false)
    },

    /** 告诉服务端当前打开的建筑；只为这座建筑下发槽位 progress */
    setFocusBuilding(buildingId?: string): void {
      if (!this.enabled) return
      client?.setFocus(buildingId)
    },

    /** 断开连接（可选择恢复单机存档并刷新页面） */
    disconnect(options: { restoreLocal?: boolean } = {}): void {
      const { restoreLocal = false } = options
      client?.disconnect()
      client = null
      setOnlineTransport(null)

      this.status = 'idle'
      this.enabled = false
      this.playerId = ''
      this.arrivalPending = false
      this.players = []
      this.error = ''
      this.kicked = false
      this.account = null
      this.accountId = ''
      this.accountError = ''
      // 退出登录：清除本机令牌与内存密码，下次必须重新输入密码。
      // 保留 accountName，以便登录页提示「该账号已在本机登录过」。
      this.token = ''
      this.password = ''
      this.persist()

      // 退出登录后回到门禁状态：停掉本次游戏运行时，下次进入重新走入口
      resetActiveProgressionCatalog()
      leaveGameSession()

      if (restoreLocal) {
        const restored = restoreLocalSave()
        // 恢复后必须刷新，让 Pinia 从 localStorage 重新水合
        console.info(restored ? '[net] 已恢复单机存档，正在刷新' : '[net] 未找到单机存档备份，直接刷新')
        location.reload()
      }
    },

    /**
     * 母星落位后重新握手：丢弃到达会话的旧连接，但保留本机凭据（令牌/密码）。
     *
     * 和 `disconnect()` 的区别只在于不退出登录——落位成功仍属同一次登录，
     * 清掉凭据会让紧随其后的重连变成“需要密码才能登录”。
     */
    restartForArrival(): void {
      client?.disconnect()
      client = null
      setOnlineTransport(null)
      this.status = 'idle'
      this.enabled = false
      this.arrivalPending = false
      this.players = []
      this.error = ''
      this.kicked = false
      this.persist()
    },

    persist(): void {
      const token = suppressTokenPersist ? this.token : (client?.currentToken ?? this.token)
      if (token) this.token = token
      writeSettings({
        enabled: this.enabled,
        serverUrl: this.serverUrl,
        name: this.name,
        token: this.token,
        accountName: this.accountName
      })
    },

    /* ----------------------------- 登录页公开信息 ----------------------------- */

    /** 读取服务器公告 / 注册开关（不鉴权，失败静默） */
    async loadServerInfo(): Promise<void> {
      const raw = this.serverUrl.trim()
      if (!/^wss?:\/\//.test(raw)) {
        this.serverInfo = null
        this.serverInfoError = ''
        return
      }
      try {
        const url = new URL(raw)
        url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
        url.pathname = '/api/server-info'
        url.search = ''
        url.hash = ''
        const response = await fetch(url.toString(), { cache: 'no-store' })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        this.serverInfo = (await response.json()) as ServerInfo
        this.serverInfoError = ''
      } catch {
        this.serverInfo = null
        this.serverInfoError = 'unreachable'
      }
    },

    /* -------------------------------- 账号管理 -------------------------------- */

    async refreshAccount(): Promise<void> {
      await this.performAccountRequest({ action: 'get' })
    },

    async updateAccountProfile(patch: {
      nickname?: string
      email?: string
      bio?: string
      avatarUrl?: string
      displayName?: string
      faction?: AccountProfile['faction']
      homeworld?: AccountProfile['homeworld']
    }): Promise<boolean> {
      const result = await this.performAccountRequest({
        action: 'profile',
        nickname: patch.nickname,
        email: patch.email,
        bio: patch.bio,
        avatarUrl: patch.avatarUrl,
        displayName: patch.displayName,
        faction: patch.faction,
        homeworld: patch.homeworld
      })
      return Boolean(result?.ok)
    },

    async changeAccountPassword(current: string, next: string): Promise<boolean> {
      const result = await this.performAccountRequest({ action: 'password', current, next })
      return Boolean(result?.ok)
    },

    /** 向目标邮箱发送验证码（补验 / 换绑）；返回投递信息用于倒计时 */
    async requestAccountEmailCode(
      email: string
    ): Promise<{ maskedEmail: string; cooldownSec: number; expiresInSec: number } | null> {
      const result = await this.performAccountRequest({ action: 'email_code', email })
      return result?.ok ? (result.emailDelivery ?? null) : null
    },

    /** 提交验证码完成绑定/换绑；成功后服务端会向旧邮箱发送变更通知 */
    async changeAccountEmail(email: string, code: string): Promise<boolean> {
      const result = await this.performAccountRequest({ action: 'email', email, code })
      if (result?.ok) this.email = email
      return Boolean(result?.ok)
    },

    /** 退出当前账号会话；服务端确认后关闭连接。 */
    async logoutAccount(password: string): Promise<boolean> {
      const result = await this.performAccountRequest({ action: 'logout', password })
      if (result?.ok) this.closeAccountSession()
      return Boolean(result?.ok)
    },

    async locateSelf() {
      if (!client || !this.isOnline) return null
      return client.locateSelf()
    },

    async grantVisit() {
      if (!client || !this.isOnline) return null
      return client.grantVisit()
    },

    async resolveVisit(token: string) {
      if (!client || !this.isOnline) return null
      return client.resolveVisit(token)
    },

    async revokeVisit(token: string) {
      if (!client || !this.isOnline) return null
      return client.revokeVisit(token)
    },

    async requestCandidates(input: {
      universeId: string
      templateId: string
      templateVersion?: number
      config?: import('@/logic/worldgen').GenerationConfig
      refresh?: boolean
      candidateId?: string
    }) {
      if (!client || !this.isOnline) return null
      return client.requestCandidates(input)
    },

    async claimHomeworld(input: {
      universeId: string
      candidateId: string
      planetIndex: number
      claimId?: string
      name?: string
    }) {
      if (!client || !this.isOnline) return null
      return client.claimHomeworld(input)
    },

    async createInvite(input: { universeId: string; ttlDays?: 7 | 30; maxUses?: 1 | 3 | 5; note?: string }) {
      if (!client || !this.isOnline) return null
      return client.createInvite(input)
    },

    async listInvites(universeId: string) {
      if (!client || !this.isOnline) return null
      return client.listInvites(universeId)
    },

    async revokeInvite(code: string) {
      if (!client || !this.isOnline) return null
      return client.revokeInvite(code)
    },

    async resolveInvite(
      code: string,
      options: {
        refresh?: boolean
        candidateId?: string
        config?: Partial<import('@/logic/worldgen').GenerationConfig>
      } = {}
    ) {
      if (!client || !this.isOnline) return null
      return client.resolveInvite(code, options)
    },

    async claimInvite(input: {
      universeId: string
      code: string
      candidateId: string
      planetIndex: number
      claimId?: string
      name?: string
    }) {
      if (!client || !this.isOnline) return null
      return client.claimInvite(input)
    },

    async requestTemplates(scope: 'homeworld' | 'library' = 'homeworld') {
      if (!client || !this.isOnline) return null
      return client.requestTemplates(scope)
    },

    async requestStarmapLocal(universeId: string, region: number) {
      if (!client || !this.isOnline) return null
      return client.requestStarmapLocal(universeId, region)
    },

    async requestStarmapSystem(universeId: string, region: number, galaxy: string, system: string) {
      if (!client || !this.isOnline) return null
      return client.requestStarmapSystem(universeId, region, galaxy, system)
    },

    async requestWarpPlan(universeId: string, region: number, system: string) {
      if (!client || !this.isOnline) return null
      return client.requestWarpPlan(universeId, region, system)
    },

    async requestWarpExecute(universeId: string, region: number, system: string) {
      if (!client || !this.isOnline) return null
      return client.requestWarpExecute(universeId, region, system)
    },

    async previewTemplate(
      templateId: string,
      config?: import('@/logic/worldgen').GenerationConfig,
      templateVersion?: number
    ) {
      if (!client || !this.isOnline) return null
      return client.previewTemplate(templateId, config, templateVersion)
    },

    async saveTemplate(input: {
      name: string
      baseTemplateId: string
      config?: Partial<import('@/logic/worldgen').GenerationConfig>
    }) {
      if (!client || !this.isOnline) return null
      return client.saveTemplate(input)
    },

    async deleteTemplate(templateId: string) {
      if (!client || !this.isOnline) return null
      return client.deleteTemplate(templateId)
    },

    async shareTemplate(templateId: string) {
      if (!client || !this.isOnline) return null
      return client.shareTemplate(templateId)
    },

    async revokeTemplateShare(templateId: string) {
      if (!client || !this.isOnline) return null
      return client.revokeTemplateShare(templateId)
    },

    async importTemplate(code: string, name?: string) {
      if (!client || !this.isOnline) return null
      return client.importTemplate(code, name)
    },

    async deleteAccount(password: string): Promise<boolean> {
      const result = await this.performAccountRequest({ action: 'delete', password })
      if (result?.ok) this.closeAccountSession()
      return Boolean(result?.ok)
    },

    /** 发送账号请求；失败时把错误码写入 accountError */
    async performAccountRequest(input: Parameters<OnlineClient['accountRequest']>[0]): Promise<{
      ok: boolean
      error?: string
      message?: string
      emailDelivery?: AccountResultMessage['emailDelivery']
    } | null> {
      if (!client || this.status !== 'online') {
        this.accountError = 'not_connected'
        return null
      }
      this.accountBusy = true
      this.accountError = ''
      try {
        const result = await client.accountRequest(input)
        this.handleAccountResult(result)
        if (!result.ok) this.accountError = result.error ?? 'request_failed'
        return { ok: result.ok, error: result.error, message: result.message, emailDelivery: result.emailDelivery }
      } catch (error) {
        this.accountError = error instanceof Error ? error.message : 'request_failed'
        return null
      } finally {
        this.accountBusy = false
      }
    },

    handleAccountResult(message: { ok: boolean; error?: string; action?: string; account?: AccountSummary }): void {
      if (message.ok && message.account) {
        this.account = message.account
        this.accountId = message.account.id
        this.name = message.account.name
        this.accountName = message.account.name
        this.persist()
      }
      if (!message.ok && message.error) {
        this.accountError = message.error
      }
    },

    /** 退出登录 / 注销账号后，主动清理本地联机状态 */
    closeAccountSession(): void {
      client?.disconnect()
      client = null
      setOnlineTransport(null)
      this.enabled = false
      this.status = 'idle'
      this.playerId = ''
      this.arrivalPending = false
      this.players = []
      this.account = null
      this.accountId = ''
      this.accountName = ''
      this.token = ''
      this.password = ''
      this.error = ''
      this.persist()
      resetActiveProgressionCatalog()
      leaveGameSession()
    },

    /* --------------------------- 服务端消息处理 --------------------------- */

    handleWelcome(message: WelcomeMessage): void {
      const gameStore = useGameStore()
      const universeStore = useUniverseStore()

      if (message.pending) {
        // 到达会话：只拿到账号与令牌，没有玩家与星球，不进入游戏世界
        this.playerId = message.playerId
        this.token = message.token
        this.account = message.account ?? null
        this.accountId = message.account?.id ?? message.playerId
        this.accountName = message.account?.name ?? ''
        this.name = this.accountName
        // 落位后要立刻重新握手；保留内存里的登录密钥，令牌失效时才不会卡在“需要密码”
        this.arrivalPending = true
        this.universeId = message.universeId || ''
        this.players = []
        this.accountError = ''
        this.persist()
        return
      }
      this.arrivalPending = false
      this.universeId = message.universeId || ''
      const snapshot: WorldSnapshot | undefined = message.snapshot
      // 既不是到达会话又没有快照：协议异常，保持断开状态而不是进入半个世界
      if (!snapshot) return

      // 保留本机偏好字段（隐私协议、引导、主题等）
      const carryOver: Partial<Player> = {}
      for (const field of LOCAL_PLAYER_FIELDS) {
        if (field in gameStore.player) {
          ;(carryOver as Record<string, unknown>)[field] = (gameStore.player as unknown as Record<string, unknown>)[
            field
          ]
        }
      }

      const target = {
        player: gameStore.player,
        planets: universeStore.planets,
        debrisFields: universeStore.debrisFields
      }

      const { currentPlanetId } = applySnapshot(target, snapshot)
      Object.assign(gameStore.player, carryOver)
      const account = markFactoryRaw(gameStore)
      resetOnlinePowerHistory(account)
      if (account.factory.powerStats) recordOnlinePower(account, snapshot.serverTime / 1000, account.factory.powerStats)
      bumpFactoryRevision()

      gameStore.currentPlanetId = currentPlanetId
      this.playerId = message.playerId
      this.token = message.token
      // 账号是昵称/资料的权威来源；旧服务端没有 account 时退回快照里的玩家名
      this.account = message.account ?? null
      this.accountId = message.account?.id ?? message.playerId
      if (message.progression) setActiveProgressionCatalog(message.progression.catalog)
      else resetActiveProgressionCatalog()
      this.accountError = ''
      // 记录令牌归属的账号名：服务端返回的玩家名就是账号名
      this.accountName = message.account?.name ?? snapshot.self.name
      this.name = this.accountName
      this.password = ''
      this.players = snapshot.players
      this.lastPatchAt = Date.now()
      this.persist()

      // 服务端确认登录成功、快照已落地，才算真正进入游戏
      enterGameSession('online')
    },

    /**
     * 从主菜单恢复：服务端在 `resume` 后下发全量快照。
     * 和 welcome 的区别是这里不重新认证、不换令牌，也不再次进入游戏会话。
     */
    handleSnapshot(message: SnapshotMessage): void {
      const gameStore = useGameStore()
      const universeStore = useUniverseStore()

      const carryOver: Partial<Player> = {}
      for (const field of LOCAL_PLAYER_FIELDS) {
        if (field in gameStore.player) {
          ;(carryOver as Record<string, unknown>)[field] = (gameStore.player as unknown as Record<string, unknown>)[
            field
          ]
        }
      }

      const target = {
        player: gameStore.player,
        planets: universeStore.planets,
        debrisFields: universeStore.debrisFields
      }

      const { currentPlanetId } = applySnapshot(target, message.snapshot)
      Object.assign(gameStore.player, carryOver)
      const account = markFactoryRaw(gameStore)
      resetOnlinePowerHistory(account)
      if (account.factory.powerStats) {
        recordOnlinePower(account, message.serverTime / 1000, account.factory.powerStats)
      }
      bumpFactoryRevision()

      gameStore.currentPlanetId = currentPlanetId
      this.players = message.snapshot.players
      this.lastPatchAt = Date.now()
    },

    handlePatch(message: ServerPatch): void {
      const gameStore = useGameStore()
      const universeStore = useUniverseStore()

      const target = {
        player: gameStore.player,
        planets: universeStore.planets,
        debrisFields: universeStore.debrisFields
      }

      const { currentPlanetId } = applyPatch(target, message, gameStore.currentPlanetId)
      const account = markFactoryRaw(gameStore)
      if (account.factory.powerStats && message.factory) {
        recordOnlinePower(account, message.serverTime / 1000, account.factory.powerStats)
      }
      bumpFactoryRevision()
      if (currentPlanetId) {
        gameStore.currentPlanetId = currentPlanetId
      }

      if (message.players) {
        this.players = message.players
      }

      if (message.events) {
        for (const event of message.events) {
          eventHandler?.(event)
        }
      }

      this.lastPatchAt = Date.now()
    },

    /** 服务端下发传感器阵列扫描结果 */
    handleScan(message: ScanMessage): void {
      this.lastScan = message.fleets
      this.scanToken += 1
      const token = this.scanToken

      const ready = scanWaiters.filter(waiter => waiter.after < token)
      scanWaiters = scanWaiters.filter(waiter => waiter.after >= token)
      ready.forEach(waiter => {
        clearTimeout(waiter.timer)
        waiter.resolve(message.fleets)
      })
    },

    /**
     * 等待一次新的扫描结果
     *
     * @param afterToken 发起扫描前的 `scanToken`
     * @returns 扫描结果；超时返回 null
     */
    waitForScan(afterToken: number, timeoutMs = 5000): Promise<FleetMission[] | null> {
      if (this.scanToken > afterToken) {
        return Promise.resolve(this.lastScan)
      }
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          scanWaiters = scanWaiters.filter(waiter => waiter.timer !== timer)
          resolve(null)
        }, timeoutMs)
        scanWaiters.push({ after: afterToken, resolve, timer })
      })
    }
  }
})
