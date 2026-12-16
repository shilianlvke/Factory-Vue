import { describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createState } from '../../server/state'
import { AccountService } from '../../server/accounts'
import { RegionBinder } from '../../server/regions/binder'
import {
  isPublicAddress,
  normalizeIp,
  resolveClientAddresses,
  type RegistrationIpInput
} from '../../server/regions/clientIp'
import { openGeoIp, type GeoIpProvider } from '../../server/regions/geoip'
import { fetchGeoIpDatabase } from '../../server/regions/geoipDb'
import { normalizeRegionBinding, normalizeRegionRegistry, regionDisplayName } from '../../server/regions/types'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

const fakeGeoIp = (countries: Record<string, string>): GeoIpProvider => ({
  ready: true,
  version: 'test-country@2026-12-01',
  lookup: ip => countries[ip]
})

const ipv4 = (ip: string): RegistrationIpInput['ipv4'] => ({ ip, family: 'ipv4', public: true })

const binderWith = (countries: Record<string, string>) => {
  const state = createState({})
  const binder = new RegionBinder(state, fakeGeoIp(countries))
  return { state, binder }
}

describe('RegionBinder', () => {
  it('预检不写入发行区，正式绑定复用同一结果', () => {
    const { state, binder } = binderWith({ '8.8.4.4': 'AQ' })
    const before = JSON.stringify(state.regions)
    const preview = binder.preview({ ipv4: ipv4('8.8.4.4') })
    expect(preview.regionCode).toMatch(/^[0-9a-f]{4}$/)
    expect(JSON.stringify(state.regions)).toBe(before)

    const bound = binder.bind({ ipv4: ipv4('8.8.4.4') })
    expect(bound.regionCode).toBe(preview.regionCode)
    expect(bound.registrationCountry).toBe('AQ')
  })

  it('按静态表绑定首批国家，港澳台归入中国发行区', () => {
    const { binder } = binderWith({
      '1.1.1.1': 'CN',
      '1.1.1.2': 'HK',
      '1.1.1.3': 'TW',
      '1.1.1.4': 'JP',
      '1.1.1.5': 'US',
      '1.1.1.6': 'GB',
      '1.1.1.7': 'ZA'
    })
    const cases: Array<[string, string]> = [
      ['1.1.1.1', '240e'],
      ['1.1.1.2', '240e'],
      ['1.1.1.3', '240e'],
      ['1.1.1.4', '2400'],
      ['1.1.1.5', '2600'],
      ['1.1.1.6', '2a00'],
      ['1.1.1.7', '2c00']
    ]
    for (const [ip, code] of cases) {
      const binding = binder.bind({ ipv4: ipv4(ip) })
      expect(binding.regionCode).toBe(code)
      expect(binding.geoConfidence).toBe('high')
      expect(binding.fallbackReason).toBe('none')
      expect(binding.registrationCountry).toBeDefined()
    }
  })

  it('表内国家在区域段内分配空闲发行区并持久化，同一国家始终复用', () => {
    const { state, binder } = binderWith({
      '1.1.1.1': 'TH',
      '1.1.1.2': 'KZ',
      '1.1.1.3': 'SE',
      '1.1.1.4': 'AQ'
    })
    expect(binder.bind({ ipv4: ipv4('1.1.1.1') }).regionCode).toBe('2407')
    expect(state.regions?.assignments.TH).toBe('2407')
    expect(state.regions?.pending).toContain('TH')

    expect(binder.bind({ ipv4: ipv4('1.1.1.1') }).regionCode).toBe('2407')
    expect(binder.bind({ ipv4: ipv4('1.1.1.2') }).regionCode).toBe('2408')
    expect(binder.bind({ ipv4: ipv4('1.1.1.3') }).regionCode).toBe('2a08')
    // 其他区域段从 2e01 开始，2e00 保留给无法判定
    expect(binder.bind({ ipv4: ipv4('1.1.1.4') }).regionCode).toBe('2e01')
  })

  it('GeoIP 无结果时回退 2e00 并标记待复核', () => {
    const { binder } = binderWith({})
    const binding = binder.bind({ ipv4: ipv4('8.8.8.8') })
    expect(binding.regionCode).toBe('2e00')
    expect(binding.geoConfidence).toBe('low')
    expect(binding.fallbackReason).toBe('ipv4_geo_miss')
    expect(binding.needsReview).toBe(true)
  })

  it('GeoIP 数据库缺失时使用 geo_db_miss，私网使用 private_ip', () => {
    const state = createState({})
    const binder = new RegionBinder(state, {
      ready: false,
      version: 'none',
      lookup: () => undefined
    })
    const dbMissing = binder.bind({ ipv4: ipv4('8.8.8.8') })
    expect(dbMissing.regionCode).toBe('2e00')
    expect(dbMissing.fallbackReason).toBe('geo_db_miss')

    const privateBinding = binder.bind({
      fallback: { ip: '10.0.0.5', family: 'ipv4', public: false }
    })
    expect(privateBinding.regionCode).toBe('2e00')
    expect(privateBinding.fallbackReason).toBe('private_ip')
    expect(privateBinding.ipFamily).toBe('ipv4')
  })

  it('IPv4 无结果时尝试可信 IPv6', () => {
    const { binder } = binderWith({ '2001:4860:4860::8888': 'JP' })
    const binding = binder.bind({
      ipv4: ipv4('8.8.8.8'),
      ipv6: { ip: '2001:4860:4860::8888', family: 'ipv6', public: true }
    })
    expect(binding.regionCode).toBe('2400')
    expect(binding.ipFamily).toBe('ipv6')
    expect(binding.registrationCountry).toBe('JP')
  })

  it('没有地址时返回 ipv6_unavailable，不抛错', () => {
    const { binder } = binderWith({})
    expect(binder.bind(undefined).fallbackReason).toBe('ipv6_unavailable')
    expect(binder.bind(undefined).regionCode).toBe('2e00')
  })

  it('IP 只落加盐哈希，不落原始地址', () => {
    const { binder } = binderWith({ '8.8.8.8': 'US' })
    const first = binder.bind({ ipv4: ipv4('8.8.8.8') })
    const second = binder.bind({ ipv4: ipv4('8.8.8.8') })
    expect(first.ipHash).toMatch(/^[0-9a-f]{64}$/)
    expect(first.ipHash).toBe(second.ipHash)
    expect(JSON.stringify(first)).not.toContain('8.8.8.8')
  })

  it('规范化会丢弃非法绑定、静态表重复码与已归档的待补国家', () => {
    expect(normalizeRegionBinding({ regionCode: '240e', ipHash: 'bad' })).toBeUndefined()
    const registry = normalizeRegionRegistry({
      assignments: { TH: '2407', US: '2407', BAD: '2600', JP: 'zzzz', CN: '240e', ZZ: '2e00' },
      pending: ['TH', 'TH', 'CN', 'BAD']
    })
    expect(registry.assignments).toEqual({ TH: '2407' })
    expect(registry.pending).toEqual(['TH'])
    expect(regionDisplayName('240e')).toBe('中国')
    expect(regionDisplayName('9999')).toBe('未命名发行区')
    expect(regionDisplayName('9999', 'TH')).toBe('TH')
  })
})

describe('客户端地址解析', () => {
  it('没有受信任代理时忽略 X-Forwarded-For', () => {
    const resolved = resolveClientAddresses({
      socketAddress: '8.8.8.8',
      forwardedFor: '1.1.1.1',
      trustedProxies: []
    })
    expect(resolved.trustedProxyUsed).toBe(false)
    expect(resolved.ipv4?.ip).toBe('8.8.8.8')
  })

  it('受信任代理从右向左取第一个公网地址', () => {
    const resolved = resolveClientAddresses({
      socketAddress: '127.0.0.1',
      forwardedFor: '6.6.6.6, 8.8.8.8',
      trustedProxies: ['127.0.0.1']
    })
    expect(resolved.trustedProxyUsed).toBe(true)
    expect(resolved.ipv4?.ip).toBe('8.8.8.8')
  })

  it('受信任代理没有转发头时不把代理自身当成玩家地址', () => {
    const resolved = resolveClientAddresses({
      socketAddress: '203.0.113.10',
      trustedProxies: ['203.0.113.10']
    })
    expect(resolved.trustedProxyUsed).toBe(true)
    expect(resolved.ipv4).toBeUndefined()
    expect(resolved.fallbackReason).toBe('proxy_no_forwarded')

    const { binder } = binderWith({})
    const binding = binder.bind(resolved)
    expect(binding.regionCode).toBe('2e00')
    expect(binding.fallbackReason).toBe('proxy_no_forwarded')
  })

  it('跳过右侧私网地址后仍能取到左侧公网地址，并保留私网回退', () => {
    const resolved = resolveClientAddresses({
      socketAddress: '127.0.0.1',
      forwardedFor: '8.8.8.8, 10.0.0.5',
      trustedProxies: ['127.0.0.1']
    })
    expect(resolved.ipv4?.ip).toBe('8.8.8.8')
    expect(resolved.fallback?.ip).toBe('10.0.0.5')
  })

  it('支持 CIDR 受信任代理与 IPv4-mapped 归一化', () => {
    const trusted = resolveClientAddresses({
      socketAddress: '10.1.2.3',
      forwardedFor: '8.8.8.8',
      trustedProxies: ['10.0.0.0/8']
    })
    expect(trusted.ipv4?.ip).toBe('8.8.8.8')

    const mapped = resolveClientAddresses({
      socketAddress: '::ffff:8.8.8.8',
      trustedProxies: []
    })
    expect(mapped.ipv4?.ip).toBe('8.8.8.8')
    expect(mapped.ipv4?.family).toBe('ipv4_mapped_ipv6')
  })

  it('IPv6 地址按实际地址族解析', () => {
    const resolved = resolveClientAddresses({
      socketAddress: '2001:4860:4860::8888',
      trustedProxies: []
    })
    expect(resolved.ipv6?.family).toBe('ipv6')
    expect(resolved.ipv4).toBeUndefined()
  })

  it('私网/回环地址识别正确，CGNAT 允许按国家级解析', () => {
    expect(isPublicAddress({ ip: '8.8.8.8', family: 'ipv4' })).toBe(true)
    expect(isPublicAddress({ ip: '10.0.0.1', family: 'ipv4' })).toBe(false)
    expect(isPublicAddress({ ip: '127.0.0.1', family: 'ipv4' })).toBe(false)
    expect(isPublicAddress({ ip: '100.64.0.1', family: 'ipv4' })).toBe(true)
    expect(isPublicAddress({ ip: '2001:db8::1', family: 'ipv6' })).toBe(false)
    expect(isPublicAddress({ ip: 'fc00::1', family: 'ipv6' })).toBe(false)
    expect(normalizeIp('8.8.8.8:443')?.ip).toBe('8.8.8.8')
  })
})

describe('GeoIP 加载降级', () => {
  it('未配置或文件不存在时返回可降级的 Provider', async () => {
    const missing = await openGeoIp({ dbPath: join(tmpdir(), 'factory-vue-missing.mmdb') })
    expect(missing.provider.ready).toBe(false)
    expect(missing.provider.version).toBe('none')
    expect(missing.source).toBe('none')
    expect(missing.warning).toContain('不存在')

    const unset = await openGeoIp({})
    expect(unset.provider.ready).toBe(false)
    expect(unset.warning).toContain('未配置')
  })
})

describe('GeoIP 自动拉取', () => {
  const fixture = join(process.cwd(), 'data', 'GeoLite2-Country.mmdb')

  const serve = async (payload: Uint8Array): Promise<{ url: string; close: () => Promise<void> }> => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/gzip' })
      res.end(payload)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    return {
      url: `http://127.0.0.1:${port}/GeoLite2-Country.mmdb.gz`,
      close: () => new Promise<void>(resolve => server.close(() => resolve()))
    }
  }

  it('拉取失败时降级且不留下半成品', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'factory-vue-geoip-'))
    const out = join(dir, 'GeoLite2-Country.mmdb')
    const result = await openGeoIp({
      dbPath: out,
      autoFetch: true,
      sourceUrl: 'http://127.0.0.1:1/GeoLite2-Country.mmdb.gz',
      timeoutMs: 1_000,
      log: () => {}
    })
    expect(result.provider.ready).toBe(false)
    expect(result.source).toBe('none')
    expect(result.warning).toContain('自动拉取失败')
    expect(existsSync(out)).toBe(false)
    expect(existsSync(`${out}.download`)).toBe(false)
  })

  it.skipIf(!existsSync(fixture))('从镜像拉取后立即可用', async () => {
    const mirror = await serve(gzipSync(await readFile(fixture)))
    const dir = await mkdtemp(join(tmpdir(), 'factory-vue-geoip-'))
    const out = join(dir, 'GeoLite2-Country.mmdb')
    try {
      const result = await openGeoIp({
        dbPath: out,
        autoFetch: true,
        sourceUrl: mirror.url,
        timeoutMs: 5_000,
        log: () => {}
      })
      expect(result.source).toBe('downloaded')
      expect(result.provider.ready).toBe(true)
      expect(result.provider.version).toContain('GeoLite2-Country')
      expect(result.provider.lookup('114.114.114.114')).toBe('CN')
      expect(existsSync(out)).toBe(true)
    } finally {
      await mirror.close()
    }
  })

  it('下载内容不可用时保留原文件', async () => {
    const mirror = await serve(gzipSync(Buffer.from('not a mmdb')))
    const dir = await mkdtemp(join(tmpdir(), 'factory-vue-geoip-'))
    const out = join(dir, 'GeoLite2-Country.mmdb')
    await writeFile(out, 'previous-db')
    try {
      await expect(fetchGeoIpDatabase({ out, url: mirror.url, timeoutMs: 5_000 })).rejects.toThrow()
      expect(await readFile(out, 'utf8')).toBe('previous-db')
      expect(existsSync(`${out}.download`)).toBe(false)
    } finally {
      await mirror.close()
    }
  })
})

describe('账号发行区摘要', () => {
  it('新账号摘要只暴露只读发行区，不暴露 IP 哈希', async () => {
    const state = createState({})
    const binder = new RegionBinder(state, fakeGeoIp({ '8.8.8.8': 'CN' }))
    const service = new AccountService(state, {
      policy: () => ({
        registrationMode: 'open',
        maxAccounts: 0,
        requireEmailVerification: false
      }),
      failureDelayMs: 0,
      regionBinder: binder
    })
    const result = await service.authenticate({
      name: 'RegionTester',
      password: 'password123',
      address: '127.0.0.1',
      registrationIp: { ipv4: ipv4('8.8.8.8') }
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.summary.region?.code).toBe('240e')
    expect(result.summary.region?.name).toBe('中国')
    expect(result.summary.region?.needsReview).toBe(false)
    expect(JSON.stringify(result.summary)).not.toContain(result.account.regionBinding?.ipHash)
    expect(result.account.regionBinding?.ipHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('登录不会重算发行区', async () => {
    const state = createState({})
    const binder = new RegionBinder(state, fakeGeoIp({ '8.8.8.8': 'CN', '9.9.9.9': 'US' }))
    const service = new AccountService(state, {
      policy: () => ({
        registrationMode: 'open',
        maxAccounts: 0,
        requireEmailVerification: false
      }),
      failureDelayMs: 0,
      regionBinder: binder
    })
    const first = await service.authenticate({
      name: 'StableRegion',
      password: 'password123',
      registrationIp: { ipv4: ipv4('8.8.8.8') }
    })
    expect(first.ok).toBe(true)
    const login = await service.authenticate({
      name: 'StableRegion',
      password: 'password123',
      registrationIp: { ipv4: ipv4('9.9.9.9') }
    })
    expect(login.ok).toBe(true)
    if (!login.ok) return
    expect(login.summary.region?.code).toBe('240e')
    expect(login.account.regionBinding?.registrationCountry).toBe('CN')
  })

  it('规范化保留纠偏记录，2e00 与已纠偏状态互不覆盖', () => {
    const base = {
      regionCode: '2e00',
      boundAt: 1,
      geoDbVersion: 'none',
      geoConfidence: 'low',
      fallbackReason: 'geo_db_miss',
      ipFamily: 'ipv4',
      ipHash: 'a'.repeat(64),
      source: 'registration_ip'
    }
    expect(normalizeRegionBinding(base)?.needsReview).toBe(true)
    expect(normalizeRegionBinding(base)?.reviewReboundAt).toBeUndefined()
    const rebound = normalizeRegionBinding({ ...base, reviewReboundAt: 1700000000000 })
    expect(rebound?.reviewReboundAt).toBe(1700000000000)
    expect(rebound?.needsReview).toBe(true)
    expect(normalizeRegionBinding({ ...base, regionCode: '240e', reviewReboundAt: 1700000000000 })?.needsReview).toBe(
      false
    )
  })

  it('绑定审计只记录 IP 哈希，不记录原始地址', async () => {
    const state = createState({})
    const events: Array<{ type: string; detail?: string }> = []
    const service = new AccountService(state, {
      policy: () => ({
        registrationMode: 'open',
        maxAccounts: 0,
        requireEmailVerification: false
      }),
      failureDelayMs: 0,
      regionBinder: new RegionBinder(state, fakeGeoIp({ '8.8.8.8': 'US' })),
      audit: event => events.push({ type: event.type, detail: event.detail })
    })
    await service.authenticate({
      name: 'AuditRegion',
      password: 'password123',
      registrationIp: { ipv4: ipv4('8.8.8.8') }
    })
    const regionEvent = events.find(event => event.type === 'account.region_bound')
    expect(regionEvent).toBeDefined()
    expect(regionEvent?.detail).toContain('"region_code":"2600"')
    expect(regionEvent?.detail).not.toContain('8.8.8.8')
  })
})

describe('待复核账号的首次复核纠偏', () => {
  const serviceFor = (countries: Record<string, string>, events?: Array<{ type: string; detail?: string }>) => {
    const state = createState({})
    const service = new AccountService(state, {
      policy: () => ({ registrationMode: 'open', maxAccounts: 0, requireEmailVerification: false }),
      failureDelayMs: 0,
      regionBinder: new RegionBinder(state, fakeGeoIp(countries)),
      ...(events ? { audit: (event: { type: string; detail?: string }) => events.push(event) } : {})
    })
    return { state, service }
  }

  const pendingAccount = async (service: AccountService, name: string) => {
    const result = await service.authenticate({ name, password: 'password123' })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('账号创建失败')
    expect(result.account.regionBinding?.needsReview).toBe(true)
    return result.account
  }

  it('按新出口 IP 改写发行区、清标记并写审计', async () => {
    const events: Array<{ type: string; detail?: string }> = []
    const { service } = serviceFor({ '8.8.4.4': 'CN' }, events)
    const account = await pendingAccount(service, 'RebindAlpha')

    const result = service.rebindRegion(account.id, { ipv4: ipv4('8.8.4.4') })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.account?.region?.code).toBe('240e')
    expect(result.account?.region?.name).toBe('中国')
    expect(result.account?.region?.needsReview).toBe(false)
    expect(result.account?.region?.reviewUsed).toBe(true)

    const event = events.find(item => item.type === 'account.region_rebound')
    expect(event).toBeDefined()
    expect(event?.detail).toContain('"from_code":"2e00"')
    expect(event?.detail).toContain('"to_code":"240e"')
    expect(event?.detail).not.toContain('8.8.4.4')
  })

  it('仍然解析失败也消耗掉唯一一次机会', async () => {
    const { service } = serviceFor({})
    const account = await pendingAccount(service, 'RebindBeta')

    const first = service.rebindRegion(account.id, { ipv4: ipv4('8.8.8.8') })
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.account?.region?.code).toBe('2e00')
    expect(first.account?.region?.needsReview).toBe(true)
    expect(first.account?.region?.reviewUsed).toBe(true)

    const second = service.rebindRegion(account.id, { ipv4: ipv4('8.8.8.8') })
    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(second.error).toBe('region_review_used')
  })

  it('已落户账号不允许纠偏，发行区继续与母星坐标一致', async () => {
    const { service } = serviceFor({ '8.8.4.4': 'CN' })
    const account = await pendingAccount(service, 'RebindGamma')
    account.profile = {
      ...(account.profile ?? { bio: '', avatarUrl: '' }),
      spawns: { testUniverse: { universeId: 'testUniverse' } }
    } as typeof account.profile

    const result = service.rebindRegion(account.id, { ipv4: ipv4('8.8.4.4') })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe('region_review_locked')
    expect(account.regionBinding?.regionCode).toBe('2e00')
    expect(account.regionBinding?.reviewReboundAt).toBeUndefined()
  })

  it('非待复核账号没有可纠正的绑定', async () => {
    const { service } = serviceFor({ '8.8.4.4': 'CN' })
    const result = await service.authenticate({
      name: 'RebindDelta',
      password: 'password123',
      registrationIp: { ipv4: ipv4('8.8.4.4') }
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.account.regionBinding?.regionCode).toBe('240e')

    const rebind = service.rebindRegion(result.account.id, { ipv4: ipv4('8.8.4.4') })
    expect(rebind.ok).toBe(false)
    if (rebind.ok) return
    expect(rebind.error).toBe('region_not_pending_review')
  })
})
