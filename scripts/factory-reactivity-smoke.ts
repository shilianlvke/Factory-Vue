/**
 * P1-1 回归：工厂状态必须是 markRaw 普通对象，UI 只在 revision bump 后刷新。
 */
import assert from 'node:assert/strict'
import { computed, isReactive } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useGameStore } from '@/stores/gameStore'
import { useFactoryStore, bumpFactoryRevision } from '@/stores/factoryStore'
import { markFactoryRaw } from '@/services/factoryState'

setActivePinia(createPinia())
const game = useGameStore()
const factory = useFactoryStore()

assert.equal(isReactive(game.player.factory), false, '初始工厂不应是 Vue Proxy')

const stock = computed(() => factory.factory.stock.ironPlate ?? 0)
const before = stock.value

// 直接改普通对象：没有 Proxy，computed 不应失效
game.player.factory.factory.stock.ironPlate = before + 123
assert.equal(stock.value, before, '未 bump 前 UI 快照应保持旧值')

bumpFactoryRevision()
assert.equal(stock.value, before + 123, 'bump 后 UI 应读到新值')

// 嵌套对象/数组也必须能刷新：computed 可能返回同一栋建筑，不能只靠对象身份
const raw = game.player.factory
raw.factory.buildings.push({
  id: 'smoke-building',
  type: 'mine',
  level: 1,
  x: 0,
  y: 0,
  enabled: true,
  slots: []
} as unknown as (typeof raw.factory.buildings)[number])
raw.ships.smokeShip = 1
const buildingLevel = computed(() => factory.factory.buildings[0]?.level ?? 0)
const shipCount = computed(() => factory.ships.smokeShip ?? 0)
assert.equal(buildingLevel.value, 1)
assert.equal(shipCount.value, 1)
raw.factory.buildings[0]!.level = 2
raw.ships.smokeShip = 3
assert.equal(buildingLevel.value, 1, '未 bump 时嵌套建筑应保持旧值')
assert.equal(shipCount.value, 1, '未 bump 时舰船应保持旧值')
bumpFactoryRevision()
assert.equal(buildingLevel.value, 2, 'bump 后嵌套建筑应刷新')
assert.equal(shipCount.value, 3, 'bump 后舰船应刷新')

// 读档/网络快照可能把普通对象重新塞回响应式 player，再重新 markRaw。
// 这里用直接赋值模拟“外部 JSON 对象进入响应式状态”，不依赖 Pinia $patch 的深合并行为。
const clone = JSON.parse(JSON.stringify(game.player.factory))
game.player.factory = clone
assert.equal(isReactive(game.player.factory), true, '外部 JSON 赋给 player 后会被代理')
markFactoryRaw(game)
assert.equal(isReactive(game.player.factory), false, 'markFactoryRaw 应摘掉代理')

console.log('✅ P1-1 回归通过：markRaw / revision / 读档后重新脱代理')
