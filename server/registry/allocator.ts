/**
 * 坐标分配器：单调顺序号 + Feistel 排列 + 冲突重试。
 *
 * 分配器不直接写注册表；调用方提供 isUsed 检查并负责持久化 counters。
 */
import { permuteCoordinate, type CoordinateBits } from './feistel'
import type { CoordinateKeyRing } from './keys'
import { RegistryError } from './types'

export interface Allocation {
  scope: string
  sequence: bigint
  value: bigint
  keyId: string
  attempts: number
}

export interface AllocateInput {
  scope: string
  bits: CoordinateBits
  domain: 'galaxy' | 'system'
  isUsed: (value: bigint) => boolean
  keyId?: string
}

export interface AllocationAudit {
  scope: string
  sequence: bigint
  value: bigint
  keyId: string
  attempts: number
}

export class CoordinateAllocator {
  private readonly keyRing: CoordinateKeyRing
  private readonly counters: Map<string, bigint>
  private readonly audit?: (event: AllocationAudit) => void

  constructor(
    keyRing: CoordinateKeyRing,
    counters: Map<string, bigint> = new Map(),
    audit?: (event: AllocationAudit) => void
  ) {
    this.keyRing = keyRing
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
    const key = this.keyRing.get(input.keyId)
    const keyId = input.keyId ?? this.keyRing.activeKeyId
    const keyBytes = input.domain === 'galaxy' ? key.galaxyKey : key.systemKey
    let sequence = this.counter(input.scope)
    const capacity = 1n << BigInt(input.bits)
    let attempts = 0

    while (sequence < capacity) {
      const value = permuteCoordinate(sequence, input.bits, keyBytes, input.domain)
      attempts += 1
      if (!input.isUsed(value)) {
        this.counters.set(input.scope, sequence + 1n)
        const result: Allocation = { scope: input.scope, sequence, value, keyId, attempts }
        this.audit?.(result)
        return result
      }
      sequence += 1n
      if (attempts > 1_000_000) break
    }

    throw new RegistryError('COORDINATE_ALLOCATION_EXHAUSTED', '坐标分配连续冲突，已停止重试')
  }
}