import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { acquireServerLock, ServerLockError } from '../../server/lock'
import { startServer } from '../../server/app'
import { backupPlayerShard, loadWorld, prunePlayerBackups, saveWorld } from '../../server/persist'
import { createState, parseState, serializeState, STATE_VERSION, type ServerState } from '../../server/state'
import { initializePlayer } from '@/logic/playerBootstrap'

const dirs: string[] = []
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-persist-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

const stateWithPlayer = (): ServerState => {
  const state = createState({})
  const player = initializePlayer('p1', 'P1')
  state.players[player.id] = player
  return state
}

describe('server persistence', () => {
  it('启动锁拒绝双进程并接管陈旧锁', () => {
    const dir = tempDir()
    const lock = acquireServerLock(dir)
    expect(() => acquireServerLock(dir)).toThrow(ServerLockError)
    lock.release()
    const again = acquireServerLock(dir)
    again.release()

    writeFileSync(join(dir, 'server.lock'), JSON.stringify({ pid: 999_999, startedAt: 0 }))
    const reclaimed = acquireServerLock(dir)
    expect(reclaimed.file).toContain('server.lock')
    reclaimed.release()

    writeFileSync(join(dir, 'server.lock'), JSON.stringify({ pid: process.pid, startedAt: 0 }))
    const legacyReclaimed = acquireServerLock(dir)
    legacyReclaimed.release()
  })

  it.skipIf(process.platform !== 'linux')('同 PID 复用但进程 starttime 不同时接管锁', () => {
    const dir = tempDir()
    const first = acquireServerLock(dir)
    first.release()

    writeFileSync(
      join(dir, 'server.lock'),
      JSON.stringify({ pid: process.pid, startedAt: Date.now(), procStart: -1 })
    )
    const reclaimed = acquireServerLock(dir)
    expect(reclaimed.file).toContain('server.lock')
    reclaimed.release()
  })

  it('旧存档缺少母星 ID 时按首个行星补齐', () => {
    const state = stateWithPlayer()
    state.players.p1.planets = [
      { id: 'planet_p1_1', name: 'P1', position: { galaxy: 1, system: 1, position: 1 } }
    ]
    const planetId = state.players.p1.planets[0]?.id
    expect(planetId).toBeTruthy()
    delete state.players.p1.homeworldPlanetId
    const parsed = parseState(serializeState(state))
    expect(parsed?.players.p1.homeworldPlanetId).toBe(planetId)
  })

  it('存档写入后无事务标记，读档可恢复玩家', () => {
    const dir = tempDir()
    const file = join(dir, 'world.json')
    const state = stateWithPlayer()
    expect(saveWorld(file, state)).toBe(true)
    expect(existsSync(join(dir, 'save.txn'))).toBe(false)
    const loaded = loadWorld(file)
    expect(loaded?.players.p1?.name).toBe('P1')
  })

  it('未完成事务按分片恢复并清理标记', () => {
    const dir = tempDir()
    const file = join(dir, 'world.json')
    const state = stateWithPlayer()
    saveWorld(file, state)
    const player = state.players.p1!
    player.name = 'Shard Winner'
    mkdirSync(join(dir, 'players'), { recursive: true })
    writeFileSync(join(dir, 'players', 'p1.json'), JSON.stringify(player))
    writeFileSync(join(dir, 'save.txn'), JSON.stringify({ startedAt: Date.now(), players: ['p1'] }))
    const loaded = loadWorld(file)
    expect(loaded?.players.p1?.name).toBe('Shard Winner')
    expect(existsSync(join(dir, 'save.txn'))).toBe(false)
  })

  it('状态序列化保留会话哈希，重新读档可恢复', () => {
    const state = stateWithPlayer()
    state.accounts.alice = {
      id: 'alice',
      name: 'Alice',
      locale: 'zh-CN',
      createdAt: 1,
      lastSeenAt: 1,
      role: 'player',
      status: 'active',
      profile: { bio: '', avatarUrl: '' },
      session: { hash: 'abc', issuedAt: 1, lastUsedAt: 1, expiresAt: 10 }
    }
    const raw = serializeState(state)
    const parsed = parseState(raw)
    expect(parsed?.version).toBe(STATE_VERSION)
    expect(parsed?.accounts.alice?.session?.hash).toBe('abc')
  })

  it('旧版本存档不会被半载入', () => {
    const raw = JSON.stringify({ ...createState({}), version: 6 })
    expect(parseState(raw)).toBeNull()
    expect(() => {
      const state = createState({})
      ;(state as unknown as { version: number }).version = 6
      serializeState(state)
    }).not.toThrow()
  })

  it('同一数据目录拒绝第二个服务端进程', async () => {
    const dir = tempDir()
    const options = {
      port: 0,
      host: '127.0.0.1',
      staticDir: 'docs',
      dataDir: dir,
      serveStatic: false,
      tickMs: 60_000,
      autosaveMs: 60_000
    }
    const first = await startServer(options)
    await expect(startServer(options)).rejects.toThrow(ServerLockError)
    await first.close()
  })

  it('启动时接管旧版同 PID 的陈旧锁', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'server.lock'), JSON.stringify({ pid: process.pid, startedAt: 0 }))
    const server = await startServer({
      port: 0,
      host: '127.0.0.1',
      staticDir: 'docs',
      dataDir: dir,
      serveStatic: false,
      tickMs: 60_000,
      autosaveMs: 60_000
    })
    await server.close()
  })

  it('数据目录里是别的宇宙时拒绝启动，避免串档', async () => {
    const dir = tempDir()
    const base = {
      port: 0,
      host: '127.0.0.1',
      staticDir: 'docs',
      dataDir: dir,
      serveStatic: false,
      tickMs: 60_000,
      autosaveMs: 60_000
    }
    const first = await startServer({ ...base, universeId: 'universe-a' })
    await first.close()
    await expect(startServer({ ...base, universeId: 'universe-b' })).rejects.toThrow(/存档属于宇宙 universe-a/)
  })

  it('备份按保留策略清理旧档', () => {
    const dir = tempDir()
    const player = initializePlayer('p1', 'P1')
    const first = backupPlayerShard(dir, 'p1', 'test', player)
    const second = backupPlayerShard(dir, 'p1', 'test', player)
    const third = backupPlayerShard(dir, 'p1', 'test', player)
    expect(first && second && third).toBeTruthy()
    expect(prunePlayerBackups(dir, 'p1', 2)).toBe(1)
    expect(prunePlayerBackups(dir, 'p1', 2)).toBe(0)
  })
})