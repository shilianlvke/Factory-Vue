/**
 * GeoIP 数据库获取 / 校验。
 *
 * 服务端用 MaxMind GeoLite2-Country 本地库解析注册 IP 的国家/地区，库缺失时发行区回退 `2e00`。
 * 仓库不附带数据库，本脚本从 npm 镜像包（jsDelivr 上的 `geolite2-country`）直接下载，无需 MaxMind 账号：
 *
 *   pnpm geoip:update           # 下载并覆盖 data/GeoLite2-Country.mmdb
 *   pnpm geoip:update --check   # 只校验现有库（CI / 启动前自检）
 *   pnpm geoip:update --out D:\data\GeoLite2-Country.mmdb --url https://.../GeoLite2-Country.mmdb.gz
 *
 * 使用 GeoLite2 数据需遵守 MaxMind 的许可与署名要求，见 `.codex/项目文档/开发指南/来源许可与法律声明.md`。
 */
import { createHash } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import maxmind, { type CountryResponse } from 'maxmind'

const DEFAULT_URL = 'https://cdn.jsdelivr.net/npm/geolite2-country@1.0.6/GeoLite2-Country.mmdb.gz'
const DEFAULT_OUT = 'data/GeoLite2-Country.mmdb'
const DOWNLOAD_TIMEOUT_MS = 60_000

/** 抽样校验：只用于确认库能读且国家判定合理，不参与绑定逻辑 */
const SAMPLES: ReadonlyArray<{ ip: string; expect: string; label: string }> = [
  { ip: '114.114.114.114', expect: 'CN', label: '中国' },
  { ip: '8.8.8.8', expect: 'US', label: '美国' },
  { ip: '133.11.0.1', expect: 'JP', label: '日本' }
]

interface Options {
  out: string
  url: string
  check: boolean
  force: boolean
}

const usage = (): string =>
  [
    '用法：pnpm geoip:update [--check] [--force] [--out <path>] [--url <gz-url>]',
    '',
    '  --check      只校验已有数据库，不下载',
    '  --force      即使本地文件已存在也重新下载',
    `  --out <p>    输出路径，默认 ${DEFAULT_OUT}`,
    `  --url <u>    gzip 压缩的 mmdb 地址，默认 ${DEFAULT_URL}`
  ].join('\n')

const parseArgs = (argv: readonly string[]): Options => {
  const options: Options = { out: DEFAULT_OUT, url: DEFAULT_URL, check: false, force: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      console.log(usage())
      process.exit(0)
    } else if (arg === '--check') {
      options.check = true
    } else if (arg === '--force') {
      options.force = true
    } else if (arg === '--out' || arg === '--url') {
      const value = argv[index + 1]
      if (!value) throw new Error(`${arg} 缺少参数值`)
      if (arg === '--out') options.out = value
      else options.url = value
      index += 1
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }
  return options
}

const describeDb = (reader: { metadata?: { databaseType?: string; buildEpoch?: Date } }): string => {
  const builtAt = reader.metadata?.buildEpoch
  const date = builtAt instanceof Date && !Number.isNaN(builtAt.getTime()) ? builtAt.toISOString().slice(0, 10) : 'unknown'
  return `${reader.metadata?.databaseType || 'GeoLite2-Country'}@${date}`
}

/** 打开并抽样校验；抛错即视为库不可用。 */
const verifyDatabase = async (file: string): Promise<{ version: string; samples: string[] }> => {
  const reader = await maxmind.open<CountryResponse>(file, { cache: { max: 64 } })
  const samples: string[] = []
  for (const sample of SAMPLES) {
    const country = reader.get(sample.ip)?.country?.iso_code ?? '??'
    samples.push(`${sample.ip} → ${country}（预期 ${sample.expect} ${sample.label}）`)
  }
  return { version: describeDb(reader), samples }
}

const download = async (url: string): Promise<Uint8Array> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`下载失败：HTTP ${response.status} ${response.statusText}`)
  const buffer = new Uint8Array(await response.arrayBuffer())
  if (buffer.byteLength === 0) throw new Error('下载到的文件为空')
  return buffer
}

const main = async (): Promise<number> => {
  const options = parseArgs(process.argv.slice(2))
  const out = resolve(options.out)

  if (options.check) {
    try {
      const { version, samples } = await verifyDatabase(out)
      console.log(`[geoip] 校验通过：${out}`)
      console.log(`[geoip] 版本：${version}`)
      for (const line of samples) console.log(`[geoip] ${line}`)
      return 0
    } catch (error) {
      console.error(`[geoip] 校验失败：${out}`)
      console.error(`[geoip] ${(error as Error).message}`)
      return 1
    }
  }

  if (!options.force) {
    try {
      const { version } = await verifyDatabase(out)
      console.log(`[geoip] 已存在可用数据库，跳过下载：${out}（${version}）`)
      console.log('[geoip] 需要更新请加 --force')
      return 0
    } catch {
      // 不存在或损坏，继续下载覆盖
    }
  }

  console.log(`[geoip] 下载 ${options.url}`)
  const raw = await download(options.url)
  const gzip = raw[0] === 0x1f && raw[1] === 0x8b
  const mmdb = gzip ? new Uint8Array(gunzipSync(raw)) : raw
  const sha256 = createHash('sha256').update(mmdb).digest('hex')

  const temp = `${out}.download`
  await mkdir(dirname(out), { recursive: true })
  await writeFile(temp, mmdb)
  try {
    const { version, samples } = await verifyDatabase(temp)
    await rename(temp, out)
    console.log(`[geoip] 已写入 ${out}（${mmdb.byteLength} 字节）`)
    console.log(`[geoip] 版本：${version}`)
    console.log(`[geoip] sha256：${sha256}`)
    for (const line of samples) console.log(`[geoip] ${line}`)
    console.log('[geoip] 重启服务后生效；已绑定账号不会重算，待复核账号可在指挥甲板纠偏一次')
    return 0
  } catch (error) {
    await rm(temp, { force: true })
    console.error(`[geoip] 下载的数据库不可用：${(error as Error).message}`)
    return 1
  }
}

main()
  .then(code => process.exit(code))
  .catch(error => {
    console.error(`[geoip] ${(error as Error).message}`)
    console.error(usage())
    process.exit(1)
  })
