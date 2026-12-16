/**
 * 世界重建边界。
 *
 * 旧 `world.json` / `players` 只移动到备份目录一次，随后由启动器创建新世界；
 * 业务层不读取历史坐标或旧周目字段。
 */
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'

export interface WorldResetBackup {
  backupDir: string
  worldFile: string
  playersDir: string
  movedWorld: boolean
  movedPlayers: boolean
}

const safeSegment = (value: string): string => value.replace(/[^a-zA-Z0-9._-]/g, '_') || 'world'

const stampOf = (now: number): string => new Date(now).toISOString().replace(/[:.]/g, '-')

export const assertWorldResetConfirmed = (env: NodeJS.ProcessEnv = process.env): void => {
  if (env.WORLD_RESET_CONFIRM !== '1') {
    throw new Error('世界重建需要显式设置 WORLD_RESET_CONFIRM=1')
  }
}

/**
 * 把旧世界移入备份目录并返回备份位置；没有旧世界时返回 null。
 * 调用方在成功后自行创建新世界。
 */
export const prepareWorldReset = (options: {
  dataDir: string
  universeId: string
  now?: number
  env?: NodeJS.ProcessEnv
}): WorldResetBackup | null => {
  assertWorldResetConfirmed(options.env)
  const worldFile = join(options.dataDir, 'world.json')
  const playersDir = join(options.dataDir, 'players')
  if (!existsSync(worldFile) && !existsSync(playersDir)) return null

  const backupDir = join(
    options.dataDir,
    'backups',
    safeSegment(options.universeId),
    `schema-v7-reset-${stampOf(options.now ?? Date.now())}`
  )
  mkdirSync(backupDir, { recursive: true })

  let movedWorld = false
  let movedPlayers = false
  if (existsSync(worldFile)) {
    renameSync(worldFile, join(backupDir, 'world.json'))
    movedWorld = true
  }
  if (existsSync(playersDir)) {
    renameSync(playersDir, join(backupDir, 'players'))
    movedPlayers = true
  }
  return { backupDir, worldFile, playersDir, movedWorld, movedPlayers }
}