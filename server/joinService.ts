/**
 * 登录/重连服务：账号鉴权 → 玩家存档 → 离线补算 → 会话与首帧快照。
 *
 * 连接断开只保留会话移除与在线状态刷新，玩家数据继续按离线进度推进。
 */
import type { Locale } from '@/locales'
import type { TranslateFn, World } from '@/core/types'
import { buildSnapshot, createPatchState, seedPatchState } from '@/core/protocol'
import type { AccountProfile, AccountSummary, VisibilityMode, WorldSnapshot } from '@/core/protocol'
import type { Player } from '@/types/game'
import { OFFLINE_SETTLE_MAX_SECONDS } from '@/config/factory/balance'
import { tickFactoryAccountAsync } from '@/logic/factory/account'
import { factoryScoreOf } from '@/logic/factory/leaderboard'
import { allPlayers } from '@/core/world'
import type { Account, ServerState } from './state'
import { normalizeHomeworld } from './state'
import { HomeworldInvalid, HomeworldOccupied, HomeworldRequired } from './playerFactory'
import type { AccountService } from './accounts'
import type { RegistrationIpInput } from './regions/clientIp'
import type { ClientConnection, Session } from './session'
import type { SessionRegistry } from './sessionRegistry'

export interface JoinInput {
  name?: string
  email?: string
  /** 注册票据：邮箱验证码通过后由 HTTP 接口下发 */
  emailTicket?: string
  profile?: Partial<AccountProfile>
  password?: string
  token?: string
  locale?: Locale
  /** 连接地址，用于登录限流与审计 */
  address?: string
  /** 注册时解析出的可信客户端地址；仅新账号写入发行区 */
  registrationIp?: RegistrationIpInput
}

/** 登录失败原因（客户端据此提示） */
export type JoinFailure =
  | 'name_taken'
  | 'name_invalid'
  | 'email_taken'
  | 'email_invalid'
  | 'email_required'
  | 'email_verification_required'
  | 'email_ticket_invalid'
  | 'email_ticket_expired'
  | 'email_verification_unavailable'
  | 'wrong_password'
  | 'invalid_credentials'
  | 'too_many_attempts'
  | 'password_required'
  | 'session_replaced'
  | 'registration_closed'
  | 'server_full'
  | 'homeworld_invalid'
  | 'homeworld_occupied'
  | 'homeworld_required'
  | 'account_disabled'
  | 'account_locked'
  | 'token_expired'

export type JoinResult =
  | {
      ok: true
      /** 账号已登录但本宇宙还没有落位：只开到达会话，不创建玩家 */
      pending: true
      account: Account
      token: string
      accountSummary: AccountSummary
    }
  | {
      ok: true
      account: Account
      player: Player
      snapshot: WorldSnapshot
      isNew: boolean
      token: string
      accountSummary: AccountSummary
    }
  | { ok: false; error: JoinFailure }

export interface JoinHost {
  readonly state: ServerState
  readonly world: World
  readonly accounts: AccountService
  readonly sessions: SessionRegistry
  plugins(): import('@/plugins/supervisor').PluginSupervisor | null
  defaultLocale(): Locale
  visibility(): VisibilityMode
  tick(): number
  commandRateLimit(): number
  ensureTranslator(locale: Locale): Promise<TranslateFn>
  broadcast(now: number): void
  isTicking(): boolean
  markDirty(): void
  markPlayerDirty(playerId: string): void
  syncPlayers(): void
  persistNow(): boolean
  createPlayer(account: Account): Player
}

export class JoinService {
  private readonly host: JoinHost
  /** 合并短时间内的上下线广播；避免大批连接同时加入/断开时逐条广播造成 O(N²) 快照风暴。 */
  private broadcastTimer: ReturnType<typeof setTimeout> | null = null

  constructor(host: JoinHost) {
    this.host = host
  }

  private scheduleBroadcast(): void {
    if (this.host.isTicking()) return
    if (this.broadcastTimer) return
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null
      if (!this.host.isTicking()) this.host.broadcast(Date.now())
    }, 25)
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
      await tickFactoryAccountAsync(player.factory, owed, this.host.plugins())
      this.host.markPlayerDirty(player.id)
    }
    player.lastSimulatedAt = now
  }

  /** 启动期离线补算：首个 tick/首个玩家加入前把世界追平 */
  async settleServerRestart(seconds: number, restartAt: number): Promise<void> {
    for (const player of Object.values(this.host.state.players)) {
      await tickFactoryAccountAsync(player.factory, seconds, this.host.plugins())
      player.lastSimulatedAt = restartAt
      this.host.markPlayerDirty(player.id)
    }
    console.log(`[offline] 服务端停机 ${Math.floor(seconds / 60)} 分钟，已补算冻结宽限内的产出`)
  }

  /** 玩家加入 / 重连 */
  async join(input: JoinInput, connection: ClientConnection): Promise<JoinResult> {
    const { state, world, accounts, sessions } = this.host
    const locale = input.locale ?? this.host.defaultLocale()
    await this.host.ensureTranslator(locale)

    const selection = input.profile?.homeworld
    const homeworld = normalizeHomeworld(selection)
    if (selection !== undefined && !homeworld) {
      return { ok: false, error: 'homeworld_invalid' }
    }

    const auth = await accounts.authenticate({
      name: input.name,
      email: input.email,
      emailTicket: input.emailTicket,
      profile: input.profile,
      password: input.password,
      token: input.token,
      locale,
      address: input.address,
      registrationIp: input.registrationIp
    })
    if (!auth.ok) return { ok: false, error: auth.error }

    const resolvedAccount = auth.account
    resolvedAccount.lastSeenAt = Date.now()

    let player = state.players[resolvedAccount.id]
    if (!player) {
      const spawn = resolvedAccount.profile?.spawns?.[state.universeId]
      if (spawn) {
        try {
          player = this.host.createPlayer(resolvedAccount)
        } catch (error) {
          if (error instanceof HomeworldOccupied) return { ok: false, error: 'homeworld_occupied' }
          if (error instanceof HomeworldRequired) return { ok: false, error: 'homeworld_required' }
          if (error instanceof HomeworldInvalid) return { ok: false, error: 'homeworld_invalid' }
          throw error
        }
      } else {
        // 账号还没有本宇宙的落位：进入 unspawned 到达会话，只允许选模板/看候选/落位。
        // 客户端显式提交的坐标只用于旧账号迁移后的首次入驻。
        const spawnHomeworld = homeworld ?? resolvedAccount.profile?.homeworld
        if (!spawnHomeworld) {
          if (auth.isNew) this.host.persistNow()
          return {
            ok: true,
            pending: true,
            account: resolvedAccount,
            token: auth.token,
            accountSummary: auth.summary
          }
        }
        const accountForSpawn = {
          ...resolvedAccount,
          profile: { bio: '', avatarUrl: '', ...resolvedAccount.profile, homeworld: spawnHomeworld }
        }
        try {
          player = this.host.createPlayer(accountForSpawn)
        } catch (error) {
          if (error instanceof HomeworldOccupied) return { ok: false, error: 'homeworld_occupied' }
          if (error instanceof HomeworldRequired) return { ok: false, error: 'homeworld_required' }
          if (error instanceof HomeworldInvalid) return { ok: false, error: 'homeworld_invalid' }
          throw error
        }
        resolvedAccount.profile = accountForSpawn.profile
      }
    } else {
      // 账号资料是昵称/头像/简介的权威来源；旧玩家分片登录时补齐
      player.name = resolvedAccount.profile?.displayName?.trim() || resolvedAccount.name
      player.profile = { ...(resolvedAccount.profile ?? { bio: '', avatarUrl: '' }) }
    }
    // 旧存档登录时按当前战役版本迁移，新增章节不会被旧进度跳过
    this.host.syncPlayers()

    // 同一账号重连：先摘掉旧会话再关闭，避免 close 同步触发 leave 把 lastSeenAt 刷新成现在
    const existing = sessions.get(player.id)
    if (existing) {
      sessions.delete(player.id)
      existing.connection.close('replaced')
    }

    // 冻结期间没有跑 tick，重连时按 180 秒上限一次性补算（最多一次加入耗时）
    await this.settleOffline(player)

    const session: Session = {
      playerId: player.id,
      locale: resolvedAccount.locale,
      connection,
      patchState: createPatchState(),
      events: [],
      commandBudget: this.host.commandRateLimit(),
      budgetResetAt: Date.now() + 1000,
      paused: false
    }

    player.lastSeenAt = Date.now()
    const factoryScores = Object.fromEntries(allPlayers(world).map(item => [item.id, factoryScoreOf(item.factory)]))
    const snapshot = buildSnapshot(world, player, {
      tick: this.host.tick(),
      now: Date.now(),
      visibility: this.host.visibility(),
      // 尚未写入 sessions，所以要把自己显式算进去
      onlinePlayerIds: [...sessions.keys(), player.id],
      factoryScores
    })
    seedPatchState(session.patchState, snapshot)

    sessions.set(session)
    this.host.markDirty()
    // 让其他在线玩家尽快看到“某人上线”；若正在 tick，交给本轮末尾的 broadcast
    this.scheduleBroadcast()
    // 新账号立即落盘，避免刚注册就宕机导致账号丢失
    if (auth.isNew) this.host.persistNow()

    return {
      ok: true,
      account: resolvedAccount,
      player,
      snapshot,
      isNew: auth.isNew,
      token: auth.token,
      accountSummary: auth.summary
    }
  }

  /** 连接断开（玩家数据保留，舰队继续飞行 = 离线进度） */
  leave(playerId: string, connection: ClientConnection): void {
    const session = this.host.sessions.get(playerId)
    const removed = !!session && session.connection === connection
    if (removed) this.host.sessions.delete(playerId)

    const account = this.host.state.accounts[playerId]
    if (account) account.lastSeenAt = Date.now()
    if (!removed) return

    const player = this.host.state.players[playerId]
    if (player) player.lastSeenAt = Date.now()
    // 让其他在线玩家尽快看到“某人离线”；若正在 tick，交给本轮末尾的 broadcast
    this.scheduleBroadcast()
  }
}
