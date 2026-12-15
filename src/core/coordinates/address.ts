/**
 * 128 位坐标的两种文本形式：
 * - 字段对齐（界面）：region:galaxy:system:planet:satellite
 * - 定长 8 段（存储/交换）：每段 1–4 位十六进制
 *
 * 解析只负责地址本身；父级注册/占用由注册器校验。
 */
import {
  CoordinateError,
  type SiteCoordinate,
  assertSiteCoordinate,
  unpackCoordinate
} from './fields'

const HEX_RE = /^[0-9a-f]+$/i

const parseHex = (value: string, field: string, maxDigits: number): bigint => {
  if (!value || !HEX_RE.test(value)) {
    throw new CoordinateError('ADDRESS_INVALID_HEX', `${field} 必须是十六进制`)
  }
  if (value.length > maxDigits) {
    throw new CoordinateError('ADDRESS_OVERFLOW', `${field} 超出字段位宽`)
  }
  return BigInt(`0x${value}`)
}

const parseFixedSegments = (universeId: string, parts: string[]): SiteCoordinate => {
  if (parts.some(part => !part || part.length > 4)) {
    throw new CoordinateError('ADDRESS_FIELD_COUNT', '定长地址必须是 8 段、每段 1–4 位十六进制')
  }
  const segments = parts.map(part => parseHex(part, '地址段', 4))
  const region = Number(segments[0]!)
  const galaxy = (segments[1]! << 32n) | (segments[2]! << 16n) | segments[3]!
  const systemHigh = (segments[4]! << 32n) | (segments[5]! << 16n) | segments[6]!
  const last = segments[7]!
  const system = (systemHigh << 8n) | (last >> 8n)
  const planet = Number((last >> 4n) & 0xfn)
  const satellite = Number(last & 0xfn)
  const coordinate: SiteCoordinate = { universeId, region, galaxy, system, planet, satellite }
  assertSiteCoordinate(coordinate)
  return coordinate
}

const parseAlignedSegments = (universeId: string, parts: string[]): SiteCoordinate => {
  const region = Number(parseHex(parts[0]!, '发行区', 4))
  const galaxy = parseHex(parts[1]!, '星系', 12)
  const system = parseHex(parts[2]!, '恒星系', 14)
  const planet = Number(parseHex(parts[3]!, '行星', 1))
  const satellite = Number(parseHex(parts[4]!, '卫星', 1))
  const coordinate: SiteCoordinate = { universeId, region, galaxy, system, planet, satellite }
  assertSiteCoordinate(coordinate)
  return coordinate
}

/** 解析字段对齐 5 段或定长 8 段地址；统一返回小写语义的数值坐标。 */
export const parseCoordinateAddress = (universeId: string, input: string): SiteCoordinate => {
  const address = input.trim().toLowerCase()
  if (!address) throw new CoordinateError('ADDRESS_FIELD_COUNT', '地址不能为空')
  if (address.includes('::')) {
    throw new CoordinateError('ADDRESS_INVALID_HEX', '不接受 IPv6 的 :: 压缩写法')
  }
  const parts = address.split(':')
  if (parts.length === 5) return parseAlignedSegments(universeId, parts)
  if (parts.length === 8) return parseFixedSegments(universeId, parts)
  throw new CoordinateError('ADDRESS_FIELD_COUNT', '地址必须是 5 段字段对齐或 8 段定长形式')
}

/** 兼容旧命名，不保留第二套解析分支。 */
export const parseSiteCoordinate = parseCoordinateAddress

/** 界面主地址：允许省略前导零。 */
export const formatAligned = (coordinate: SiteCoordinate): string => {
  assertSiteCoordinate(coordinate)
  return [
    coordinate.region.toString(16),
    coordinate.galaxy.toString(16),
    coordinate.system.toString(16),
    String(coordinate.planet),
    String(coordinate.satellite)
  ].join(':')
}

/** 星系/恒星系地址：只到父级层级，用于后台检索与日志，不构成可落户地址。 */
export const formatSystemAddress = (coordinate: Pick<SiteCoordinate, 'region' | 'galaxy' | 'system'>): string =>
  [
    coordinate.region.toString(16),
    coordinate.galaxy.toString(16),
    coordinate.system.toString(16)
  ].join(':')

/** 定长 8 段：只用于存储、交换和后台审计。 */
export const formatFixed = (coordinate: SiteCoordinate): string => {
  assertSiteCoordinate(coordinate)
  const region = coordinate.region.toString(16).padStart(4, '0')
  const galaxy = coordinate.galaxy.toString(16).padStart(12, '0')
  const system = coordinate.system.toString(16).padStart(14, '0')
  const last = `${system.slice(12, 14)}${coordinate.planet.toString(16)}${coordinate.satellite.toString(16)}`
  return [
    region,
    galaxy.slice(0, 4),
    galaxy.slice(4, 8),
    galaxy.slice(8, 12),
    system.slice(0, 4),
    system.slice(4, 8),
    system.slice(8, 12),
    last
  ].join(':')
}

/** 两种格式互转；输入接受任一格式。 */
export const normalizeAddress = (universeId: string, input: string, format: 'aligned' | 'fixed' = 'aligned'): string => {
  const coordinate = parseCoordinateAddress(universeId, input)
  return format === 'aligned' ? formatAligned(coordinate) : formatFixed(coordinate)
}

/** 只解析 128 位打包值，供接收方在协议边界使用。 */
export const decodePackedAddress = (universeId: string, packed: bigint): SiteCoordinate =>
  unpackCoordinate(universeId, packed)