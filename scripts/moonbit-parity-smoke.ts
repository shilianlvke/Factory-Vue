/**
 * MoonBit 迁移对拍：冻结 TS 参考实现 vs MoonBit JS / Wasm GC / Native 三后端。
 * 运行：pnpm run smoke:moonbit
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import * as mb from '@moonbit/core'
import { basePrice } from '@/config/factory/market'
import {
  referenceDisturbanceLevel,
  referenceDisturbanceValue,
  referenceFactionBuyPrice,
  referenceFactionSellPrice,
  referenceHpMultiplier,
  referenceIsElite,
  referenceIsFlood,
  referenceMarketFeeRate,
  referenceMaxWave,
  referenceRewardFactor,
  referenceWaveHp,
  referenceWithinPriceBand,
  referenceWreckMultiplier
} from './moonbit-reference'
import type { MaterialId, PlanetFactory } from '@/types/factory'

const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9

const expectNumber = (actual: number, expected: number, label: string) => {
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected), `${label}: 非有限值 ${actual} / ${expected}`)
  assert.ok(approx(actual, expected), `${label}: ${actual} != ${expected}`)
}

const expectInt = (actual: number, expected: number, label: string) => {
  assert.equal(actual, expected, `${label}: ${actual} != ${expected}`)
}

const expectBool = (actual: unknown, expected: boolean, label: string) => {
  const normalized = actual === true || actual === 1
  assert.equal(normalized, expected, `${label}: ${String(actual)} != ${expected}`)
}

interface MoonBitWasmExports {
  disturbance_value(demand_mw: number, lifetime_produced: number, building_level_sum: number): number
  disturbance_level(demand_mw: number, lifetime_produced: number, building_level_sum: number): number
  max_wave(demand_mw: number, lifetime_produced: number, building_level_sum: number): number
  is_elite(n: number): number
  is_flood(n: number): number
  hp_multiplier(n: number): number
  wreck_multiplier(n: number): number
  wave_hp(n: number, dist_level: number, cycle: number): number
  reward_factor(clear_count: number, daily_bonus: number | boolean): number
  market_fee_rate(guild_rep: number): number
  market_fee_rate_double(guild_rep: number): number
  faction_buy_price(base_price: number): number
  faction_sell_price(base_price: number): number
  within_price_band(base_price: number, price: number): number
}

const main = async () => {
  assert.equal(mb.core_version(), '0.1.0', 'MoonBit 内核版本')

  const wasmPath = path.resolve('moonbit/_build/wasm-gc/release/build/core.wasm')
  const nativePath = path.resolve(
    'moonbit/_build/native/release/build/cmd/parity',
    process.platform === 'win32' ? 'parity.exe' : 'parity'
  )
  assert.ok(fs.existsSync(wasmPath), `缺少 ${wasmPath}，请先运行 pnpm run moon:build`)
  assert.ok(fs.existsSync(nativePath), `缺少 ${nativePath}，请先运行 pnpm run moon:build`)

  const { instance } = await WebAssembly.instantiate(fs.readFileSync(wasmPath), {})
  const wasm = instance.exports as unknown as MoonBitWasmExports

  const native = new Map<string, number>()
  for (const line of execFileSync(nativePath, [], { encoding: 'utf8' }).trim().split(/\r?\n/)) {
    if (!line) continue
    const parts = line.split(',')
    const value = Number(parts.pop())
    assert.ok(Number.isFinite(value), `Native 输出无法解析：${line}`)
    native.set(parts.join(','), value)
  }
  const nativeValue = (key: string): number => {
    const value = native.get(key)
    assert.notEqual(value, undefined, `Native 缺少 ${key}`)
    return value as number
  }

  let checks = 0

  // 波次 HP：全量网格
  for (let n = 1; n <= 40; n += 1) {
    for (let dist = 1; dist <= 8; dist += 1) {
      for (let cycle = 1; cycle <= 10; cycle += 1) {
        const expected = referenceWaveHp(n, dist, cycle)
        const key = `w,${n},${dist},${cycle}`
        expectInt(mb.wave_hp(n, dist, cycle), expected, `JS ${key}`)
        expectInt(wasm.wave_hp(n, dist, cycle), expected, `WASM ${key}`)
        expectInt(nativeValue(key), expected, `Native ${key}`)
        checks += 3
      }
    }
  }

  // 精英 / 洪潮 / 倍率
  for (let n = 1; n <= 40; n += 1) {
    expectBool(mb.is_elite(n), referenceIsElite(n), `JS is_elite ${n}`)
    expectBool(wasm.is_elite(n), referenceIsElite(n), `WASM is_elite ${n}`)
    expectBool(nativeValue(`e,${n}`), referenceIsElite(n), `Native is_elite ${n}`)

    expectBool(mb.is_flood(n), referenceIsFlood(n), `JS is_flood ${n}`)
    expectBool(wasm.is_flood(n), referenceIsFlood(n), `WASM is_flood ${n}`)
    expectBool(nativeValue(`f,${n}`), referenceIsFlood(n), `Native is_flood ${n}`)

    expectNumber(mb.hp_multiplier(n), referenceHpMultiplier(n), `JS hp_multiplier ${n}`)
    expectNumber(wasm.hp_multiplier(n), referenceHpMultiplier(n), `WASM hp_multiplier ${n}`)
    expectNumber(nativeValue(`h,${n}`), referenceHpMultiplier(n), `Native hp_multiplier ${n}`)

    expectNumber(mb.wreck_multiplier(n), referenceWreckMultiplier(n), `JS wreck_multiplier ${n}`)
    expectNumber(wasm.wreck_multiplier(n), referenceWreckMultiplier(n), `WASM wreck_multiplier ${n}`)
    expectNumber(nativeValue(`k,${n}`), referenceWreckMultiplier(n), `Native wreck_multiplier ${n}`)
    checks += 12
  }

  // 首通 / 重复奖励系数
  for (let clear = 0; clear <= 5; clear += 1) {
    for (const daily of [false, true]) {
      const expected = referenceRewardFactor(clear, daily)
      const key = `r,${clear},${daily ? 1 : 0}`
      expectNumber(mb.reward_factor(clear, daily), expected, `JS ${key}`)
      expectNumber(wasm.reward_factor(clear, daily ? 1 : 0), expected, `WASM ${key}`)
      expectNumber(nativeValue(key), expected, `Native ${key}`)
      checks += 3
    }
  }

  // 市场手续费
  for (let rep = 0; rep <= 1000; rep += 10) {
    const expected = referenceMarketFeeRate(rep)
    const key = `m,${rep}`
    expectNumber(mb.market_fee_rate(rep), expected, `JS ${key}`)
    expectNumber(wasm.market_fee_rate(rep), expected, `WASM ${key}`)
    expectNumber(nativeValue(key), expected, `Native ${key}`)
    checks += 3
  }
  for (const rep of [0.5, 100.25, 500.5, 999.75]) {
    const expected = referenceMarketFeeRate(rep)
    expectNumber(mb.market_fee_rate_double(rep), expected, `JS fee double ${rep}`)
    expectNumber(wasm.market_fee_rate_double(rep), expected, `WASM fee double ${rep}`)
    checks += 2
  }

  // 派系常驻盘价格与挂单价区间
  const baseCases: Array<{ id: MaterialId; base: number }> = [
    { id: 'water', base: 0.01 },
    { id: 'coal', base: 0.8 },
    { id: 'ironOre', base: 1.0 },
    { id: 'copperOre', base: 1.2 },
    { id: 'uraniumOre', base: 4.0 },
    { id: 'advancedCircuit', base: 29.5 },
    { id: 'processingUnit', base: 285.0 }
  ]
  baseCases.forEach(({ id, base }, index) => {
    expectNumber(basePrice(id), base, `基础价锚点 ${id}`)

    const buy = referenceFactionBuyPrice(base)
    const sell = referenceFactionSellPrice(base)
    expectNumber(mb.faction_buy_price(base), buy, `JS b,${index}`)
    expectNumber(wasm.faction_buy_price(base), buy, `WASM b,${index}`)
    expectNumber(nativeValue(`b,${index}`), buy, `Native b,${index}`)
    expectNumber(mb.faction_sell_price(base), sell, `JS s,${index}`)
    expectNumber(wasm.faction_sell_price(base), sell, `WASM s,${index}`)
    expectNumber(nativeValue(`s,${index}`), sell, `Native s,${index}`)
    checks += 6

    const prices = [base * 0.49, base * 0.5, base, base * 1.5, base * 1.51]
    prices.forEach((price, priceIndex) => {
      const expected = referenceWithinPriceBand(base, price)
      const key = `p,${index},${priceIndex}`
      expectBool(mb.within_price_band(base, price), expected, `JS ${key}`)
      expectBool(wasm.within_price_band(base, price), expected, `WASM ${key}`)
      expectBool(nativeValue(key), expected, `Native ${key}`)
      checks += 3
    })
  })

  // 扰动值与波次上限
  const lifetimes = [0, 100, 500, 1000]
  const levelSums = [0, 40, 100]
  lifetimes.forEach((lifetimeProduced, l) => {
    levelSums.forEach((levelSum, s) => {
      const state = {
        lifetimeProduced,
        buildings: levelSum > 0 ? [{ level: levelSum }] : []
      } as unknown as PlanetFactory

      const value = referenceDisturbanceValue(state)
      const level = referenceDisturbanceLevel(state)
      const wave = referenceMaxWave(state)
      expectNumber(mb.disturbance_value(0, lifetimeProduced, levelSum), value, `JS d,${l},${s}`)
      expectNumber(wasm.disturbance_value(0, lifetimeProduced, levelSum), value, `WASM d,${l},${s}`)
      expectNumber(nativeValue(`d,${l},${s}`), value, `Native d,${l},${s}`)
      expectInt(mb.disturbance_level(0, lifetimeProduced, levelSum), level, `JS v,${l},${s}`)
      expectInt(wasm.disturbance_level(0, lifetimeProduced, levelSum), level, `WASM v,${l},${s}`)
      expectInt(nativeValue(`v,${l},${s}`), level, `Native v,${l},${s}`)
      expectInt(mb.max_wave(0, lifetimeProduced, levelSum), wave, `JS x,${l},${s}`)
      expectInt(wasm.max_wave(0, lifetimeProduced, levelSum), wave, `WASM x,${l},${s}`)
      expectInt(nativeValue(`x,${l},${s}`), wave, `Native x,${l},${s}`)
      checks += 9
    })
  })

  console.log(`MoonBit 三后端对拍通过：${checks} 项，波次 / 扰动 / 市场公式与冻结参考一致`)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
