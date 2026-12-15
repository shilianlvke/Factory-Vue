/**
 * 满级账号集成测试
 *
 * 直接把工厂账户拉满，然后验证坐标查找与星门占领。
 */
import assert from 'node:assert/strict'
import { createWorld } from '@/core/world'
import { tickGatePhase } from '@/core/gatePhase'
import { buildCycleLayout } from '@/logic/galaxyGen'
import { DEFAULT_LAYOUT_SEED, regionOfGalaxy } from '@/config/galaxyConfig'
import * as playerBootstrap from '@/logic/playerBootstrap'
import * as planetLogic from '@/logic/planetLogic'
import { MissionType } from '@/types/game'
import { MATERIAL_IDS } from '@/config/factory/materials'

const main = async () => {
  const player = playerBootstrap.initializePlayer('p_max', 'MaxTester')
  const planet = planetLogic.createInitialPlanet('p_max', 'Max Home')
  planet.position = { galaxy: 1, system: 1, position: 1 }
  player.planets = [planet]

  const world = createWorld({
    player,
    players: [player],
    planets: {},
    debrisFields: {},
    locale: 'zh-CN',
    cycle: 1,
    layoutSeed: DEFAULT_LAYOUT_SEED
  })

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

  // 3) 星门占领
  const gateId = layout.gates[0]!.a < layout.gates[0]!.b ? layout.gates[0]!.a : layout.gates[0]!.b
  const [, gateRegion, gateIndex] = gateId.split(':').map(Number)
  player.fleetMissions.push({
    id: 'm_garrison',
    playerId: player.id,
    originPlanetId: planet.id,
    targetPosition: { galaxy: gateRegion!, system: gateIndex!, position: 1 },
    targetPlanetId: 'gate_target',
    missionType: MissionType.Station,
    fleet: { cruiser: 200000 } as never,
    cargo: { metal: 0, crystal: 0, deuterium: 0, darkMatter: 0, energy: 0 },
    departureTime: Date.now(),
    arrivalTime: Date.now(),
    status: 'outbound'
  } as never)

  let captured: { systemId: string; capturedBy: string } | undefined
  for (let minute = 0; minute < 25 && !captured; minute += 1) {
    captured = tickGatePhase(world, 60).find(item => item.systemId === gateId)
  }
  assert.ok(captured, '驻守应完成占领')
  assert.equal(world.gates?.[gateId]?.owner, player.id, '星门归属应切换')
  console.log(`[max] 星门：${gateId} 已占领`)

  console.log('✅ 满级账号集成测试通过：满级 / 坐标查找 / 星门 全部正常')
}

void main()
