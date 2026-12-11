/**
 * 模组分发：把 mods/ 目录打包成可下载 zip，生成带哈希（可选签名）的清单。
 *
 * 客户端以 `/api/mods/manifest` 为准同步；zip 的 SHA-256 由客户端下载后复核，
 * 再走与手动导入完全相同的 IndexedDB 安装与内容校验流程。
 *
 * 签名策略（P-25 待业务确认）：
 * - 默认不签名，只保证传输完整性；
 * - 设置 FACTORY_MOD_SIGNING_KEY（base64url PKCS#8 Ed25519 私钥）后对清单签名，
 *   并随响应下发公钥。公钥与签名同源，只能证明“清单未被中间人替换”，
 *   真正的信任锚仍需后续密钥固定/官方 allowlist。
 */
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { zipSync } from 'fflate'
import type { ContentHandshake } from '@/core/protocol'
import type { PluginManifest } from '@/plugins/schema'
import type { ContentPackManifest } from '@/content/runtime'

const MAX_PACKAGE_BYTES = 32 * 1024 * 1024
const MAX_PACKAGE_FILES = 512
const CACHE_TTL_MS = 5000
const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

export interface ModPackageInfo {
  id: string
  name: string
  version: string
  kind: 'content' | 'plugin'
  dirName: string
  fileName: string
  /** zip 的 SHA-256（十六进制） */
  sha256: string
  bytes: number
  /** 服务端 pin 的版本；null 表示未 pin */
  pinnedTo?: string
  /** 目录版本与 pin 不一致：不下发该包，等待管理员处理 */
  pinMismatch?: boolean
}

export interface ModManifestSignature {
  algorithm: 'ed25519'
  keyId: string
  publicKey: string
  value: string
}

export interface ModDistributionPlugin {
  id: string
  version: string
  codeHash: string
}

export interface ModDistributionManifest {
  generatedAt: number
  content: ContentHandshake
  plugins: { simHash: string; uiHash: string; items: ModDistributionPlugin[] }
  packages: ModPackageInfo[]
  warnings: string[]
  signature?: ModManifestSignature
}

interface CachedPackage {
  at: number
  zip: Uint8Array
  sha256: string
  info: Omit<ModPackageInfo, 'pinnedTo' | 'pinMismatch'>
}

const cache = new Map<string, CachedPackage>()

const sha256hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

function walkFiles(root: string, dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (out.length > MAX_PACKAGE_FILES) return
    if (name.startsWith('.') || name === 'node_modules') continue
    const path = join(dir, name)
    const stat = statSync(path)
    if (stat.isDirectory()) walkFiles(root, path, out)
    else if (stat.isFile()) out.push(relative(root, path).split(sep).join('/'))
  }
}

/** 读取模组目录的元信息；坏包跳过，不影响其他包分发。 */
function readPackageMeta(dirName: string, dir: string): Omit<ModPackageInfo, 'sha256' | 'bytes' | 'fileName'> | null {
  const packPath = join(dir, 'pack.json')
  const pluginPath = join(dir, 'manifest.json')
  let pack: ContentPackManifest | null = null
  let plugin: PluginManifest | null = null
  if (existsSync(packPath)) {
    try {
      pack = readJson<ContentPackManifest>(packPath)
    } catch {
      return null
    }
  }
  if (existsSync(pluginPath)) {
    try {
      plugin = readJson<PluginManifest>(pluginPath)
    } catch {
      return null
    }
  }
  if (!pack && !plugin) return null
  const id = plugin?.id || pack?.id || ''
  const version = plugin?.version || pack?.version || '0.0.0'
  if (!SAFE_ID.test(id)) return null
  return {
    id,
    name: plugin?.name || pack?.name || id,
    version,
    kind: plugin ? 'plugin' : 'content',
    dirName
  }
}

function buildPackage(dirName: string, dir: string): CachedPackage | null {
  const cached = cache.get(dirName)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached
  const meta = readPackageMeta(dirName, dir)
  if (!meta) return null
  const files: string[] = []
  walkFiles(dir, dir, files)
  files.sort()
  if (files.length === 0 || files.length > MAX_PACKAGE_FILES) return null
  const entries: Record<string, Uint8Array> = {}
  let total = 0
  for (const rel of files) {
    const bytes = new Uint8Array(readFileSync(join(dir, rel)))
    total += bytes.byteLength
    if (total > MAX_PACKAGE_BYTES) return null
    entries[rel] = bytes
  }
  // zip 头里的 mtime 必须固定，否则每次重建都会得到不同字节与 SHA-256，
  // 导致客户端拿到的清单哈希和下载包哈希永远对不上。
  const zip = zipSync(entries, { level: 6, mtime: 315532800000 })
  if (zip.byteLength > MAX_PACKAGE_BYTES) return null
  const sha256 = sha256hex(zip)
  const result: CachedPackage = {
    at: Date.now(),
    zip,
    sha256,
    info: {
      ...meta,
      fileName: `${meta.id}-${meta.version}.zip`,
      sha256,
      bytes: zip.byteLength
    }
  }
  cache.set(dirName, result)
  return result
}

/** 清空内存缓存；管理员上传/启用/回滚后调用，让清单立即反映磁盘。 */
export const invalidateModPackageCache = (): void => cache.clear()

/** 读取 `data/mod-pins.json`；文件不存在或损坏时返回空表。 */
export const readModPins = (dataDir: string): Record<string, string> => {
  const file = join(dataDir, 'mod-pins.json')
  if (!existsSync(file)) return {}
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const [id, version] of Object.entries(parsed as Record<string, unknown>)) {
      if (SAFE_ID.test(id) && typeof version === 'string' && version.length > 0) out[id] = version
    }
    return out
  } catch {
    return {}
  }
}

export const findModPackage = (contentDir: string, id: string): { info: ModPackageInfo; zip: Uint8Array } | null => {
  if (!SAFE_ID.test(id)) return null
  if (!existsSync(contentDir)) return null
  for (const dirName of readdirSync(contentDir)) {
    const dir = join(contentDir, dirName)
    if (!statSync(dir).isDirectory()) continue
    const built = buildPackage(dirName, dir)
    if (!built || built.info.id !== id) continue
    return {
      info: {
        ...built.info,
        bytes: built.zip.byteLength
      },
      zip: built.zip
    }
  }
  return null
}

const signingKey = (): { keyId: string; privateKey: ReturnType<typeof createPrivateKey>; publicKey: string } | null => {
  const raw = process.env.FACTORY_MOD_SIGNING_KEY?.trim()
  if (!raw) return null
  try {
    const privateKey = createPrivateKey({
      key: Buffer.from(raw, 'base64url'),
      format: 'der',
      type: 'pkcs8'
    })
    const publicKey = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64url')
    return { keyId: process.env.FACTORY_MOD_KEY_ID?.trim() || 'default', privateKey, publicKey }
  } catch (error) {
    console.warn('[mods] FACTORY_MOD_SIGNING_KEY 非法，清单将不签名', error)
    return null
  }
}

/**
 * 生成分发清单。
 *
 * @param contentDir 模组根目录（与启动加载一致）
 * @param dataDir 数据目录，用于读取 pin
 * @param content 当前内容握手信息
 */
export const buildModManifest = (input: {
  contentDir: string
  dataDir: string
  content: ContentHandshake
  plugins?: ModDistributionPlugin[]
  simHash?: string
  uiHash?: string
}): ModDistributionManifest => {
  const pins = readModPins(input.dataDir)
  const packages: ModPackageInfo[] = []
  const warnings: string[] = []
  if (existsSync(input.contentDir)) {
    for (const dirName of readdirSync(input.contentDir).sort()) {
      const dir = join(input.contentDir, dirName)
      if (!statSync(dir).isDirectory()) continue
      const built = buildPackage(dirName, dir)
      if (!built) continue
      const pinnedTo = pins[built.info.id]
      const pinMismatch = Boolean(pinnedTo && pinnedTo !== built.info.version)
      if (pinMismatch) {
        warnings.push(`${built.info.id}@${built.info.version} 与 pin ${pinnedTo} 不一致，已停止分发`)
        continue
      }
      packages.push({ ...built.info, pinnedTo, pinMismatch })
    }
  }
  const manifest: ModDistributionManifest = {
    generatedAt: Date.now(),
    content: input.content,
    plugins: {
      simHash: input.simHash ?? '',
      uiHash: input.uiHash ?? '',
      items: (input.plugins ?? []).map(item => ({ id: item.id, version: item.version, codeHash: item.codeHash }))
    },
    packages,
    warnings
  }
  const key = signingKey()
  if (key) {
    const payload = JSON.stringify({
      content: manifest.content,
      plugins: manifest.plugins,
      packages: manifest.packages
    })
    manifest.signature = {
      algorithm: 'ed25519',
      keyId: key.keyId,
      publicKey: key.publicKey,
      value: sign(null, Buffer.from(payload, 'utf8'), key.privateKey).toString('base64url')
    }
  }
  return manifest
}

/** 校验下载 id 与可选的版本参数，供路由层复用。 */
export const normalizeModDownload = (
  contentDir: string,
  id: string,
  version?: string
): { ok: true; info: ModPackageInfo; zip: Uint8Array } | { ok: false; error: 'invalid_id' | 'not_found' } => {
  if (!SAFE_ID.test(id)) return { ok: false, error: 'invalid_id' }
  const found = findModPackage(contentDir, id)
  if (!found) return { ok: false, error: 'not_found' }
  if (version && version !== found.info.version) return { ok: false, error: 'not_found' }
  return { ok: true, ...found }
}

export const modPackagePath = (contentDir: string, dirName: string): string => resolve(contentDir, dirName)
