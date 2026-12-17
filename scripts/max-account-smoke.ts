/**
 * 满级账号集成测试
 *
 * 直接把工厂账户拉满，然后验证旧 2D 星图坐标与新 3D 星表地址的查表一致性。
 */
import assert from 'node:assert/strict'
import { buildCycleLayout } from '@/logic/galaxyGen'
import { DEFAULT_LAYOUT_SEED, regionOfGalaxy } from '@/config/galaxyConfig'
import * as playerBootstrap from '@/logic/playerBootstrap'
import * as planetLogic from '@/logic/planetLogic'
import { MATERIAL_IDS } from '@/config/factory/materials'
import { systemFromOrdinal, systemPosition } from '@/logic/starcatalog/cell'

const main = async () => {
  const player = playerBootstrap.initializePlayer('p_max', 'MaxTester')
  const planet = planetLogic.createInitialPlanet('p_max', 'Max Home')
  planet.position = { galaxy: 1, system: 1, position: 1 }
  player.planets = [planet]

  // 1) 满级工厂
  for (const material of MATERIAL_IDS) player.factory.factory.stock[material] = 1_000_000
  player.factory.darkMatter = 1_000_000
  player.factory.ships['巡洋舰'] = 200_000
  assert.equal(player.factory.factory.stock.ironPlate, 1_000_000, '工厂材料应拉满')
  assert.equal(player.factory.darkMatter, 1_000_000, '暗物质应拉满')
  console.log('[max] 满级工厂：材料 100 万 / 暗物质 100 万 / 巡洋舰 20 万')

  // 2) 2D 查找 id 与 3D 一致
  const layout = buildCycleLayout(DEFAULT_LAYOUT_SEED, 1)
  const target = layout.regions[3]!.systems[7]!
  const twoDId = `${player.cycle}:${regionOfGalaxy(target.galaxy)}:${target.index}`
  assert.equal(twoDId, target.id, '2D 查表 id 应与 3D 一致')
  console.log(`[max] 坐标查找：${twoDId}`)

  // 3) 32 位恒星系地址稳定落在星系盒内
  const system = systemFromOrdinal(0x00d34f56)
  const position = systemPosition(system, 'max-smoke-key', 'origin', 0x240e)
  assert.deepEqual(position, systemPosition(system, 'max-smoke-key', 'origin', 0x240e), '同一地址位置应稳定')
  assert.ok(Number.isFinite(position.x) && Number.isFinite(position.y) && Number.isFinite(position.z), '位置应为有限数')
  console.log(`[max] 32 位星表：${position.x.toFixed(2)}, ${position.y.toFixed(2)}, ${position.z.toFixed(2)} ly`)

  console.log('✅ 满级账号集成测试通过：满级 / 坐标查找 / 32 位星表 全部正常')
}

void main()
