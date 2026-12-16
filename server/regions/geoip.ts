/**
 * GeoIP 国家解析适配层。
 *
 * 使用本地 MaxMind GeoLite2-Country 数据库，注册链路不向第三方发送玩家 IP。
 * 数据库缺失或损坏时可从镜像自动拉取一次（见 `geoipDb.ts`）；仍失败则降级为
 * `NullGeoIp`，由 RegionBinder 统一回退 `2e00`，注册不阻断。
 */
import { existsSync } from 'node:fs'
import maxmind, { type CountryResponse, type Reader } from 'maxmind'
import { GEOIP_STARTUP_TIMEOUT_MS, fetchGeoIpDatabase } from './geoipDb'
import { normalizeCountryCode } from './types'

export interface GeoIpProvider {
  readonly ready: boolean
  /** 例如 `GeoLite2-Country@2026-12-01` 或 `none` */
  readonly version: string
  /** 返回 ISO 3166-1 alpha-2；无结果时 undefined */
  lookup(ip: string): string | undefined
}

/** 数据库来源：无库 / 本地已有 / 启动时自动拉取 */
export type GeoIpSource = 'none' | 'local' | 'downloaded'

export interface GeoIpOpenOptions {
  /** 数据库路径；为空表示未配置 */
  dbPath?: string
  /** 缺失或损坏时是否自动从镜像拉取；默认关闭，由服务入口按环境变量开启 */
  autoFetch?: boolean
  /** 覆盖镜像地址；默认 {@link GEOIP_MIRROR_URL} */
  sourceUrl?: string
  /** 自动拉取超时；默认 {@link GEOIP_STARTUP_TIMEOUT_MS} */
  timeoutMs?: number
  /** 进度日志；测试可注入 */
  log?: (message: string) => void
}

export interface GeoIpOpenResult {
  provider: GeoIpProvider
  warning?: string
  source: GeoIpSource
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

const openDatabase = async (dbPath: string): Promise<GeoIpProvider> => {
  const reader = await maxmind.open<CountryResponse>(dbPath, { cache: { max: 10_000 } })
  return new MaxMindGeoIp(reader)
}

/**
 * 打开本地 GeoLite2-Country.mmdb；失败不抛错，返回可降级的 Provider 与告警文案。
 *
 * `autoFetch` 开启时，文件缺失或损坏会先尝试从镜像拉取（原子落盘、抽样校验），
 * 成功后立即用新库；拉取失败只降级并告警，不影响启动。
 */
export const openGeoIp = async (options: GeoIpOpenOptions = {}): Promise<GeoIpOpenResult> => {
  const log = options.log ?? ((message: string) => console.log(message))
  const dbPath = options.dbPath?.trim()
  if (!dbPath) {
    return {
      provider: new NullGeoIp(),
      source: 'none',
      warning: '未配置 GEOIP_DB_PATH，注册发行区将回退 2e00（geo_db_miss）'
    }
  }

  if (existsSync(dbPath)) {
    try {
      return { provider: await openDatabase(dbPath), source: 'local' }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!options.autoFetch) {
        return {
          provider: new NullGeoIp(),
          source: 'none',
          warning: `GeoIP 数据库加载失败：${message}，注册发行区将回退 2e00（geo_db_miss）`
        }
      }
      log(`[geoip] 本地数据库不可用（${message}），尝试重新拉取`)
    }
  } else if (!options.autoFetch) {
    return {
      provider: new NullGeoIp(),
      source: 'none',
      warning: `GeoIP 数据库不存在：${dbPath}，注册发行区将回退 2e00（geo_db_miss）`
    }
  }

  log(`[geoip] 缺少可用数据库，正在自动拉取（${options.sourceUrl ?? '默认镜像'}）`)
  try {
    const fetched = await fetchGeoIpDatabase({
      out: dbPath,
      url: options.sourceUrl,
      timeoutMs: options.timeoutMs ?? GEOIP_STARTUP_TIMEOUT_MS
    })
    // 下载路径已抽样校验；这里再打开一次是为了拿到正式 Reader（校验用缓存很小）
    const provider = await openDatabase(dbPath)
    log(`[geoip] 自动拉取完成：${fetched.version}（${fetched.bytes} 字节，sha256 ${fetched.sha256}）`)
    return { provider, source: 'downloaded' }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      provider: new NullGeoIp(),
      source: 'none',
      warning: `GeoIP 自动拉取失败：${message}，注册发行区将回退 2e00（geo_db_miss）`
    }
  }
}
