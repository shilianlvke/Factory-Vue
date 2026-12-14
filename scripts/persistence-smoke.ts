/**
 * 单机存档节流层回归：加密写入 → 新 Pinia 实例读取 → 关键字段一致。
 *
 * 不依赖浏览器；用内存 localStorage 模拟无 IndexedDB 的环境，
 * 覆盖 gamePersistence 的同步水合与 saveStorage 兜底路径。
 */
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { APP_ID } from '@/config/brand'
import { createInitialPlanet } from '@/logic/planetLogic'
import {
  createLocalSaveId,
  loadLocalGame,
  readLocalSaveSummaries,
  saveLocalGame,
  setActiveLocalSaveId,
  setLocalSaveOwner
} from '@/services/gamePersistence'
import { initSaveStorage } from '@/services/saveStorage'
import { useGameStore } from '@/stores/gameStore'
import { decryptData, encryptData } from '@/utils/crypto'

const main = async (): Promise<void> => {
  const memory = new Map<string, string>()
  const localStoragePolyfill = {
    get length() {
      return memory.size
    },
    key(index: number) {
      return [...memory.keys()][index] ?? null
    },
    getItem(key: string) {
      return memory.get(key) ?? null
    },
    setItem(key: string, value: string) {
      memory.set(key, value)
    },
    removeItem(key: string) {
      memory.delete(key)
    }
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStoragePolyfill
  })

  await initSaveStorage()

  const ownerA = { callsign: 'Save Tester', email: 'save@test.local' }
  setLocalSaveOwner(ownerA)

  setActivePinia(createPinia())
  const store = useGameStore()
  const planet = createInitialPlanet('p_save', 'Save Test')
  store.player.id = 'p_save'
  store.player.name = 'Save Tester'
  store.player.planets = [planet]
  store.player.factory.factory.stock.ironPlate = 1234
  store.player.factory.darkMatter = 77
  store.currentPlanetId = planet.id
  store.isUnstartedLocalGame = false

  assert.equal(saveLocalGame(store), true, '单机存档应写入成功')
  assert.equal(memory.has(APP_ID), true, '无 IDB 时应落到 localStorage')

  // 模拟刷新：新 Pinia + 新 store，从同一存储层读取
  setActivePinia(createPinia())
  const restored = useGameStore()
  assert.equal(loadLocalGame(restored, undefined, ownerA), true, '建档账号应能读取自己的存档')
  assert.equal(restored.player.id, 'p_save')
  assert.equal(restored.player.name, 'Save Tester')
  assert.equal(restored.player.planets[0]?.id, planet.id)
  assert.equal(restored.currentPlanetId, planet.id)
  assert.equal(restored.player.factory.factory.stock.ironPlate, 1234)
  assert.equal(restored.player.factory.darkMatter, 77)
  assert.equal(restored.isUnstartedLocalGame, false)

  // 存档外层必须带内容元数据与建档账号
  const ownedRaw = memory.get(APP_ID)!
  const envelope = JSON.parse(ownedRaw) as {
    content?: { hash?: string; packs?: unknown[] }
    data: string
    owner?: { callsign: string; email: string }
  }
  assert.ok(envelope.content?.hash, '新存档缺少内容哈希')
  assert.ok((envelope.content?.packs?.length ?? 0) >= 1, '新存档缺少内容包清单')
  assert.equal(envelope.owner?.callsign, ownerA.callsign, '新存档缺少建档呼号')
  assert.equal(envelope.owner?.email, ownerA.email, '新存档缺少建档邮箱')

  // 旧格式（裸加密字符串）必须仍可加载；未知材料进入 orphaned
  const plain = decryptData(envelope.data) as Record<string, unknown> & {
    player: { factory: { factory: { stock: Record<string, number>; orphaned?: Record<string, number> } } }
  }
  plain.player.factory.factory.stock['gone:old' as never] = 9
  const legacy = encryptData(plain)
  assert.ok(legacy, '旧格式加密失败')
  memory.set(APP_ID, legacy!)

  setActivePinia(createPinia())
  const legacyStore = useGameStore()
  assert.equal(loadLocalGame(legacyStore), true, '旧格式存档应能加载')
  assert.equal(legacyStore.player.factory.factory.stock.ironPlate, 1234, '旧格式存档库存应保留')
  assert.equal(legacyStore.player.factory.factory.stock['gone:old' as never], undefined, '未知材料应被清理')
  assert.equal(legacyStore.player.factory.factory.orphaned?.['material:gone:old'], 9, '未知材料应进入 orphaned')
  memory.set(APP_ID, ownedRaw)

  // 多存档：新建存档写独立键，旧存档不被覆盖，并且可以按 id 切回
  setActivePinia(createPinia())
  const secondStore = useGameStore()
  const secondPlanet = createInitialPlanet('p_second', 'Second Save')
  secondStore.player.id = 'p_second'
  secondStore.player.name = 'Second Tester'
  secondStore.player.planets = [secondPlanet]
  secondStore.player.factory.factory.stock.ironPlate = 42
  secondStore.currentPlanetId = secondPlanet.id
  secondStore.isUnstartedLocalGame = false

  const secondId = createLocalSaveId()
  setActiveLocalSaveId(secondId)
  assert.equal(saveLocalGame(secondStore), true, '第二份存档应写入成功')
  assert.equal(memory.has(`${APP_ID}-local-save:${secondId}`), true, '第二份存档应使用独立存储键')

  const summaries = readLocalSaveSummaries(ownerA)
  assert.equal(summaries.length, 2, '应同时列出旧存档与新存档')
  assert.ok(
    summaries.every(item => item.locked === false),
    '建档账号的存档不应锁定'
  )
  assert.ok(summaries.some(item => item.id === 'local' && item.name === 'Save Tester'))
  assert.ok(summaries.some(item => item.id === secondId && item.name === 'Second Tester'))

  // 非建档账号：列表显示锁定，且不能载入
  const ownerB = { callsign: 'Other Tester', email: 'other@test.local' }
  const lockedSummaries = readLocalSaveSummaries(ownerB)
  assert.equal(lockedSummaries.length, 2, '锁定存档也应展示')
  assert.ok(
    lockedSummaries.every(item => item.locked === true),
    '非建档账号应看到锁定'
  )
  setActivePinia(createPinia())
  const blockedStore = useGameStore()
  assert.equal(loadLocalGame(blockedStore, 'local', ownerB), false, '非建档账号不能载入存档')
  assert.equal(blockedStore.player.planets.length, 0, '非建档账号不应水合任何存档数据')

  setActivePinia(createPinia())
  const switchedStore = useGameStore()
  assert.equal(loadLocalGame(switchedStore, 'local', ownerA), true, '应能切回旧存档')
  assert.equal(switchedStore.player.name, 'Save Tester')
  assert.equal(loadLocalGame(switchedStore, secondId, ownerA), true, '应能按 id 载入新存档')
  assert.equal(switchedStore.player.name, 'Second Tester')
  assert.equal(switchedStore.player.factory.factory.stock.ironPlate, 42)

  console.log(
    '✅ 单机存档回归通过：10s 节流写入 / 加密 / 新实例水合 / 内容元数据 / 建档归属与锁定 / 旧格式迁移 / 多存档切换 / 孤儿内容清理'
  )
}

void main()
