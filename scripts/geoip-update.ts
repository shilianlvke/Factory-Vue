/**
 * GeoIP 数据库获取 / 校验。
 *
 * 服务端用 MaxMind GeoLite2-Country 本地库解析注册 IP 的国家/地区，库缺失时发行区回退 `2e00`。
 * 仓库不附带数据库。服务端启动时已默认自动拉取（`GEOIP_AUTO_UPDATE=0` 可关），本脚本用于
 * 预置、离线校验或强制更新：
 *
 *   pnpm geoip:update           # 下载并覆盖 data/GeoLite2-Country.mmdb
 *   pnpm geoip:update --check   # 只校验现有库（CI / 启动前自检）
 *   pnpm geoip:update --out D:\data\GeoLite2-Country.mmdb --url https://.../GeoLite2-Country.mmdb.gz
 *
 * 下载、解压、校验与原子替换复用 `server/regions/geoipDb.ts`，与运行时自动拉取同一实现。
 * 使用 GeoLite2 数据需遵守 MaxMind 的许可与署名要求，见 `.codex/项目文档/开发指南/来源许可与法律声明.md`。
 */
import { resolve } from 'node:path'
import { GEOIP_DB_FILENAME, GEOIP_MIRROR_URL, fetchGeoIpDatabase, verifyGeoIpDatabase } from '../server/regions/geoipDb.ts'

const DEFAULT_OUT = `data/${GEOIP_DB_FILENAME}`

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
    `  --url <u>    gzip 压缩的 mmdb 地址，默认 ${GEOIP_MIRROR_URL}`
  ].join('\n')

const parseArgs = (argv: readonly string[]): Options => {
  const options: Options = { out: DEFAULT_OUT, url: GEOIP_MIRROR_URL, check: false, force: false }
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

const main = async (): Promise<number> => {
  const options = parseArgs(process.argv.slice(2))
  const out = resolve(options.out)

  if (options.check) {
    try {
      const { version, samples } = await verifyGeoIpDatabase(out)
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
      const { version } = await verifyGeoIpDatabase(out)
      console.log(`[geoip] 已存在可用数据库，跳过下载：${out}（${version}）`)
      console.log('[geoip] 需要更新请加 --force')
      return 0
    } catch {
      // 不存在或损坏，继续下载覆盖
    }
  }

  console.log(`[geoip] 下载 ${options.url}`)
  try {
    const { version, bytes, sha256, samples } = await fetchGeoIpDatabase({
      out,
      url: options.url
    })
    console.log(`[geoip] 已写入 ${out}（${bytes} 字节）`)
    console.log(`[geoip] 版本：${version}`)
    console.log(`[geoip] sha256：${sha256}`)
    for (const line of samples) console.log(`[geoip] ${line}`)
    console.log('[geoip] 重启服务后生效；已绑定账号不会重算，待复核账号可在指挥甲板纠偏一次')
    return 0
  } catch (error) {
    console.error(`[geoip] 数据库不可用：${(error as Error).message}`)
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
