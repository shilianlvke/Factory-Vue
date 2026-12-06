/**
 * 工厂状态增量（§14.4 同步粒度）
 *
 * 工厂账户是一个深层对象：每 tick 只有 stock / 槽位状态 / 电力等少量叶子变化。
 * 这里用路径级 diff 只发送变化的叶子；数组一旦长度或元素 id 变化则整段替换，
 * 避免删除/插入导致客户端数组错位。
 */
export interface FactoryOp {
  /** 相对 Player.factory 的路径，例如 factory.stock.ironPlate */
  p: string
  /** 新值（d=1 时省略） */
  v?: unknown
  /** 删除该路径 */
  d?: 1
}

export interface FactoryDelta {
  ops: FactoryOp[]
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const arrayIdsDiffer = (prev: unknown[], next: unknown[]): boolean => {
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i]
    const b = next[i]
    if (isPlainObject(a) && isPlainObject(b) && typeof a.id === 'string' && typeof b.id === 'string' && a.id !== b.id) {
      return true
    }
  }
  return false
}

function walk(prev: unknown, next: unknown, path: string, ops: FactoryOp[], options: DiffOptions): void {
  if (Object.is(prev, next)) return

  // 槽位进度只对“当前打开的单个建筑”有意义；其余建筑的 progress 每秒都在变，
  // 全量下发会占掉 80% 以上的补丁体积（900 实体时约 2000 个 op）。
  if (options.skipSlotProgress && path.endsWith('.progress')) {
    if (options.keepSlotProgressBuilding === undefined) return
    const marker = '.buildings.'
    const start = path.indexOf(marker)
    if (start < 0) return
    const indexStart = start + marker.length
    const indexEnd = path.indexOf('.', indexStart)
    const buildingIndex = Number(path.slice(indexStart, indexEnd))
    if (!Number.isInteger(buildingIndex) || buildingIndex !== options.keepSlotProgressBuilding) return
  }

  if (Array.isArray(prev) && Array.isArray(next)) {
    if (prev.length !== next.length || arrayIdsDiffer(prev, next)) {
      ops.push({ p: path, v: next })
      return
    }
    for (let i = 0; i < next.length; i++) {
      walk(prev[i], next[i], path ? `${path}.${i}` : String(i), ops, options)
    }
    return
  }

  if (isPlainObject(prev) && isPlainObject(next)) {
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)])
    for (const key of keys) {
      const childPath = path ? `${path}.${key}` : key
      if (!(key in next)) ops.push({ p: childPath, d: 1 })
      else walk(prev[key], next[key], childPath, ops, options)
    }
    return
  }

  ops.push({ p: path, v: next })
}

export interface DiffOptions {
  /** 跳过槽位 progress，避免每秒下发数千个高频叶节点 */
  skipSlotProgress?: boolean
  /** 仍要下发 progress 的建筑下标（客户端当前打开的建筑） */
  keepSlotProgressBuilding?: number
}

/** 计算两个工厂账户之间的路径级增量 */
export function diffFactory(prev: unknown, next: unknown, options: DiffOptions = {}): FactoryOp[] {
  const ops: FactoryOp[] = []
  walk(prev, next, '', ops, options)
  return ops
}

/** 把路径级增量应用到客户端工厂账户（就地修改） */
export function applyFactoryDelta(target: Record<string, unknown>, delta: FactoryDelta): void {
  for (const op of delta.ops) {
    if (!op.p) continue
    const parts = op.p.split('.')
    let current: Record<string, unknown> = target
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts[i]!
      const nextKey = parts[i + 1]!
      const currentValue = current[key]
      if (currentValue === undefined || currentValue === null || typeof currentValue !== 'object') {
        current[key] = /^\d+$/.test(nextKey) ? [] : {}
      }
      current = current[key] as Record<string, unknown>
    }
    const leaf = parts[parts.length - 1]!
    if (op.d) delete current[leaf]
    else current[leaf] = op.v
  }
}
