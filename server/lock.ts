/**
 * 数据目录启动锁：同一 dataDir 只允许一个服务端进程。
 *
 * 锁文件记录 pid/启动时间；进程已退出时视为陈旧锁并自动接管。
 */
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs'
import { join } from 'node:path'

export class ServerLockError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ServerLockError'
  }
}

export interface ServerLock {
  file: string
  release(): void
}

interface LockOwner {
  pid: number
  startedAt: number
}

const readOwner = (file: string): LockOwner | null => {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<LockOwner>
    if (typeof parsed.pid !== 'number' || !Number.isFinite(parsed.pid)) return null
    return { pid: parsed.pid, startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : 0 }
  } catch {
    return null
  }
}

/** pid 是否仍存活；EPERM 表示进程存在但无权限，按存活处理。 */
export const isProcessAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export const acquireServerLock = (dataDir: string): ServerLock => {
  mkdirSync(dataDir, { recursive: true })
  const file = join(dataDir, 'server.lock')
  const payload = JSON.stringify({ pid: process.pid, startedAt: Date.now() })
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(file, 'wx')
      try {
        writeSync(fd, payload)
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      return {
        file,
        release: () => {
          try {
            const owner = readOwner(file)
            if (owner?.pid === process.pid) unlinkSync(file)
          } catch {
            // 锁文件已被清理时忽略
          }
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const owner = readOwner(file)
      if (owner && isProcessAlive(owner.pid)) {
        throw new ServerLockError(`数据目录已被进程 ${owner.pid} 占用：${dataDir}`)
      }
      // 陈旧锁：清理后重试一次
      try {
        unlinkSync(file)
      } catch {
        // 竞争下可能已被其他进程清理
      }
    }
  }
  throw new ServerLockError(`无法获取数据目录锁：${dataDir}`)
}
