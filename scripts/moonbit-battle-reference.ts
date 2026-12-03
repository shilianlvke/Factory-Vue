/**
 * 冻结的战斗推进参考实现，仅用于 MoonBit 对拍。
 * 生产代码已切到 @moonbit/core；除非同步更新 moonbit/battle.mbt 与对拍基线，不要修改这里的规则。
 */
import type { PlanetFactory } from '@/types/factory'
import type { ActiveBattle } from '@/logic/factory/waves'

const AMMO = [
  { id: 'magazine', rate: 3, dps: 30, minLevel: 1 },
  { id: 'piercingMagazine', rate: 2.4, dps: 60, minLevel: 6 },
  { id: 'artilleryShell', rate: 1, dps: 120, minLevel: 11 }
] as const

const DEFENSE_BASE_SECONDS = 40
const WALL_SECONDS_PER_LEVEL = 20
const TURRET_LEVEL_DAMAGE_BONUS = 0.05
const OVERLOAD_DPS = 1.5
const OVERLOAD_AMMO = 2

interface TurretLoadout {
  levels: Record<string, number>
  damageMultiplier: number
}

function defenseLine(state: PlanetFactory): number {
  let seconds = DEFENSE_BASE_SECONDS
  for (const building of state.buildings) {
    if (building.type === 'wall' && building.enabled) seconds += building.level * WALL_SECONDS_PER_LEVEL
  }
  if (state.techs.includes('wallFortify')) {
    for (const building of state.buildings) {
      if (building.type === 'wall' && building.enabled) seconds += building.level * 10
    }
  }
  return seconds
}

function turretLoadout(state: PlanetFactory): TurretLoadout {
  const out: TurretLoadout = { levels: {}, damageMultiplier: 1 }
  let levelWeight = 0
  let damageWeight = 0
  for (const building of state.buildings) {
    if (building.type !== 'turret' || !building.enabled) continue
    const usable = AMMO.filter(ammo => building.level >= ammo.minLevel)
    if (!usable.length) continue
    const pick = usable.find(ammo => (state.stock[ammo.id] ?? 0) > 0) ?? usable[0]!
    out.levels[pick.id] = (out.levels[pick.id] ?? 0) + building.level
    levelWeight += building.level
    damageWeight += building.level * (1 + Math.max(0, building.level - 1) * TURRET_LEVEL_DAMAGE_BONUS)
  }
  if (levelWeight > 0) out.damageMultiplier = damageWeight / levelWeight
  return out
}

export function referenceStepBattle(state: PlanetFactory, battle: ActiveBattle, dt = 1): void {
  if (battle.finished) return
  const loadout = turretLoadout(state)
  const line = defenseLine(state)

  let dps = 0
  let fired = false
  const techBoost = 1 + 0.25 * (state.techs.includes('turretUpgrade') ? 1 : 0) + 0.1 * (state.infiniteResearch?.weapon ?? 0)

  for (const ammo of AMMO) {
    const level = loadout.levels[ammo.id] ?? 0
    if (level <= 0) continue
    const need = level * ammo.rate * dt
    const have = state.stock[ammo.id] ?? 0
    if (have <= 0) continue
    const used = Math.min(need, have)
    state.stock[ammo.id] = have - used
    battle.ammoUsed[ammo.id] = (battle.ammoUsed[ammo.id] ?? 0) + used
    const actualLevel = used / (ammo.rate * dt)
    const boost = battle.overload ? OVERLOAD_DPS : 1
    dps += actualLevel * ammo.dps * boost * techBoost * loadout.damageMultiplier
    fired = true
  }

  if (battle.overload) {
    for (const k of Object.keys(battle.ammoUsed)) {
      battle.ammoUsed[k as keyof typeof battle.ammoUsed] = (battle.ammoUsed[k as keyof typeof battle.ammoUsed] ?? 0) * OVERLOAD_AMMO
    }
  }

  if (!fired) {
    battle.silentSeconds += dt
  } else {
    battle.silentSeconds = 0
  }

  battle.hp -= dps * dt
  battle.progress += dt / line

  if (battle.hp <= 0) {
    battle.hp = 0
    battle.finished = true
    battle.won = true
  } else if (battle.progress >= 1 || battle.silentSeconds >= 10) {
    battle.finished = true
    battle.won = false
  }
}
