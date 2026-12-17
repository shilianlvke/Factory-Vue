/**
 * 坐标运营后台：注册表查询、归属释放与后台脚本语法。
 *
 * 覆盖三件事：
 * - 归属释放只解绑，不退休天体、不写墓表，同系其他玩家不受影响；
 * - 统计计数与墓表列表不复制整份注册表；
 * - 后台脚本拼接后仍是合法 ES5，避免控制台整页白屏。
 */
import { describe, expect, it } from 'vitest'
import { getTemplate } from '@/logic/worldgen'
import { ADMIN_SCRIPT } from '../../server/admin/adminScript'
import { CoordinateRegistry, createCoordinateKeyRing } from '../../server/registry'
import { formatSystemAddress } from '../../src/core/coordinates'

const keys = createCoordinateKeyRing({ test: 'admin-coordinates-secret' }, 'test', 1)

const universeId = 'u-test'

const settle = (registry: CoordinateRegistry, ownerId: string, planet?: number) => {
  registry.registerGalaxy({ universeId, region: 1 })
  const galaxy = registry.listGalaxies()[0]!.galaxy
  registry.registerSystem({
    universeId,
    region: 1,
    galaxy,
    template: getTemplate('temperate')!,
    // 固定卫星上限，避免随机生成导致"没有卫星可物化"的偶发失败。
    config: { satelliteMax: 2 }
  })
  const record = registry.listSystems()[0]!.record
  const target =
    record.planets.find(item => item.homeworldEligible && item.satelliteCount > 0) ??
    record.planets.find(item => item.homeworldEligible)!
  return registry.claimPlanet({
    universeId,
    requestId: `req-${ownerId}`,
    accountId: ownerId,
    galaxy,
    system: record.system,
    planet: planet ?? target.index
  })
}

describe('坐标注册表运营接口', () => {
  it('归属释放只解绑，天体仍可用且不写墓表', () => {
    const registry = new CoordinateRegistry(keys)
    const { body } = settle(registry, 'acc-a')
    expect(registry.counts().occupied).toBe(1)
    expect(registry.listSystems()[0]!.record.settlerCount).toBe(1)

    const released = registry.releaseBodyOwner(body.coordinate, 'admin_release')
    expect(released.ownerId).toBeUndefined()
    expect(released.baseId).toBeUndefined()
    expect(released.status).toBe('active')
    expect(released.releaseReason).toBe('admin_release')
    expect(registry.counts().occupied).toBe(0)
    expect(registry.counts().tombstones).toBe(0)
    expect(registry.listSystems()[0]!.record.settlerCount).toBe(0)

    // 解绑后其他账号可以落户同一坐标
    const again = registry.claimPlanet({
      universeId,
      requestId: 'req-acc-b',
      accountId: 'acc-b',
      galaxy: body.coordinate.galaxy,
      system: body.coordinate.system,
      planet: body.coordinate.planet
    })
    expect(again.body.ownerId).toBe('acc-b')
  })

  it('没有归属的天体再次释放会报错，卫星没有归属', () => {
    const registry = new CoordinateRegistry(keys)
    const { body } = settle(registry, 'acc-a')
    registry.releaseBodyOwner(body.coordinate)
    expect(() => registry.releaseBodyOwner(body.coordinate)).toThrowError(/没有归属/)

    const satellitePlanet = registry.listSystems()[0]!.record.planets.find(item => item.satelliteCount > 0)!
    const satellite = registry.materializeSatellite({
      universeId,
      region: body.coordinate.region,
      galaxy: body.coordinate.galaxy,
      system: body.coordinate.system,
      planet: satellitePlanet.index,
      satellite: 1
    })
    expect(() => registry.releaseBodyOwner(satellite.coordinate)).toThrowError(/卫星/)
  })

  it('统计区分行星与卫星，墓表可列举且按时间倒序', () => {
    const registry = new CoordinateRegistry(keys)
    const { body } = settle(registry, 'acc-a')
    const satellitePlanet = registry.listSystems()[0]!.record.planets.find(item => item.satelliteCount > 0)!
    registry.materializeSatellite({
      universeId,
      region: body.coordinate.region,
      galaxy: body.coordinate.galaxy,
      system: body.coordinate.system,
      planet: satellitePlanet.index,
      satellite: 1
    })
    registry.retireBody(body.coordinate, 'account_deleted')

    const counts = registry.counts()
    expect(counts.galaxies).toBe(1)
    expect(counts.systems).toBe(1)
    expect(counts.planets).toBe(1)
    expect(counts.satellites).toBe(1)
    expect(counts.occupied).toBe(0)
    expect(counts.tombstones).toBe(1)

    const tombstones = registry.listTombstones()
    expect(tombstones).toHaveLength(1)
    expect(tombstones[0]!.scope).toBe('body')
    expect(tombstones[0]!.reason).toBe('account_deleted')
  })

  it('恒星系地址不含行星层级，且与主地址前缀一致', () => {
    const registry = new CoordinateRegistry(keys)
    const { body } = settle(registry, 'acc-a')
    expect(formatSystemAddress(body.coordinate)).toBe(
      [body.coordinate.region, body.coordinate.galaxy, body.coordinate.system]
        .map(value => value.toString(16))
        .join(':')
    )
  })
})

describe('后台坐标查询', () => {
  it('地址可省略行星层级，查不到地址时回退账号', async () => {
    const { AdminDomainService } = await import('../../server/admin/adminDomain')
    const registry = new CoordinateRegistry(keys)
    const { body } = settle(registry, 'acc-a')
    const state = {
      universeId,
      coordinateRegistry: registry,
      players: {},
      accounts: {}
    } as never
    const accounts = {
      findById: (id: string) => (id === 'acc-a' ? { id, name: '玩家甲', profile: { spawns: {} } } : undefined),
      listAccounts: () => [{ id: 'acc-a', name: '玩家甲', profile: { spawns: {} } }]
    } as never
    const room = {
      kick: () => true,
      onlinePlayerIds: () => [],
      saveAdmin: { deletePlayerSave: () => ({ ok: true }) }
    } as never
    const domain = new AdminDomainService(room, accounts, state)

    const bySystem = domain.coordinateLookup({
      address: formatSystemAddress(body.coordinate)
    })
    expect(bySystem.ok).toBe(true)
    expect('coordinate' in bySystem && bySystem.coordinate.system?.templateId).toBeTruthy()

    const byAccount = domain.coordinateLookup({ address: '玩家甲', accountId: '玩家甲' })
    expect(byAccount.ok).toBe(true)
    expect('account' in byAccount && byAccount.account.name).toBe('玩家甲')

    const missing = domain.coordinateLookup({ address: '240e:aaaaaaaaaaaa:aaaaaa00ffffff:1:0' })
    expect(missing).toEqual({ ok: false, error: 'coordinate_not_found' })
  })
})

describe('后台脚本', () => {
  it('拼接后的控制台脚本可解析', () => {
    const source = ADMIN_SCRIPT.replace(/^\s*<script>/, '').replace(/<\/script>\s*$/, '')
    expect(() => new Function(source)).not.toThrow()
    expect(source).toContain('renderCoordinatesView')
    expect(source).toContain('/api/coordinates/release')
  })
})
