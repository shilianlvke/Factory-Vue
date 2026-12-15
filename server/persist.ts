/**
 * 服务端存档（§14.4）
 *
 * 目录结构：
 *   data/world.json             全局：账号、市场、星门、残骸
 *   data/players/<id>.json      每个玩家一份（工厂 + 聊天等）
 *   data/backups/<id>/          后台管理生成的单档备份
 *
 * 保存时只重写脏玩家；读取时合并全局与玩家分片。
 */
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { parseState, serializeState, STATE_VERSION } from './state'
import type { ServerState } from './state'
import type { CoordinateKeyRing } from './registry'
import { contentMetaOf } from '@/content/active'
import { resolvePlugins, type GameContextRef } from '@/core/context'
import type { PluginSupervisor } from '@/plugins/supervisor'
import { createFactoryAccount, normalizeFactoryAccount } from '@/logic/factory/account'
import type { Player } from '@/types/game'

const safeId = (playerId: string): string => playerId.replace(/[^a-zA-Z0-9._-]/g, '_')

const playerFile = (playersDir: string, playerId: string): string => join(playersDir, `${safeId(playerId)}.json`)

/** 原子写入：写临时文件 → fsync → rename，避免写一半断电损坏。 */
const writeAtomic = (file: string, content: string): void => {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  const fd = openSync(tmp, 'w')
  try {
    writeSync(fd, content, null, 'utf8')
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  renameSync(tmp, file)
  // POSIX 下同步目录项；Windows 不支持对目录 fsync，跳过。
  if (process.platform !== 'win32') {
    try {
      const dirFd = openSync(dirname(file), 'r')
      try {
        fsyncSync(dirFd)
      } finally {
        closeSync(dirFd)
      }
    } catch {
      // 某些文件系统不支持目录 fsync；rename 已是原子操作。
    }
  }
}

/** 读取玩家分片；不存在或损坏时跳过 */
const loadPlayerShards = (playersDir: string): Record<string, Player> => {
  const players: Record<string, Player> = {}
  if (!existsSync(playersDir)) return players
  for (const file of readdirSync(playersDir)) {
    if (!file.endsWith('.json')) continue
    const path = join(playersDir, file)
    try {
      const player = JSON.parse(readFileSync(path, 'utf8')) as Player
      if (!player || typeof player !== 'object' || typeof player.id !== 'string') continue
      players[player.id] = player
    } catch (error) {
      console.error(`[persist] 读取玩家分片失败：${path}`, error)
    }
  }
  return players
}

/** 读取存档；不存在或损坏时返回 null */
export const loadWorld = (
  file: string,
  context?: GameContextRef,
  coordinateKeys?: CoordinateKeyRing
): ServerState | null => {
  if (!existsSync(file)) return null
  const raw = readFileSync(file, 'utf8')
  if (!coordinateKeys && raw.includes('"coordinateRegistry"')) {
    throw new Error('存档包含坐标注册表，但当前进程没有配置坐标密钥')
  }
  const journal = join(dirname(file), 'save.txn')
  const pendingTransaction = existsSync(journal)
  try {
    const parsed = parseState(raw, context, coordinateKeys)
    if (!parsed) return null
    const playersDir = join(dirname(file), 'players')
    const shards = loadPlayerShards(playersDir)
    const shardIds = new Set(Object.keys(shards))
    // 新格式以分片为准；兼容旧 world.json 内嵌 players
    parsed.players = { ...(parsed.players ?? {}), ...shards }
    for (const player of Object.values(parsed.players)) {
      if (!player.factory) player.factory = createFactoryAccount()
      else {
        normalizeFactoryAccount(player.factory)
        // parseState 已恢复旧全局玩家；分片在 parseState 之后合并，只补充分片的插件状态
        if (player.factory.factory && shardIds.has(player.id)) {
          resolvePlugins(context?.plugins)?.restoreState(player.factory.factory)
        }
      }
    }
    if (pendingTransaction) {
      console.warn('[persist] 检测到未完成的存档事务；已按玩家分片恢复，下次存档会重写全局文件')
      try {
        unlinkSync(journal)
      } catch {
        // 下次启动继续提示即可
      }
    }
    return parsed
  } catch (error) {
    console.error('[persist] 读取存档失败', error)
    return null
  }
}

/** 给玩家分片打上内容/插件快照，后台可据此判断存档所需模组 */
export const stampPlayerSaveMeta = (player: Player, context?: GameContextRef): void => {
  const content = contentMetaOf(context?.content)
  const plugins = resolvePlugins(context?.plugins)
  player.saveMeta = {
    savedAt: Date.now(),
    stateVersion: STATE_VERSION,
    gameVersion: '2.0.0',
    contentHash: content.hash,
    contentPacks: content.packs,
    plugins: plugins?.simulationPlugins() ?? []
  }
}

/**
 * 原子写入存档。
 *
 * @param dirtyPlayerIds 需要重写的玩家；省略时重写全部玩家
 */
export const saveWorld = (
  file: string,
  state: ServerState,
  dirtyPlayerIds?: readonly string[],
  context?: GameContextRef
): boolean => {
  try {
    const dataDir = dirname(file)
    const playersDir = join(dataDir, 'players')
    mkdirSync(playersDir, { recursive: true })

    const ids = dirtyPlayerIds ?? Object.keys(state.players)
    const plugins = resolvePlugins(context?.plugins)
    for (const id of ids) {
      const player = state.players[id]
      if (player) {
        // 玩家分片单独序列化，不能依赖 serializeState 的全局插件捕获
        if (player.factory?.factory) plugins?.captureState(player.factory.factory)
        stampPlayerSaveMeta(player, context)
      }
    }

    // 事务标记：先分片、后全局；崩溃后 loadWorld 以分片为准并清理标记。
    const journal = join(dataDir, 'save.txn')
    writeAtomic(journal, JSON.stringify({ startedAt: Date.now(), players: ids }))
    const { players, ...global } = state
    for (const id of ids) {
      const player = players[id]
      if (player) writeAtomic(playerFile(playersDir, id), JSON.stringify(player))
    }
    writeAtomic(file, serializeState({ ...global, players: {} } as ServerState, context))
    try {
      unlinkSync(journal)
    } catch {
      // 标记清理失败不影响已完成的存档
    }
    return true
  } catch (error) {
    console.error('[persist] 写入存档失败', error)
    return false
  }
}

/* ------------------------------ 后台存档文件操作 ------------------------------ */

export const playerShardPath = (dataDir: string, playerId: string): string =>
  playerFile(join(dataDir, 'players'), playerId)

export const playerShardInfo = (
  dataDir: string,
  playerId: string
): { exists: boolean; sizeBytes: number; mtime: number } => {
  const path = playerShardPath(dataDir, playerId)
  if (!existsSync(path)) return { exists: false, sizeBytes: 0, mtime: 0 }
  const stat = statSync(path)
  return { exists: true, sizeBytes: stat.size, mtime: stat.mtimeMs }
}

/** 删除玩家分片；用于后台删除存档，避免自动存档不再重写后残留旧文件 */
export const removePlayerShard = (dataDir: string, playerId: string): boolean => {
  const path = playerShardPath(dataDir, playerId)
  if (!existsSync(path)) return false
  try {
    unlinkSync(path)
    return true
  } catch (error) {
    console.error('[persist] 删除玩家分片失败', error)
    return false
  }
}

export const readPlayerShard = (dataDir: string, playerId: string): Player | null => {
  const path = playerShardPath(dataDir, playerId)
  if (!existsSync(path)) return null
  try {
    const player = JSON.parse(readFileSync(path, 'utf8')) as Player
    return player && player.id === playerId ? player : null
  } catch {
    return null
  }
}

export interface PlayerBackupMeta {
  id: string
  playerId: string
  playerName: string
  createdAt: number
  reason: string
  sizeBytes: number
}

const backupsDir = (dataDir: string): string => join(dataDir, 'backups')

const backupIdOf = (playerId: string): string => {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, '')
    .slice(0, 14)
  const rand = Math.random().toString(36).slice(2, 6)
  return `${stamp}-${safeId(playerId)}-${rand}`
}

/** 备份单个玩家分片（后台删除/重置前自动调用）；可传入内存中的最新玩家数据 */
export const backupPlayerShard = (
  dataDir: string,
  playerId: string,
  reason: string,
  livePlayer?: Player,
  plugins?: PluginSupervisor | null
): PlayerBackupMeta | null => {
  const player = livePlayer ?? readPlayerShard(dataDir, playerId)
  if (!player) return null
  // 在线玩家备份前同步插件状态，避免备份丢失 WASM/行为插件数据
  if (player.factory?.factory) resolvePlugins(plugins)?.captureState(player.factory.factory)
  const id = backupIdOf(playerId)
  const dir = join(backupsDir(dataDir), id)
  try {
    mkdirSync(dir, { recursive: true })
    const raw = JSON.stringify(player)
    writeAtomic(join(dir, 'player.json'), raw)
    const meta: PlayerBackupMeta = {
      id,
      playerId,
      playerName: player.name,
      createdAt: Date.now(),
      reason,
      sizeBytes: Buffer.byteLength(raw)
    }
    writeAtomic(join(dir, 'meta.json'), JSON.stringify(meta, null, 2))
    prunePlayerBackups(dataDir, playerId, 20)
    return meta
  } catch (error) {
    console.error('[persist] 备份玩家分片失败', error)
    return null
  }
}

/** 列出某个玩家的备份（按时间倒序） */
export const listPlayerBackups = (dataDir: string, playerId: string): PlayerBackupMeta[] => {
  const root = backupsDir(dataDir)
  if (!existsSync(root)) return []
  const out: PlayerBackupMeta[] = []
  for (const name of readdirSync(root)) {
    const metaFile = join(root, name, 'meta.json')
    if (!existsSync(metaFile)) continue
    try {
      const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as PlayerBackupMeta
      if (meta.playerId === playerId) out.push(meta)
    } catch {
      // 损坏的备份忽略
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
}

/** 备份保留策略：每个玩家只保留最近 keep 份，返回删除数量。 */
export const prunePlayerBackups = (dataDir: string, playerId: string, keep = 20): number => {
  const backups = listPlayerBackups(dataDir, playerId)
  const stale = backups.slice(Math.max(0, keep))
  let removed = 0
  for (const meta of stale) {
    try {
      rmSync(join(backupsDir(dataDir), meta.id), { recursive: true, force: true })
      removed += 1
    } catch (error) {
      console.error('[persist] 清理旧备份失败', meta.id, error)
    }
  }
  return removed
}

/** 读取备份中的玩家分片 */
export const readPlayerBackup = (dataDir: string, backupId: string): Player | null => {
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(backupId) || backupId.includes('..') || backupId.startsWith('.')) return null
  const file = join(backupsDir(dataDir), backupId, 'player.json')
  if (!existsSync(file)) return null
  try {
    const player = JSON.parse(readFileSync(file, 'utf8')) as Player
    return player && typeof player.id === 'string' ? player : null
  } catch {
    return null
  }
}
