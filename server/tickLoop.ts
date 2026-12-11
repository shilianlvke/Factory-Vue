/**
 * Tick 编排：玩家阶段 → 市场撮合 → 星门/世界状态 → 报告裁剪 → 广播。
 *
 * 通过 TickHost 读取世界与会话，不直接持有 Room；插件模拟哈希变化也在这里检测。
 */
import type { Locale } from '@/locales'
import type { EngineContext, World } from '@/core/types'
import { tickPlayerPhase, tickPlayerPostPhase } from '@/core/engine'
import { tickGatePhase } from '@/core/gatePhase'
import { tickGlobalMarket } from '@/logic/factory/globalMarket'
import { DISCONNECT_FREEZE_SECONDS } from '@/config/factory/balance'
import type { PluginSupervisor } from '@/plugins/supervisor'
import type { Player } from '@/types/game'
import type { ServerState } from './state'
import type { SessionRegistry } from './sessionRegistry'
import { logEvent, metrics } from './observability'

export interface TickHost {
  readonly world: World
  readonly state: ServerState
  readonly sessions: SessionRegistry
  plugins(): PluginSupervisor | null
  defaultLocale(): Locale
  ctxFor(player: Player, locale: Locale): EngineContext
  markPlayerDirty(playerId: string): void
  markAllDirty(): void
  flushCommands(now: number): void
  broadcast(now: number): void
}

export class TickLoop {
  private readonly host: TickHost
  private lastTickAt = Date.now()
  private tickCount = 0
  private ticking = false
  /** 上一次 tick 使用的插件模拟哈希；运行期插件失败会改变它。 */
  private pluginSimHash = ''

  constructor(host: TickHost) {
    this.host = host
  }

  get tick(): number {
    return this.tickCount
  }

  get isTicking(): boolean {
    return this.ticking
  }

  /** 当前需要模拟的周目（P6 之前只有第 1 层，但保留多周目骨架） */
  private activeCycles(): number[] {
    const cycles = new Set<number>()
    for (const player of Object.values(this.host.state.players)) cycles.add(player.cycle ?? 1)
    return cycles.size > 0 ? [...cycles] : [1]
  }

  /** 断线宽限：在线玩家正常 tick；离线玩家只继续 30 秒，之后冻结 */
  private shouldTickPlayer(player: Player, now: number): boolean {
    if (this.host.sessions.has(player.id)) return true
    return now - (player.lastSeenAt ?? 0) <= DISCONNECT_FREEZE_SECONDS * 1000
  }

  private localeOf(playerId: string): Locale {
    const account = this.host.state.accounts[playerId]
    return account?.locale ?? this.host.defaultLocale()
  }

  /** 星门换手：全服公告（走聊天频道） */
  private announceCaptures(captures: Array<{ systemId: string; capturedBy: string }>): void {
    if (captures.length === 0) return
    const now = Date.now()
    for (const capture of captures) {
      const player = this.host.state.players[capture.capturedBy]
      const text = `${player?.name ?? capture.capturedBy} 占领了星门 ${capture.systemId}`
      console.log(`[gate] ${text}`)
      for (const target of Object.values(this.host.state.players)) {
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

  /**
   * 插件运行期失败后 simHash 会变化。在线客户端不能继续用旧的插件集合
   * 接收权威快照，否则 UI/预测和实际模拟会分叉；这里直接断开让它们重新握手。
   */
  private checkPluginHash(): void {
    const next = this.host.plugins()?.simHash ?? ''
    if (!this.pluginSimHash) {
      this.pluginSimHash = next
      return
    }
    if (next === this.pluginSimHash) return
    const previous = this.pluginSimHash
    this.pluginSimHash = next
    metrics.inc('pluginRuntimeErrors')
    logEvent('warn', 'plugin.simhash_changed', { previous, next })
    // 插件失败后状态会从 loaded 变成 error；把具体原因写进服务端日志，
    // 否则客户端只能看到“插件不一致”，排查会失去唯一线索。
    for (const plugin of this.host.plugins()?.diagnostics() ?? []) {
      if (plugin.status === 'error') {
        console.error(`[plugin] ${plugin.pluginId} 运行期失败：${plugin.error ?? '未知错误'}`)
      }
    }
    this.host.sessions.closeAll('plugin state changed')
  }

  async tickOnce(now: number = Date.now()): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    const startedAt = Date.now()

    try {
      this.checkPluginHash()
      // 先把排队的命令结算掉（此时不会与 tick 阶段交错）
      this.host.flushCommands(now)

      const players = Object.values(this.host.state.players)
      if (players.length === 0) {
        this.lastTickAt = now
        return
      }

      const delta = Math.min(Math.max((now - this.lastTickAt) / 1000, 0.001), 5)
      this.lastTickAt = now
      this.tickCount += 1

      // 按周目循环：每个活跃层单独跑三个阶段
      // 现在只有第 1 层有内容，但骨架先留着——否则 P6 上线时会漏改这里，
      // 导致第 2 层及以后的玩家永远不被 tick。
      for (const cycle of this.activeCycles()) {
        const cyclePlayers = players.filter(
          player => (player.cycle ?? 1) === cycle && this.shouldTickPlayer(player, now)
        )
        if (cyclePlayers.length === 0) continue

        this.host.world.cycle = cycle

        // 阶段 1：每个玩家的队列与任务
        for (const player of cyclePlayers) {
          this.host.world.player = player
          this.host.world.locale = this.localeOf(player.id)
          await tickPlayerPhase(this.host.world, this.host.ctxFor(player, this.localeOf(player.id)), now, delta)
          player.lastSimulatedAt = now
          this.host.markPlayerDirty(player.id)
        }

        // 阶段 2：全局异步市场撮合（60 秒一次）
        const marketStartedAt = Date.now()
        const marketFills = tickGlobalMarket(this.host.world, Math.floor(now / 1000))
        metrics.observeMarket(Date.now() - marketStartedAt)
        if (marketFills > 0) this.host.markAllDirty()
        this.host.state.globalMarket = this.host.world.globalMarket

        // 阶段 3：星门等世界级状态（NPC 已按工厂版 §14.2 下线）
        if (!this.host.world.gates && this.host.state.gates) this.host.world.gates = this.host.state.gates
        const captures = tickGatePhase(this.host.world, delta)
        if (this.host.world.gates) this.host.state.gates = this.host.world.gates
        this.announceCaptures(captures)

        // 阶段 3：报告裁剪
        for (const player of cyclePlayers) {
          this.host.world.player = player
          this.host.world.locale = this.localeOf(player.id)
          tickPlayerPostPhase(this.host.world, this.host.ctxFor(player, this.localeOf(player.id)), delta)
        }
      }

      this.host.state.lastTickAt = now
      this.host.broadcast(now)
    } finally {
      this.ticking = false
      const cost = Date.now() - startedAt
      metrics.observeTick(cost)
      if (cost >= 200 && this.tickCount % 30 === 0) {
        logEvent('warn', 'room.slow_tick', {
          tick: this.tickCount,
          durationMs: cost,
          online: this.host.sessions.size,
          players: Object.keys(this.host.state.players).length
        })
      }
    }
  }
}
