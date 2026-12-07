/**
 * 存档迁移注册表：版本化、可测试、失败可回滚。
 *
 * - `up` 只做结构升级，必须幂等；
 * - 迁移失败时用迁移前快照整体恢复，避免半迁移状态落盘；
 * - `down` 为结构性降级（保留数据，避免回滚时丢档），由测试/运维显式调用。
 */
import type { ServerState } from './state'

export interface MigrationContext {
  normalizeAccount(account: ServerState['accounts'][string]): void
  defaultProfile(): ServerState['accounts'][string]['profile']
}

export interface StateMigration {
  from: number
  to: number
  description: string
  up(state: ServerState, ctx: MigrationContext): void
  down(state: ServerState): void
}

export const STATE_MIGRATIONS: StateMigration[] = [
  {
    from: 1,
    to: 2,
    description: '补设备绑定表与账号容器',
    up: state => {
      state.devices ??= {}
      state.accounts ??= {}
    },
    down: () => {
      // v1 没有设备表语义；保留字段避免误删账号数据。
    }
  },
  {
    from: 2,
    to: 3,
    description: '账号资料、设备绑定与玩家资料镜像',
    up: (state, ctx) => {
      state.devices ??= {}
      state.accounts ??= {}
      for (const account of Object.values(state.accounts)) ctx.normalizeAccount(account)
      // 清理指向不存在账号的孤儿设备绑定
      for (const [deviceId, binding] of Object.entries(state.devices)) {
        if (!binding || typeof binding !== 'object' || !state.accounts[binding.accountId]) {
          delete state.devices[deviceId]
          continue
        }
        binding.label = typeof binding.label === 'string' && binding.label ? binding.label : '未知设备'
        binding.secret = typeof binding.secret === 'string' ? binding.secret : ''
        binding.boundAt = typeof binding.boundAt === 'number' ? binding.boundAt : Date.now()
        binding.lastSeenAt = typeof binding.lastSeenAt === 'number' ? binding.lastSeenAt : binding.boundAt
      }
      for (const player of Object.values(state.players ?? {})) {
        const account = state.accounts[player.id]
        if (account) {
          player.name = account.name
          account.profile ??= ctx.defaultProfile()
          player.profile = { ...account.profile }
        } else {
          player.profile ??= ctx.defaultProfile()
        }
      }
    },
    down: () => {
      // 降级保留账号/资料字段，只回退版本标记，避免回滚导致数据丢失。
    }
  }
]

export interface MigrationResult {
  ok: boolean
  applied: number[]
  error?: string
}

/** 从当前版本顺序升级到注册表最高版本；失败时整体回滚到迁移前快照。 */
export const applyStateMigrations = (
  state: ServerState,
  context: MigrationContext,
  migrations: StateMigration[] = STATE_MIGRATIONS
): MigrationResult => {
  const snapshot = structuredClone(state)
  const applied: number[] = []
  let version = state.version
  const pending = migrations.filter(migration => migration.from === version).sort((a, b) => a.to - b.to)
  for (const migration of pending) {
    if (migration.from !== version) continue
    try {
      migration.up(state, context)
      state.version = migration.to
      version = migration.to
      applied.push(migration.to)
      // 继续匹配链式迁移（如 1→2→3）
      const next = migrations.find(item => item.from === version)
      if (next && !pending.includes(next)) pending.push(next)
    } catch (error) {
      Object.assign(state, snapshot)
      state.version = snapshot.version
      return { ok: false, applied, error: error instanceof Error ? error.message : String(error) }
    }
  }
  return { ok: true, applied }
}

/** 结构性降级到目标版本；只回退版本标记与可逆字段。 */
export const rollbackStateMigrations = (
  state: ServerState,
  targetVersion: number,
  migrations: StateMigration[] = STATE_MIGRATIONS
): boolean => {
  let guard = 0
  while (state.version > targetVersion) {
    const migration = migrations.find(item => item.to === state.version)
    if (!migration) return false
    migration.down(state)
    state.version = migration.from
    guard += 1
    if (guard > migrations.length + 1) return false
  }
  return state.version === targetVersion
}
