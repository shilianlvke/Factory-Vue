/**
 * 坐标内核公共出口。
 *
 * 业务层只从这里导入坐标类型与函数，不直接依赖 fields/address 的内部细节。
 */
export * from './fields'
export * from './address'
export * from './key'
export * from './distance'
export * from './serialize'

import { formatAligned, formatFixed, parseCoordinateAddress } from './address'
import { siteKey } from './key'
import type { SiteCoordinate } from './fields'

export interface CoordinateView {
  address: string
  fixedAddress: string
  key: string
  coordinate: SiteCoordinate
}

export const toCoordinateView = (coordinate: SiteCoordinate): CoordinateView => ({
  address: formatAligned(coordinate),
  fixedAddress: formatFixed(coordinate),
  key: siteKey(coordinate),
  coordinate
})

export const fromCoordinateAddress = (universeId: string, address: string): CoordinateView =>
  toCoordinateView(parseCoordinateAddress(universeId, address))