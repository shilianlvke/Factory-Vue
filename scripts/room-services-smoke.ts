/**
 * Room 拆分后的服务级冒烟（R5 / B1）
 *
 * 覆盖：会话注册与溢出、命令排队/限流/ack、tick 编排、存档门面、广播诊断。
 * 运行：pnpm smoke:room-services
 */
import './node-shims'
import assert from 'node:assert/strict'
import { createEngineContext } from '@/core/types'
import { createWorld } from '@/core/world'
import { createPatchState } from '@/core/protocol'
import type { ServerMessage } from '@/core/protocol'
import { initializePlayer } from '@/logic/playerBootstrap'
import { createState } from '../server/state'
import type { ServerState } from '../server/state'
import type { Session } from '../server/session'
import { SessionRegistry } from '../server/sessionRegistry'
import { CommandQueue } from '../server/commandQueue'
import { TickLoop } from '../server/tickLoop'
import { BroadcastService } from '../server/broadcastService'
import { SaveAdminFacade } from '../server/saveAdminFacade'

const makeConnection = () => {
  const sent: ServerMessage[] = []
  const closed: string[] = []
  return {
    sent,
    closed,
    connection: {
      send: (message: ServerMessage) => sent.push(message),
      close: (reason?: string) => closed.push(reason ?? '')
    }
  }
}

const makeSession = (playerId: string, connection: Session['connection'], deviceId = 'dev-1'): Session => ({
  playerId,
  locale: 'zh-CN',
  connection,
  deviceId,
  patchState: createPatchState(),
  events: [],
  commandBudget: 10,
  budgetResetAt: Date.now() + 1000,
  paused: false
})

const fixture = (): { state: ServerState; world: ReturnType<typeof createWorld> } => {
  const state = createState({ locale: 'zh-CN' })
  const player = initializePlayer('p1', 'P1')
  state.players[player.id] = player
  const world = createWorld({
    player,
    players: [player],
    planets: {},
    debrisFields: {},
    locale: 'zh-CN',
    gameSpeed: 1
  })
  return { state, world }
}

const main = async (): Promise<void> => {
  // 1) SessionRegistry：事件溢出、设备级断开
  {
    const registry = new SessionRegistry(2)
    const { connection, closed } = makeConnection()
    registry.set(makeSession('p1', connection))
    registry.pushEvent('p1', { kind: 'toast', messageKey: 'a' } as never)
    registry.pushEvent('p1', { kind: 'toast', messageKey: 'b' } as never)
    registry.pushEvent('p1', { kind: 'toast', messageKey: 'c' } as never)
    const session = registry.get('p1')!
    assert.equal(session.events.length, 2, '事件缓冲没有按上限裁剪')
    assert.equal((session.events[1] as { messageKey: string }).messageKey, 'c', '事件缓冲保留了错误的事件')
    registry.closeByDevice('dev-1', 'device_replaced')
    assert.equal(registry.size, 0, '设备级断开没有移除会话')
    assert.deepEqual(closed, ['device_replaced'])
  }
  console.log('[room] SessionRegistry 事件与断开正常')

  // 2) CommandQueue：限流 + 成功 ack
  {
    const { state, world } = fixture()
    const { connection, sent } = makeConnection()
    const session = makeSession('p1', connection)
    const broadcasts: number[] = []
    let dirty = 0
    const queue = new CommandQueue({
      world,
      state,
      sessions: new SessionRegistry(),
      ctxFor: () => createEngineContext({ t: key => key, emit: () => undefined }),
      isTicking: () => false,
      markDirty: () => {
        dirty += 1
      },
      markPlayerDirty: () => undefined,
      commandRateLimit: () => 1,
      broadcast: now => broadcasts.push(now)
    })
    queue.enqueue(session, 1, { type: 'chat.send', text: 'hello' })
    queue.enqueue(session, 2, { type: 'chat.send', text: 'again' })
    const acks = sent.filter(message => (message as { t: string }).t === 'ack')
    const rejects = sent.filter(message => (message as { t: string }).t === 'reject')
    assert.equal(acks.length, 1, '命令没有 ack')
    assert.equal(rejects.length, 1, '超限命令没有被拒绝')
    assert.equal(dirty, 1, '命令生效后没有标记脏数据')
    assert.equal(broadcasts.length, 1, '命令生效后没有广播补丁')
    assert.equal(state.players.p1!.chatMessages?.length, 1, '聊天命令没有写入玩家状态')
  }
  console.log('[room] CommandQueue 限流、ack 与广播正常')

  // 3) TickLoop：tick 计数与广播
  {
    const { state, world } = fixture()
    const registry = new SessionRegistry()
    const { connection } = makeConnection()
    registry.set(makeSession('p1', connection))
    let broadcastAt = 0
    const ticker = new TickLoop({
      world,
      state,
      sessions: registry,
      plugins: () => null,
      defaultLocale: () => 'zh-CN',
      ctxFor: () => createEngineContext({ t: key => key, emit: () => undefined }),
      markPlayerDirty: () => undefined,
      markAllDirty: () => undefined,
      flushCommands: () => undefined,
      broadcast: now => {
        broadcastAt = now
      }
    })
    await ticker.tickOnce(Date.now())
    assert.equal(ticker.tick, 1, 'tick 计数没有增加')
    assert.ok(broadcastAt > 0, 'tick 后没有广播')
    assert.ok((state.players.p1!.lastSimulatedAt ?? 0) > 0, '玩家阶段没有推进')
  }
  console.log('[room] TickLoop 编排正常')

  // 4) SaveAdminFacade：重置 / 迁移 / 删除
  {
    const { state, world } = fixture()
    const p2 = initializePlayer('p2', 'P2')
    state.players[p2.id] = p2
    const registry = new SessionRegistry()
    let dirty = 0
    const facade = new SaveAdminFacade({
      state,
      sessions: registry,
      world,
      plugins: () => null,
      dataDir: () => '',
      kick: () => false,
      syncPlayers: () => undefined,
      markDirty: () => {
        dirty += 1
      },
      markPlayerDirty: () => undefined,
      clearPlayerDirty: () => undefined,
      createPlayer: account => {
        const created = initializePlayer(account.id, account.name)
        state.players[created.id] = created
        return created
      }
    })
    assert.equal(facade.resetPlayerSave('p2').ok, true, '重置存档失败')
    assert.equal(state.players.p2!.points, 0)
    const copied = facade.migratePlayerSave('p2', 'p1', 'copy')
    assert.equal(copied.ok, true, '复制存档失败')
    assert.ok(state.players.p1, '复制模式删除了源存档')
    assert.equal(facade.deletePlayerSave('p2').ok, true, '删除存档失败')
    assert.equal(state.players.p2, undefined, '存档没有从世界移除')
    assert.ok(dirty >= 3, '存档操作没有标记脏数据')
  }
  console.log('[room] SaveAdminFacade 重置/迁移/删除正常')

  // 5) BroadcastService：诊断快照
  {
    const { state, world } = fixture()
    const registry = new SessionRegistry()
    const { connection } = makeConnection()
    registry.set(makeSession('p1', connection))
    const broadcaster = new BroadcastService({
      world,
      state,
      sessions: registry,
      tick: () => 7,
      visibility: () => 'public'
    })
    const snapshot = broadcaster.snapshotFor('p1')
    assert.ok(snapshot && snapshot.tick === 7, '诊断快照不正确')
    assert.deepEqual(broadcaster.onlinePlayerIds(), ['p1'])
    assert.equal(broadcaster.players().length, 1)
  }
  console.log('[room] BroadcastService 诊断快照正常')

  console.log('✅ Room 服务级冒烟测试通过')
}

main().catch(error => {
  console.error('[room] 冒烟测试失败', error)
  process.exit(1)
})
