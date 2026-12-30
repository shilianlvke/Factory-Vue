/**
 * 房间（Room）：服务端世界的编排层，只负责组装与转发。
 *
 * 会话/命令队列/tick/广播/存档/登录与账号请求分别位于
 * SessionRegistry、CommandQueue、TickLoop、BroadcastService、
 * SaveAdminFacade、JoinService 与 AccountGateway；不依赖 `ws`。
 */
import { deserializeSiteCoordinate as deserializeLandingSite } from '@/core/coordinates'
import { isOutpostOccupied } from './homeworld/service'
import { createHmac } from 'node:crypto'
import { OFFLINE_SETTLE_MAX_SECONDS } from '@/config/factory/balance'
import { WARP_DRIVES } from '@/config/warpConfig'
import type { GameCommand } from '@/core/commands'
import { defaultGameContext, type GameContext } from '@/core/context'
import { deserializeSiteCoordinate } from '@/core/coordinates/serialize'
import type {
  AccountRequestMessage,
  AccountResultMessage,
  CandidateBatchView,
  CandidateSystemView,
  InviteAnchorView,
  InviteSummaryView,
  TemplatePreviewView,
  TemplateSummaryView,
  VisibilityMode,
  WorldSnapshot
} from '@/core/protocol'
import { sha256Hex } from '@/core/sha256'
import type { TranslateFn, World } from '@/core/types'
import { createWorld } from '@/core/world'
import type { Locale } from '@/locales'
import { createGlobalMarketState, syncGlobalMarketMirror } from '@/logic/factory/globalMarket'
import * as playerBootstrap from '@/logic/playerBootstrap'
import { type CandidateBatch, CandidateError, candidateView } from '@/logic/starmap'
import { type GenerationConfig, previewTemplate, TemplateError, type TemplateScope } from '@/logic/worldgen'
import type { Planet, Player, PlayerSpawn } from '@/types/game'
import { type AccessAction, QueryGuard } from './access/queryGuard'
import type { AccountAuditEvent } from './accounts'
import { AccountService } from './accounts'
import { CandidateService } from './candidates/service'
import { clearCharacterTraces, hasCharacter } from './character/service'
import type { ServerConfigStore } from './config'
import { ExploreService } from './explore/service'
import { claimHomeworld, HomeworldClaimError } from './homeworld/service'
import {
  applyInviteReward,
  consumeInvite,
  createInvite as createInviteRecord,
  INVITE_REWARD_CREDIT,
  type InviteRecord,
  inviteStatusOf,
  resolveInvite,
  revokeInvite
} from './invites/service'
import type { JoinInput, JoinResult } from './joinService'
import type { MailService } from './mail/mailService'
import { createPlayerForAccount, syncWorldPlayers } from './playerFactory'
import type { RegionBinder } from './regions/binder'
import type { RoomServices } from './roomServices'
import { createRoomServices } from './roomServices'
import type { ClientConnection, Session } from './session'
import { localView } from './starmap/local'
import { systemView } from './starmap/service'
import type { ServerState } from './state'
import {
  deleteCustomTemplate,
  importSharedTemplate,
  listTemplatesFor,
  resolveTemplate,
  revokeCustomTemplateShare,
  saveCustomTemplate,
  shareCustomTemplate
} from './templates/service'
import { TranslatorRegistry } from './translatorRegistry'
import { type VisitGrant, VisitService } from './visits/service'
import { currentSiteOf } from './warp/location'
import { executeWarp, planWarp } from './warp/service'

export type { JoinFailure, JoinInput, JoinResult } from './joinService'
export type { SaveMigrationResult } from './saveAdminFacade'
export type { ClientConnection, Session } from './session'

export interface RoomOptions {
  /** 联机运行时配置的唯一权威来源（热更新由 ServerConfigStore 通知） */
  config: ServerConfigStore
  /** 每个连接最多缓存多少条待发事件 */
  maxEventsPerSession?: number
  /** 服务端本地配置与备份目录。 */
  dataDir?: string
  /** 账号审计回调 */
  audit?: (event: AccountAuditEvent) => void
  /** 登录令牌有效期（毫秒）；<=0 使用默认 30 天 */
  accountTokenTtlMs?: number
  /** 显式内容/插件上下文；未提供时回退进程级单例（迁移期兼容） */
  context?: GameContext
  /** 邮件服务：验证码、票据与安全通知；未传入时邮箱相关功能不可用 */
  mail?: MailService | null
  /** 发行区绑定器；未传入时账号服务使用无 GeoIP 降级实例 */
  regionBinder?: RegionBinder
}

export class Room {
  readonly state: ServerState
  readonly world: World
  readonly accounts: AccountService
  /** 邮件服务；未配置 dataDir 的测试环境可以为 null */
  readonly mail: MailService | null
  /** 房间持有的内容/插件上下文；tick、存档与后台操作统一从这里读取 */
  readonly context: GameContext
  /** 非配置类的房间运行参数；所有联机配置统一从 configStore 读取 */
  private readonly options: { maxEventsPerSession: number; dataDir: string; accountTokenTtlMs: number }
  private readonly configStore: ServerConfigStore
  private readonly translators: TranslatorRegistry
  private readonly services: RoomServices
  private readonly visits = new VisitService()
  private readonly candidates = new CandidateService()
  private readonly explore = new ExploreService()
  private readonly access = new QueryGuard()
  private readonly audit?: (event: AccountAuditEvent) => void

  /** 启动期离线补算的秒数与基准时间；由 settleServerRestart 消费。 */
  private restartAt = Date.now()
  private pendingRestartSeconds = 0
  private generation = 1
  private savedGeneration = 0
  /** 自上次落盘以来发生变化的玩家 ID（用于分片存档） */
  private readonly dirtyPlayers = new Set<string>()

  constructor(state: ServerState, options: RoomOptions) {
    this.state = state
    this.configStore = options.config
    this.context = options.context ?? defaultGameContext()
    this.options = {
      maxEventsPerSession: options.maxEventsPerSession ?? 200,
      dataDir: options.dataDir ?? '',
      accountTokenTtlMs: options.accountTokenTtlMs ?? 0
    }
    this.audit = options.audit
    // 存档状态跟随唯一配置源；热更新只通过 ServerConfigStore 触发
    state.gameSpeed = this.configStore.get().gameSpeed
    state.locale = this.configStore.get().locale
    this.accounts = new AccountService(state, {
      policy: () => {
        const config = this.configStore.get()
        return {
          registrationMode: config.registrationMode,
          maxAccounts: config.maxAccounts,
          requireEmailVerification: config.requireEmailVerification
        }
      },
      audit: options.audit,
      tokenTtlMs: () => this.options.accountTokenTtlMs,
      emailVerifier: options.mail ?? undefined,
      mailNotifier: options.mail ?? undefined,
      regionBinder: options.regionBinder
    })
    this.mail = options.mail ?? null

    const players = Object.values(state.players)
    this.world = createWorld({
      player: players[0] ?? playerBootstrap.initializePlayer('system', 'System'),
      players,
      planets: state.planets,
      debrisFields: state.debrisFields,
      locale: state.locale,
      gameSpeed: state.gameSpeed,
      context: this.context
    })
    this.world.resolveLanding = (player, position) => {
      const registry = state.coordinateRegistry
      if (!registry || !player.spawn) return
      const { universeId, region, galaxy, system, planet: home } = deserializeLandingSite(player.spawn.coordinate)
      const entry = registry.findSystem(universeId, region, galaxy, system)
      const planet = entry?.record.planets.find(item => item.index === position)
      if (entry?.status !== 'active' || !planet || planet.biome === 'gas' || home === position ||
        registry.isPlanetOccupied(universeId, region, galaxy, system, position)) return
      const systemKey = [region, galaxy, system].join('/')
      if (isOutpostOccupied(state, systemKey, position)) return
      return { systemKey, home, bias: planet.resourceBias }
    }
    // 联机市场为全局共享订单簿；单机仍使用账户本地市场
    this.world.globalMarket = state.globalMarket ?? createGlobalMarketState(Math.floor(Date.now() / 1000))
    state.globalMarket = this.world.globalMarket
    for (const player of players) player.factory.market.global = true
    syncGlobalMarketMirror(this.world)

    this.translators = new TranslatorRegistry((playerId, event) => this.services.sessions.pushEvent(playerId, event))
    this.services = createRoomServices({
      state: this.state,
      world: this.world,
      accounts: this.accounts,
      mail: this.mail,
      context: this.context,
      maxEventsPerSession: this.options.maxEventsPerSession,
      dataDir: this.options.dataDir,
      visibility: () => this.visibility,
      tick: () => this.services.ticker.tick,
      commandRateLimit: () => this.configStore.get().commandRateLimit,
      defaultLocale: () => this.configStore.get().locale,
      ensureTranslator: locale => this.translators.ensure(locale),
      ctxFor: (player, locale) => this.translators.ctxFor(player, locale),
      markDirty: () => {
        this.generation += 1
      },
      markPlayerDirty: playerId => this.dirtyPlayers.add(playerId),
      clearPlayerDirty: playerId => this.dirtyPlayers.delete(playerId),
      syncPlayers: () => syncWorldPlayers(this.state, this.world),
      createPlayer: account => createPlayerForAccount(this.state, account, player => this.dirtyPlayers.add(player.id)),
      revokeVisits: playerId => this.revokeVisits(playerId),
      releaseHomeworld: playerId => this.releaseHomeworld(playerId),
      clearCandidates: playerId => this.clearCandidates(playerId),
      kick: (playerId, reason) => this.kick(playerId, reason)
    })

    // 服务端停机期间最多补算 3 分钟；超过宽限后冻结，不再追平离线时长。
    const restartAt = Date.now()
    const elapsedMs = Math.min(
      Math.max(0, restartAt - (state.lastTickAt ?? restartAt)),
      OFFLINE_SETTLE_MAX_SECONDS * 1_000
    )
    this.restartAt = restartAt
    this.pendingRestartSeconds = elapsedMs >= 60_000 ? Math.floor(elapsedMs / 1000) : 0
    state.lastTickAt = restartAt
    syncGlobalMarketMirror(this.world)
  }

  get tickCount(): number {
    return this.services.ticker.tick
  }

  get onlineCount(): number {
    return this.services.sessions.size
  }

  get playerCount(): number {
    return Object.keys(this.state.players).length
  }

  /** 待结算命令数：后台态势感知读它判断积压 */
  get commandQueueDepth(): number {
    return this.services.queue.depth
  }

  get visibility(): VisibilityMode {
    return this.configStore.get().visibility
  }

  isDirty(): boolean {
    return this.generation !== this.savedGeneration || this.dirtyPlayers.size > 0
  }

  get saveGeneration(): number {
    return this.generation
  }

  /** 只确认开始保存时的代次，等待期间新加入的玩家仍在脏集合内。 */
  markClean(generation: number): void {
    this.savedGeneration = generation
  }

  consumeDirtyPlayers(): string[] {
    const ids = [...this.dirtyPlayers]
    this.dirtyPlayers.clear()
    return ids
  }

  restoreDirtyPlayers(ids: readonly string[]): void {
    for (const id of ids) this.dirtyPlayers.add(id)
  }

  async ensureTranslator(locale: Locale): Promise<TranslateFn> {
    return this.translators.ensure(locale)
  }

  async join(input: JoinInput, connection: ClientConnection): Promise<JoinResult> {
    return this.services.joinService.join(input, connection)
  }

  leave(playerId: string, connection: ClientConnection): void {
    this.services.joinService.leave(playerId, connection)
  }

  /** 启动期离线补算：必须在监听端口前调用，确保首个 tick/首个玩家加入前世界已追平。 */
  async settleServerRestart(): Promise<void> {
    if (this.pendingRestartSeconds <= 0) return
    const seconds = this.pendingRestartSeconds
    this.pendingRestartSeconds = 0
    await this.services.joinService.settleServerRestart(seconds, this.restartAt)
  }

  async handleAccountRequest(
    playerId: string,
    request: AccountRequestMessage
  ): Promise<{ result: AccountResultMessage; disconnect: boolean }> {
    return this.services.accountGateway.handle(playerId, request)
  }

  /**
   * 应用热更新。配置本身已由 ServerConfigStore 更新并持久化；
   * 这里只把新值同步到世界状态与账号策略（tick/autosave 等需重启字段不在此生效）。
   */
  applyOnlineConfig(): void {
    const config = this.configStore.get()
    this.state.gameSpeed = config.gameSpeed
    this.state.locale = config.locale
    this.generation += 1
  }

  /* ----------------------------- 存档 / 后台 ----------------------------- */
  /** 后台存档门面；台账查询/重置/恢复/迁移都从这里走，Room 不再逐个转发。 */
  get saveAdmin(): RoomServices['saveAdmin'] {
    return this.services.saveAdmin
  }

  kick(playerId: string, reason = 'kicked'): boolean {
    return this.services.sessions.close(playerId, reason)
  }

  persistNow(): boolean {
    return this.services.saveAdmin.persistNow()
  }

  /* -------------------------------- 命令 --------------------------------- */

  enqueueCommand(session: Session, seq: number, command: GameCommand): void {
    this.services.queue.enqueue(session, seq, command)
  }

  enqueueCommandFor(playerId: string, seq: number, command: GameCommand, marketId?: string): void {
    this.services.queue.enqueueFor(playerId, seq, command, marketId)
  }

  /* -------------------------------- 推进 --------------------------------- */

  async tickOnce(now: number = Date.now()): Promise<void> {
    await this.services.ticker.tickOnce(now)
  }

  /* -------------------------------- 广播 --------------------------------- */

  pause(playerId: string): void {
    this.services.sessions.markPaused(playerId, true)
    this.services.sessions.clearEvents(playerId)
  }

  setFocus(playerId: string, buildingId?: string): void {
    this.services.sessions.setFocus(playerId, buildingId)
  }

  resume(playerId: string): void {
    this.services.broadcaster.resume(playerId)
  }

  broadcast(now: number): void {
    this.services.broadcaster.broadcast(now)
  }

  onlinePlayerIds(): string[] {
    return this.services.broadcaster.onlinePlayerIds()
  }

  profileOf(playerId: string): Player | undefined {
    return this.state.players[playerId]
  }

  /** 只定位当前账号自己的母星；不接受地址，也不遍历其他玩家。 */
  selfSite(playerId: string): Planet['position'] | null {
    return this.selfSiteDetails(playerId)?.position ?? null
  }

  /** 本人母星的渲染位置与权威地址；旧存档没有 coordinate 时只给位置。 */
  selfSiteDetails(playerId: string): { position: Planet['position']; coordinate?: Planet['coordinate'] } | null {
    const viewer = this.profileOf(playerId)
    if (!viewer) return null
    const planet = viewer.planets.find(candidate => candidate.id === viewer.homeworldPlanetId)
    if (!planet) return null
    return { position: planet.position, ...(planet.coordinate ? { coordinate: planet.coordinate } : {}) }
  }

  /** 为自己当前母星签发一张短时来访票据；没有母星时返回 null。 */
  grantVisit(playerId: string): VisitGrant | null {
    const site = this.selfSiteDetails(playerId)
    const grant = site ? this.visits.grant(playerId, site) : null
    if (grant)
      this.audit?.({
        type: 'visit.grant',
        accountId: playerId,
        accountName: this.profileOf(playerId)?.name,
        detail: `ttl=${Math.round((grant.expiresAt - Date.now()) / 1000)}s`
      })
    return grant
  }

  /** 解析来访票据；首次解析绑定到当前账号，之后只有同一账号可用。 */
  resolveVisit(
    playerId: string,
    token: string
  ): { position: Planet['position']; coordinate?: Planet['coordinate'] } | null {
    const site = this.visits.resolve(token, playerId)
    if (site)
      this.audit?.({
        type: 'visit.resolve',
        accountId: playerId,
        accountName: this.profileOf(playerId)?.name
      })
    return site
  }

  revokeVisit(playerId: string, token: string): boolean {
    const ok = this.visits.revoke(token, playerId)
    this.audit?.({
      type: ok ? 'visit.revoke' : 'visit.revoke_failed',
      accountId: playerId,
      accountName: this.profileOf(playerId)?.name
    })
    return ok
  }

  /** 账号或玩家数据被删除时清空其签发的来访票据。 */
  revokeVisits(playerId: string): void {
    this.visits.revokeAll(playerId)
  }

  /** 账号删除时释放注册表里的母星与基地，旧存档没有坐标则跳过。 */
  releaseHomeworld(playerId: string): void {
    const player = this.state.players[playerId]
    const registry = this.state.coordinateRegistry
    if (!player || !registry) return
    for (const planet of player.planets) {
      if (!planet.coordinate) continue
      const coordinate = deserializeSiteCoordinate(planet.coordinate)
      const body = registry.findBody(coordinate)
      if (body?.ownerId === playerId && body.status === 'active') {
        registry.retireBody(coordinate, 'account_deleted')
      }
    }
  }

  clearCandidates(playerId: string): void {
    this.candidates.clear(playerId)
  }

  /**
   * 玩家自助删除在线角色：只清该账号在本宇宙的角色痕迹，账号本体保留。
   *
   * - 母星行星在注册表里释放归属，可被后来者重新落户，不退休、不写墓表；
   * - 清空 spawn、账号级母星选择、玩家分片、市场挂单、未用完邀请码、来访票据与候选缓存；
   * - 在线连接会以 `character_deleted` 断开，客户端据此提示账号状态已变化、不再自动重连。
   */
  deleteCharacter(
    accountId: string,
    confirm: string
  ):
    | { ok: true; releasedPlanets: string[]; orders: number; invites: number }
    | { ok: false; error: 'account_not_found' | 'account_disabled' | 'character_not_found' | 'confirm_mismatch' } {
    const account = this.state.accounts[accountId]
    if (!account) return { ok: false, error: 'account_not_found' }
    if (account.status === 'disabled') return { ok: false, error: 'account_disabled' }
    if (!hasCharacter(this.state, accountId, this.state.universeId)) {
      return { ok: false, error: 'character_not_found' }
    }
    // 呼号在服务端统一大写存储，确认输入按同一口径比较
    if (confirm.trim().toUpperCase() !== account.name.trim().toUpperCase()) {
      return { ok: false, error: 'confirm_mismatch' }
    }

    this.kick(accountId, 'character_deleted')
    this.revokeVisits(accountId)
    this.clearCandidates(accountId)

    const traces = clearCharacterTraces(this.state, accountId, this.state.universeId)
    // 世界与状态通常共用同一份市场；极少数旧档会在启动时另建镜像，这里一并清理
    if (this.world.globalMarket && this.world.globalMarket !== this.state.globalMarket) {
      this.world.globalMarket.orders = this.world.globalMarket.orders.filter(order => order.ownerId !== accountId)
    }
    // 玩家存档、星球前哨记录与分片文件统一由存档门面移除并同步世界
    this.saveAdmin.removePlayerData(accountId)

    this.audit?.({
      type: 'account.character_deleted',
      accountId,
      accountName: account.name,
      detail: JSON.stringify({
        universe_id: this.state.universeId,
        released_planets: traces.releasedPlanets,
        market_orders: traces.orders,
        invites: traces.invites
      })
    })
    this.generation += 1
    this.persistNow()
    return { ok: true, ...traces }
  }

  /** 生成或刷新当前账号的候选批次；不写注册表。 */
  starmapLocal(playerId: string, universeId: string, region: number) {
    if (universeId !== this.state.universeId) return null
    const viewer = this.profileOf(playerId)
    if (!viewer) return null
    const anchor = this.exploreAnchor(playerId, universeId)
    if (!anchor) return { ok: false as const, error: 'HOMEWORLD_REQUIRED' }
    if (anchor.region !== region) return { ok: false as const, error: 'REGION_MISMATCH' }
    const catalogKey = this.state.coordinateRegistry?.catalogKey()
    if (!catalogKey) return { ok: false as const, error: 'COORDINATE_UNAVAILABLE' }
    const warpTier = viewer.warpDriveTier ?? 1
    return {
      ok: true as const,
      view: localView(this.state, viewer, region, anchor, catalogKey, WARP_DRIVES[warpTier].rangeLy)
    }
  }

  starmapSystem(playerId: string, universeId: string, region: number, galaxy: bigint, system: bigint) {
    if (universeId !== this.state.universeId) return null
    const viewer = this.profileOf(playerId)
    if (!viewer) return null
    return systemView(this.state, viewer, region, galaxy, system)
  }

  warpPlan(playerId: string, universeId: string, region: number, system: string, requestId: number) {
    if (universeId !== this.state.universeId) return null
    const viewer = this.profileOf(playerId)
    if (!viewer) return null
    return planWarp(this.state, viewer, region, system, requestId)
  }

  warpExecute(playerId: string, universeId: string, region: number, system: string, requestId: number) {
    if (universeId !== this.state.universeId) return null
    const viewer = this.profileOf(playerId)
    if (!viewer) return null
    const result = executeWarp(this.state, viewer, region, system, requestId)
    if (result.ok && result.mission) {
      this.dirtyPlayers.add(playerId)
      this.generation += 1
      this.persistNow()
      this.audit?.({
        type: 'warp.execute',
        accountId: playerId,
        accountName: viewer.name,
        detail: `${result.mission.origin}→${result.mission.destination} / ${result.mission.legs.length} 段 / ${result.mission.fuelReserved} 燃料`
      })
    }
    return result
  }

  exploreCandidates(playerId: string, universeId: string, nonce: number) {
    if (universeId !== this.state.universeId) return null
    const viewer = this.profileOf(playerId)
    if (!viewer) return null
    const anchor = this.exploreAnchor(playerId, universeId)
    if (!anchor) return { ok: false as const, error: 'HOMEWORLD_REQUIRED' }
    const catalogKey = this.state.coordinateRegistry?.catalogKey()
    if (!catalogKey) return { ok: false as const, error: 'COORDINATE_UNAVAILABLE' }
    const result = this.explore.candidates({
      playerId,
      anchor,
      catalogKey,
      visited: new Set(Object.keys(viewer.discoveredSystems ?? {})),
      nonce
    })
    if (!result.ok) return result
    return {
      ok: true as const,
      universeId,
      expiresAt: result.expiresAt,
      refreshAvailableAt: result.refreshAvailableAt,
      candidates: result.candidates.map(candidate => ({
        candidateId: candidate.candidateId,
        catalogKey: candidate.catalogKey,
        system: candidate.system.toString(),
        position: candidate.position,
        distanceLy: candidate.distanceLy,
        starClass: candidate.starClass,
        planetCount: candidate.planetCount
      }))
    }
  }

  exploreClaim(playerId: string, universeId: string, candidateId: string) {
    if (universeId !== this.state.universeId) return null
    const viewer = this.profileOf(playerId)
    if (!viewer) return null
    const anchor = this.exploreAnchor(playerId, universeId)
    if (!anchor) return { ok: false as const, error: 'HOMEWORLD_REQUIRED' }
    const registry = this.state.coordinateRegistry
    const catalogKey = registry?.catalogKey()
    if (!registry || !catalogKey) return { ok: false as const, error: 'COORDINATE_UNAVAILABLE' }
    const result = this.explore.claim({ player: viewer, anchor, catalogKey, candidateId, registry })
    if (!result.ok) return result
    this.audit?.({
      type: 'explore.claim',
      accountId: playerId,
      accountName: viewer.name,
      detail: `${result.coordinate.region.toString(16).padStart(4, '0')}:${result.coordinate.system.toString(16).padStart(14, '0')}`
    })
    this.persistNow()
    return {
      ok: true as const,
      universeId,
      catalogKey: `${result.coordinate.region.toString(16).padStart(4, '0')}:${result.coordinate.system.toString(16).padStart(14, '0')}`,
      system: result.coordinate.system.toString(),
      starClass: result.starClass
    }
  }

  private exploreAnchor(playerId: string, universeId: string): ReturnType<typeof deserializeSiteCoordinate> | null {
    const viewer = this.profileOf(playerId)
    if (!viewer) return null
    return currentSiteOf(viewer, universeId)
  }

  requestCandidates(
    playerId: string,
    universeId: string,
    request: {
      templateId: string
      templateVersion?: number
      config?: GenerationConfig
      refresh?: boolean
      candidateId?: string
    }
  ): { ok: true; batch: CandidateBatchView } | { ok: false; error: string; retryAfterMs?: number } {
    const account = this.state.accounts[playerId]
    if (account?.profile?.spawns?.[universeId]) {
      return { ok: false, error: 'SPAWN_ALREADY_CLAIMED' }
    }
    const code = account?.regionBinding?.regionCode
    const region = code ? Number.parseInt(code, 16) : Number.NaN
    if (!code || !Number.isInteger(region)) {
      return { ok: false, error: 'REGION_REQUIRED' }
    }
    const template = account ? resolveTemplate(account, request.templateId) : undefined
    if (!template) return { ok: false, error: 'TEMPLATE_NOT_FOUND' }
    if (request.templateVersion !== undefined && request.templateVersion !== template.version) {
      return { ok: false, error: 'TEMPLATE_VERSION_UNSUPPORTED' }
    }
    const catalogKey = this.state.coordinateRegistry?.catalogKey()
    if (!catalogKey) return { ok: false, error: 'COORDINATE_UNAVAILABLE' }
    try {
      if (request.candidateId && request.config) {
        const current = this.candidates.current(playerId)
        if (current?.source !== 'standard') return { ok: false, error: 'CANDIDATE_NOT_FOUND' }
        const regenerated = this.candidates.regenerate(
          playerId,
          request.candidateId,
          request.config,
          Date.now(),
          (galaxy, system) => Boolean(this.state.coordinateRegistry?.isSystemUsed(universeId, region, galaxy, system))
        )
        if (!regenerated.ok || !regenerated.batch) {
          return { ok: false, error: regenerated.error ?? 'CANDIDATE_INVALID', retryAfterMs: regenerated.retryAfterMs }
        }
        return { ok: true, batch: this.candidateBatchView(regenerated.batch) }
      }
      const result = this.candidates.request({
        accountId: playerId,
        universeId,
        region,
        template: template.template,
        config: template.config ? { ...template.config, ...request.config } : request.config,
        catalogKey,
        refresh: Boolean(request.refresh),
        isUsed: (galaxy, system) =>
          Boolean(this.state.coordinateRegistry?.isSystemUsed(universeId, region, galaxy, system))
      })
      if (!result.ok || !result.batch) {
        return {
          ok: false,
          error: result.error ?? 'CANDIDATE_INVALID',
          retryAfterMs: result.retryAfterMs
        }
      }
      return {
        ok: true,
        batch: this.candidateBatchView(result.batch)
      }
    } catch (error) {
      if (error instanceof TemplateError || error instanceof CandidateError) {
        return { ok: false, error: error.code }
      }
      throw error
    }
  }

  private candidateBatchView(batch: CandidateBatch): CandidateBatchView {
    return {
      batchId: batch.batchId,
      nonce: batch.nonce,
      templateId: batch.templateId,
      templateVersion: batch.templateVersion,
      configHash: batch.configHash,
      expiresAt: batch.expiresAt,
      refreshAvailableAt: batch.refreshAvailableAt,
      source: batch.source,
      candidates: batch.systems.map(candidateView) as CandidateSystemView[]
    }
  }

  /** 候选落位：注册表 + 账号 spawn 原子写入；玩家首档由下一次 join 创建。 */
  claimHomeworld(
    playerId: string,
    universeId: string,
    request: { candidateId: string; planetIndex: number; requestId: number; claimId?: string; name?: string }
  ): { ok: true; spawn: PlayerSpawn } | { ok: false; error: string } {
    const claimId = request.claimId || String(request.requestId)
    const account = this.state.accounts[playerId]
    if (!account) return { ok: false, error: 'ACCOUNT_NOT_FOUND' }
    const existing = account.profile?.spawns?.[universeId]
    if (existing?.claimId === `claim_${claimId}`) return { ok: true, spawn: existing }
    if (existing) return { ok: false, error: 'SPAWN_ALREADY_CLAIMED' }
    const batch = this.candidates.current(playerId)
    const candidate = this.candidates.find(playerId, request.candidateId)
    if (!batch || batch.source !== 'standard' || !candidate) return { ok: false, error: 'CANDIDATE_INVALID' }
    try {
      const spawn = claimHomeworld({
        state: this.state,
        account,
        universeId,
        candidate,
        template: candidate.template,
        config: candidate.config,
        planetIndex: request.planetIndex,
        requestId: request.requestId,
        claimId,
        name: request.name
      })
      this.candidates.clear(playerId)
      return { ok: true, spawn }
    } catch (error) {
      if (error instanceof HomeworldClaimError) return { ok: false, error: error.code }
      if (error instanceof TemplateError || error instanceof CandidateError) return { ok: false, error: error.code }
      throw error
    }
  }

  /** 邀请码只锚定邀请人母星所在恒星系，不暴露行星/基地坐标。 */
  createInvite(
    playerId: string,
    universeId: string,
    input: { ttlDays?: 7 | 30; maxUses?: 1 | 3 | 5; note?: string }
  ): { ok: true; invite: InviteSummaryView } | { ok: false; error: string } {
    if (universeId !== this.state.universeId) return { ok: false, error: 'CROSS_UNIVERSE_UNAVAILABLE' }
    const account = this.state.accounts[playerId]
    if (!account) return { ok: false, error: 'ACCOUNT_NOT_FOUND' }
    const regionCode = account.regionBinding?.regionCode
    const spawn = account.profile?.spawns?.[universeId]
    if (!regionCode || !spawn) return { ok: false, error: 'HOMEWORLD_REQUIRED' }
    const coordinate = deserializeSiteCoordinate(spawn.coordinate)
    if (coordinate.universeId !== universeId || coordinate.region !== Number.parseInt(regionCode, 16)) {
      return { ok: false, error: 'HOMEWORLD_REQUIRED' }
    }
    try {
      const record = createInviteRecord((this.state.invites ??= []), {
        inviterId: playerId,
        universeId,
        regionCode,
        galaxyId: coordinate.galaxy,
        systemId: coordinate.system,
        ttlMs: input.ttlDays === 30 ? 30 * 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000,
        maxUses: input.maxUses,
        note: input.note
      })
      this.state.invites.push(record)
      this.audit?.({ type: 'invite.created', accountId: playerId, detail: sha256Hex(record.code).slice(0, 16) })
      return { ok: true, invite: this.inviteSummary(record) }
    } catch {
      return { ok: false, error: 'INVITE_CREATE_FAILED' }
    }
  }

  listInvites(playerId: string, universeId: string): InviteSummaryView[] {
    if (universeId !== this.state.universeId) return []
    return (this.state.invites ?? [])
      .filter(record => record.inviterId === playerId && record.universeId === universeId)
      .sort((left, right) => right.createdAt - left.createdAt)
      .map(record => this.inviteSummary(record))
  }

  revokeInvite(playerId: string, code: string): { ok: true } | { ok: false; error: string } {
    const record = (this.state.invites ?? []).find(
      item => item.inviterId === playerId && item.code.replace(/-/g, '') === code.replace(/-/g, '').toUpperCase()
    )
    if (!record) return { ok: false, error: 'INVITE_INVALID' }
    revokeInvite(record)
    this.audit?.({ type: 'invite.revoked', accountId: playerId, detail: sha256Hex(record.code).slice(0, 16) })
    return { ok: true }
  }

  /** 兑换预览：同区返回附近候选；跨区/跨宇宙只返回恒星系骨架。 */
  resolveInvite(
    playerId: string,
    code: string,
    options: { refresh?: boolean; candidateId?: string; config?: GenerationConfig } = {}
  ):
    | {
        ok: true
        scope: 'invite' | 'system'
        reason?: 'INVITE_UNIVERSE_MISMATCH' | 'INVITE_REGION_MISMATCH'
        invite: InviteSummaryView
        batch?: CandidateBatchView
        anchor?: InviteAnchorView
      }
    | { ok: false; error: string } {
    const account = this.state.accounts[playerId]
    if (!account) return { ok: false, error: 'ACCOUNT_NOT_FOUND' }
    if (account.profile?.spawns?.[this.state.universeId]) return { ok: false, error: 'SPAWN_ALREADY_CLAIMED' }
    const regionCode = account.regionBinding?.regionCode
    if (!regionCode) return { ok: false, error: 'REGION_REQUIRED' }
    const result = resolveInvite(this.state.invites ?? [], {
      code,
      universeId: this.state.universeId,
      regionCode
    })
    if (!result.ok) {
      return { ok: false, error: result.error }
    }
    const anchor = this.inviteAnchor(result.record)
    if (!anchor) return { ok: false, error: 'INVITE_INVALID' }
    if (result.scope !== 'invite') {
      this.audit?.({ type: 'invite.scope_denied', accountId: playerId, detail: sha256Hex(code).slice(0, 16) })
      return {
        ok: true,
        scope: 'system',
        reason: result.reason,
        invite: this.inviteSummary(result.record),
        anchor
      }
    }
    const registry = this.state.coordinateRegistry
    if (!registry) return { ok: false, error: 'INVITE_INVALID' }
    const region = Number.parseInt(result.record.regionCode, 16)
    const current = this.candidates.current(playerId)
    try {
      if (
        options.candidateId &&
        options.config &&
        current?.source === 'invite' &&
        current.inviteId === result.record.inviteId
      ) {
        const regenerated = this.candidates.regenerate(
          playerId,
          options.candidateId,
          options.config,
          Date.now(),
          (galaxy, system) => registry.isSystemUsed(this.state.universeId, region, galaxy, system)
        )
        if (!regenerated.ok || !regenerated.batch) {
          return { ok: false, error: regenerated.error ?? 'CANDIDATE_INVALID' }
        }
        return {
          ok: true,
          scope: 'invite',
          invite: this.inviteSummary(result.record),
          batch: this.candidateBatchView(regenerated.batch)
        }
      }
      const virtual = current?.systems.find(candidate => candidate.kind === 'virtual')
      const template = virtual?.template ?? resolveTemplate(account, 'temperate')?.template
      if (!template) return { ok: false, error: 'TEMPLATE_NOT_FOUND' }
      const catalogKey = registry.catalogKey()
      const nearby = this.candidates.requestNearby({
        accountId: playerId,
        universeId: this.state.universeId,
        region,
        template,
        catalogKey,
        config: current?.source === 'invite' ? current.config : virtual?.config,
        inviteId: result.record.inviteId,
        anchor: {
          universeId: this.state.universeId,
          region,
          galaxy: BigInt(result.record.galaxyId),
          system: BigInt(result.record.systemId)
        },
        registered: registry.listSystems().map(entry => entry.record),
        isPlanetOccupied: (record, planetIndex) =>
          registry.isPlanetOccupied(record.universeId, record.region, record.galaxy, record.system, planetIndex),
        isUsed: (galaxy, system) => registry.isSystemUsed(this.state.universeId, region, galaxy, system),
        refresh: Boolean(options.refresh)
      })
      if (!nearby.ok || !nearby.batch) {
        return {
          ok: false,
          error: nearby.error ?? 'CANDIDATE_INVALID',
          ...(nearby.retryAfterMs ? { retryAfterMs: nearby.retryAfterMs } : {})
        }
      }
      return {
        ok: true,
        scope: 'invite',
        invite: this.inviteSummary(result.record),
        batch: this.candidateBatchView(nearby.batch)
      }
    } catch (error) {
      if (error instanceof TemplateError || error instanceof CandidateError) return { ok: false, error: error.code }
      throw error
    }
  }

  /** 邀请落位：只认当前邀请批次的 candidateId；成功后才消耗邀请次数。 */
  claimInvite(
    playerId: string,
    universeId: string,
    request: {
      code: string
      candidateId: string
      planetIndex: number
      requestId: number
      claimId?: string
      name?: string
    }
  ): { ok: true; spawn: PlayerSpawn } | { ok: false; error: string } {
    if (universeId !== this.state.universeId) return { ok: false, error: 'CROSS_UNIVERSE_UNAVAILABLE' }
    const account = this.state.accounts[playerId]
    if (!account) return { ok: false, error: 'ACCOUNT_NOT_FOUND' }
    const claimId = request.claimId || String(request.requestId)
    const existing = account.profile?.spawns?.[universeId]
    if (existing?.claimId === `claim_${claimId}`) return { ok: true, spawn: existing }
    if (existing) return { ok: false, error: 'SPAWN_ALREADY_CLAIMED' }
    const regionCode = account.regionBinding?.regionCode
    if (!regionCode) return { ok: false, error: 'REGION_REQUIRED' }
    const resolved = resolveInvite(this.state.invites ?? [], { code: request.code, universeId, regionCode })
    if (!resolved.ok) return { ok: false, error: resolved.error }
    if (resolved.scope !== 'invite') return { ok: false, error: resolved.reason }
    const record = resolved.record
    const batch = this.candidates.current(playerId)
    const candidate = this.candidates.find(playerId, request.candidateId)
    if (!batch || batch.source !== 'invite' || batch.inviteId !== record.inviteId || !candidate) {
      return { ok: false, error: 'CANDIDATE_INVALID' }
    }
    try {
      const spawn = claimHomeworld({
        state: this.state,
        account,
        universeId,
        candidate,
        template: candidate.template,
        config: candidate.config,
        planetIndex: request.planetIndex,
        requestId: request.requestId,
        claimId,
        name: request.name
      })
      const consumed = consumeInvite(record)
      if (consumed) this.grantInviteReward(record, playerId)
      this.audit?.({ type: 'invite.redeemed', accountId: playerId, detail: sha256Hex(record.code).slice(0, 16) })
      this.candidates.clear(playerId)
      return { ok: true, spawn }
    } catch (error) {
      if (error instanceof HomeworldClaimError) return { ok: false, error: error.code }
      if (error instanceof TemplateError || error instanceof CandidateError) return { ok: false, error: error.code }
      throw error
    }
  }

  /**
   * 邀请落位成功后把交易币发给邀请人。
   * 邀请人离线时直接改已加载存档；尚无存档则按 spawn 建一份，避免奖励丢失。
   */
  private grantInviteReward(record: InviteRecord, inviteeId: string): void {
    const inviterAccount = this.state.accounts[record.inviterId]
    if (!inviterAccount) {
      throw new Error('邀请人不存在，不能提交落户')
    }
    try {
      let inviter = this.state.players[record.inviterId]
      if (!inviter) {
        inviter = createPlayerForAccount(this.state, inviterAccount, player => this.dirtyPlayers.add(player.id))
        syncWorldPlayers(this.state, this.world)
      }
      const market = inviter.factory.market
      if (!market) {
        throw new Error('邀请人市场缺失，不能提交落户')
      }
      market.credit = applyInviteReward(Number.isFinite(market.credit) ? market.credit : 0)
      this.dirtyPlayers.add(inviter.id)
      this.generation += 1
      this.audit?.({
        type: 'invite.rewarded',
        accountId: inviter.id,
        detail: `credit=${INVITE_REWARD_CREDIT};invitee=${inviteeId};code=${sha256Hex(record.code).slice(0, 16)}`
      })
    } catch (cause) {
      throw new Error('邀请奖励发放失败，不能提交落户', { cause })
    }
  }

  private inviteSummary(record: InviteRecord): InviteSummaryView {
    return {
      code: record.code,
      universeId: record.universeId,
      regionCode: record.regionCode,
      galaxy: record.galaxyId,
      system: record.systemId,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      maxUses: record.maxUses,
      usedCount: record.usedCount,
      status: inviteStatusOf(record),
      ...(record.note ? { note: record.note } : {})
    }
  }

  private inviteAnchor(record: InviteRecord): InviteAnchorView | undefined {
    const region = Number.parseInt(record.regionCode, 16)
    if (!Number.isInteger(region)) return undefined
    const galaxy = BigInt(record.galaxyId)
    const system = BigInt(record.systemId)
    const entry = this.state.coordinateRegistry?.findSystem(record.universeId, region, galaxy, system)
    if (!entry) return undefined
    return {
      regionCode: record.regionCode,
      galaxy: record.galaxyId,
      system: record.systemId,
      starClass: entry.record.starClass,
      starCount: entry.record.starCount,
      planetCount: entry.record.planetCount
    }
  }

  /** 账号 + IP 双键限流；只用于高成本或敏感查询入口。 */
  checkAccess(action: AccessAction, playerId: string, ip?: string) {
    const decision = this.access.check(action, playerId, ip)
    if (!decision.ok) {
      this.auditAccess(action, playerId, ip, 'RATE_LIMITED')
    }
    return decision
  }

  /** 成功清零连续失败；普通业务结果传 neutral，不奖励也不惩罚。 */
  recordAccessResult(
    action: AccessAction,
    playerId: string,
    ip: string | undefined,
    outcome: 'success' | 'failure' | 'neutral',
    resultCode: string,
    target?: string
  ) {
    if (outcome === 'neutral') return { ok: true as const }
    if (outcome === 'success') {
      this.access.succeed(action, playerId, ip)
      return { ok: true as const }
    }
    this.auditAccess(action, playerId, ip, resultCode, target)
    const decision = this.access.fail(action, playerId, ip)
    if (!decision.ok) this.auditAccess(action, playerId, ip, 'RATE_LIMITED')
    return decision
  }

  private auditAccess(
    action: AccessAction,
    playerId: string,
    ip: string | undefined,
    resultCode: string,
    target?: string
  ): void {
    const salt = this.state.addressPrefix || 'factory-vue-access-audit'
    const ipHash = createHmac('sha256', salt)
      .update(ip || 'unknown')
      .digest('hex')
      .slice(0, 16)
    const fields = [
      `action=${action}`,
      `universe=${this.state.universeId}`,
      `result=${resultCode}`,
      `ip=${ipHash}`,
      ...(target ? [`target=${sha256Hex(target).slice(0, 16)}`] : [])
    ]
    this.audit?.({
      type: resultCode === 'RATE_LIMITED' ? 'rate.limited' : `${action}.failed`,
      accountId: playerId,
      detail: fields.join(';')
    })
  }

  templateList(playerId: string, scope: TemplateScope): TemplateSummaryView[] {
    const account = this.state.accounts[playerId]
    return account ? listTemplatesFor(account, scope) : []
  }

  /** 模板示例预览；固定种子，不写注册表，也不代表真实坐标。 */
  templatePreview(
    playerId: string,
    templateId: string,
    config?: GenerationConfig,
    templateVersion?: number
  ): { ok: true; preview: TemplatePreviewView } | { ok: false; error: string } {
    const account = this.state.accounts[playerId]
    const resolved = account ? resolveTemplate(account, templateId) : undefined
    if (!resolved) return { ok: false, error: 'TEMPLATE_NOT_FOUND' }
    if (templateVersion !== undefined && templateVersion !== resolved.version) {
      return { ok: false, error: 'TEMPLATE_VERSION_UNSUPPORTED' }
    }
    try {
      const preview = previewTemplate(resolved.template, {
        ...resolved.config,
        ...config
      })
      return {
        ok: true,
        preview: {
          templateId: preview.templateId,
          templateVersion: preview.templateVersion,
          configHash: preview.configHash,
          starClass: preview.starClass,
          starCount: preview.starCount,
          planetCount: preview.planetCount,
          planets: preview.planets,
          summary: preview.summary
        }
      }
    } catch (error) {
      if (error instanceof TemplateError || error instanceof CandidateError) return { ok: false, error: error.code }
      throw error
    }
  }

  /** 保存自制模板；同一名称生成新版本，不覆盖旧版本。 */
  saveTemplate(
    playerId: string,
    input: { name: string; baseTemplateId: string; config?: Partial<GenerationConfig> }
  ): { ok: true; template: TemplateSummaryView } | { ok: false; error: string } {
    const account = this.state.accounts[playerId]
    if (!account) return { ok: false, error: 'TEMPLATE_NOT_FOUND' }
    try {
      return { ok: true, template: saveCustomTemplate(account, input) as TemplateSummaryView }
    } catch (error) {
      if (error instanceof TemplateError || error instanceof CandidateError) return { ok: false, error: error.code }
      throw error
    }
  }

  deleteTemplate(playerId: string, templateId: string): { ok: true } | { ok: false; error: string } {
    const account = this.state.accounts[playerId]
    if (!account) return { ok: false, error: 'TEMPLATE_NOT_FOUND' }
    try {
      deleteCustomTemplate(account, templateId)
      return { ok: true }
    } catch (error) {
      if (error instanceof TemplateError || error instanceof CandidateError) return { ok: false, error: error.code }
      throw error
    }
  }

  shareTemplate(
    playerId: string,
    templateId: string
  ): { ok: true; code: string; expiresAt: number } | { ok: false; error: string } {
    const account = this.state.accounts[playerId]
    if (!account) return { ok: false, error: 'TEMPLATE_NOT_FOUND' }
    try {
      const shared = shareCustomTemplate(account, templateId, Object.values(this.state.accounts))
      return { ok: true, ...shared }
    } catch (error) {
      if (error instanceof TemplateError || error instanceof CandidateError) return { ok: false, error: error.code }
      throw error
    }
  }

  revokeTemplateShare(playerId: string, templateId: string): { ok: true } | { ok: false; error: string } {
    const account = this.state.accounts[playerId]
    if (!account) return { ok: false, error: 'TEMPLATE_NOT_FOUND' }
    try {
      revokeCustomTemplateShare(account, templateId)
      return { ok: true }
    } catch (error) {
      if (error instanceof TemplateError || error instanceof CandidateError) return { ok: false, error: error.code }
      throw error
    }
  }

  importTemplate(
    playerId: string,
    code: string,
    name?: string
  ): { ok: true; template: TemplateSummaryView } | { ok: false; error: string } {
    const account = this.state.accounts[playerId]
    if (!account) return { ok: false, error: 'TEMPLATE_NOT_FOUND' }
    try {
      const template = importSharedTemplate(account, code, Object.values(this.state.accounts), name)
      return { ok: true, template: template as TemplateSummaryView }
    } catch (error) {
      if (error instanceof TemplateError || error instanceof CandidateError) return { ok: false, error: error.code }
      throw error
    }
  }

  snapshotFor(playerId: string): WorldSnapshot | null {
    return this.services.broadcaster.snapshotFor(playerId)
  }

  players(): Player[] {
    return this.services.broadcaster.players()
  }
}
