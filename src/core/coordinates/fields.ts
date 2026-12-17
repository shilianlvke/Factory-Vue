/**
 * 128 位注册坐标字段。
 *
 * 位序（从高到低）：发行区 16、星系 48、恒星系 56、行星 4、卫星 4。
 * 每个发行区只有一个星系，48 位星系字段固定为 `aaaaaaaaaaaa`；
 * 恒星系 56 位字段的高 24 位固定为 `aaaaaa`，低 32 位才是有效编号。
 */

export const REGION_BITS = 16
export const GALAXY_BITS = 48
export const SYSTEM_BITS = 56
export const PLANET_BITS = 4
export const SATELLITE_BITS = 4

export const REGION_MAX = (1n << BigInt(REGION_BITS)) - 1n
export const GALAXY_MAX = (1n << BigInt(GALAXY_BITS)) - 1n
export const SYSTEM_MAX = (1n << BigInt(SYSTEM_BITS)) - 1n

/** 发行区内唯一星系的 48 位固定值（`aaaaaaaaaaaa`）。 */
export const FIXED_GALAXY = 0xaaaaaaaaaaaan

/** 恒星系 56 位字段的高 24 位固定值（`aaaaaa`）。 */
export const SYSTEM_PREFIX = 0xaaaaaan

/** 低 32 位编号上限；`00000000` 与 `ffffffff` 保留。 */
export const SYSTEM_ORDINAL_MAX = 0xffffffffn

/** 有效恒星系编号数量：2^32 − 2。 */
export const VALID_SYSTEM_ORDINAL_COUNT = 0xfffffffen

export const isFixedGalaxy = (galaxy: bigint): boolean => galaxy === FIXED_GALAXY

export const isValidSystemOrdinal = (ordinal: number): boolean =>
  Number.isInteger(ordinal) && ordinal > 0 && ordinal < Number(SYSTEM_ORDINAL_MAX)

export const assertSystemOrdinal = (ordinal: number): void => {
  if (!isValidSystemOrdinal(ordinal)) throw new RangeError('恒星系编号保留或越界')
}

/** 低 32 位编号 → 完整 56 位恒星系字段。 */
export const systemFromOrdinal = (ordinal: number): bigint => {
  assertSystemOrdinal(ordinal)
  return (SYSTEM_PREFIX << 32n) | BigInt(ordinal)
}

/** 完整 56 位恒星系字段 → 低 32 位编号。 */
export const systemOrdinal = (system: bigint): number => {
  if (system < 0n || system >= 1n << 56n) throw new RangeError('恒星系字段超出 56 位')
  if (system >> 32n !== SYSTEM_PREFIX) throw new RangeError('恒星系字段前缀不是固定星系')
  const ordinal = Number(system & 0xffffffffn)
  assertSystemOrdinal(ordinal)
  return ordinal
}

export type CoordinateErrorCode =
  | 'ADDRESS_FIELD_COUNT'
  | 'ADDRESS_OVERFLOW'
  | 'ADDRESS_RESERVED'
  | 'ADDRESS_INVALID_HEX'
  | 'PARENT_NOT_REGISTERED'
  | 'PLANET_NOT_FOUND'
  | 'SATELLITE_NOT_FOUND'
  | 'REGION_MISMATCH'
  | 'BODY_NOT_FOUND'
  | 'UNIVERSE_CONTEXT_REQUIRED'
  | 'CROSS_UNIVERSE_UNAVAILABLE'
  | 'SITE_UNAVAILABLE'

export class CoordinateError extends Error {
  readonly code: CoordinateErrorCode

  constructor(code: CoordinateErrorCode, message: string) {
    super(message)
    this.name = 'CoordinateError'
    this.code = code
  }
}

/** 系统级坐标：只定位到恒星系，不含行星/卫星。 */
export interface SystemCoordinate {
  universeId: string
  region: number
  galaxy: bigint
  system: bigint
}

/** 站点坐标：行星本体或卫星；行星 0 只保留给系统中心，不作为站点。 */
export interface SiteCoordinate extends SystemCoordinate {
  planet: number
  satellite: number
}

export interface CoordinateOptions {
  /** 允许行星 0 / 卫星 0 的系统中心表示；默认 false。 */
  allowCenter?: boolean
}

export const assertUniverseId = (universeId: string): void => {
  if (!universeId || universeId.trim() !== universeId || universeId.includes(':')) {
    throw new CoordinateError('UNIVERSE_CONTEXT_REQUIRED', 'universeId 必须是非空且不含冒号的稳定标识')
  }
}

export const assertRegion = (region: number): void => {
  if (!Number.isInteger(region) || region < 0 || region > Number(REGION_MAX)) {
    throw new CoordinateError('ADDRESS_OVERFLOW', '发行区必须在 16 位范围内')
  }
  if (region === 0 || region === Number(REGION_MAX)) {
    throw new CoordinateError('ADDRESS_RESERVED', '发行区 0000/ffff 为保留值')
  }
}

export const assertGalaxy = (galaxy: bigint): void => {
  if (!isFixedGalaxy(galaxy)) {
    throw new CoordinateError('ADDRESS_RESERVED', '星系字段必须是固定值 aaaaaaaaaaaa')
  }
}

export const assertSystem = (system: bigint): void => {
  if (typeof system !== 'bigint' || system < 0n || system >= 1n << 56n) {
    throw new CoordinateError('ADDRESS_OVERFLOW', '恒星系字段必须是 56 位')
  }
  if (system >> 32n !== SYSTEM_PREFIX) {
    throw new CoordinateError('ADDRESS_RESERVED', '恒星系字段前缀必须是固定值 aaaaaa')
  }
  if (!isValidSystemOrdinal(Number(system & 0xffffffffn))) {
    throw new CoordinateError('ADDRESS_RESERVED', '恒星系编号必须是 1..2^32-2')
  }
}

export const assertSystemCoordinate = (coordinate: SystemCoordinate): void => {
  assertUniverseId(coordinate.universeId)
  assertRegion(coordinate.region)
  assertGalaxy(coordinate.galaxy)
  assertSystem(coordinate.system)
}

/**
 * 站点校验默认要求行星 1–15、卫星 0–2。
 * allowCenter=true 时允许 行星=0、卫星=0，仅用于内部系统中心打包。
 */
export const assertSiteCoordinate = (coordinate: SiteCoordinate, options: CoordinateOptions = {}): void => {
  assertSystemCoordinate(coordinate)
  const { planet, satellite } = coordinate
  if (!Number.isInteger(planet) || planet < 0 || planet > 15) {
    throw new CoordinateError('ADDRESS_OVERFLOW', '行星必须在 4 位范围内')
  }
  if (!Number.isInteger(satellite) || satellite < 0 || satellite > 15) {
    throw new CoordinateError('ADDRESS_OVERFLOW', '卫星必须在 4 位范围内')
  }
  if (!options.allowCenter && planet === 0) {
    throw new CoordinateError('ADDRESS_RESERVED', '行星 0 是系统中心，不能作为站点')
  }
  if (planet === 0 && satellite !== 0) {
    throw new CoordinateError('ADDRESS_RESERVED', '系统中心不能带卫星')
  }
  if (planet > 0 && satellite > 2) {
    throw new CoordinateError('ADDRESS_RESERVED', '卫星 3–15 为保留值')
  }
}

export const packCoordinate = (coordinate: SiteCoordinate, options: CoordinateOptions = {}): bigint => {
  assertSiteCoordinate(coordinate, options)
  return (
    (BigInt(coordinate.region) << 112n) |
    (coordinate.galaxy << 64n) |
    (coordinate.system << 8n) |
    (BigInt(coordinate.planet) << 4n) |
    BigInt(coordinate.satellite)
  )
}

export const unpackCoordinate = (
  universeId: string,
  packed: bigint,
  options: CoordinateOptions = {}
): SiteCoordinate => {
  if (typeof packed !== 'bigint' || packed < 0n || packed >= 1n << 128n) {
    throw new CoordinateError('ADDRESS_OVERFLOW', '坐标必须在 128 位范围内')
  }
  const coordinate: SiteCoordinate = {
    universeId,
    region: Number((packed >> 112n) & 0xffffn),
    galaxy: (packed >> 64n) & GALAXY_MAX,
    system: (packed >> 8n) & SYSTEM_MAX,
    planet: Number((packed >> 4n) & 0xfn),
    satellite: Number(packed & 0xfn)
  }
  assertSiteCoordinate(coordinate, options)
  return coordinate
}

export const sameSystem = (a: SystemCoordinate, b: SystemCoordinate): boolean =>
  a.universeId === b.universeId && a.region === b.region && a.galaxy === b.galaxy && a.system === b.system

export const sameSite = (a: SiteCoordinate, b: SiteCoordinate): boolean =>
  sameSystem(a, b) && a.planet === b.planet && a.satellite === b.satellite
