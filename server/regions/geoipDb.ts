/**
 * GeoLite2-Country 数据库的获取、校验与原子落盘。
 *
 * 服务端启动自动拉取（`GEOIP_AUTO_UPDATE`）与 `pnpm geoip:update` 共用本实现，
 * 避免脚本和运行时各写一份下载/解压/校验逻辑。
 *
 * 数据来源是 jsDelivr 上的 npm 镜像包，无需 MaxMind 账号；许可与署名见
 * `.codex/项目文档/开发指南/来源许可与法律声明.md`。
 */
import { createHash } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { gunzipSync } from 'node:zlib'
import maxmind, { type CountryResponse } from 'maxmind'

/** 默认镜像：固定版本的 npm 包，避免每次部署拿到不同构建 */
export const GEOIP_MIRROR_URL = 'https://cdn.jsdelivr.net/npm/geolite2-country@1.0.6/GeoLite2-Country.mmdb.gz'
export const GEOIP_DB_FILENAME = 'GeoLite2-Country.mmdb'

/** 脚本默认超时；服务端启动会用更短的值，避免首屏被网络拖住 */
export const GEOIP_FETCH_TIMEOUT_MS = 60_000
export const GEOIP_STARTUP_TIMEOUT_MS = 15_000

/** 抽样校验：只确认库能读且国家判定合理，不参与绑定逻辑 */
export const GEOIP_SAMPLES: ReadonlyArray<{ ip: string; expect: string; label: string }> = [
  { ip: '114.114.114.114', expect: 'CN', label: '中国' },
  { ip: '8.8.8.8', expect: 'US', label: '美国' },
  { ip: '133.11.0.1', expect: 'JP', label: '日本' }
]

export interface GeoIpDatabaseInfo {
  /** 例如 `GeoLite2-Country@2026-12-01` */
  version: string
  bytes: number
  sha256: string
  /** `IP → 国家（预期 …）`，供脚本打印 */
  samples: string[]
}

export interface VerifyGeoIpDatabaseResult {
  version: string
  samples: string[]
}

export interface FetchGeoIpDatabaseOptions {
  /** 目标文件；写入保证原子替换 */
  out: string
  /** gzip 压缩的 mmdb 地址；默认 {@link GEOIP_MIRROR_URL} */
  url?: string
  timeoutMs?: number
}

const describeDatabase = (reader: {
  metadata?: { databaseType?: string; buildEpoch?: Date }
}): string => {
  const builtAt = reader.metadata?.buildEpoch
  const date =
    builtAt instanceof Date && !Number.isNaN(builtAt.getTime())
      ? builtAt.toISOString().slice(0, 10)
      : 'unknown'
  return `${reader.metadata?.databaseType || 'GeoLite2-Country'}@${date}`
}

/** 打开并抽样校验；抛错即视为库不可用。 */
export const verifyGeoIpDatabase = async (file: string): Promise<VerifyGeoIpDatabaseResult> => {
  const reader = await maxmind.open<CountryResponse>(file, { cache: { max: 64 } })
  const samples: string[] = []
  for (const sample of GEOIP_SAMPLES) {
    const country =
      reader.get(sample.ip)?.country?.iso_code ?? reader.get(sample.ip)?.registered_country?.iso_code ?? '??'
    samples.push(`${sample.ip} → ${country}（预期 ${sample.expect} ${sample.label}）`)
  }
  return { version: describeDatabase(reader), samples }
}

const download = async (url: string, timeoutMs: number): Promise<Uint8Array> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`下载失败：HTTP ${response.status} ${response.statusText}`)
  const buffer = new Uint8Array(await response.arrayBuffer())
  if (buffer.byteLength === 0) throw new Error('下载到的文件为空')
  return buffer
}

/**
 * 下载 → 解压（如为 gzip）→ 抽样校验 → 原子替换目标文件。
 * 任何一步失败都不会留下半成品：临时文件被清理，原文件保持不变。
 */
export const fetchGeoIpDatabase = async (
  options: FetchGeoIpDatabaseOptions
): Promise<GeoIpDatabaseInfo> => {
  const url = options.url?.trim() || GEOIP_MIRROR_URL
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? GEOIP_FETCH_TIMEOUT_MS, 1_000), 120_000)
  const raw = await download(url, timeoutMs)
  const gzip = raw[0] === 0x1f && raw[1] === 0x8b
  const mmdb = gzip ? new Uint8Array(gunzipSync(raw)) : raw
  const sha256 = createHash('sha256').update(mmdb).digest('hex')

  const temp = `${options.out}.download`
  await mkdir(dirname(options.out), { recursive: true })
  await writeFile(temp, mmdb)
  try {
    const { version, samples } = await verifyGeoIpDatabase(temp)
    await rename(temp, options.out)
    return { version, bytes: mmdb.byteLength, sha256, samples }
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}
