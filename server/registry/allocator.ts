/**
 * 恒星系编号分配器：单调顺序号 + 冲突重试。
 *
 * 分配器只产生低 32 位顺序号；地址混淆由三维星表在 `starcatalog/cell` 中完成。
 * 调用方提供 `isUsed` 检查并负责持久化 counters。
 */
import { RegistryError } from './types'

export interface Allocation {
  scope: string
  sequence: bigint
  value: bigint
  attempts: number
}

export interface AllocateInput {
  scope: string
  /** 上界（不含）；有效值从 1 开始。 */
  limit: bigint
  isUsed: (value: bigint) => boolean
}

export interface AllocationAudit {
  scope: string
  sequence: bigint
  value: bigint
  attempts: number
}

export class CoordinateAllocator {
  private readonly counters: Map<string, bigint>
  private readonly audit?: (event: AllocationAudit) => void

  constructor(counters: Map<string, bigint> = new Map(), audit?: (event: AllocationAudit) => void) {
    this.counters = counters
    this.audit = audit
  }

  counter(scope: string): bigint {
    return this.counters.get(scope) ?? 1n
  }

  setCounter(scope: string, value: bigint): void {
    this.counters.set(scope, value)
  }

  entries(): Array<[string, bigint]> {
    return [...this.counters.entries()]
  }

  allocate(input: AllocateInput): Allocation {
    let sequence = this.counter(input.scope)
    let attempts = 0

    while (sequence < input.limit) {
      const value = sequence
      attempts += 1
      if (!input.isUsed(value)) {
        this.counters.set(input.scope, sequence + 1n)
        const result: Allocation = { scope: input.scope, sequence, value, attempts }
        this.audit?.(result)
        return result
      }
      sequence += 1n
      if (attempts > 1_000_000) break
    }

    throw new RegistryError('COORDINATE_ALLOCATION_EXHAUSTED', '坐标分配连续冲突，已停止重试')
  }
}
