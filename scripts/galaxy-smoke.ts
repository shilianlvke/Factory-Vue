/**
 * 星图生成器冒烟测试（P8）
 *
 * 验证：确定性、布局质量、属性分布、行星档案、性能、未知信号，
 * 以及 32 位星表与曲速内核的端到端一致性。
 */
import './node-shims'
import assert from 'node:assert/strict'

import { GALAXY_CONFIG, LAYOUT_CONFIG } from '@/config/galaxyConfig'
import { buildCycleLayout, clearLayoutCache, cycleLayoutSeed, getPlanetProfile } from '@/logic/galaxyGen'
import { SIGNAL_CHANCE, signalOf } from '@/logic/signalLogic'
import { cellOfOrdinal, GALAXY_BOX_LY, systemFromOrdinal, systemPosition } from '@/logic/starcatalog/cell'
import { warpDriveOf } from '@/config/warpConfig'
import { canWarp, distanceBetweenPositions, planWarpRoute, type WarpPoint } from '@/logic/warp'
import type { CycleLayout } from '@/types/galaxy'

const SEED = 20261018
const KEY = 'galaxy-smoke-key'

const allSystems = (layout: CycleLayout) => layout.regions.flatMap(region => region.systems)

const distance = (left: { x: number; y: number }, right: { x: number; y: number }): number =>
  Math.hypot(left.x - right.x, left.y - right.y)

const main = async () => {
  clearLayoutCache()
  const layout = buildCycleLayout(cycleLayoutSeed(SEED, 1), 1)

  // 1) 规模
  assert.equal(layout.regions.length, GALAXY_CONFIG.REGIONS_PER_CYCLE, '星区数量不正确')
  for (const region of layout.regions) {
    assert.equal(region.systems.length, GALAXY_CONFIG.SYSTEMS_PER_REGION, `星区 ${region.region} 恒星系数量不正确`)
  }
  assert.equal(allSystems(layout).length, 1024)
  console.log('[galaxy] 16 星区 × 64 恒星系 = 1024')

  // 2) 确定性：同一 seed 两次构建完全一致
  const again = buildCycleLayout(cycleLayoutSeed(SEED, 1), 1, { noCache: true })
  const fingerprint = (value: CycleLayout) =>
    value.regions
      .map(region =>
        region.systems
          .map(system => `${system.id}|${system.name}|${Math.round(system.coords.x)}|${Math.round(system.coords.y)}`)
          .join(',')
      )
      .join(';')
  assert.equal(fingerprint(layout), fingerprint(again), '同一 seed 两次构建结果不一致')
  const layout2 = buildCycleLayout(cycleLayoutSeed(SEED, 2), 2)
  assert.notEqual(fingerprint(layout), fingerprint(layout2), '不同周目应得到不同星图')
  console.log('[galaxy] 确定性：同 seed 一致，不同周目不同图')

  // 3) 布局质量：最小间距、区域边界、星区互不重叠
  let minSpacing = Infinity
  for (const region of layout.regions) {
    for (const system of region.systems) {
      assert.ok(distance(system.coords, region.center) <= LAYOUT_CONFIG.REGION_RADIUS, '恒星系越出星区边界')
      for (const other of region.systems) {
        if (other.id === system.id) continue
        minSpacing = Math.min(minSpacing, distance(system.coords, other.coords))
      }
    }
  }
  assert.ok(minSpacing >= LAYOUT_CONFIG.SYSTEM_MIN_SPACING * 0.85, `恒星系最小间距过小：${minSpacing.toFixed(1)}`)
  let minCenterGap = Infinity
  for (let i = 0; i < layout.regions.length; i += 1) {
    for (let j = i + 1; j < layout.regions.length; j += 1) {
      minCenterGap = Math.min(minCenterGap, distance(layout.regions[i]!.center, layout.regions[j]!.center))
    }
  }
  assert.ok(minCenterGap >= LAYOUT_CONFIG.REGION_RADIUS * 1.6, `星区中心过近：${minCenterGap.toFixed(0)}`)
  console.log(
    `[galaxy] 布局：最小间距 ${minSpacing.toFixed(0)}（下限 ${LAYOUT_CONFIG.SYSTEM_MIN_SPACING}）/ 星区最小中心距 ${minCenterGap.toFixed(0)}`
  )

  // 4) 属性分布：经济与恒星类型都要覆盖全
  const economies = new Set(allSystems(layout).map(system => system.economy))
  const starClasses = new Set(allSystems(layout).map(system => system.starClass))
  assert.equal(economies.size, 6, '经济类型没有覆盖全')
  assert.equal(starClasses.size, 5, '恒星类型没有覆盖全')
  const withStation = allSystems(layout).filter(system => system.hasStation).length
  console.log(`[galaxy] 属性：经济 ${economies.size}/6 · 恒星 ${starClasses.size}/5 · 有空间站 ${withStation}/1024`)

  // 5) 行星档案：确定性 + 取值合法
  const profile = getPlanetProfile(layout.seed, 1, 3, 7, 2)
  const profileAgain = getPlanetProfile(layout.seed, 1, 3, 7, 2)
  assert.deepEqual(profile, profileAgain, '行星档案不确定')
  assert.ok(profile.orbitDistance > 0, '轨道距离不合法')
  console.log(`[galaxy] 行星档案示例：${profile.biome} / ${profile.resourceBias} / ${profile.hazard}`)

  // 6) 性能：4 个周目全量构建
  clearLayoutCache()
  const startedAt = performance.now()
  for (let cycle = 1; cycle <= 4; cycle += 1) {
    buildCycleLayout(cycleLayoutSeed(SEED, cycle), cycle, { noCache: true })
  }
  const elapsed = performance.now() - startedAt
  assert.ok(elapsed < 400, `构建 4 个周目耗时过长：${elapsed.toFixed(1)}ms`)
  console.log(`[galaxy] 性能：4 个周目 × 1024 恒星系 = ${elapsed.toFixed(1)}ms`)

  // 7) 32 位星表：固定字段、位置稳定、落在星系盒内
  const system = systemFromOrdinal(0x00d34f56)
  const position = systemPosition(system, KEY, 'origin', 0x240e)
  assert.deepEqual(position, systemPosition(system, KEY, 'origin', 0x240e), '同一地址位置不稳定')
  assert.ok(Math.abs(position.x) < GALAXY_BOX_LY.x / 2, '恒星系越出星系盒 X')
  assert.ok(Math.abs(position.y) < GALAXY_BOX_LY.y / 2, '恒星系越出星系盒 Y')
  assert.ok(Math.abs(position.z) < GALAXY_BOX_LY.z / 2, '恒星系越出星系盒 Z')
  assert.deepEqual(cellOfOrdinal(0x00d34f56, KEY), cellOfOrdinal(0x00d34f56, KEY), '单元不稳定')
  console.log(`[starcatalog] 位置 ${position.x.toFixed(2)}, ${position.y.toFixed(2)}, ${position.z.toFixed(2)} ly`)

  // 8) 曲速：射程、绕行与不可达
  const point = (key: string, x: number): WarpPoint => ({ key, position: { x, y: 0, z: 0 }, starClass: 'yellow' })
  const mk2 = warpDriveOf(2)
  const mk1 = warpDriveOf(1)
  const nodes = new Map([
    ['a', point('a', 0)],
    ['b', point('b', 2)],
    ['c', point('c', 9)]
  ])
  assert.ok(canWarp(mk2, nodes.get('a')!, nodes.get('b')!).ok, '2 光年应在 Mk II 射程内')
  assert.equal(canWarp(mk1, nodes.get('b')!, nodes.get('c')!).ok, false, '7 光年应超出 Mk I 射程')
  const plan = planWarpRoute('a', 'c', nodes, mk2)
  assert.equal(plan.feasible, true, 'Mk II 应能经 b 抵达 c')
  assert.deepEqual(plan.legs.map(leg => leg.to), ['b', 'c'])
  assert.equal(planWarpRoute('a', 'c', nodes, mk1).feasible, false, 'Mk I 不应抵达 c')
  console.log(`[warp] A→C 两段 / ${plan.totalDistanceLy} ly / ${plan.totalFuel} 燃料`)

  // 9) 未知信号：确定性、稀有度、奖励与虫洞目标
  const allSystemIds = layout.regions.flatMap(region => region.systems.map(system => system.id))
  const signals = allSystemIds
    .map(systemId => signalOf(layout.seed, systemId, allSystemIds))
    .filter((signal): signal is NonNullable<typeof signal> => Boolean(signal))

  assert.ok(signals.length > 20, '信号数量过少')
  assert.ok(signals.length < allSystemIds.length * (SIGNAL_CHANCE + 0.05), '信号数量过多')
  assert.equal(
    signalOf(layout.seed, allSystemIds[0]!, allSystemIds)?.kind,
    signalOf(layout.seed, allSystemIds[0]!, allSystemIds)?.kind,
    '信号应确定性'
  )
  for (const signal of signals) {
    if (signal.kind === 'wormhole') {
      assert.ok(signal.targetSystemId && signal.targetSystemId !== signal.systemId, '虫洞目标非法')
    } else if (signal.kind === 'tradingPost') {
      assert.equal(signal.goods?.length, 3, '贸易站应有 3 个商品位')
      assert.ok(
        (signal.goods ?? []).every(good => good.amount > 0 && good.price > 0),
        '贸易站商品数值应为正'
      )
    } else {
      assert.ok(Object.values(signal.reward).reduce<number>((sum, value) => sum + (value ?? 0), 0) > 0, '奖励应为正')
      if (signal.kind === 'lair') {
        assert.ok((signal.lairPower ?? 0) > 0, '巢穴战力应为正')
      }
    }
  }
  console.log(`[signal] ${signals.length}/${allSystemIds.length} 个恒星系存在未知信号`)
  assert.ok(distanceBetweenPositions(position, position) === 0)

  console.log('✅ 星图冒烟通过：规模 / 确定性 / 布局 / 属性 / 行星档案 / 性能 / 32 位星表 / 曲速 / 信号 全部正常')
}

void main()
