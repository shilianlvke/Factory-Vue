/**
 * 广播服务：全量快照、增量补丁与诊断快照。
 *
 * 只读取世界与会话，不推进 tick、不写存档。
 */
import type { Player } from '@/types/game'
import type { World } from '@/core/types'
import { allPlayers } from '@/core/world'
import { buildPatch, buildSnapshot, collectPlayerProfiles, seedPatchState } from '@/core/protocol'
import type { PatchShared, VisibilityMode, WorldSnapshot } from '@/core/protocol'
import { factoryScoreOf } from '@/logic/factory/leaderboard'
import type { FactoryScore } from '@/logic/progression/contracts'
import type { ServerState } from './state'
import type { SessionRegistry } from './sessionRegistry'

export interface BroadcastHost {
  readonly world: World
  readonly state: ServerState
  readonly sessions: SessionRegistry
  tick(): number
  visibility(): VisibilityMode
}

const isEmptyPatch = (patch: ReturnType<typeof buildPatch>): boolean =>
  !patch.self &&
  !patch.factory &&
  !patch.reports &&
  !patch.planets &&
  !patch.removedPlanets &&
  !patch.debrisFields &&
  !patch.players &&
  !patch.events

export class BroadcastService {
  private readonly host: BroadcastHost

  constructor(host: BroadcastHost) {
    this.host = host
  }

  /** 同一 tick 共享的排行榜分数；没有在线玩家时也保持廉价的空判断 */
  private factoryScores(): Record<string, FactoryScore> {
    const scores: Record<string, FactoryScore> = {}
    for (const player of allPlayers(this.host.world)) {
      if (player.factory) scores[player.id] = factoryScoreOf(player.factory)
    }
    return scores
  }

  /** 给所有在线玩家下发增量补丁 */
  broadcast(now: number): void {
    const { world, state, sessions } = this.host
    if (sessions.size === 0) return
    const onlinePlayerIds = sessions.keys()
    const factoryScores = this.factoryScores()
    // 玩家档案（含排行榜分数）与连接无关，每 tick 只算一次；
    // 否则每个连接都会重复遍历全部玩家并做材料窗口统计。
    const shared: PatchShared = {
      profiles: collectPlayerProfiles(world, onlinePlayerIds, factoryScores),
      profilesJson: ''
    }
    shared.profilesJson = JSON.stringify(shared.profiles)

    for (const session of sessions.values()) {
      if (session.paused) continue
      const player = state.players[session.playerId]
      if (!player) continue

      const events = sessions.takeEvents(session)
      const patch = buildPatch(world, player, session.patchState, {
        tick: this.host.tick(),
        now,
        visibility: this.host.visibility(),
        onlinePlayerIds,
        events,
        focusBuildingId: session.focusBuildingId,
        shared
      })

      if (isEmptyPatch(patch)) continue
      session.connection.send(patch)
    }
  }

  /**
   * 回到游戏：恢复补丁并先发一份全量快照。
   * 菜单期间可能已经过去很久，直接补发积压的增量既慢又容易产生重复事件。
   */
  resume(playerId: string): void {
    const session = this.host.sessions.get(playerId)
    if (!session?.paused) return
    session.paused = false
    this.host.sessions.clearEvents(playerId)

    const player = this.host.state.players[playerId]
    if (!player) return

    const snapshot = buildSnapshot(this.host.world, player, {
      tick: this.host.tick(),
      now: Date.now(),
      visibility: this.host.visibility(),
      onlinePlayerIds: this.host.sessions.keys(),
      factoryScores: this.factoryScores()
    })
    seedPatchState(session.patchState, snapshot)
    session.connection.send({
      t: 'snapshot',
      tick: this.host.tick(),
      serverTime: Date.now(),
      snapshot
    })
  }

  /** 仅用于测试/诊断：可见星系快照（绕过 socket） */
  snapshotFor(playerId: string): WorldSnapshot | null {
    const player = this.host.state.players[playerId]
    if (!player) return null
    return buildSnapshot(this.host.world, player, {
      tick: this.host.tick(),
      now: Date.now(),
      visibility: this.host.visibility(),
      onlinePlayerIds: this.host.sessions.keys(),
      factoryScores: this.factoryScores()
    })
  }

  /** 仅用于测试/诊断：当前在线玩家 ID */
  onlinePlayerIds(): string[] {
    return this.host.sessions.keys()
  }

  /** 仅用于测试/诊断：当前所有玩家 */
  players(): Player[] {
    return allPlayers(this.host.world)
  }
}
