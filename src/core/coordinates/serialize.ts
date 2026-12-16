/**
 * 坐标的 JSON 边界形式。
 *
 * 协议与存档只传输字符串编号，不传 bigint；进入业务层前统一反序列化。
 */
import { assertSiteCoordinate, type SiteCoordinate } from './fields'

export interface SerializedSiteCoordinate {
  universeId: string
  /** 4 位小写十六进制 */
  region: string
  /** 12 位小写十六进制 */
  galaxy: string
  /** 14 位小写十六进制 */
  system: string
  planet: number
  satellite: number
}

const hex = (value: number | bigint, width: number): string => value.toString(16).padStart(width, '0')

const parseHex = (value: unknown, width: number, field: string): bigint => {
  if (typeof value !== 'string' || !new RegExp(`^[0-9a-fA-F]{${width}}$`).test(value)) {
    throw new Error(`${field} 必须是 ${width} 位十六进制`)
  }
  return BigInt(`0x${value}`)
}

export const serializeSiteCoordinate = (coordinate: SiteCoordinate): SerializedSiteCoordinate => {
  assertSiteCoordinate(coordinate)
  return {
    universeId: coordinate.universeId,
    region: hex(coordinate.region, 4),
    galaxy: hex(coordinate.galaxy, 12),
    system: hex(coordinate.system, 14),
    planet: coordinate.planet,
    satellite: coordinate.satellite
  }
}

export const deserializeSiteCoordinate = (raw: SerializedSiteCoordinate): SiteCoordinate => {
  if (!raw || typeof raw !== 'object') throw new Error('坐标不能为空')
  if (!Number.isInteger(raw.planet) || !Number.isInteger(raw.satellite)) throw new Error('行星/卫星编号必须是整数')
  const coordinate: SiteCoordinate = {
    universeId: raw.universeId,
    region: Number(parseHex(raw.region, 4, 'region')),
    galaxy: parseHex(raw.galaxy, 12, 'galaxy'),
    system: parseHex(raw.system, 14, 'system'),
    planet: raw.planet,
    satellite: raw.satellite
  }
  assertSiteCoordinate(coordinate)
  return coordinate
}