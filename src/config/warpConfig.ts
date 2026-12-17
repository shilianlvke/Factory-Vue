/**
 * 曲速驱动器与传感器等级。
 *
 * 数值唯一来源：`.codex/项目文档/设计/星系/星系数值表.md`。
 */
import type { StarClass } from '@/logic/worldgen/types'

export const WARP_DRIVE_TIERS = [1, 2, 3, 4] as const
export type WarpDriveTier = (typeof WARP_DRIVE_TIERS)[number]

export interface WarpDrive {
  tier: WarpDriveTier
  /** 单跳最大距离（光年） */
  rangeLy: number
  /** 局部星图视野半径（光年） */
  sensorLy: number
  /** 可锁定并跃迁的恒星颜色 */
  allowedStarClasses: readonly StarClass[]
}

export const WARP_DRIVES: Record<WarpDriveTier, WarpDrive> = {
  1: { tier: 1, rangeLy: 4, sensorLy: 10, allowedStarClasses: ['yellow'] },
  2: { tier: 2, rangeLy: 8, sensorLy: 20, allowedStarClasses: ['yellow', 'red'] },
  3: { tier: 3, rangeLy: 12, sensorLy: 30, allowedStarClasses: ['yellow', 'red', 'green'] },
  4: { tier: 4, rangeLy: 20, sensorLy: 50, allowedStarClasses: ['yellow', 'red', 'green', 'blue', 'white'] }
}

/** 单跳固定准备时间（秒）。 */
export const WARP_TIME_BASE_SECONDS = 120

/** 单跳每光年飞行时间（秒）。 */
export const WARP_TIME_PER_LY_SECONDS = 1.2

/** 单跳每光年燃料。 */
export const WARP_FUEL_PER_LY = 0.5

/** 单跳固定燃料。 */
export const WARP_FUEL_BASE = 15

export const warpDriveOf = (tier: WarpDriveTier): WarpDrive => WARP_DRIVES[tier]
