/**
 * 服务端坐标注册器的记录类型。
 *
 * 这里只定义注册表边界；世界状态持久化与协议投影由上层接入。
 */
import type { SiteCoordinate } from '@/core/coordinates'
import type { SystemRecord, SystemTemplate, GenerationConfig } from '@/logic/worldgen'

export type RegistryStatus = 'active' | 'retired'

export interface GalaxyRecord {
  universeId: string
  region: number
  galaxy: bigint
  keyId: string
  seed: string
  status: RegistryStatus
  createdAt: number
  retiredAt?: number
}

export interface SystemEntry {
  record: SystemRecord
  keyId: string
  status: RegistryStatus
  createdAt: number
  retiredAt?: number
}

export interface BodyEntry {
  coordinate: SiteCoordinate
  kind: 'planet' | 'satellite'
  name?: string
  ownerId?: string
  baseId?: string
  status: RegistryStatus
  createdAt: number
  retiredAt?: number
  /** 归属被运营释放的时间；行星仍可用，只是不再属于任何账号。 */
  releasedAt?: number
  releaseReason?: string
}

export interface Tombstone {
  scope: 'galaxy' | 'system' | 'body'
  universeId: string
  region: number
  galaxy: bigint
  system?: bigint
  planet?: number
  satellite?: number
  retiredAt: number
  reason: string
}

export interface RegistryClaim {
  universeId: string
  requestId: string
  accountId: string
  coordinate: SiteCoordinate
  status: 'claimed'
  createdAt: number
}

export interface RegisterGalaxyInput {
  universeId: string
  region: number
  /** 候选落位时显式指定；缺省由分配器生成。 */
  galaxy?: bigint
  seed?: string
  keyId?: string
}

export interface RegisterSystemInput {
  universeId: string
  region: number
  galaxy: bigint
  /** 候选落位时显式指定；缺省由分配器生成。 */
  system?: bigint
  template: SystemTemplate
  config?: Partial<GenerationConfig>
  keyId?: string
}

export type RegistryErrorCode =
  | 'UNIVERSE_CONTEXT_REQUIRED'
  | 'PARENT_NOT_REGISTERED'
  | 'GALAXY_NOT_FOUND'
  | 'SYSTEM_NOT_FOUND'
  | 'PLANET_NOT_FOUND'
  | 'SATELLITE_NOT_FOUND'
  | 'PLANET_OCCUPIED'
  | 'SATELLITE_NOT_SETTLEABLE'
  | 'BODY_NOT_FOUND'
  | 'INVALID_BODY'
  | 'COORDINATE_ALLOCATION_EXHAUSTED'
  | 'COORDINATE_TAKEN'
  | 'ACCOUNT_ALREADY_SETTLED'

export class RegistryError extends Error {
  readonly code: RegistryErrorCode

  constructor(code: RegistryErrorCode, message: string) {
    super(message)
    this.name = 'RegistryError'
    this.code = code
  }
}

/** 注册表落盘快照；bigint 以十进制字符串保存，避免 JSON 丢精度。 */
export interface RegistrySnapshot {
  galaxies: unknown[]
  systems: unknown[]
  bodies: unknown[]
  tombstones: unknown[]
  claims: unknown[]
  counters: Array<{ scope: string; value: string }>
}