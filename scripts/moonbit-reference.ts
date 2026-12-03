/**
 * 冻结的 TS 参考实现，仅用于 MoonBit 三后端对拍。
 * 生产代码已切到 @moonbit/core；除非同步更新 moonbit/ 与对拍基线，不要修改这里的公式与常数。
 */
import type { PlanetFactory } from '@/types/factory'

const WAVE_BASE_HP = 3000
const WAVE_EXPONENT = 1.5
const WAVE_DISTURBANCE_FACTOR = 0.08
const WAVE_ELITE_EVERY = 5
const WAVE_FLOOD_EVERY = 20
const WAVE_ELITE_HP = 3
const WAVE_ELITE_WRECK = 3
const WAVE_FLOOD_HP = 3
const WAVE_FLOOD_WRECK = 5
const DISTURBANCE_ENERGY_WEIGHT = 0.6
const DISTURBANCE_PRODUCTION_WEIGHT = 0.1
const DISTURBANCE_LEVEL_WEIGHT = 0.05
const DISTURBANCE_THRESHOLD = 8
const DISTURBANCE_MAX_LEVEL = 8
const MARKET_REP_MAX = 1000
const MARKET_FEE_BASE = 0.03
const MARKET_FEE_MIN = 0.01
const MARKET_PRICE_DEVIATION = 0.5
const MARKET_FACTION_BUY_FACTOR = 0.95
const MARKET_FACTION_SELL_FACTOR = 1.05

export function referenceDisturbanceValue(state: PlanetFactory): number {
  const demandMW = 0
  const energy = demandMW * DISTURBANCE_ENERGY_WEIGHT
  const production = state.lifetimeProduced * DISTURBANCE_PRODUCTION_WEIGHT
  const levelSum = state.buildings.reduce((a, b) => a + b.level, 0) * DISTURBANCE_LEVEL_WEIGHT
  return energy + production + levelSum
}

export function referenceDisturbanceLevel(state: PlanetFactory): number {
  const value = referenceDisturbanceValue(state)
  return Math.max(1, Math.min(DISTURBANCE_MAX_LEVEL, Math.floor(value / DISTURBANCE_THRESHOLD) + 1))
}

export function referenceMaxWave(state: PlanetFactory): number {
  return referenceDisturbanceLevel(state) * 5
}

export function referenceIsElite(n: number): boolean {
  return n % WAVE_ELITE_EVERY === 0
}

export function referenceIsFlood(n: number): boolean {
  return n % WAVE_FLOOD_EVERY === 0
}

export function referenceHpMultiplier(n: number): number {
  if (referenceIsFlood(n)) return WAVE_FLOOD_HP
  if (referenceIsElite(n)) return WAVE_ELITE_HP
  return 1
}

export function referenceWreckMultiplier(n: number): number {
  if (referenceIsFlood(n)) return WAVE_FLOOD_WRECK
  if (referenceIsElite(n)) return WAVE_ELITE_WRECK
  return 1
}

export function referenceWaveHp(n: number, distLevel: number, cycle = 1): number {
  const cycleFactor = 1 + 0.15 * (cycle - 1)
  const base = WAVE_BASE_HP * Math.pow(n, WAVE_EXPONENT) * (1 + WAVE_DISTURBANCE_FACTOR * distLevel) * cycleFactor
  return Math.round(base * referenceHpMultiplier(n))
}

export function referenceRewardFactor(clearCount: number, dailyBonus: boolean): number {
  const base = clearCount === 0 ? 1 : clearCount === 1 ? 0.5 : clearCount === 2 ? 0.25 : 0.1
  return base + (dailyBonus ? 0.5 : 0)
}

function referenceRound2(n: number): number {
  return Math.round(n * 100) / 100
}

export function referenceMarketFeeRate(guildRep: number): number {
  const rep = Math.max(0, Math.min(MARKET_REP_MAX, guildRep))
  return MARKET_FEE_BASE - (rep / MARKET_REP_MAX) * (MARKET_FEE_BASE - MARKET_FEE_MIN)
}

export function referenceWithinPriceBand(base: number, price: number): boolean {
  if (base <= 0 || price <= 0) return false
  return price >= base * (1 - MARKET_PRICE_DEVIATION) && price <= base * (1 + MARKET_PRICE_DEVIATION)
}

export function referenceFactionBuyPrice(base: number): number {
  return referenceRound2(base * MARKET_FACTION_BUY_FACTOR)
}

export function referenceFactionSellPrice(base: number): number {
  return referenceRound2(base * MARKET_FACTION_SELL_FACTOR)
}
