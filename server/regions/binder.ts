/**
 * 账号发行区绑定器。
 *
 * 输入是注册请求解析出的可信地址候选；输出是可直接写入账号的 RegionBinding。
 * 绑定过程只读 ServerState.regions 并写入动态分配结果，不读取玩家可修改的资料。
 */
import { createHmac } from 'node:crypto'
import type { ServerState } from '../state'
import type { RegistrationIpInput } from './clientIp'
import type { GeoConfidence, RegionArea, RegionBinding, RegionFallbackReason, RegionRegistry } from './types'
import {
  LISTED_REGION_BY_COUNTRY,
  LISTED_REGION_CODES,
  REGION_AREA_BASE,
  normalizeCountryCode,
  normalizeRegionRegistry
} from './types'
import { regionAreaOfCountry } from './countryAreas'
import type { GeoIpProvider } from './geoip'

export interface RegionResolution {
  code: string
  confidence: GeoConfidence
}

export class RegionBinder {
  private readonly state: ServerState
  private readonly geoIp: GeoIpProvider

  constructor(state: ServerState, geoIp: GeoIpProvider) {
    this.state = state
    this.geoIp = geoIp
    this.state.regions = normalizeRegionRegistry(this.state.regions)
  }

  /** 注册时调用；任何异常输入都返回 `2e00` 回退，不阻断建号。 */
  bind(input?: RegistrationIpInput): RegionBinding {
    const now = Date.now()
    const fallback = (
      reason: RegionFallbackReason,
      family: RegionBinding['ipFamily'],
      address?: string
    ): RegionBinding => ({
      regionCode: '2e00',
      boundAt: now,
      geoDbVersion: this.geoIp.version,
      geoConfidence: 'low',
      fallbackReason: reason,
      ipFamily: family,
      ipHash: this.hashIp(address),
      source: 'registration_ip',
      needsReview: true
    })

    if (!input) {
      return fallback('ipv6_unavailable', 'ipv4')
    }

    // 没有公网地址时，GeoIP 是否加载都不影响回退原因：这是私网/回环请求。
    if (!input.ipv4 && !input.ipv6) {
      return fallback(input.fallbackReason ?? 'private_ip', input.fallback?.family ?? 'ipv4', input.fallback?.ip)
    }

    if (!this.geoIp.ready) {
      const address = input.ipv4 ?? input.ipv6 ?? input.fallback
      return fallback('geo_db_miss', address?.family ?? 'ipv4', address?.ip)
    }

    if (input.ipv4) {
      const country = this.geoIp.lookup(input.ipv4.ip)
      if (country) return this.bindingForCountry(country, input.ipv4.family, input.ipv4.ip)
    }

    // IPv4 无结果或置信度低时，尝试可信 IPv6。
    if (input.ipv6) {
      const country = this.geoIp.lookup(input.ipv6.ip)
      if (country) return this.bindingForCountry(country, input.ipv6.family, input.ipv6.ip)
    }

    if (input.ipv4) {
      return fallback('ipv4_geo_miss', input.ipv4.family, input.ipv4.ip)
    }
    if (input.ipv6) {
      return fallback('geo_db_miss', input.ipv6.family, input.ipv6.ip)
    }
    if (input.fallback) {
      return fallback('private_ip', input.fallback.family, input.fallback.ip)
    }
    return fallback('ipv6_unavailable', 'ipv4')
  }

  /**
   * 注册前预检：返回与正式绑定同源的发行区结果，但不写入账号，也不持久化动态分配。
   * 预检只用于确认页展示；正式注册仍由 `bind()` 重新解析并落库。
   */
  preview(input?: RegistrationIpInput): RegionBinding {
    const saved = this.state.regions
    this.state.regions = structuredClone(normalizeRegionRegistry(saved))
    try {
      return this.bind(input)
    } finally {
      this.state.regions = saved
    }
  }

  private bindingForCountry(country: string, family: RegionBinding['ipFamily'], address: string): RegionBinding {
    const normalizedCountry = normalizeCountryCode(country)
    const resolution = normalizedCountry
      ? this.resolveCountry(normalizedCountry)
      : { code: '2e00', confidence: 'low' as const }

    return {
      regionCode: resolution.code,
      boundAt: Date.now(),
      ...(normalizedCountry ? { registrationCountry: normalizedCountry } : {}),
      geoDbVersion: this.geoIp.version,
      geoConfidence: resolution.confidence,
      fallbackReason: 'none',
      ipFamily: family,
      ipHash: this.hashIp(address),
      source: 'registration_ip',
      needsReview: resolution.code === '2e00'
    }
  }

  /**
   * 国家/地区 → 发行区。已动态分配的国家优先复用，保证“同一国家只使用一个主发行区”；
   * 静态表命中为 high，区域段动态分配为 medium，无法判定为 low。
   */
  resolveCountry(country: string): RegionResolution {
    const registry = this.registry()
    const normalized = normalizeCountryCode(country)
    if (!normalized) return { code: '2e00', confidence: 'low' }

    const assigned = registry.assignments[normalized]
    if (assigned) return { code: assigned, confidence: 'medium' }

    const listed = LISTED_REGION_BY_COUNTRY[normalized]
    if (listed) return { code: listed.code, confidence: 'high' }

    const area = regionAreaOfCountry(normalized) ?? 'other'
    const code = this.allocate(normalized, area)
    if (!code) return { code: '2e00', confidence: 'low' }
    return { code, confidence: 'medium' }
  }

  private registry(): RegionRegistry {
    this.state.regions = normalizeRegionRegistry(this.state.regions)
    return this.state.regions
  }

  /** 在区域段内按顺序找空闲发行区；用尽后启用下一个扩展区域段。 */
  private allocate(country: string, area: RegionArea): string | undefined {
    const registry = this.registry()
    const used = new Set<string>([...LISTED_REGION_CODES, ...Object.values(registry.assignments)])
    const base = REGION_AREA_BASE[area]
    const skipOtherFallback = area === 'other'

    for (let block = 0; ; block += 1) {
      for (let offset = 0; offset < 16; offset += 1) {
        if (skipOtherFallback && block === 0 && offset === 0) continue
        const value = base + block * 16 + offset
        if (value > 0xffff) return undefined
        const code = value.toString(16).padStart(4, '0')
        if (used.has(code)) continue
        registry.assignments[country] = code
        if (!registry.pending.includes(country)) registry.pending.push(country)
        return code
      }
    }
  }

  private hashIp(ip?: string): string {
    const salt = this.state.addressPrefix || 'factory-vue-region-binding'
    return createHmac('sha256', salt)
      .update(ip || 'unknown')
      .digest('hex')
  }
}
