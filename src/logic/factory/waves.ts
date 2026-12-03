import type { MaterialId, PlanetFactory } from '@/types/factory'
import * as mb from '@moonbit/core'
import { AMMO, DEFENSE_BASE_SECONDS, ORE_PRESETS, TURRET_LEVEL_DAMAGE_BONUS, WALL_SECONDS_PER_LEVEL, WAVE_MAX } from '@/config/factory/balance'

export type OrePresetKey = keyof typeof ORE_PRESETS

function buildingLevelSum(state: PlanetFactory): number {
  return state.buildings.reduce((a, b) => a + b.level, 0)
}

/** 扰动值：能耗(MW) × 0.6 + 累计产量(万) × 0.1 + 建筑总等级 × 0.05 */
export function disturbanceValue(state: PlanetFactory): number {
  return mb.disturbance_value(0, state.lifetimeProduced, buildingLevelSum(state))
}

export function disturbanceLevel(state: PlanetFactory): number {
  return mb.disturbance_level(0, state.lifetimeProduced, buildingLevelSum(state))
}

export function maxWave(state: PlanetFactory): number {
  return mb.max_wave(0, state.lifetimeProduced, buildingLevelSum(state))
}

export function isElite(n: number): boolean {
  return mb.is_elite(n)
}

export function isFlood(n: number): boolean {
  return mb.is_flood(n)
}

export function hpMultiplier(n: number): number {
  return mb.hp_multiplier(n)
}

export function wreckMultiplier(n: number): number {
  return mb.wreck_multiplier(n)
}

/** 第 N 波 HP，含扰动与周目系数 */
export function waveHp(n: number, distLevel: number, cycle = 1): number {
  return mb.wave_hp(n, distLevel, cycle)
}

/** 防线长度（秒） */
export function defenseLine(state: PlanetFactory): number {
  let seconds = DEFENSE_BASE_SECONDS
  for (const b of state.buildings) {
    if (b.type === 'wall' && b.enabled) seconds += b.level * WALL_SECONDS_PER_LEVEL
  }
  if (state.techs.includes('wallFortify')) {
    for (const b of state.buildings) {
      if (b.type === 'wall' && b.enabled) seconds += b.level * 10
    }
  }
  return seconds
}

interface TurretLoadout {
  /** 各弹种等级合计 */
  levels: Record<string, number>
  /** 等级带来的平均伤害倍率 */
  damageMultiplier: number
}

/** 炮塔弹种分配：每个炮塔按等级取可用弹种中 DPS 最高者，弹药不足时逐级降级 */
export function turretLoadout(state: PlanetFactory): TurretLoadout {
  const out: TurretLoadout = { levels: {}, damageMultiplier: 1 }
  let levelWeight = 0
  let damageWeight = 0
  for (const b of state.buildings) {
    if (b.type !== 'turret' || !b.enabled) continue
    const usable = AMMO.filter(a => b.level >= a.minLevel)
    if (!usable.length) continue
    const pick = usable.find(a => (state.stock[a.id] ?? 0) > 0) ?? usable[0]!
    out.levels[pick.id] = (out.levels[pick.id] ?? 0) + b.level
    levelWeight += b.level
    damageWeight += b.level * (1 + Math.max(0, b.level - 1) * TURRET_LEVEL_DAMAGE_BONUS)
  }
  if (levelWeight > 0) out.damageMultiplier = damageWeight / levelWeight
  return out
}

export interface ActiveBattle {
  wave: number
  hp: number
  progress: number
  overload: boolean
  /** 连续无输出秒数 */
  silentSeconds: number
  finished: boolean
  won: boolean
  /** 本场消耗的各弹种数量 */
  ammoUsed: Partial<Record<MaterialId, number>>
  /** 弹药耗尽时的缓冲提示 */
  message?: string
}

export function createBattle(state: PlanetFactory, wave: number, cycle = 1, overload = false): ActiveBattle {
  return {
    wave,
    hp: waveHp(wave, disturbanceLevel(state), cycle),
    progress: 0,
    overload,
    silentSeconds: 0,
    finished: false,
    won: false,
    ammoUsed: {}
  }
}

interface StepBattleOutput {
  battle: {
    hp: number
    progress: number
    overload: boolean
    silentSeconds: number
    finished: boolean
    won: boolean
    ammoUsed: Record<string, number>
  }
  stock: Record<string, number>
}

/** 每 tick 推进战斗 */
export function stepBattle(state: PlanetFactory, battle: ActiveBattle, dt = 1): void {
  const outputJson = mb.step_battle(
    JSON.stringify({
      dt,
      battle: {
        hp: battle.hp,
        progress: battle.progress,
        overload: battle.overload,
        silentSeconds: battle.silentSeconds,
        finished: battle.finished,
        won: battle.won,
        ammoUsed: {
          magazine: battle.ammoUsed.magazine ?? 0,
          piercingMagazine: battle.ammoUsed.piercingMagazine ?? 0,
          artilleryShell: battle.ammoUsed.artilleryShell ?? 0
        }
      },
      factory: {
        buildings: state.buildings.map(building => ({
          type: building.type,
          level: building.level,
          enabled: building.enabled
        })),
        stock: {
          magazine: state.stock.magazine ?? 0,
          piercingMagazine: state.stock.piercingMagazine ?? 0,
          artilleryShell: state.stock.artilleryShell ?? 0
        },
        techs: state.techs,
        infiniteResearch: { weapon: state.infiniteResearch?.weapon ?? 0 }
      }
    })
  )
  if (!outputJson) throw new Error('MoonBit 战斗推进失败')
  const output = JSON.parse(outputJson) as StepBattleOutput

  battle.hp = output.battle.hp
  battle.progress = output.battle.progress
  battle.silentSeconds = output.battle.silentSeconds
  battle.finished = output.battle.finished
  battle.won = output.battle.won
  battle.ammoUsed = {}
  for (const [id, amount] of Object.entries(output.battle.ammoUsed)) {
    if (amount > 0) battle.ammoUsed[id as MaterialId] = amount
  }
  state.stock.magazine = output.stock.magazine
  state.stock.piercingMagazine = output.stock.piercingMagazine
  state.stock.artilleryShell = output.stock.artilleryShell
}

export interface WaveDrops {
  rustAlloy: number
  neuralCord: number
  damagedBlueprint: number
  cycleShard: number
  rustCore: number
  rustWreck: number
}

/** 掉落基数，应用首通/重复系数前 */
export function baseDrops(n: number, preset: OrePresetKey): WaveDrops {
  const elite = isElite(n)
  const flood = isFlood(n)
  const rand = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1))
  return {
    rustAlloy: rand(4, 8),
    neuralCord: elite ? rand(3, 6) : 0,
    damagedBlueprint: flood ? 3 : 0,
    cycleShard: 1,
    rustCore: elite ? 1 + (flood ? 1 : 0) : 0,
    rustWreck: Math.round((10 + n) * ORE_PRESETS[preset].wreckMultiplier * wreckMultiplier(n))
  }
}

/** 首通与重复系数：首通 100%、第 2 次 50%、第 3 次 25%、第 4 次起 10%，每日首通额外 +50% */
export function rewardFactor(clearCount: number, dailyBonus: boolean): number {
  return mb.reward_factor(clearCount, dailyBonus)
}

export function applyDrops(state: PlanetFactory, drops: WaveDrops, factor: number): WaveDrops {
  const applied: WaveDrops = {
    rustAlloy: Math.round(drops.rustAlloy * factor),
    neuralCord: Math.round(drops.neuralCord * factor),
    damagedBlueprint: Math.round(drops.damagedBlueprint * factor),
    cycleShard: Math.round(drops.cycleShard * factor),
    rustCore: Math.round(drops.rustCore * factor),
    rustWreck: Math.round(drops.rustWreck * factor)
  }
  const map: Partial<Record<MaterialId, number>> = {
    rustAlloy: applied.rustAlloy,
    neuralCord: applied.neuralCord,
    damagedBlueprint: applied.damagedBlueprint,
    cycleShard: applied.cycleShard,
    rustCore: applied.rustCore,
    rustWreck: applied.rustWreck
  }
  for (const [k, v] of Object.entries(map)) {
    if ((v as number) > 0) state.stock[k as MaterialId] = (state.stock[k as MaterialId] ?? 0) + (v as number)
  }
  return applied
}

export { WAVE_MAX }
