/**
 * Room 服务装配：把会话、命令、tick、广播、存档与账号请求组装成一套运行时。
 *
 * 装配细节从这里集中管理，Room 只保留状态、生命周期与对外的窄接口。
 */
import type { Locale } from '@/locales'
import type { EngineContext, TranslateFn, World } from '@/core/types'
import type { GameContext } from '@/core/context'
import type { Player } from '@/types/game'
import type { VisibilityMode } from '@/core/protocol'
import type { Account } from './state'
import type { AccountService } from './accounts'
import type { MailService } from './mail/mailService'
import { SessionRegistry } from './sessionRegistry'
import { CommandQueue } from './commandQueue'
import { TickLoop } from './tickLoop'
import { BroadcastService } from './broadcastService'
import { SaveAdminFacade } from './saveAdminFacade'
import { JoinService } from './joinService'
import { AccountGateway } from './accountGateway'
import type { ServerState } from './state'

export interface RoomRuntime {
  readonly state: ServerState
  readonly world: World
  readonly accounts: AccountService
  readonly mail: MailService | null
  readonly context: GameContext
  readonly maxEventsPerSession: number
  readonly dataDir: string
  visibility(): VisibilityMode
  tick(): number
  commandRateLimit(): number
  defaultLocale(): Locale
  ensureTranslator(locale: Locale): Promise<TranslateFn>
  ctxFor(player: Player, locale: Locale): EngineContext
  markDirty(): void
  markPlayerDirty(playerId: string): void
  clearPlayerDirty(playerId: string): void
  syncPlayers(): void
  createPlayer(account: Account): Player
  revokeVisits(playerId: string): void
  releaseHomeworld(playerId: string): void
  clearCandidates(playerId: string): void
  kick(playerId: string, reason?: string): boolean
}

export interface RoomServices {
  sessions: SessionRegistry
  queue: CommandQueue
  ticker: TickLoop
  broadcaster: BroadcastService
  saveAdmin: SaveAdminFacade
  joinService: JoinService
  accountGateway: AccountGateway
}

export const createRoomServices = (runtime: RoomRuntime): RoomServices => {
  const sessions = new SessionRegistry(runtime.maxEventsPerSession)
  const broadcaster = new BroadcastService({
    world: runtime.world,
    state: runtime.state,
    sessions,
    tick: () => ticker.tick,
    visibility: () => runtime.visibility()
  })
  const queue = new CommandQueue({
    world: runtime.world,
    state: runtime.state,
    sessions,
    ctxFor: (player, locale) => runtime.ctxFor(player, locale),
    isTicking: () => ticker.isTicking,
    markDirty: () => runtime.markDirty(),
    markPlayerDirty: playerId => runtime.markPlayerDirty(playerId),
    commandRateLimit: () => runtime.commandRateLimit(),
    broadcast: now => broadcaster.broadcast(now)
  })
  const ticker = new TickLoop({
    world: runtime.world,
    state: runtime.state,
    sessions,
    plugins: () => runtime.context.plugins,
    defaultLocale: () => runtime.defaultLocale(),
    ctxFor: (player, locale) => runtime.ctxFor(player, locale),
    markPlayerDirty: playerId => runtime.markPlayerDirty(playerId),
    markAllDirty: () => {
      for (const player of Object.values(runtime.state.players)) runtime.markPlayerDirty(player.id)
    },
    flushCommands: now => queue.flush(now),
    broadcast: now => broadcaster.broadcast(now)
  })
  const saveAdmin = new SaveAdminFacade({
    state: runtime.state,
    sessions,
    world: runtime.world,
    plugins: () => runtime.context.plugins,
    dataDir: () => runtime.dataDir,
    kick: (playerId, reason) => runtime.kick(playerId, reason),
    syncPlayers: () => runtime.syncPlayers(),
    markDirty: () => runtime.markDirty(),
    markPlayerDirty: playerId => runtime.markPlayerDirty(playerId),
    clearPlayerDirty: playerId => runtime.clearPlayerDirty(playerId),
    createPlayer: account => runtime.createPlayer(account)
  })
  const joinService = new JoinService({
    state: runtime.state,
    world: runtime.world,
    accounts: runtime.accounts,
    sessions,
    plugins: () => runtime.context.plugins,
    defaultLocale: () => runtime.defaultLocale(),
    visibility: () => runtime.visibility(),
    tick: () => ticker.tick,
    commandRateLimit: () => runtime.commandRateLimit(),
    ensureTranslator: locale => runtime.ensureTranslator(locale),
    broadcast: now => broadcaster.broadcast(now),
    isTicking: () => ticker.isTicking,
    markDirty: () => runtime.markDirty(),
    markPlayerDirty: playerId => runtime.markPlayerDirty(playerId),
    syncPlayers: () => runtime.syncPlayers(),
    persistNow: () => saveAdmin.persistNow(),
    createPlayer: account => runtime.createPlayer(account)
  })
  const accountGateway = new AccountGateway({
    state: runtime.state,
    accounts: runtime.accounts,
    sessions,
    mail: runtime.mail,
    isTicking: () => ticker.isTicking,
    markDirty: () => runtime.markDirty(),
    broadcast: now => broadcaster.broadcast(now),
    persistNow: () => saveAdmin.persistNow(),
    removePlayerData: playerId => {
      runtime.revokeVisits(playerId)
      runtime.releaseHomeworld(playerId)
      runtime.clearCandidates(playerId)
      saveAdmin.removePlayerData(playerId)
    }
  })
  return { sessions, queue, ticker, broadcaster, saveAdmin, joinService, accountGateway }
}
