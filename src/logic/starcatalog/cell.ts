/**
 * 单星系三维星表：恒星系编号 → 1.5 光年立方单元 → 单元内位置。
 *
 * 每个发行区只有一个固定星系，48 位星系字段固定为 `aaaaaaaaaaaa`。
 * 恒星系 56 位字段的高 24 位固定为 `aaaaaa`，低 32 位才是有效编号。
 * 只有低 32 位参与 Feistel 置换：置换结果拆成 11/11/10 位，对应
 * 2048×2048×1024 个单元，正好覆盖 2^32 个编号。
 *
 * 本模块是纯函数：浏览器与服务端对同一编号必须得到同一位置。
 */
import { sha256Bytes, sha256Hex } from '@/core/sha256'

/** 发行区内唯一星系的 48 位固定值（`aaaaaaaaaaaa`）。 */
export const FIXED_GALAXY = 0xaaaaaaaaaaaan

/** 恒星系 56 位字段的高 24 位固定值（`aaaaaa`）。 */
export const SYSTEM_PREFIX = 0xaaaaaan

/** 低 32 位编号上限；`00000000` 与 `ffffffff` 保留。 */
export const SYSTEM_ORDINAL_MAX = 0xffffffff

/** 有效恒星系编号数量：2^32 − 2。 */
export const VALID_SYSTEM_ORDINAL_COUNT = 0xfffffffe

/** 单元边长（光年）。 */
export const STAR_CELL_LY = 1.5

/** 单元内每轴抖动幅度（光年）。 */
export const STAR_JITTER_LY = 0.25

/** 星系三维盒（光年）。 */
export const GALAXY_BOX_LY = {
  x: 3072,
  y: 3072,
  z: 1536
} as const

/** 三维单元数量。 */
export const STAR_CELLS = {
  x: 2048,
  y: 2048,
  z: 1024
} as const

export type CellKey = Uint8Array | string

export interface StarCell {
  cx: number
  cy: number
  cz: number
}

export interface Point3 {
  x: number
  y: number
  z: number
}

const encoder = new TextEncoder()

const keyBytesOf = (key: CellKey): Uint8Array => (typeof key === 'string' ? encoder.encode(key) : key)

const concatBytes = (left: Uint8Array, right: Uint8Array): Uint8Array => {
  const output = new Uint8Array(left.length + right.length)
  output.set(left, 0)
  output.set(right, left.length)
  return output
}

/** HMAC-SHA256；只取前 16 位做 Feistel 轮函数。 */
const hmacSha256 = (key: Uint8Array, message: Uint8Array): Uint8Array => {
  const blockSize = 64
  const normalized = key.length > blockSize ? sha256Bytes(key) : key
  const padded = new Uint8Array(blockSize)
  padded.set(normalized)
  const inner = new Uint8Array(blockSize)
  const outer = new Uint8Array(blockSize)
  for (let index = 0; index < blockSize; index += 1) {
    inner[index] = padded[index]! ^ 0x36
    outer[index] = padded[index]! ^ 0x5c
  }
  return sha256Bytes(concatBytes(outer, sha256Bytes(concatBytes(inner, message))))
}

const roundFunction = (key: Uint8Array, domain: string, round: number, half: number): number => {
  const message = encoder.encode(`${domain}:${round}:${half.toString(16)}`)
  const digest = hmacSha256(key, message)
  return ((digest[0]! << 8) | digest[1]!) & 0xffff
}

const assertUint32 = (value: number): void => {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new RangeError('32 位编号超出范围')
}

/** 32 位 Feistel 置换（6 轮，16/16 分半）。 */
export const permuteSystemOrdinal = (value: number, key: CellKey): number => {
  assertUint32(value)
  const secret = keyBytesOf(key)
  let left = value >>> 16
  let right = value & 0xffff
  for (let round = 1; round <= 6; round += 1) {
    const nextLeft = right
    const nextRight = (left ^ roundFunction(secret, 'system-cell', round, right)) & 0xffff
    left = nextLeft
    right = nextRight
  }
  return ((left << 16) | right) >>> 0
}

/** 32 位 Feistel 逆置换。 */
export const unpermuteSystemOrdinal = (value: number, key: CellKey): number => {
  assertUint32(value)
  const secret = keyBytesOf(key)
  let left = value >>> 16
  let right = value & 0xffff
  for (let round = 6; round >= 1; round -= 1) {
    const previousRight = left
    const previousLeft = (right ^ roundFunction(secret, 'system-cell', round, left)) & 0xffff
    left = previousLeft
    right = previousRight
  }
  return ((left << 16) | right) >>> 0
}

/** 有效编号：1…0xfffffffe；0 与 0xffffffff 保留。 */
export const isValidSystemOrdinal = (value: number): boolean =>
  Number.isInteger(value) && value > 0 && value < SYSTEM_ORDINAL_MAX

export const assertSystemOrdinal = (value: number): void => {
  if (!isValidSystemOrdinal(value)) throw new RangeError('恒星系编号保留或越界')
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

export const isFixedGalaxy = (galaxy: bigint): boolean => galaxy === FIXED_GALAXY

export const assertFixedGalaxy = (galaxy: bigint): void => {
  if (!isFixedGalaxy(galaxy)) throw new RangeError('发行区内星系字段必须为 aaaaaaaaaaaa')
}

export const isValidStarCell = (cell: StarCell): boolean =>
  Number.isInteger(cell.cx) &&
  Number.isInteger(cell.cy) &&
  Number.isInteger(cell.cz) &&
  cell.cx >= 0 &&
  cell.cx < STAR_CELLS.x &&
  cell.cy >= 0 &&
  cell.cy < STAR_CELLS.y &&
  cell.cz >= 0 &&
  cell.cz < STAR_CELLS.z

/** 编号 → 三维单元号。 */
export const cellOfOrdinal = (ordinal: number, key: CellKey): StarCell => {
  assertSystemOrdinal(ordinal)
  const permuted = permuteSystemOrdinal(ordinal, key)
  return {
    cx: (permuted >>> 21) & 0x7ff,
    cy: (permuted >>> 10) & 0x7ff,
    cz: permuted & 0x3ff
  }
}

/** 三维单元号 → 编号；用于按坐标反查和局部邻居采样。 */
export const ordinalOfCell = (cell: StarCell, key: CellKey): number => {
  if (!isValidStarCell(cell)) throw new RangeError('三维单元号越界')
  return unpermuteSystemOrdinal(((cell.cx << 21) | (cell.cy << 10) | cell.cz) >>> 0, key)
}

/** 单元中心坐标；星系盒中心为原点。 */
export const cellCenter = (cell: StarCell): Point3 => {
  if (!isValidStarCell(cell)) throw new RangeError('三维单元号越界')
  return {
    x: (cell.cx + 0.5) * STAR_CELL_LY - GALAXY_BOX_LY.x / 2,
    y: (cell.cy + 0.5) * STAR_CELL_LY - GALAXY_BOX_LY.y / 2,
    z: (cell.cz + 0.5) * STAR_CELL_LY - GALAXY_BOX_LY.z / 2
  }
}

const unitOfHex = (hex: string): number => Number.parseInt(hex, 16) / 2 ** 32

const jitterOf = (digest: string, offset: number): number =>
  (unitOfHex(digest.slice(offset, offset + 8)) - 0.5) * 2 * STAR_JITTER_LY

/**
 * 完整恒星系地址 → 三维位置。
 *
 * 抖动种子包含 `universeId` 与 `region`，但 Feistel 只使用服务端密钥；
 * 客户端不应自行生成位置，只使用服务端下发的星表。
 */
export const systemPosition = (system: bigint, key: CellKey, universeId: string, region: number): Point3 => {
  const ordinal = systemOrdinal(system)
  const center = cellCenter(cellOfOrdinal(ordinal, key))
  const digest = sha256Hex(`factory:star-jitter:${universeId}:${region}:${ordinal.toString(16)}`)
  return {
    x: center.x + jitterOf(digest, 0),
    y: center.y + jitterOf(digest, 8),
    z: center.z + jitterOf(digest, 16)
  }
}

/** 星表键：同一发行区内的稳定查找键。 */
export const catalogKeyOf = (region: number, system: bigint): string =>
  `${region.toString(16).padStart(4, '0')}:${system.toString(16).padStart(14, '0')}`
