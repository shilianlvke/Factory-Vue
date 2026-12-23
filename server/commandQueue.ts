/**
 * 命令队列：限流、排队、校验、ack/reject。
 *
 * 命令不在收到时立即执行，而是排队到 tick 边界统一结算，
 * 避免在某个 tick 中途改变「当前玩家」。服务端复用与单机相同的
 * `applyCommand` 校验入口。
 */
import { marketRequest, stageMarket } from './db/market'
import type { MarketFill } from '@/logic/factory/globalMarket'
import type { Locale } from '@/locales'
import type { EngineContext, World } from '@/core/types'
import { applyCommand } from '@/core/commands'
import type { GameCommand } from '@/core/commands'
import type { Player } from '@/types/game'
import type { ServerState } from './state'
import type { Session } from './session'
import type { SessionRegistry } from './sessionRegistry'
import { logEvent, metrics } from './observability'

export interface CommandQueueHost {
  readonly world: World
  readonly state: ServerState
  readonly sessions: SessionRegistry
  ctxFor(player: Player, locale: Locale): EngineContext
  isTicking(): boolean
  markDirty(): void
  markPlayerDirty(playerId: string): void
  commandRateLimit(): number
  broadcast(now: number): void
}

interface PendingCommand {
  marketId?: string
  session: Session
  seq: number
  command: GameCommand
}

export class CommandQueue {
  private readonly host: CommandQueueHost
  private readonly pending: PendingCommand[] = []

  constructor(host: CommandQueueHost) {
    this.host = host
  }

  /** 待结算命令数；后台"命令队列深度"指标直接读它 */
  get depth(): number {
    return this.pending.length
  }

  private consumeBudget(session: Session, now: number): boolean {
    if (now >= session.budgetResetAt) {
      session.commandBudget = this.host.commandRateLimit()
      session.budgetResetAt = now + 1000
    }
    if (session.commandBudget <= 0) return false
    session.commandBudget -= 1
    return true
  }

  /** 接收命令：排队，保证不会在某个 tick 中途改变「当前玩家」 */
  enqueue(session: Session, seq: number, command: GameCommand, marketId?: string): void {
    if (!this.consumeBudget(session, Date.now())) {
      // 限流日志：便于发现异常客户端
      metrics.inc('commandRejects')
      logEvent('warn', 'room.command_rate_limited', {
        playerId: session.playerId,
        seq,
        command: command.type,
        limit: this.host.commandRateLimit()
      })
      session.connection.send({ t: 'reject', seq })
      return
    }
    this.pending.push({ session, seq, command, marketId })
    if (!this.host.isTicking()) {
      this.flush(Date.now())
    }
  }

  /** 按玩家 ID 派发命令（供 WebSocket 层使用） */
  enqueueFor(playerId: string, seq: number, command: GameCommand, marketId?: string): void {
    const session = this.host.sessions.get(playerId)
    if (!session) return
    this.enqueue(session, seq, command, marketId)
  }

  flush(now: number): void {
    let applied = false
    while (this.pending.length > 0) {
      const next = this.pending.shift()!
      if (this.apply(next, now)) applied = true
    }
    if (applied) {
      // 立即下发一次补丁，避免玩家等下一个 tick
      this.host.broadcast(now)
      this.host.markDirty()
    }
  }

  private apply(item: PendingCommand, _now: number): boolean {
    const player = this.host.state.players[item.session.playerId]
    if (!player) {
      item.session.connection.send({ t: 'reject', seq: item.seq })
      return false
    }
    this.host.world.player = player
    // 命令里的文本（如礼物报告）要按发起玩家的语言生成
    this.host.world.locale = item.session.locale
    const market = item.command.type.startsWith('factory.market.')
    const request = market ? marketRequest(this.host.state, player.id, item.marketId ?? '', item.command) : undefined
    if (request && !request.finish) {
      const receipt = request.receipt
      item.session.connection.send(
        receipt?.ok
          ? { t: 'ack', seq: item.seq }
          : { t: 'reject', seq: item.seq, reason: request.error ?? receipt?.reason }
      )
      return false
    }
    if (market) stageMarket(this.host.world, this.host.state)
    let trade: MarketFill | undefined
    const world = market
      ? {
          ...this.host.world,
          onMarketFill: (fill: MarketFill) => {
            trade = fill
          }
        }
      : this.host.world
    const result = applyCommand(world, this.host.ctxFor(player, item.session.locale), item.command)
    request?.finish?.(result.ok, result.ok ? undefined : result.reason, trade)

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
        seq: item.seq,
        command: item.command.type,
        reason: result.reason ?? 'rejected'
      })
      item.session.connection.send({ t: 'reject', seq: item.seq, reason: result.reason })
      return false
    }
    item.session.connection.send({
      t: 'ack',
      seq: item.seq,
      batchAction: result.batchAction,
      batchBuild: result.batchBuild,
      batchConfig: result.batchConfig
    })
    this.host.markPlayerDirty(player.id)
    return true
  }
}
