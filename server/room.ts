/**
 * 房间（Room）：服务端的世界容器
 *
 * 负责：
 * - 玩家登录 / 重连 / 断线
 * - 每秒推进世界（玩家阶段 → 收尾阶段）
 * - 把客户端命令排队后交给 `applyCommand`（与单机同一套校验）
 * - 为每个连接生成增量补丁
 *
 * 这里刻意不依赖 `ws`，只通过 `ClientConnection` 接口发送消息，便于测试。
 */
import type { Planet, Position, Player } from '@/types/game'
import { join } from 'node:path'
import type { Locale } from '@/locales'
import { loadLocale } from '@/locales'
import type { EngineContext, EngineEvent, TranslateFn, World } from '@/core/types'
import { createEngineContext } from '@/core/types'
import { allPlayers, createWorld, positionKey, replaceArray } from '@/core/world'
import { tickPlayerPhase, tickPlayerPostPhase } from '@/core/engine'
import { tickGatePhase } from '@/core/gatePhase'
import { getWorldLayout } from '@/core/galaxyContext'
import { getPlanetProfile } from '@/logic/galaxyGen'
import { applyCommand } from '@/core/commands'
import type { GameCommand } from '@/core/commands'
import { buildPatch, buildSnapshot, collectPlayerProfiles, createPatchState, seedPatchState } from '@/core/protocol'
import type { PatchShared, PatchState, ServerMessage, VisibilityMode, WorldSnapshot } from '@/core/protocol'
import { createTranslator } from '@/core/i18n'
import * as gameLogic from '@/logic/gameLogic'
import * as planetLogic from '@/logic/planetLogic'
import { generatePlanetName } from '@/logic/nameGenerator'
import { createGlobalMarketState, syncGlobalMarketMirror, tickGlobalMarket } from '@/logic/factory/globalMarket'
import { tickFactoryAccountAsync, createFactoryAccount } from '@/logic/factory/account'
import { DISCONNECT_FREEZE_SECONDS, OFFLINE_SETTLE_MAX_SECONDS } from '@/config/factory/balance'
import { getActivePlugins } from '@/plugins/active'
import { AccountService } from './accounts'
import type { AccountAuditEvent } from './accounts'
import { ONLINE_CONFIG_DEFAULTS } from './config'
import type { OnlineConfig } from './config'
import type { Account, ServerState } from './state'
import type { AccountRequestMessage, AccountResultMessage, AccountSummary } from '@/core/protocol'
import { removePlayerShard, saveWorld } from './persist'
import { logEvent, metrics } from './observability'
/** 与具体 WebSocket 实现解耦的连接抽象 */
export interface ClientConnection {
  send(message: ServerMessage): void
  close(reason?: string): void
}

export interface Session {
  playerId: string
  locale: Locale
  connection: ClientConnection
  /** 当前连接使用的设备 ID（账号管理 / 解绑判断） */
  deviceId?: string
  patchState: PatchState
  events: EngineEvent[]
  /** 当前秒剩余可派发命令数（简单限流） */
  commandBudget: number
  budgetResetAt: number
  /** 主菜单/登录页暂停接收增量补丁，恢复时改发全量快照 */
  paused: boolean
  /** 当前打开的建筑；只为它下发槽位 progress */
  focusBuildingId?: string
}

export interface SaveMigrationResult {
  ok: boolean
  error?: 'target_not_found' | 'source_not_found' | 'same_player'
  /** 迁移前目标是否在线（用于后台提示“已断开”） */
  targetOnline: boolean
  /** 迁移前源是否在线 */
  sourceOnline: boolean
}

export interface JoinInput {
  name?: string
  password?: string
  token?: string
  locale?: Locale
  /** 设备绑定信息（v7 起必填） */
  deviceId?: string
  deviceLabel?: string
  deviceSecret?: string
  /** 连接地址，用于设备审计 */
  address?: string
}

/** 登录失败原因（客户端据此提示） */
export type JoinFailure =
  | 'name_taken'
  | 'wrong_password'
  | 'invalid_credentials'
  | 'too_many_attempts'
  | 'password_required'
  | 'device_required'
  | 'device_bound'
  | 'device_verification_failed'
  | 'registration_closed'
  | 'server_full'
  | 'account_disabled'
  | 'account_locked'
  | 'token_expired'

export type JoinResult =
  | {
      ok: true
      account: Account
      player: Player
      snapshot: WorldSnapshot
      isNew: boolean
      token: string
      accountSummary: AccountSummary
      device: { id: string; secret: string; replaced?: { id: string; label: string } }
    }
  | { ok: false; error: JoinFailure }

export interface RoomOptions {
  visibility?: VisibilityMode
  defaultLocale?: Locale
  /** 每个连接最多缓存多少条待发事件 */
  maxEventsPerSession?: number
  /** 每秒最多接受多少条命令 */
  commandRateLimit?: number
  /** 联机运行时配置（可被后台热更新） */
  config?: OnlineConfig
  /** 存档目录；账号注销时用于删除玩家分片，避免重启后“复活” */
  dataDir?: string
  /** 账号审计回调 */
  audit?: (event: AccountAuditEvent) => void
  /** 登录令牌有效期（毫秒）；<=0 使用默认 30 天 */
  accountTokenTtlMs?: number
}

interface PendingCommand {
  session: Session
  seq: number
  command: GameCommand
}

export class Room {
  readonly state: ServerState
  readonly world: World
  readonly accounts: AccountService
  private readonly options: Required<Omit<RoomOptions, 'config' | 'audit'>>
  private onlineConfig: OnlineConfig
  private readonly sessions = new Map<string, Session>()
  private readonly translators = new Map<Locale, TranslateFn>()
  private readonly pendingCommands: PendingCommand[] = []

  private lastTickAt = Date.now()
  private tick = 0
  /** 启动期离线补算的秒数与基准时间；由 settleServerRestart 消费。 */
  private restartAt = Date.now()
  private pendingRestartSeconds = 0
  /** 上一次 tick 使用的插件模拟哈希；运行期插件失败会改变它。 */
  private pluginSimHash = ''
  /** 内置满级账号是否已检查 */
  private ticking = false
  private dirty = true
  /** 自上次落盘以来发生变化的玩家 ID（用于分片存档） */
  private dirtyPlayers = new Set<string>()

  /**
   * 当前需要模拟的周目。
   *
   * P6 之前只有第 1 层；多周目上线后改为「有在线玩家、或最近 10 分钟有活动的层」，
   * 其余层冻结（不 tick、不落盘）。见 doc/GALAXY_CYCLES.md §5。
   */
  private activeCycles(): number[] {
    const cycles = new Set<number>()
    for (const player of Object.values(this.state.players)) {
      cycles.add(player.cycle ?? 1)
    }
    return cycles.size > 0 ? [...cycles] : [1]
  }

  constructor(state: ServerState, options: RoomOptions = {}) {
    this.state = state
    this.onlineConfig = {
      ...ONLINE_CONFIG_DEFAULTS,
      ...options.config,
      visibility: options.visibility ?? options.config?.visibility ?? 'public',
      locale: options.defaultLocale ?? options.config?.locale ?? state.locale,
      commandRateLimit: options.commandRateLimit ?? options.config?.commandRateLimit ?? 30
    }
    this.options = {
      visibility: this.onlineConfig.visibility,
      defaultLocale: this.onlineConfig.locale,
      maxEventsPerSession: options.maxEventsPerSession ?? 200,
      commandRateLimit: this.onlineConfig.commandRateLimit,
      dataDir: options.dataDir ?? '',
      accountTokenTtlMs: options.accountTokenTtlMs ?? 0
    }
    this.accounts = new AccountService(state, {
      policy: () => ({
        registrationMode: this.onlineConfig.registrationMode,
        maxAccounts: this.onlineConfig.maxAccounts,
        maxDevicesPerAccount: this.onlineConfig.maxDevicesPerAccount,
        allowDeviceSelfUnbind: this.onlineConfig.allowDeviceSelfUnbind
      }),
      audit: options.audit,
      tokenTtlMs: () => this.options.accountTokenTtlMs
    })

    const players = Object.values(state.players)
    this.world = createWorld({
      player: players[0] ?? gameLogic.initializePlayer('system', 'System'),
      players,
      planets: state.planets,
      debrisFields: state.debrisFields,
      locale: state.locale,
      gameSpeed: state.gameSpeed
    })
    // 联机市场为全局共享订单簿；单机仍使用账户本地市场
    this.world.globalMarket = state.globalMarket ?? createGlobalMarketState(Math.floor(Date.now() / 1000))
    for (const player of players) {
      player.factory.market.global = true
    }
    syncGlobalMarketMirror(this.world)

    // 服务端停机期间最多补算 3 分钟；超过宽限后冻结，不再追平离线时长。
    // 补算必须走异步插件路径，因此拆到 settleServerRestart()，由 startServer 在监听前 await。
    const restartAt = Date.now()
    const elapsedMs = Math.min(Math.max(0, restartAt - (state.lastTickAt ?? restartAt)), OFFLINE_SETTLE_MAX_SECONDS * 1_000)
    this.restartAt = restartAt
    this.pendingRestartSeconds = elapsedMs >= 60_000 ? Math.floor(elapsedMs / 1000) : 0
    state.lastTickAt = restartAt
    syncGlobalMarketMirror(this.world)
  }

  /** 启动期离线补算：必须在监听端口前调用，确保首个 tick/首个玩家加入前世界已追平。 */
  async settleServerRestart(): Promise<void> {
    if (this.pendingRestartSeconds <= 0) return
    const seconds = this.pendingRestartSeconds
    this.pendingRestartSeconds = 0
    for (const player of Object.values(this.state.players)) {
      await tickFactoryAccountAsync(player.factory, seconds)
      player.lastSimulatedAt = this.restartAt
      this.dirtyPlayers.add(player.id)
    }
    console.log(`[offline] 服务端停机 ${Math.floor(seconds / 60)} 分钟，已补算冻结宽限内的产出`)
  }

  /* ------------------------------- 基础信息 ------------------------------- */

  get tickCount(): number {
    return this.tick
  }

  get onlineCount(): number {
    return this.sessions.size
  }

  get playerCount(): number {
    return Object.keys(this.state.players).length
  }

  get visibility(): VisibilityMode {
    return this.options.visibility
  }

  isDirty(): boolean {
    return this.dirty
  }

  markClean(): void {
    this.dirty = false
  }

  /** 取走并清空脏玩家列表 */
  consumeDirtyPlayers(): string[] {
    const ids = [...this.dirtyPlayers]
    this.dirtyPlayers.clear()
    return ids
  }

  /** 落盘失败时把脏标记放回 */
  restoreDirtyPlayers(ids: readonly string[]): void {
    for (const id of ids) this.dirtyPlayers.add(id)
  }

  /* -------------------------------- 翻译 --------------------------------- */

  /** 预加载某个语言包（登录时调用，保证结算文案是玩家自己的语言） */
  async ensureTranslator(locale: Locale): Promise<TranslateFn> {
    const cached = this.translators.get(locale)
    if (cached) return cached
    const messages = await loadLocale(locale)
    const translator = createTranslator(messages)
    this.translators.set(locale, translator)
    return translator
  }

  private translator(locale: Locale): TranslateFn {
    return this.translators.get(locale) ?? ((key: string) => key)
  }

  private ctxFor(player: Player, locale: Locale): EngineContext {
    return createEngineContext({
      t: this.translator(locale),
      // NPC 行为可能针对不同玩家，事件按目标玩家投递
      emit: (event, playerId) => this.pushEvent(playerId ?? player.id, event)
    })
  }

  private localeOf(playerId: string): Locale {
    const account = this.state.accounts[playerId]
    return account?.locale ?? this.options.defaultLocale
  }

  /* -------------------------------- 事件 --------------------------------- */

  private pushEvent(playerId: string, event: EngineEvent): void {
    const session = this.sessions.get(playerId)
    if (!session) return
    session.events.push(event)
    const overflow = session.events.length - this.options.maxEventsPerSession
    if (overflow > 0) session.events.splice(0, overflow)
  }

  /* -------------------------------- 登录 --------------------------------- */

  /** 找一个空闲坐标作为新玩家母星 */
  /**
   * 新玩家母星优先落在"乐土"（lush）：
   * 只在 danger=1 的恒星系里找 lush 轨道，找不到再退回普通分配。
   */
  private allocateParadisePosition(): Position | null {
    const layout = getWorldLayout(this.world)
    const cycle = this.world.cycle ?? 1
    const safeSystems = layout.regions.flatMap(region => region.systems).filter(system => system.danger === 1)

    for (const system of safeSystems) {
      for (let orbit = 1; orbit <= 10; orbit += 1) {
        const profile = getPlanetProfile(layout.seed, cycle, system.region, system.index, orbit)
        if (profile.biome !== 'lush') continue
        const candidate: Position = { galaxy: system.galaxy, system: system.index, position: orbit }
        if (!this.isPositionOccupied(candidate)) return candidate
      }
    }
    return null
  }


  private allocateHomePosition(): Position {
    for (let galaxy = 1; galaxy <= 9; galaxy++) {
      for (let system = 1; system <= 10; system++) {
        for (let position = 1; position <= 10; position++) {
          const candidate = { galaxy, system, position }
          if (!this.isPositionOccupied(candidate)) return candidate
        }
      }
    }
    // 兜底（理论上 900 个坐标足够）
    return { galaxy: 1, system: 1, position: 1 }
  }

  private isPositionOccupied(position: Position): boolean {
    const key = positionKey(position)
    if (this.state.planets[key]) return true
    for (const player of Object.values(this.state.players)) {
      for (const planet of player.planets) {
        if (positionKey(planet.position) === key) return true
      }
    }
    return false
  }

  private createHomePlanet(account: Account): Planet {
    const position = this.allocateParadisePosition() ?? this.allocateHomePosition()
    // 母星名与语言无关：用账号 id 派生的程序化英文名（同一账号永远同名）
    const planet = planetLogic.createInitialPlanet(account.id, generatePlanetName(`home:${account.id}`))
    planet.id = `planet_${account.id}_1`
    planet.position = position
    return planet
  }

  /** 星门换手：全服公告（走聊天频道） */
  private announceCaptures(captures: Array<{ systemId: string; capturedBy: string }>): void {
    if (captures.length === 0) return
    const now = Date.now()
    for (const capture of captures) {
      const player = this.state.players[capture.capturedBy]
      const text = `${player?.name ?? capture.capturedBy} 占领了星门 ${capture.systemId}`
      console.log(`[gate] ${text}`)
      for (const target of Object.values(this.state.players)) {
        const messages = (target.chatMessages ??= [])
        messages.push({
          id: `gate_${capture.systemId}_${now}`,
          timestamp: now,
          fromId: 'system',
          fromName: '系统',
          text
        })
        if (messages.length > 100) messages.splice(0, messages.length - 100)
      }
    }
  }


  private createPlayer(account: Account): Player {
    const player = gameLogic.initializePlayer(account.id, account.name)
    // 账号资料是权威来源；新档（含删除存档后重建）也要带上头像/简介
    player.profile = { ...(account.profile ?? { bio: '', avatarUrl: '' }) }
    player.lastSeenAt = Date.now()
    player.planets = [this.createHomePlanet(account)]
    player.points = 0
    this.state.players[player.id] = player
    this.dirtyPlayers.add(player.id)
    return player
  }

  /** 让 World 里的 players 数组与存档保持一致（就地更新，避免断开引用） */
  private syncPlayers(): void {
    const players = Object.values(this.state.players)
    if (!this.world.players) {
      this.world.players = players
    } else {
      replaceArray(this.world.players, players)
    }
    if (players.length > 0 && !players.includes(this.world.player)) {
      this.world.player = players[0]
    }
  }

  /**
   * 玩家加入 / 重连
   *
   * @returns 是否为新账号
   */
  async join(input: JoinInput, connection: ClientConnection): Promise<JoinResult> {
    const locale = input.locale ?? this.options.defaultLocale
    await this.ensureTranslator(locale)

    const auth = await this.accounts.authenticate({
      name: input.name,
      password: input.password,
      token: input.token,
      locale,
      deviceId: input.deviceId,
      deviceLabel: input.deviceLabel,
      deviceSecret: input.deviceSecret,
      address: input.address
    })
    if (!auth.ok) return { ok: false, error: auth.error }

    const resolvedAccount = auth.account
    resolvedAccount.lastSeenAt = Date.now()

    let player = this.state.players[resolvedAccount.id]
    if (!player) {
      player = this.createPlayer(resolvedAccount)
    } else {
      // 账号资料是昵称/头像/简介的权威来源；旧玩家分片登录时补齐
      player.name = resolvedAccount.name
      player.profile = { ...(resolvedAccount.profile ?? { bio: '', avatarUrl: '' }) }
    }
    // 旧存档登录时按当前战役版本迁移，新增章节不会被旧进度跳过
    this.syncPlayers()

    // 同一玩家重连：先摘掉旧会话再关闭，避免 close 同步触发 leave 把 lastSeenAt 刷新成现在
    const existing = this.sessions.get(player.id)
    if (existing) {
      this.sessions.delete(player.id)
      existing.connection.close(auth.device.replaced?.id === existing.deviceId ? 'device_replaced' : 'replaced')
    }
    // 设备超过上限被替换时，若旧设备恰好还有会话，一并断开
    if (auth.device.replaced) {
      for (const [playerId, session] of this.sessions) {
        if (session.deviceId === auth.device.replaced.id) {
          this.sessions.delete(playerId)
          session.connection.close('device_replaced')
        }
      }
    }

    // 冻结期间没有跑 tick，重连时按 180 秒上限一次性补算（最多一次加入耗时）
    await this.settleOffline(player)

    const session: Session = {
      playerId: player.id,
      locale: resolvedAccount.locale,
      connection,
      deviceId: auth.device.id,
      patchState: createPatchState(),
      events: [],
      commandBudget: this.options.commandRateLimit,
      budgetResetAt: Date.now() + 1000,
      paused: false
    }

    player.lastSeenAt = Date.now()
    const snapshot = buildSnapshot(this.world, player, {
      tick: this.tick,
      now: Date.now(),
      visibility: this.options.visibility,
      // 尚未写入 sessions，所以要把自己显式算进去
      onlinePlayerIds: [...this.sessions.keys(), player.id]
    })
    seedPatchState(session.patchState, snapshot)

    this.sessions.set(player.id, session)
    this.dirty = true
    // 让其他在线玩家立即看到“某人上线”；若正在 tick，交给本轮末尾的 broadcast
    if (!this.ticking) this.broadcast(Date.now())
    // 新账号 / 新设备绑定立即落盘，避免刚注册就宕机导致账号丢失
    if (auth.isNew || auth.device.replaced) this.persistNow()

    return {
      ok: true,
      account: resolvedAccount,
      player,
      snapshot,
      isNew: auth.isNew,
      token: auth.token,
      accountSummary: auth.summary,
      device: auth.device
    }
  }

  /** 连接断开（玩家数据保留，舰队继续飞行 = 离线进度） */
  leave(playerId: string, connection: ClientConnection): void {
    const session = this.sessions.get(playerId)
    const removed = !!session && session.connection === connection
    if (removed) {
      this.sessions.delete(playerId)
    }

    const account = this.state.accounts[playerId]
    if (account) account.lastSeenAt = Date.now()
    if (!removed) return

    const player = this.state.players[playerId]
    if (player) player.lastSeenAt = Date.now()
    // 让其他在线玩家立即看到“某人离线”；若正在 tick，交给本轮末尾的 broadcast
    if (!this.ticking) this.broadcast(Date.now())
  }

  /* ----------------------------- 账号管理请求 ----------------------------- */

  /**
   * 处理登录后的账号管理请求。
   *
   * @returns `disconnect` 为 true 时，调用方在发送结果后关闭连接（解绑当前设备 / 注销）。
   */
  handleAccountRequest(playerId: string, request: AccountRequestMessage): { result: AccountResultMessage; disconnect: boolean } {
    const account = this.state.accounts[playerId]
    const session = this.sessions.get(playerId)
    if (!account || !session) {
      return {
        result: { t: 'account', requestId: request.requestId, action: request.action, ok: false, error: 'not_found' },
        disconnect: false
      }
    }
    const currentDeviceId = session.deviceId

    const respond = (result: Omit<AccountResultMessage, 't' | 'action' | 'requestId'>): { result: AccountResultMessage; disconnect: boolean } => ({
      result: { t: 'account', requestId: request.requestId, action: request.action, ...result },
      disconnect: false
    })

    switch (request.action) {
      case 'get':
        return respond({ ok: true, account: this.accounts.summary(account, currentDeviceId) })

      case 'profile': {
        const updated = this.accounts.updateProfile(account.id, {
          nickname: request.nickname,
          bio: request.bio,
          avatarUrl: request.avatarUrl
        }, currentDeviceId)
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        // 昵称 / 头像会进入公开玩家档案，立即广播
        this.dirty = true
        if (!this.ticking) this.broadcast(Date.now())
        this.persistNow()
        return respond({ ok: true, account: updated.account, message: '资料已更新' })
      }

      case 'password': {
        const updated = this.accounts.changePassword(account.id, request.current ?? '', request.next ?? '', currentDeviceId)
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        this.persistNow()
        return respond({ ok: true, account: updated.account, message: '密码已更新' })
      }

      case 'logout_all': {
        const updated = this.accounts.revokeOtherTokens(account.id, request.password ?? '', currentDeviceId)
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        this.persistNow()
        return respond({ ok: true, account: updated.account, message: '其他设备已全部下线' })
      }

      case 'unbind': {
        const target = request.deviceId || currentDeviceId
        if (!target) return respond({ ok: false, error: 'device_not_found' })
        const updated = this.accounts.unbindDevice(account.id, target, request.password ?? '', {}, currentDeviceId)
        if (!updated.ok) return respond({ ok: false, error: updated.error })
        const disconnect = target === currentDeviceId
        if (!disconnect && session.deviceId === target) {
          this.sessions.delete(playerId)
          session.connection.close('device_unbound')
        }
        this.persistNow()
        return {
          result: {
            t: 'account',
            requestId: request.requestId,
            action: request.action,
            ok: true,
            account: updated.account,
            message: disconnect ? '已解绑当前设备，连接即将关闭' : '设备已解绑'
          },
          disconnect
        }
      }

      case 'delete': {
        const removed = this.accounts.deleteAccount(account.id, request.password ?? '')
        if (!removed.ok) return respond({ ok: false, error: removed.error })
        this.sessions.delete(playerId)
        this.removePlayerData(playerId)
        this.persistNow()
        this.broadcast(Date.now())
        return {
          result: {
            t: 'account',
            requestId: request.requestId,
            action: request.action,
            ok: true,
            message: '账号与在线存档已删除'
          },
          disconnect: true
        }
      }

      default:
        return respond({ ok: false, error: 'not_found' })
    }
  }

  /* ----------------------------- 运行时配置 ----------------------------- */

  /** 后台热更新联机配置（tick / autosave 等需重启的字段由调用方过滤） */
  applyOnlineConfig(config: OnlineConfig): void {
    this.onlineConfig = { ...config }
    this.options.visibility = config.visibility
    this.options.defaultLocale = config.locale
    this.options.commandRateLimit = config.commandRateLimit
    this.state.gameSpeed = config.gameSpeed
    this.state.locale = config.locale
    this.dirty = true
    // 收紧设备上限时立即解绑多余设备，并断开仍在线的旧设备
    const removed = this.accounts.enforceDeviceLimits()
    for (const item of removed) {
      for (const [playerId, session] of this.sessions) {
        if (session.deviceId !== item.deviceId) continue
        this.sessions.delete(playerId)
        session.connection.close('device_replaced')
      }
    }
    if (removed.length > 0) this.persistNow()
  }

  /* ----------------------------- 后台存档管理 ----------------------------- */

  /** 玩家存档摘要（在线状态 + 存档元信息） */
  playerSaveSummaries(): Array<{
    id: string
    name: string
    accountId: string
    online: boolean
    points: number
    cycle: number
    planets: number
    lastSeenAt?: number
    saveMeta?: Player['saveMeta']
  }> {
    return Object.values(this.state.players)
      .sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0))
      .map(player => ({
        id: player.id,
        name: player.name,
        accountId: player.id,
        online: this.sessions.has(player.id),
        points: player.points,
        cycle: player.cycle ?? 1,
        planets: player.planets.length,
        lastSeenAt: player.lastSeenAt,
        saveMeta: player.saveMeta
      }))
  }

  /** 重置玩家进度：保留账号、身份与母星，工厂/科技/发现等回到新档 */
  resetPlayerSave(playerId: string): { ok: boolean; wasOnline: boolean } {
    const player = this.state.players[playerId]
    if (!player) return { ok: false, wasOnline: false }
    const wasOnline = this.sessions.has(playerId)
    this.kick(playerId, 'save_reset')
    player.factory = createFactoryAccount()
    player.points = 0
    player.cycle = 1
    player.fleetMissions = []
    player.chatMessages = []
    player.discoveredSystems = {}
    player.lastSimulatedAt = Date.now()
    player.lastSeenAt = Date.now()
    delete player.saveMeta
    const home = player.planets[0]
    for (const planet of player.planets.slice(1)) {
      const key = positionKey(planet.position)
      if (this.state.planets[key]?.ownerId === playerId) delete this.state.planets[key]
    }
    player.planets = home ? [home] : []
    this.dirtyPlayers.add(playerId)
    this.dirty = true
    this.syncPlayers()
    return { ok: true, wasOnline }
  }

  /** 删除玩家在线存档（账号保留，下次登录创建新档） */
  deletePlayerSave(playerId: string): { ok: boolean; wasOnline: boolean } {
    if (!this.state.players[playerId]) return { ok: false, wasOnline: false }
    const wasOnline = this.sessions.has(playerId)
    this.kick(playerId, 'save_deleted')
    this.removePlayerData(playerId)
    this.dirty = true
    this.syncPlayers()
    return { ok: true, wasOnline }
  }

  /** 用备份覆盖玩家存档（仅内存；落盘由自动存档/退出时完成） */
  replacePlayerSave(player: Player): boolean {
    if (!player || typeof player.id !== 'string' || !player.id) return false
    this.kick(player.id, 'save_restored')
    for (const [key, planet] of Object.entries(this.state.planets)) {
      if (planet.ownerId === player.id) delete this.state.planets[key]
    }
    const account = this.state.accounts[player.id]
    if (account) {
      player.name = account.name
      player.profile = { ...(account.profile ?? { bio: '', avatarUrl: '' }) }
    }
    if (player.factory?.factory) getActivePlugins()?.restoreState(player.factory.factory)
    this.state.players[player.id] = player
    this.dirtyPlayers.add(player.id)
    this.dirty = true
    this.syncPlayers()
    return true
  }

  /**
   * 把 `sourceId` 的存档迁移/复制到 `targetId`。
   *
   * - move：目标接管源进度，源玩家存档从世界与分片中移除（账号保留，下次登录新开档）；
   * - copy：源存档保持不变，目标获得一份进度副本。
   *
   * 目标账号的昵称、头像、简介、母星与本地偏好保留；只替换工厂、科技、资源、
   * 周目、发现等游戏进度。聊天记录不迁移，避免把源玩家的私聊带给另一个账号。
   */
  migratePlayerSave(targetId: string, sourceId: string, mode: 'move' | 'copy'): SaveMigrationResult {
    const sourceOnline = this.sessions.has(sourceId)
    if (targetId === sourceId) {
      return { ok: false, error: 'same_player', targetOnline: this.sessions.has(targetId), sourceOnline }
    }
    const source = this.state.players[sourceId]
    if (!source) {
      return { ok: false, error: 'source_not_found', targetOnline: this.sessions.has(targetId), sourceOnline }
    }
    const targetAccount = this.state.accounts[targetId]
    let target = this.state.players[targetId]
    if (!target) {
      if (!targetAccount) {
        return { ok: false, error: 'target_not_found', targetOnline: false, sourceOnline }
      }
      target = this.createPlayer(targetAccount)
    }

    const targetOnline = this.sessions.has(targetId)
    this.kick(targetId, 'save_migrated')
    if (mode === 'move') this.kick(sourceId, 'save_migrated')

    // 在线玩家的插件状态可能还在内存里，克隆前先捕获
    if (source.factory?.factory) getActivePlugins()?.captureState(source.factory.factory)
    const migrated = structuredClone(source)

    // 身份与本地偏好以目标为准；进度字段沿用源存档
    migrated.id = targetId
    migrated.name = targetAccount?.name ?? target.name
    migrated.profile = { ...(targetAccount?.profile ?? target.profile ?? { bio: '', avatarUrl: '' }) }
    migrated.planets = target.planets
    migrated.isGMEnabled = target.isGMEnabled
    migrated.tutorialProgress = target.tutorialProgress
    migrated.privacyAgreed = target.privacyAgreed
    migrated.dismissedHints = target.dismissedHints
    migrated.hintsEnabled = target.hintsEnabled
    migrated.backgroundEnabled = target.backgroundEnabled
    migrated.chatMessages = []
    migrated.lastSeenAt = Date.now()
    migrated.lastSimulatedAt = Date.now()
    if (migrated.factory) migrated.factory.lastActiveAt = Date.now()
    delete migrated.saveMeta

    // 舰队任务与星系命名中的玩家引用改到目标账号
    const homePlanetId = migrated.planets[0]?.id
    migrated.fleetMissions = (migrated.fleetMissions ?? []).map(mission => ({
      ...mission,
      playerId: targetId,
      originPlanetId: homePlanetId ?? mission.originPlanetId
    }))
    if (migrated.discoveredSystems) {
      for (const record of Object.values(migrated.discoveredSystems)) {
        if (record.namedBy === sourceId) record.namedBy = targetId
      }
    }
    if (migrated.factory?.factory) getActivePlugins()?.restoreState(migrated.factory.factory)

    this.state.players[targetId] = migrated
    if (mode === 'move') this.removePlayerData(sourceId)
    this.dirtyPlayers.add(targetId)
    this.dirty = true
    this.syncPlayers()
    return { ok: true, targetOnline, sourceOnline }
  }

  /** 踢下线（后台操作使用） */
  kick(playerId: string, reason = 'kicked'): boolean {
    const session = this.sessions.get(playerId)
    if (!session) return false
    this.sessions.delete(playerId)
    session.connection.close(reason)
    return true
  }

  /** 当前会话使用的设备 ID（后台解绑时判断是否需要断开） */
  deviceOf(playerId: string): string | undefined {
    return this.sessions.get(playerId)?.deviceId
  }

  private removePlayerData(playerId: string): void {
    const player = this.state.players[playerId]
    if (player) {
      for (const planet of player.planets) {
        const key = positionKey(planet.position)
        if (this.state.planets[key]?.ownerId === playerId) delete this.state.planets[key]
      }
    }
    delete this.state.players[playerId]
    if (this.options.dataDir) removePlayerShard(this.options.dataDir, playerId)
    this.dirtyPlayers.delete(playerId)
    this.dirty = true
    this.syncPlayers()
  }

  /* -------------------------------- 命令 --------------------------------- */

  private consumeBudget(session: Session, now: number): boolean {
    if (now >= session.budgetResetAt) {
      session.commandBudget = this.options.commandRateLimit
      session.budgetResetAt = now + 1000
    }
    if (session.commandBudget <= 0) return false
    session.commandBudget -= 1
    return true
  }

  /** 接收命令：排队，保证不会在某个 tick 中途改变「当前玩家」 */
  enqueueCommand(session: Session, seq: number, command: GameCommand): void {
    if (!this.consumeBudget(session, Date.now())) {
      // 限流日志：便于发现异常客户端
      metrics.inc('commandRejects')
      logEvent('warn', 'room.command_rate_limited', {
        playerId: session.playerId,
        limit: this.options.commandRateLimit
      })
      session.connection.send({ t: 'reject', seq })
      return
    }
    this.pendingCommands.push({ session, seq, command })
    if (!this.ticking) {
      this.flushCommands(Date.now())
    }
  }

  /** 按玩家 ID 派发命令（供 WebSocket 层使用） */
  enqueueCommandFor(playerId: string, seq: number, command: GameCommand): void {
    const session = this.sessions.get(playerId)
    if (!session) return
    this.enqueueCommand(session, seq, command)
  }

  private flushCommands(now: number): void {
    let applied = false
    while (this.pendingCommands.length > 0) {
      const next = this.pendingCommands.shift()!
      if (this.applyCommandInternal(next, now)) applied = true
    }
    if (applied) {
      // 立即下发一次补丁，避免玩家等下一个 tick
      this.broadcast(now)
      this.dirty = true
    }
  }

  private applyCommandInternal(item: PendingCommand, _now: number): boolean {
    const player = this.state.players[item.session.playerId]
    if (!player) {
      item.session.connection.send({ t: 'reject', seq: item.seq })
      return false
    }
    this.world.player = player
    // 命令里的文本（如礼物报告）要按发起玩家的语言生成
    this.world.locale = item.session.locale
    const result = applyCommand(this.world, this.ctxFor(player, item.session.locale), item.command)

    const handledCommand = item.command
    if (handledCommand.type === 'galaxy.rename') {
      const discoverers = (this.world.players ?? []).filter(
        other => other.discoveredSystems?.[handledCommand.systemId]
      ).length
      console.log(
        `[room] 星系改名 ${player.id} ${handledCommand.systemId} → ${handledCommand.name} ok=${result.ok} 发现者=${discoverers}`
      )
    }

    // 诊断：确认改名命令是否真的到达服务端
    if (item.command.type === 'planet.rename') {
      console.log(
        `[room] 改名 ${player.id} ${item.command.planetId} → ${item.command.name} ok=${result.ok}` +
          (result.ok ? '' : ` reason=${result.reason ?? ''}`)
      )
    }
    if (!result.ok) {
      metrics.inc('commandRejects')
      // 未知命令类型通常意味着客户端被篡改，记一条日志便于排查
      logEvent(result.reason?.startsWith('unknown command') ? 'warn' : 'info', 'room.command_rejected', {
        playerId: player.id,
        reason: result.reason ?? 'rejected'
      })
      item.session.connection.send({ t: 'reject', seq: item.seq, reason: result.reason })
      return false
    }
    item.session.connection.send({ t: 'ack', seq: item.seq, batchAction: item.command.type === 'factory.batchUpgrade' ? result.batchAction : undefined })
    if (result.ok) this.dirtyPlayers.add(player.id)

    return true
  }

  /* -------------------------------- 推进 --------------------------------- */

  /**
   * 推进一个 tick
   *
   * 玩家阶段按玩家逐个执行；NPC 阶段每 tick 只执行一次
   * （NPC 行为需要一个「当前玩家」视角，取轮转到的玩家）。
   */
  /**
   * 断线宽限：在线玩家正常 tick；离线玩家只继续 30 秒，之后冻结。
   * 冻结期间不跑 CPU，重连时用 settleOffline 按 180 秒上限补算。
   */
  private shouldTickPlayer(player: Player, now: number): boolean {
    if (this.sessions.has(player.id)) return true
    const lastSeen = player.lastSeenAt ?? 0
    return now - lastSeen <= DISCONNECT_FREEZE_SECONDS * 1000
  }

  /**
   * 重连懒结算：只补“冻结后没有实际 tick 的部分”，并按 180 秒总上限封顶。
   * 这样 30 秒冻结只省 CPU，不会让玩家凭空损失产出。
   */
  private async settleOffline(player: Player): Promise<void> {
    const now = Date.now()
    const lastSeen = player.lastSeenAt ?? now
    const total = Math.min(Math.max(0, (now - lastSeen) / 1000), OFFLINE_SETTLE_MAX_SECONDS)
    const simulated = Math.max(0, ((player.lastSimulatedAt ?? lastSeen) - lastSeen) / 1000)
    const owed = Math.max(0, Math.floor(total - simulated))
    if (owed > 0) {
      await tickFactoryAccountAsync(player.factory, owed)
      this.dirtyPlayers.add(player.id)
    }
    player.lastSimulatedAt = now
  }

  /**
   * 插件运行期失败后 simHash 会变化。在线客户端不能继续用旧的插件集合
   * 接收权威快照，否则 UI/预测和实际模拟会分叉；这里直接断开让它们重新握手。
   */
  private checkPluginHash(): void {
    const next = getActivePlugins()?.simHash ?? ''
    if (!this.pluginSimHash) {
      this.pluginSimHash = next
      return
    }
    if (next === this.pluginSimHash) return
    const previous = this.pluginSimHash
    this.pluginSimHash = next
    metrics.inc('pluginRuntimeErrors')
    logEvent('warn', 'plugin.simhash_changed', { previous, next })
    for (const session of [...this.sessions.values()]) {
      session.connection.close('plugin state changed')
    }
  }

  async tickOnce(now: number = Date.now()): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    const startedAt = Date.now()

    try {
      this.checkPluginHash()
      // 先把排队的命令结算掉（此时不会与 tick 阶段交错）
      this.flushCommands(now)

      const players = Object.values(this.state.players)
      if (players.length === 0) {
        this.lastTickAt = now
        return
      }

      const delta = Math.min(Math.max((now - this.lastTickAt) / 1000, 0.001), 5)
      this.lastTickAt = now
      this.tick += 1

      // 按周目循环：每个活跃层单独跑三个阶段
      // 现在只有第 1 层有内容，但骨架先留着——否则 P6 上线时会漏改这里，
      // 导致第 2 层及以后的玩家永远不被 tick。
      for (const cycle of this.activeCycles()) {
        const cyclePlayers = players.filter(player => (player.cycle ?? 1) === cycle && this.shouldTickPlayer(player, now))
        if (cyclePlayers.length === 0) continue

        this.world.cycle = cycle

        // 阶段 1：每个玩家的队列与任务
        for (const player of cyclePlayers) {
          this.world.player = player
          this.world.locale = this.localeOf(player.id)
          await tickPlayerPhase(this.world, this.ctxFor(player, this.localeOf(player.id)), now, delta)
          player.lastSimulatedAt = now
          this.dirtyPlayers.add(player.id)
        }

        // 阶段 2：全局异步市场撮合（60 秒一次）
        const marketStartedAt = Date.now()
        const marketFills = tickGlobalMarket(this.world, Math.floor(now / 1000))
        metrics.observeMarket(Date.now() - marketStartedAt)
        if (marketFills > 0) {
          for (const player of Object.values(this.state.players)) this.dirtyPlayers.add(player.id)
        }
        this.state.globalMarket = this.world.globalMarket

        // 阶段 3：星门等世界级状态（NPC 已按工厂版 §14.2 下线）
        if (!this.world.gates && this.state.gates) this.world.gates = this.state.gates
        const captures = tickGatePhase(this.world, delta)
        if (this.world.gates) this.state.gates = this.world.gates
        this.announceCaptures(captures)

        // 阶段 3：报告裁剪
        for (const player of cyclePlayers) {
          this.world.player = player
          this.world.locale = this.localeOf(player.id)
          tickPlayerPostPhase(this.world, this.ctxFor(player, this.localeOf(player.id)), delta)
        }
      }

      this.state.lastTickAt = now
      this.broadcast(now)
      this.dirty = true
    } finally {
      this.ticking = false
      const cost = Date.now() - startedAt
      metrics.observeTick(cost)
      if (cost >= 200 && this.tick % 30 === 0) {
        logEvent('warn', 'room.slow_tick', {
          tick: this.tick,
          durationMs: cost,
          online: this.sessions.size,
          players: Object.keys(this.state.players).length
        })
      }
    }
  }

  /* -------------------------------- 广播 --------------------------------- */

  private static isEmptyPatch(patch: ReturnType<typeof buildPatch>): boolean {
    return (
      !patch.self &&
      !patch.factory &&
      !patch.reports &&
      !patch.planets &&
      !patch.removedPlanets &&
      !patch.debrisFields &&
      !patch.players &&
      !patch.events
    )
  }

  /**
   * 主菜单/登录页暂停该连接的增量补丁。
   * 连接、世界和玩家数据都保留，只是不再为它构建 patch，避免登录页每秒做一次大对象更新。
   */
  pause(playerId: string): void {
    const session = this.sessions.get(playerId)
    if (!session) return
    session.paused = true
    session.events.length = 0
  }

  /** 客户端切换当前查看的建筑；只影响 progress 下发范围 */
  setFocus(playerId: string, buildingId?: string): void {
    const session = this.sessions.get(playerId)
    if (!session) return
    session.focusBuildingId = buildingId && buildingId.length <= 128 ? buildingId : undefined
  }

  /**
   * 回到游戏：恢复补丁并先发一份全量快照。
   * 菜单期间可能已经过去很久，直接补发积压的增量既慢又容易产生重复事件。
   */
  resume(playerId: string): void {
    const session = this.sessions.get(playerId)
    if (!session?.paused) return
    session.paused = false
    session.events.length = 0

    const player = this.state.players[playerId]
    if (!player) return

    const snapshot = buildSnapshot(this.world, player, {
      tick: this.tick,
      now: Date.now(),
      visibility: this.options.visibility,
      onlinePlayerIds: [...this.sessions.keys()]
    })
    seedPatchState(session.patchState, snapshot)
    session.connection.send({
      t: 'snapshot',
      tick: this.tick,
      serverTime: Date.now(),
      snapshot
    })
  }

  /** 给所有在线玩家下发增量补丁 */
  broadcast(now: number): void {
    if (this.sessions.size === 0) return
    const onlinePlayerIds = [...this.sessions.keys()]
    // 玩家档案（含排行榜分数）与连接无关，每 tick 只算一次；
    // 否则每个连接都会重复遍历全部玩家并做 62 材料窗口统计。
    const shared: PatchShared = {
      profiles: collectPlayerProfiles(this.world, onlinePlayerIds),
      profilesJson: ''
    }
    shared.profilesJson = JSON.stringify(shared.profiles)

    for (const session of this.sessions.values()) {
      if (session.paused) continue
      const player = this.state.players[session.playerId]
      if (!player) continue

      const events = session.events.splice(0, session.events.length)
      const patch = buildPatch(this.world, player, session.patchState, {
        tick: this.tick,
        now,
        visibility: this.options.visibility,
        onlinePlayerIds,
        events,
        focusBuildingId: session.focusBuildingId,
        shared
      })

      if (Room.isEmptyPatch(patch)) continue
      session.connection.send(patch)
    }
  }

  /** 仅用于测试/诊断：当前在线玩家的 ID */
  onlinePlayerIds(): string[] {
    return [...this.sessions.keys()]
  }

  /** 仅用于测试/诊断：读取某个玩家的公开档案 */
  profileOf(playerId: string): Player | undefined {
    return this.state.players[playerId]
  }

  /** 仅用于测试/诊断：可见星系快照（绕过 socket） */
  snapshotFor(playerId: string): WorldSnapshot | null {
    const player = this.state.players[playerId]
    if (!player) return null
    return buildSnapshot(this.world, player, {
      tick: this.tick,
      now: Date.now(),
      visibility: this.options.visibility,
      onlinePlayerIds: [...this.sessions.keys()]
    })
  }

  /** 仅用于测试/诊断：当前所有玩家 */
  players(): Player[] {
    return allPlayers(this.world)
  }

  /** 后台改档后立即落盘（全局 + 全部玩家分片），避免等待自动存档 */
  persistNow(): boolean {
    if (!this.options.dataDir) return false
    const startedAt = Date.now()
    const ok = saveWorld(join(this.options.dataDir, 'world.json'), this.state)
    metrics.observeSave(ok, Date.now() - startedAt)
    if (!ok) logEvent('error', 'persist.persist_now_failed', { players: Object.keys(this.state.players).length })
    return ok
  }
}
