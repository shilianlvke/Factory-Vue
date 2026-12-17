/**
 * 发行区（16 位注册坐标第一段）的类型、静态映射与持久化规范化。
 *
 * 规则见 `.codex/归档/发行区与邀请码.md`（历史设计）与 `.codex/项目文档/运维/账号与后台.md`：注册时按 IP 快照绑定账号发行区，账号级不变，所有宇宙共用，玩家不可更改；
 * 唯一例外是 `2e00` 待复核账号在落户前的一次「纠偏」（见 RegionBinding.reviewReboundAt）。
 *
 * 这里是纯数据与校验层，不依赖 ServerState。
 */

/** 发行区所属的地理区域段；每个区域段有 16 个发行区。 */
export type RegionArea = 'apac' | 'north-america' | 'latin-america' | 'europe' | 'africa' | 'other'

export type GeoConfidence = 'high' | 'medium' | 'low'

export type RegionFallbackReason =
  | 'none'
  | 'ipv4_geo_miss'
  | 'private_ip'
  | 'geo_db_miss'
  | 'ipv6_unavailable'
  | 'proxy_no_forwarded'

export type RegionIpFamily = 'ipv4' | 'ipv6' | 'ipv4_mapped_ipv6'

export type RegionBindingSource = 'registration_ip'

/** 账号上的发行区绑定记录；字段语义对应计划第 3 节。 */
export interface RegionBinding {
  /** 16 位发行区，例如 `240e`；无法判定时为 `2e00` */
  regionCode: string
  boundAt: number
  /** GeoIP 返回的国家/地区代码；未知时省略 */
  registrationCountry?: string
  /** 使用的 GeoIP 库版本，例如 `GeoLite2-Country@2026-12-01` */
  geoDbVersion: string
  geoConfidence: GeoConfidence
  fallbackReason: RegionFallbackReason
  ipFamily: RegionIpFamily
  /** 加盐哈希，用于风控与审计；不保存原始 IP */
  ipHash: string
  source: RegionBindingSource
  /** `2e00` 回退账号标记为待运营复核 */
  needsReview?: boolean
  /**
   * 待复核账号用过「纠偏」的时间；存在即表示这一次机会已消耗。
   *
   * 纠偏只在账号尚未落户时有意义：发行区是坐标第一段，一旦写入母星坐标就不能再改。
   */
  reviewReboundAt?: number
}

/**
 * 动态分配的发行区表。
 *
 * 静态国家表固定在代码里；表外国家按区域段顺序分配，分配结果写入这里，
 * 保证同一国家始终使用同一个主发行区。`pending` 是待补充到静态表的清单。
 */
export interface RegionRegistry {
  /** 国家/地区代码 → 已分配的发行区 */
  assignments: Record<string, string>
  /** 已动态分配、等待补充到静态表的国家/地区 */
  pending: string[]
}

export const REGION_AREA_BASE: Record<RegionArea, number> = {
  apac: 0x2400,
  'north-america': 0x2600,
  'latin-america': 0x2800,
  europe: 0x2a00,
  africa: 0x2c00,
  other: 0x2e00
}

export const REGION_AREA_LABEL: Record<RegionArea, string> = {
  apac: '亚太',
  'north-america': '北美',
  'latin-america': '拉美',
  europe: '欧洲',
  africa: '非洲',
  other: '其他'
}

/** 已审核通过的静态国家/地区映射；港澳台归入中国发行区。 */
export const LISTED_REGIONS: ReadonlyArray<{
  country: string
  code: string
  name: string
}> = [
  { country: 'CN', code: '240e', name: '中国' },
  { country: 'HK', code: '240e', name: '中国香港' },
  { country: 'MO', code: '240e', name: '中国澳门' },
  { country: 'TW', code: '240e', name: '中国台湾' },
  { country: 'JP', code: '2400', name: '日本' },
  { country: 'KR', code: '2401', name: '韩国' },
  { country: 'IN', code: '2402', name: '印度' },
  { country: 'SG', code: '2403', name: '新加坡' },
  { country: 'AU', code: '2404', name: '澳大利亚' },
  { country: 'ID', code: '2405', name: '印度尼西亚' },
  { country: 'VN', code: '2406', name: '越南' },
  { country: 'US', code: '2600', name: '美国' },
  { country: 'CA', code: '2601', name: '加拿大' },
  { country: 'MX', code: '2602', name: '墨西哥' },
  { country: 'BR', code: '2800', name: '巴西' },
  { country: 'AR', code: '2801', name: '阿根廷' },
  { country: 'CL', code: '2802', name: '智利' },
  { country: 'CO', code: '2803', name: '哥伦比亚' },
  { country: 'PE', code: '2804', name: '秘鲁' },
  { country: 'GB', code: '2a00', name: '英国' },
  { country: 'DE', code: '2a01', name: '德国' },
  { country: 'FR', code: '2a02', name: '法国' },
  { country: 'RU', code: '2a03', name: '俄罗斯' },
  { country: 'IT', code: '2a04', name: '意大利' },
  { country: 'ES', code: '2a05', name: '西班牙' },
  { country: 'NL', code: '2a06', name: '荷兰' },
  { country: 'PL', code: '2a07', name: '波兰' },
  { country: 'ZA', code: '2c00', name: '南非' },
  { country: 'NG', code: '2c01', name: '尼日利亚' },
  { country: 'EG', code: '2c02', name: '埃及' },
  { country: 'KE', code: '2c03', name: '肯尼亚' }
]

export const LISTED_REGION_BY_COUNTRY: Readonly<Record<string, { code: string; name: string }>> = Object.fromEntries(
  LISTED_REGIONS.map(item => [item.country, { code: item.code, name: item.name }])
)

export const LISTED_REGION_CODES: ReadonlySet<string> = new Set(LISTED_REGIONS.map(item => item.code))

const regionNames: Record<string, string> = { '2e00': '其他' }
for (const item of LISTED_REGIONS) {
  // 同一个发行区可能对应多个地区（如港澳台），显示名取首个主名称。
  if (!regionNames[item.code]) regionNames[item.code] = item.name
}
export const REGION_NAMES: Readonly<Record<string, string>> = Object.freeze(regionNames)

const REGION_CODE_RE = /^[0-9a-f]{4}$/
const COUNTRY_RE = /^[A-Z]{2}$/
const IP_HASH_RE = /^[0-9a-f]{64}$/

export const isRegionCode = (value: unknown): value is string =>
  typeof value === 'string' && REGION_CODE_RE.test(value) && value !== '0000' && value !== 'ffff'

export const normalizeCountryCode = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const code = value.trim().toUpperCase()
  return COUNTRY_RE.test(code) ? code : undefined
}

export const regionDisplayName = (code: string, fallback?: string): string =>
  REGION_NAMES[code] ?? fallback ?? '未命名发行区'

export const createRegionRegistry = (): RegionRegistry => ({ assignments: {}, pending: [] })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** 加载/迁移时的幂等规范化：丢弃非法映射与重复占用的发行区。 */
export const normalizeRegionRegistry = (raw: unknown): RegionRegistry => {
  const registry = createRegionRegistry()
  if (!isRecord(raw)) return registry

  const assignments = isRecord(raw.assignments) ? raw.assignments : {}
  // 2e00 是“无法判定”的回退码，静态表与动态分配都不能占用。
  const usedCodes = new Set<string>(['2e00', ...LISTED_REGION_CODES])
  for (const [rawCountry, rawCode] of Object.entries(assignments)) {
    const country = normalizeCountryCode(rawCountry)
    const code = typeof rawCode === 'string' ? rawCode.trim().toLowerCase() : ''
    if (!country || !isRegionCode(code) || usedCodes.has(code)) continue
    registry.assignments[country] = code
    usedCodes.add(code)
  }

  const pending = Array.isArray(raw.pending) ? raw.pending : []
  const seen = new Set<string>()
  for (const item of pending) {
    const country = normalizeCountryCode(item)
    if (!country || seen.has(country) || LISTED_REGION_BY_COUNTRY[country]) continue
    seen.add(country)
    registry.pending.push(country)
  }
  return registry
}

const REGION_FALLBACK_REASONS: ReadonlySet<string> = new Set([
  'none',
  'ipv4_geo_miss',
  'private_ip',
  'geo_db_miss',
  'ipv6_unavailable',
  'proxy_no_forwarded'
])
const REGION_CONFIDENCES: ReadonlySet<string> = new Set(['high', 'medium', 'low'])
const REGION_IP_FAMILIES: ReadonlySet<string> = new Set(['ipv4', 'ipv6', 'ipv4_mapped_ipv6'])

/** 账号读取时的绑定规范化；非法记录直接丢弃，由后续注册/运营流程重新处理。 */
export const normalizeRegionBinding = (raw: unknown): RegionBinding | undefined => {
  if (!isRecord(raw)) return undefined
  const code = typeof raw.regionCode === 'string' ? raw.regionCode.trim().toLowerCase() : ''
  if (!isRegionCode(code)) return undefined
  const ipHash = typeof raw.ipHash === 'string' ? raw.ipHash.trim().toLowerCase() : ''
  if (!IP_HASH_RE.test(ipHash)) return undefined

  const country = normalizeCountryCode(raw.registrationCountry)
  const geoDbVersion =
    typeof raw.geoDbVersion === 'string' && raw.geoDbVersion.trim() ? raw.geoDbVersion.trim().slice(0, 64) : 'unknown'
  const geoConfidence =
    typeof raw.geoConfidence === 'string' && REGION_CONFIDENCES.has(raw.geoConfidence)
      ? (raw.geoConfidence as GeoConfidence)
      : 'low'
  const fallbackReason =
    typeof raw.fallbackReason === 'string' && REGION_FALLBACK_REASONS.has(raw.fallbackReason)
      ? (raw.fallbackReason as RegionFallbackReason)
      : 'geo_db_miss'
  const ipFamily =
    typeof raw.ipFamily === 'string' && REGION_IP_FAMILIES.has(raw.ipFamily) ? (raw.ipFamily as RegionIpFamily) : 'ipv4'
  const reviewReboundAt =
    typeof raw.reviewReboundAt === 'number' && Number.isFinite(raw.reviewReboundAt) && raw.reviewReboundAt > 0
      ? raw.reviewReboundAt
      : undefined

  return {
    regionCode: code,
    boundAt:
      typeof raw.boundAt === 'number' && Number.isFinite(raw.boundAt) && raw.boundAt > 0 ? raw.boundAt : Date.now(),
    ...(country ? { registrationCountry: country } : {}),
    geoDbVersion,
    geoConfidence,
    fallbackReason,
    ipFamily,
    ipHash,
    source: 'registration_ip',
    needsReview: code === '2e00',
    ...(reviewReboundAt ? { reviewReboundAt } : {})
  }
}
