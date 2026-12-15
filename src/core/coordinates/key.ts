/**
 * 注册表/缓存 key。所有数字按定长小写十六进制拼接，避免前导零差异。
 */
import { formatFixed } from './address'
import {
  type SiteCoordinate,
  type SystemCoordinate,
  assertSiteCoordinate,
  assertSystemCoordinate
} from './fields'

const hex = (value: number | bigint, width: number): string => value.toString(16).padStart(width, '0')

export const regionKey = (coordinate: Pick<SystemCoordinate, 'universeId' | 'region'>): string =>
  `${coordinate.universeId}:${hex(coordinate.region, 4)}`

export const galaxyKey = (
  coordinate: Pick<SystemCoordinate, 'universeId' | 'region' | 'galaxy'>
): string => `${regionKey(coordinate)}:${hex(coordinate.galaxy, 12)}`

export const systemKey = (coordinate: SystemCoordinate): string => {
  assertSystemCoordinate(coordinate)
  return `${galaxyKey(coordinate)}:${hex(coordinate.system, 14)}`
}

/** 站点 key 使用定长 8 段，和地址的固定编码完全一致。 */
export const siteKey = (coordinate: SiteCoordinate): string => {
  assertSiteCoordinate(coordinate)
  return formatFixed(coordinate)
}

/** 只到恒星系层级的 key，用于扫描记录。 */
export const discoveredSystemKey = (coordinate: SystemCoordinate): string => systemKey(coordinate)