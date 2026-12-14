/**
 * GeoIP 国家解析适配层。
 *
 * 使用本地 MaxMind GeoLite2-Country 数据库，注册链路不向第三方发送玩家 IP。
 * 数据库缺失或损坏时降级为 `NullGeoIp`，由 RegionBinder 统一回退 `2e00`。
 */
import { existsSync } from 'node:fs'
import maxmind, { type CountryResponse, type Reader } from 'maxmind'
import { normalizeCountryCode } from './types'

export interface GeoIpProvider {
  readonly ready: boolean
  /** 例如 `GeoLite2-Country@2026-12-01` 或 `none` */
  readonly version: string
  /** 返回 ISO 3166-1 alpha-2；无结果时 undefined */
  lookup(ip: string): string | undefined
}

export interface GeoIpOpenOptions {
  /** 数据库路径；为空表示未配置 */
  dbPath?: string
}

export interface GeoIpOpenResult {
  provider: GeoIpProvider
  warning?: string
}

class NullGeoIp implements GeoIpProvider {
  readonly ready = false
  readonly version = 'none'

  lookup(): undefined {
    return undefined
  }
}

class MaxMindGeoIp implements GeoIpProvider {
  readonly ready = true
  readonly version: string

  private readonly reader: Reader<CountryResponse>

  constructor(reader: Reader<CountryResponse>) {
    this.reader = reader
    const builtAt = reader.metadata?.buildEpoch
    const date =
      builtAt instanceof Date && !Number.isNaN(builtAt.getTime()) ? builtAt.toISOString().slice(0, 10) : 'unknown'
    const databaseType = reader.metadata?.databaseType || 'GeoLite2-Country'
    this.version = `${databaseType}@${date}`
  }

  lookup(ip: string): string | undefined {
    try {
      const result = this.reader.get(ip)
      if (!result) return undefined
      return normalizeCountryCode(result.country?.iso_code ?? result.registered_country?.iso_code)
    } catch {
      return undefined
    }
  }
}

export const nullGeoIp = (): GeoIpProvider => new NullGeoIp()

/** 打开本地 GeoLite2-Country.mmdb；失败不抛错，返回可降级的 Provider 与告警文案。 */
export const openGeoIp = async (options: GeoIpOpenOptions = {}): Promise<GeoIpOpenResult> => {
  const dbPath = options.dbPath?.trim()
  if (!dbPath) {
    return {
      provider: new NullGeoIp(),
      warning: '未配置 GEOIP_DB_PATH，注册发行区将回退 2e00（geo_db_miss）'
    }
  }
  if (!existsSync(dbPath)) {
    return {
      provider: new NullGeoIp(),
      warning: `GeoIP 数据库不存在：${dbPath}，注册发行区将回退 2e00（geo_db_miss）`
    }
  }
  try {
    const reader = await maxmind.open<CountryResponse>(dbPath, { cache: { max: 10_000 } })
    return { provider: new MaxMindGeoIp(reader) }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      provider: new NullGeoIp(),
      warning: `GeoIP 数据库加载失败：${message}，注册发行区将回退 2e00（geo_db_miss）`
    }
  }
}
