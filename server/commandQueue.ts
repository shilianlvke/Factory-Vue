/**
 * 命令队列：限流、排队、校验、ack/reject。
 *
 * 命令不在收到时立即执行，而是排队到 tick 边界统一结算，
 * 避免在某个 tick 中途改变「当前玩家」。服务端复用与单机相同的
 * `applyCommand` 校验入口。
 */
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
  enqueue(session: Session, seq: number, command: GameCommand): void {
    if (!this.consumeBudget(session, Date.now())) {
      // 限流日志：便于发现异常客户端
      metrics.inc('commandRejects')
      logEvent('warn', 'room.command_rate_limited', {
        playerId: session.playerId,
        limit: this.host.commandRateLimit()
      })
      session.connection.send({ t: 'reject', seq })
      return
    }
    this.pending.push({ session, seq, command })
    if (!this.host.isTicking()) {
      this.flush(Date.now())
    }
  }

  /** 按玩家 ID 派发命令（供 WebSocket 层使用） */
  enqueueFor(playerId: string, seq: number, command: GameCommand): void {
    const session = this.host.sessions.get(playerId)
    if (!session) return
    this.enqueue(session, seq, command)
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
    const result = applyCommand(this.host.world, this.host.ctxFor(player, item.session.locale), item.command)

    const handledCommand = item.command
    if (handledCommand.type === 'galaxy.rename') {
      const discoverers = (this.host.world.players ?? []).filter(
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
    item.session.connection.send({
      t: 'ack',
      seq: item.seq,
      batchAction: item.command.type === 'factory.batchUpgrade' ? result.batchAction : undefined
    })
    this.host.markPlayerDirty(player.id)
    return true
  }
}
