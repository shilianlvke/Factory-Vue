/**
 * 冻结的电力阶段参考实现，仅用于 MoonBit 对拍。
 * 生产代码已切到 @moonbit/core；除非同步更新 moonbit/power.mbt 与对拍基线，不要修改这里的规则。
 */
import type { MaterialId, PlanetFactory, PowerStats } from '@/types/factory'
import type { FactoryContext } from '@/logic/factory/engine'
import { BUILDINGS } from '@/config/factory'
import {
  ACCUMULATOR_OUTPUT_PER_LEVEL,
  BOILER_COAL_PER_SECOND,
  BOILER_GAS_PER_SECOND,
  BOILER_SOLID_FUEL_PER_SECOND,
  DAY_SECONDS,
  NIGHT_SECONDS,
  REACTOR_FUEL_PER_SECOND,
  STEAM_ENGINE_POWER,
  STEAM_ENGINE_WATER_PER_SECOND,
  STEAM_TURBINE_POWER,
  STEAM_TURBINE_WATER_PER_SECOND
} from '@/config/factory/balance'

interface SourceConsumption {
  water: number
  coal: number
  solidFuel: number
  petroleumGas: number
  nuclearFuelCell: number
  depletedNuclearFuelCell: number
}

const emptySourceConsumption = (): SourceConsumption => ({
  water: 0,
  coal: 0,
  solidFuel: 0,
  petroleumGas: 0,
  nuclearFuelCell: 0,
  depletedNuclearFuelCell: 0
})

const defaultPowerStats = (): PowerStats => ({
  thermal: { installed: 0, available: 0, used: 0 },
  solar: { installed: 0, available: 0, used: 0 },
  nuclear: { installed: 0, available: 0, used: 0 },
  demand: 0,
  supplied: 0
})

function powerSources(state: PlanetFactory, ctx: FactoryContext, dt: number) {
  const stats = defaultPowerStats()
  const consumed: Record<'thermal' | 'nuclear', SourceConsumption> = {
    thermal: emptySourceConsumption(),
    nuclear: emptySourceConsumption()
  }
  const satellitePower = Math.max(0, ctx.satellitePower ?? 0)
  stats.solar.installed += satellitePower
  stats.solar.available += satellitePower
  for (const b of state.buildings) {
    if (!b.enabled) continue
    const def = BUILDINGS[b.type]
    if (b.type === 'solarArray') {
      const installed = (def.powerPerLevel ?? 0) * b.level
      stats.solar.installed += installed
      const phase = ctx.now % DAY_SECONDS
      if (phase < DAY_SECONDS - NIGHT_SECONDS) stats.solar.available += installed
      continue
    }
    if (!def.powerSlots) continue
    const source = b.type === 'boiler' ? 'thermal' : b.type === 'nuclearReactor' ? 'nuclear' : null
    if (!source) continue
    const machine = def.powerSlots
    const perMachine = def.powerPerMachine ?? (source === 'thermal' ? STEAM_ENGINE_POWER : STEAM_TURBINE_POWER)
    const waterPerMachine = def.waterPerMachine ?? (source === 'thermal' ? STEAM_ENGINE_WATER_PER_SECOND : STEAM_TURBINE_WATER_PER_SECOND)
    for (const slot of b.slots) {
      if (slot.powerMachine !== machine) {
        slot.status = 'idle'
        continue
      }
      stats[source].installed += perMachine
      const waterNeed = waterPerMachine * dt
      if ((state.fluids.water ?? 0) < waterNeed) {
        slot.status = 'starved'
        continue
      }
      if (b.type === 'boiler') {
        const fuel = b.fuelType ?? 'coal'
        const fuelNeed =
          fuel === 'petroleumGas' ? BOILER_GAS_PER_SECOND * dt : fuel === 'solidFuel' ? BOILER_SOLID_FUEL_PER_SECOND * dt : BOILER_COAL_PER_SECOND * dt
        const hasFuel = fuel === 'petroleumGas' ? (state.fluids.petroleumGas ?? 0) >= fuelNeed : (state.stock[fuel] ?? 0) >= fuelNeed
        if (!hasFuel) {
          slot.status = 'starved'
          continue
        }
        state.fluids.water = (state.fluids.water ?? 0) - waterNeed
        consumed.thermal.water += waterNeed
        if (fuel === 'petroleumGas') {
          state.fluids.petroleumGas = (state.fluids.petroleumGas ?? 0) - fuelNeed
          consumed.thermal.petroleumGas += fuelNeed
        } else if (fuel === 'solidFuel') {
          state.stock.solidFuel = (state.stock.solidFuel ?? 0) - fuelNeed
          consumed.thermal.solidFuel += fuelNeed
        } else {
          state.stock.coal = (state.stock.coal ?? 0) - fuelNeed
          consumed.thermal.coal += fuelNeed
        }
      } else {
        const fuelNeed = REACTOR_FUEL_PER_SECOND * dt
        if ((state.stock.nuclearFuelCell ?? 0) < fuelNeed) {
          slot.status = 'starved'
          continue
        }
        state.fluids.water = (state.fluids.water ?? 0) - waterNeed
        state.stock.nuclearFuelCell = (state.stock.nuclearFuelCell ?? 0) - fuelNeed
        state.stock.depletedNuclearFuelCell = (state.stock.depletedNuclearFuelCell ?? 0) + fuelNeed
        consumed.nuclear.water += waterNeed
        consumed.nuclear.nuclearFuelCell += fuelNeed
        consumed.nuclear.depletedNuclearFuelCell += fuelNeed
      }
      stats[source].available += perMachine
      slot.status = 'running'
    }
  }
  return { stats, consumed }
}

function settlePowerConsumption(
  state: PlanetFactory,
  power: PowerStats,
  consumed: Record<'thermal' | 'nuclear', SourceConsumption>,
  unmet: number
): void {
  for (const source of ['thermal', 'nuclear'] as const) {
    const stat = power[source]
    const dispatched = stat.available > 0 ? Math.min(1, stat.used / stat.available) : 0
    const unused = Math.max(0, 1 - dispatched)
    const c = consumed[source]
    if (unused > 0) {
      state.fluids.water = (state.fluids.water ?? 0) + c.water * unused
      if (source === 'thermal') {
        state.stock.coal = (state.stock.coal ?? 0) + c.coal * unused
        state.stock.solidFuel = (state.stock.solidFuel ?? 0) + c.solidFuel * unused
        state.fluids.petroleumGas = (state.fluids.petroleumGas ?? 0) + c.petroleumGas * unused
      } else {
        state.stock.nuclearFuelCell = (state.stock.nuclearFuelCell ?? 0) + c.nuclearFuelCell * unused
        state.stock.depletedNuclearFuelCell = Math.max(0, (state.stock.depletedNuclearFuelCell ?? 0) - c.depletedNuclearFuelCell * unused)
      }
    }
    if (dispatched >= 0.999) continue
    for (const inst of state.buildings) {
      const isThermal = inst.type === 'boiler'
      const isNuclear = inst.type === 'nuclearReactor'
      if ((source === 'thermal' && !isThermal) || (source === 'nuclear' && !isNuclear)) continue
      for (const slot of inst.slots) {
        if (!slot.powerMachine) continue
        if (stat.used <= 0) {
          slot.status = unmet > 0 ? 'starved' : 'standby'
        } else if (slot.status === 'starved' && unmet <= 0) {
          slot.status = 'standby'
        }
      }
    }
  }
}

function accumulatorCapacity(state: PlanetFactory): number {
  let cap = 0
  for (const b of state.buildings) {
    if (!b.enabled || b.type !== 'accumulatorBank') continue
    cap += (BUILDINGS.accumulatorBank.capacityPerLevel ?? 5) * b.level
  }
  return cap
}

function accumulatorOutput(state: PlanetFactory): number {
  let output = 0
  for (const b of state.buildings) {
    if (!b.enabled || b.type !== 'accumulatorBank') continue
    output += ACCUMULATOR_OUTPUT_PER_LEVEL * b.level
  }
  return output
}

export function referenceTickPowerPhase(
  state: PlanetFactory,
  demand: number,
  dt: number,
  ctx: FactoryContext,
  consumed: Partial<Record<MaterialId, number>>
): number {
  const powerResult = powerSources(state, ctx, dt)
  const power = powerResult.stats
  const accCap = accumulatorCapacity(state)
  if (accCap > 0) power.solar.installed += accumulatorOutput(state)
  const night = ctx.now % DAY_SECONDS >= DAY_SECONDS - NIGHT_SECONDS
  const storagePower =
    accCap > 0 && night
      ? Math.min(accumulatorOutput(state), ((state.storedEnergy ?? 0) * 1000) / Math.max(dt, 0.001))
      : 0
  const priority = (state.powerPriority ?? ['solar', 'nuclear', 'thermal']).filter(
    (key, index, array) => (key === 'solar' || key === 'nuclear' || key === 'thermal') && array.indexOf(key) === index
  )
  if (!priority.includes('solar')) priority.push('solar')
  if (!priority.includes('nuclear')) priority.push('nuclear')
  if (!priority.includes('thermal')) priority.push('thermal')

  let remaining = demand
  let storageUsed = 0
  for (const key of priority) {
    let capacity = power[key].available
    if (key === 'solar' && storagePower > 0) capacity += storagePower
    const used = Math.min(remaining, capacity)
    if (key === 'solar' && storagePower > 0) {
      const panelUsed = Math.min(used, power[key].available)
      storageUsed += Math.min(storagePower, used - panelUsed)
    }
    power[key].used = used
    remaining -= used
  }
  settlePowerConsumption(state, power, powerResult.consumed, remaining)
  for (const source of ['thermal', 'nuclear'] as const) {
    if (power[source].available <= 0 || power[source].used <= 0) continue
    const fraction = Math.min(1, power[source].used / power[source].available)
    for (const [id, amount] of Object.entries(powerResult.consumed[source])) {
      if (amount <= 0 || id === 'depletedNuclearFuelCell') continue
      const material = id as MaterialId
      consumed[material] = (consumed[material] ?? 0) + amount * fraction
    }
  }
  const supplied = demand - remaining
  const ratio = demand > 0 ? Math.min(1, supplied / demand) : 1
  state.powerRatio = ratio
  if (accCap > 0) {
    const panelUsed = Math.max(0, power.solar.used - storageUsed)
    const surplus = Math.max(0, power.solar.available - panelUsed)
    const next = (state.storedEnergy ?? 0) + (surplus * dt) / 1000 - (storageUsed * dt) / 1000
    state.storedEnergy = Math.max(0, Math.min(accCap, next))
  }
  power.demand = demand
  power.supplied = supplied
  state.powerStats = power
  return ratio
}
