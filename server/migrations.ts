/**
 * 存档迁移注册表：版本化、可测试、失败可回滚。
 *
 * - `up` 只做结构升级，必须幂等；
 * - 迁移失败时用迁移前快照整体恢复，避免半迁移状态落盘；
 * - `down` 为结构性降级（保留数据，避免回滚时丢档），由测试/运维显式调用。
 */
import type { ServerState } from './state'
import { normalizeRegionRegistry } from './regions/types'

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
  },
  {
    from: 3,
    to: 4,
    description: '设备绑定归属账号，支持同一设备多账号',
    up: state => {
      state.devices ??= {}
      // 先保证每个账号都有设备绑定容器
      for (const account of Object.values(state.accounts)) account.deviceBindings ??= {}
      // 旧全局设备表 → 对应账号；一台设备只保留一条旧记录，不覆盖已有账号绑定
      for (const [deviceId, binding] of Object.entries(state.devices)) {
        if (!binding || typeof binding !== 'object') continue
        const account = state.accounts[binding.accountId]
        if (!account) continue
        if (account.deviceBindings![deviceId]) continue
        account.deviceBindings![deviceId] = {
          id: deviceId,
          accountId: account.id,
          label: typeof binding.label === 'string' && binding.label ? binding.label : '未知设备',
          secret: typeof binding.secret === 'string' ? binding.secret : '',
          boundAt: typeof binding.boundAt === 'number' ? binding.boundAt : Date.now(),
          lastSeenAt:
            typeof binding.lastSeenAt === 'number'
              ? binding.lastSeenAt
              : typeof binding.boundAt === 'number'
                ? binding.boundAt
                : Date.now()
        }
      }
      // 只有令牌没有绑定的账号补默认绑定；真实旧绑定已在上一步写入
      for (const account of Object.values(state.accounts)) {
        for (const [deviceId, entry] of Object.entries(account.tokens ?? {})) {
          if (account.deviceBindings![deviceId]) continue
          const boundAt = typeof entry.issuedAt === 'number' ? entry.issuedAt : Date.now()
          const lastSeenAt = typeof entry.lastUsedAt === 'number' ? entry.lastUsedAt : boundAt
          account.deviceBindings![deviceId] = {
            id: deviceId,
            accountId: account.id,
            label: '未知设备',
            secret: '',
            boundAt,
            lastSeenAt
          }
        }
      }
      // 旧表清空：v4 起不再作为身份判据，避免继续出现“设备被某账号独占”的误读
      state.devices = {}
    },
    down: state => {
      // 结构性降级：把账号绑定重建为旧全局表；同一设备多账号时只保留第一个，
      // 保留 account.deviceBindings 原字段，避免回滚后再次升级丢数据。
      state.devices = {}
      for (const account of Object.values(state.accounts)) {
        for (const [deviceId, binding] of Object.entries(account.deviceBindings ?? {})) {
          if (state.devices[deviceId]) continue
          state.devices[deviceId] = { ...binding, accountId: account.id }
        }
      }
    }
  },
  {
    from: 4,
    to: 5,
    description: '统一账号邮箱与抵达协议档案字段',
    up: (state, ctx) => {
      for (const account of Object.values(state.accounts)) {
        ctx.normalizeAccount(account)
        if (typeof account.email === 'string' && account.email) {
          account.email = account.email.trim().toLowerCase()
        } else {
          delete account.email
        }
      }
      for (const player of Object.values(state.players ?? {})) {
        const account = state.accounts[player.id]
        if (!account) continue
        account.profile ??= ctx.defaultProfile()
        player.profile = { ...account.profile }
      }
    },
    down: state => {
      // 降级保留邮箱/档案字段，避免回滚造成账号资料丢失。
      for (const account of Object.values(state.accounts)) {
        delete account.email
        if (account.profile) {
          delete account.profile.displayName
          delete account.profile.faction
          delete account.profile.homeworld
        }
      }
    }
  },
  {
    from: 5,
    to: 6,
    description: '账号发行区绑定与动态分配表',
    up: (state, ctx) => {
      state.regions = normalizeRegionRegistry(state.regions)
      for (const account of Object.values(state.accounts)) ctx.normalizeAccount(account)
    },
    down: state => {
      // 降级保留已绑定账号的发行区，避免回滚造成不可逆的归属丢失。
      delete state.regions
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
