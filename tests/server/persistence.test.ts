import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { acquireServerLock, ServerLockError } from '../../server/lock'
import { startServer } from '../../server/app'
import { applyStateMigrations, rollbackStateMigrations } from '../../server/migrations'
import { backupPlayerShard, loadWorld, prunePlayerBackups, saveWorld } from '../../server/persist'
import { createState, migrateState, STATE_VERSION, type DeviceBinding, type ServerState } from '../../server/state'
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

    // 兼容旧版锁：容器重启后 PID 可能相同，但旧锁没有 procStart。
    writeFileSync(join(dir, 'server.lock'), JSON.stringify({ pid: process.pid, startedAt: 0 }))
    const legacyReclaimed = acquireServerLock(dir)
    legacyReclaimed.release()
  })

  it.skipIf(process.platform !== 'linux')('同 PID 复用但进程 starttime 不同时接管锁', () => {
    const dir = tempDir()
    const first = acquireServerLock(dir)
    first.release()

    // 模拟上一次容器留下的锁：PID 相同，但记录的是另一个进程实例。
    writeFileSync(
      join(dir, 'server.lock'),
      JSON.stringify({ pid: process.pid, startedAt: Date.now(), procStart: -1 })
    )
    const reclaimed = acquireServerLock(dir)
    expect(reclaimed.file).toContain('server.lock')
    reclaimed.release()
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

  it('v2 存档迁移到当前版本，并支持结构性回滚', () => {
    const state = createState({})
    state.version = 2
    state.accounts.legacy = {
      id: 'legacy',
      name: 'Legacy',
      role: 'player',
      status: 'active',
      createdAt: 1,
      lastSeenAt: 1,
      tokens: {},
      passwordHash: 'x',
      passwordSalt: 'y'
    } as ServerState['accounts'][string]
    state.devices.ghost = { id: 'ghost', accountId: 'missing', label: '', secret: '', boundAt: 1, lastSeenAt: 1 }
    state.players.legacy = initializePlayer('legacy', 'Old Name')
    migrateState(state)
    expect(state.version).toBe(STATE_VERSION)
    expect(state.accounts.legacy?.profile).toBeDefined()
    expect(state.players.legacy?.profile).toBeDefined()
    expect(state.players.legacy?.name).toBe('Legacy')
    expect(state.devices.ghost).toBeUndefined()

    expect(rollbackStateMigrations(state, 2)).toBe(true)
    expect(state.version).toBe(2)
    expect(state.accounts.legacy?.profile).toBeDefined()
  })

  it('v3 全局设备表迁移为账号设备绑定', () => {
    const state = createState({})
    state.version = 3
    state.accounts.alice = {
      id: 'alice',
      name: 'Alice',
      role: 'player',
      status: 'active',
      createdAt: 1,
      lastSeenAt: 1,
      tokens: { 'device-1': { hash: 'hash', issuedAt: 1, lastUsedAt: 2 } }
    } as ServerState['accounts'][string]
    state.devices['device-1'] = {
      id: 'device-1',
      accountId: 'alice',
      label: 'Windows · Chrome',
      secret: 'secret',
      boundAt: 1,
      lastSeenAt: 2
    }

    migrateState(state)
    expect(state.version).toBe(STATE_VERSION)
    expect(state.devices).toEqual({})
    expect(state.accounts.alice?.deviceBindings?.['device-1']).toMatchObject({
      id: 'device-1',
      accountId: 'alice',
      label: 'Windows · Chrome',
      secret: 'secret',
      boundAt: 1,
      lastSeenAt: 2
    })
  })

  it('v5 存档迁移到 v6，补齐发行区表并清除原始 IP', () => {
    const state = createState({})
    state.version = 5
    state.regions = undefined
    state.accounts.legacy = {
      id: 'legacy',
      name: 'Legacy',
      role: 'player',
      status: 'active',
      createdAt: 1,
      lastSeenAt: 1,
      tokens: {},
      deviceBindings: {
        'device-legacy': {
          id: 'device-legacy',
          accountId: 'legacy',
          label: 'Old Device',
          secret: 'secret',
          boundAt: 1,
          lastSeenAt: 2,
          // 旧档可能残留原始 IP；v6 加载后必须清除
          lastAddress: '8.8.8.8'
        } as DeviceBinding
      }
    } as ServerState['accounts'][string]

    migrateState(state)
    expect(state.version).toBe(STATE_VERSION)
    expect(state.regions).toEqual({ assignments: {}, pending: [] })
    expect(state.accounts.legacy?.deviceBindings?.['device-legacy']).not.toHaveProperty('lastAddress')
  })

  it('迁移失败整体回滚到快照', () => {
    const state = createState({})
    state.version = 1
    const before = JSON.stringify(state)
    const result = applyStateMigrations(
      state,
      {
        normalizeAccount: () => undefined,
        defaultProfile: () => ({ bio: '', avatarUrl: '' })
      },
      [
        {
          from: 1,
          to: 2,
          description: 'boom',
          up: () => {
            throw new Error('boom')
          },
          down: () => undefined
        }
      ]
    )
    expect(result.ok).toBe(false)
    expect(state.version).toBe(1)
    expect(JSON.stringify(state)).toBe(before)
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
