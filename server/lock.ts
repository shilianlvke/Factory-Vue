/**
 * 数据目录启动锁：同一 dataDir 只允许一个服务端进程。
 *
 * 锁文件记录 pid/启动时间；进程已退出时视为陈旧锁并自动接管。
 *
 * Docker 容器重启时 PID 命名空间会复用 PID（例如 node 总是 7），因此不能只用
 * kill(pid, 0) 判断锁是否仍被占用：新进程会看到“自己”的 PID 还活着，从而把
 * 上一次容器留下的锁误判为有效。Linux 下额外记录 /proc/<pid>/stat 的 starttime
 * 与内核 boot_id，用进程实例身份而不是裸 PID 判断锁归属。
 */
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs'
import { join, resolve } from 'node:path'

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
  /** Linux /proc/<pid>/stat 中的 starttime；缺失表示旧版锁或非 Linux。 */
  procStart: number | null
  /** 内核 boot_id；缺失表示旧版锁或无法读取 /proc。 */
  bootId: string | null
}

/** 当前进程通过本模块持有的锁文件，防止同进程重复获取同一数据目录。 */
const activeLocks = new Set<string>()

const readOwner = (file: string): LockOwner | null => {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<LockOwner>
    if (typeof parsed.pid !== 'number' || !Number.isFinite(parsed.pid)) return null
    return {
      pid: parsed.pid,
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : 0,
      procStart: typeof parsed.procStart === 'number' && Number.isFinite(parsed.procStart) ? parsed.procStart : null,
      bootId: typeof parsed.bootId === 'string' && parsed.bootId ? parsed.bootId : null
    }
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

/** 读取 Linux 进程启动时刻（内核时钟 tick）。非 Linux/无法读取时返回 null。 */
const readProcStart = (pid: number): number | null => {
  if (!Number.isInteger(pid) || pid <= 0) return null
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    // comm 字段可能包含空格或右括号，必须从最后一个 ')' 之后开始解析。
    const end = stat.lastIndexOf(')')
    if (end < 0) return null
    const fields = stat
      .slice(end + 1)
      .trim()
      .split(/\s+/)
    // 去掉 pid/comm 后，fields[0] 是 state（第 3 字段），starttime 是第 22 字段。
    const start = Number(fields[19])
    return Number.isFinite(start) ? start : null
  } catch {
    return null
  }
}

const readBootId = (): string | null => {
  try {
    const id = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
    return id || null
  } catch {
    return null
  }
}

/**
 * 锁持有者是否仍是同一个存活进程实例。
 *
 * - boot_id 不同：跨内核重启，旧锁必然陈旧。
 * - starttime 不同：同一 PID 已被新进程复用（容器重启最常见）。
 * - 旧版锁没有 procStart：若 PID 等于当前进程，只可能是上次启动留下的锁；
 *   当前进程的真实锁由 activeLocks 拦截，不会走到这里。
 */
const isLockOwnerActive = (owner: LockOwner): boolean => {
  if (!isProcessAlive(owner.pid)) return false

  const currentBootId = readBootId()
  if (owner.bootId && currentBootId && owner.bootId !== currentBootId) return false

  if (owner.procStart !== null) {
    const currentStart = readProcStart(owner.pid)
    if (currentStart !== null && currentStart !== owner.procStart) return false
    return true
  }

  // 兼容旧版锁：容器重启后 PID 相同，但旧锁没有进程实例信息。
  if (owner.pid === process.pid) return false

  return true
}

export const acquireServerLock = (dataDir: string): ServerLock => {
  mkdirSync(dataDir, { recursive: true })
  const file = join(resolve(dataDir), 'server.lock')

  if (activeLocks.has(file)) {
    throw new ServerLockError(`数据目录已被进程 ${process.pid} 占用：${dataDir}`)
  }

  const procStart = readProcStart(process.pid)
  const bootId = readBootId()
  const payload = JSON.stringify({
    pid: process.pid,
    startedAt: Date.now(),
    ...(procStart !== null ? { procStart } : {}),
    ...(bootId ? { bootId } : {})
  })

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(file, 'wx')
      try {
        writeSync(fd, payload)
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      activeLocks.add(file)
      return {
        file,
        release: () => {
          try {
            const owner = readOwner(file)
            if (owner?.pid === process.pid) unlinkSync(file)
          } catch {
            // 锁文件已被清理时忽略
          } finally {
            activeLocks.delete(file)
          }
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error

      const owner = readOwner(file)
      if (owner && isLockOwnerActive(owner)) {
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
