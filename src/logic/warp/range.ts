/**
 * 三维距离、射程与星色门禁。
 */
import {
  WARP_FUEL_BASE,
  WARP_FUEL_PER_LY,
  WARP_TIME_BASE_SECONDS,
  WARP_TIME_PER_LY_SECONDS,
  type WarpDrive
} from '@/config/warpConfig'
import type { Point3 } from '@/logic/starcatalog/cell'
import type { StarClass } from '@/logic/worldgen/types'

export interface WarpPoint {
  key: string
  position: Point3
  starClass: StarClass
}

export type WarpBlockReason = 'WARP_OUT_OF_RANGE' | 'STAR_CLASS_LOCKED'

export interface WarpLeg {
  from: string
  to: string
  distanceLy: number
  timeSeconds: number
  fuel: number
}

export const distanceBetweenPositions = (left: Point3, right: Point3): number => {
  const dx = left.x - right.x
  const dy = left.y - right.y
  const dz = left.z - right.z
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

export const isStarClassUnlocked = (drive: WarpDrive, starClass: StarClass): boolean =>
  drive.allowedStarClasses.includes(starClass)

/** 单跳是否可行；射程边界包含等于。 */
export const canWarp = (
  drive: WarpDrive,
  from: WarpPoint,
  to: WarpPoint
): { ok: true; distanceLy: number } | { ok: false; reason: WarpBlockReason; distanceLy: number } => {
  const distanceLy = distanceBetweenPositions(from.position, to.position)
  if (distanceLy > drive.rangeLy) return { ok: false, reason: 'WARP_OUT_OF_RANGE', distanceLy }
  if (!isStarClassUnlocked(drive, to.starClass)) return { ok: false, reason: 'STAR_CLASS_LOCKED', distanceLy }
  return { ok: true, distanceLy }
}

export const warpTimeSeconds = (distanceLy: number): number =>
  WARP_TIME_BASE_SECONDS + distanceLy * WARP_TIME_PER_LY_SECONDS

export const warpFuel = (distanceLy: number): number => Math.ceil(distanceLy * WARP_FUEL_PER_LY + WARP_FUEL_BASE)

export const warpLegOf = (from: WarpPoint, to: WarpPoint, distanceLy: number): WarpLeg => ({
  from: from.key,
  to: to.key,
  distanceLy,
  timeSeconds: warpTimeSeconds(distanceLy),
  fuel: warpFuel(distanceLy)
})
