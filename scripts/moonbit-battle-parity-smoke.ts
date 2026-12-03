/**
 * 战斗推进对拍：冻结 TS 参考实现 vs MoonBit 生产实现。
 * 运行：pnpm run smoke:moonbit-battle
 */
import assert from 'node:assert/strict'
import { createFactoryState, grantBuilding } from '@/logic/factory/engine'
import { stepBattle, type ActiveBattle } from '@/logic/factory/waves'
import type { PlanetFactory } from '@/types/factory'
import { referenceStepBattle } from './moonbit-battle-reference'

const approx = (a: number, b: number) => Math.abs(a - b) < 1e-9

function makeFactory(): PlanetFactory {
  const factory = createFactoryState('standard')
  assert.equal(grantBuilding(factory, 'wall', 2), true)
  assert.equal(grantBuilding(factory, 'wall', 3), true)
  assert.equal(grantBuilding(factory, 'turret', 5), true)
  assert.equal(grantBuilding(factory, 'turret', 12), true)
  factory.stock.magazine = 100
  factory.stock.piercingMagazine = 50
  factory.stock.artilleryShell = 10
  factory.techs.push('turretUpgrade', 'wallFortify')
  factory.infiniteResearch = { ...factory.infiniteResearch, weapon: 2 }
  return factory
}

function makeBattle(overrides: Partial<ActiveBattle> = {}): ActiveBattle {
  return {
    wave: 10,
    hp: 100_000,
    progress: 0,
    overload: false,
    silentSeconds: 0,
    finished: false,
    won: false,
    ammoUsed: {},
    ...overrides
  }
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function usedOf(battle: ActiveBattle): Record<string, number> {
  return Object.fromEntries(Object.entries(battle.ammoUsed).filter(([, amount]) => (amount ?? 0) > 0))
}

let checks = 0

function compareCase(label: string, factory: PlanetFactory, battle: ActiveBattle, dt = 1): void {
  const refFactory = clone(factory)
  const refBattle = clone(battle)
  const prodFactory = clone(factory)
  const prodBattle = clone(battle)
  referenceStepBattle(refFactory, refBattle, dt)
  stepBattle(prodFactory, prodBattle, dt)

  assert.ok(approx(prodBattle.hp, refBattle.hp), `${label}: hp ${prodBattle.hp} != ${refBattle.hp}`)
  assert.ok(approx(prodBattle.progress, refBattle.progress), `${label}: progress`)
  assert.ok(approx(prodBattle.silentSeconds, refBattle.silentSeconds), `${label}: silentSeconds`)
  assert.equal(prodBattle.finished, refBattle.finished, `${label}: finished`)
  assert.equal(prodBattle.won, refBattle.won, `${label}: won`)
  assert.deepEqual(usedOf(prodBattle), usedOf(refBattle), `${label}: ammoUsed`)
  for (const id of ['magazine', 'piercingMagazine', 'artilleryShell'] as const) {
    assert.equal(prodFactory.stock[id] ?? 0, refFactory.stock[id] ?? 0, `${label}: stock ${id}`)
  }
  checks += 10
}

compareCase('正常推进', makeFactory(), makeBattle())
{
  const factory = makeFactory()
  factory.stock.magazine = 0
  factory.stock.piercingMagazine = 0
  factory.stock.artilleryShell = 0
  compareCase('无弹药', factory, makeBattle())
}
compareCase('超载', makeFactory(), makeBattle({ overload: true }))
compareCase('击杀', makeFactory(), makeBattle({ hp: 10 }))
compareCase('防线失守', makeFactory(), makeBattle({ progress: 0.99 }))
compareCase('已结束', makeFactory(), makeBattle({ finished: true }))
compareCase('半秒步长', makeFactory(), makeBattle(), 0.5)

console.log(`战斗推进对拍通过：${checks} 项，冻结参考与 MoonBit 生产实现一致`)
