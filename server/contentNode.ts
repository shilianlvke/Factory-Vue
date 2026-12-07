/**
 * Node 内容包加载器：扫描 `mods/`（或 CONTENT_DIR）下的内容包目录。
 *
 * 目录格式与 core 包一致：pack.json + manifest.content 指向的 JSON 文件。
 * 只读取数据，不执行任何 JavaScript。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import {
  CORE_PACK_ID,
  createContentIndex,
  type ContentIndex,
  type ContentPackAllowlistEntry,
  type ContentPackBundle,
  type ContentPackManifest,
  type ContentValidationIssue
} from '@/content/runtime'
import type { ContentItemDef, ContentRecipeDef } from '@/content/schema'

export interface NodeContentLoadResult {
  index: ContentIndex
  packs: ContentPackManifest[]
  warnings: ContentValidationIssue[]
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

/** 内容文件必须位于包目录内，禁止 `../` 或绝对路径逃逸。 */
function packFile(dir: string, relativePath: string): string {
  const root = resolve(dir)
  const path = resolve(root, relativePath)
  if (path !== root && !path.startsWith(`${root}${sep}`)) {
    throw new Error(`内容包路径越界：${relativePath}`)
  }
  return path
}

function listFiles(root: string, prefix = ''): string[] {
  if (!existsSync(root)) return []
  const out: string[] = []
  for (const name of readdirSync(root)) {
    const path = join(root, name)
    const rel = prefix ? `${prefix}/${name}` : name
    if (statSync(path).isDirectory()) out.push(...listFiles(path, rel))
    else out.push(rel)
  }
  return out
}

export function readPackDirectory(dir: string): ContentPackBundle {
  const packPath = join(dir, 'pack.json')
  if (!existsSync(packPath)) throw new Error(`内容包目录缺少 pack.json：${dir}`)
  const manifest = readJson<ContentPackManifest>(packPath)
  const bundle: ContentPackBundle = {
    manifest,
    items: [],
    recipes: [],
    buildings: [],
    techs: [],
    categories: [],
    patches: [],
    assets: { base: 'icons/', files: [], urls: {} },
    locales: {}
  }
  for (const rel of manifest.content ?? []) {
    const path = packFile(dir, rel)
    if (!existsSync(path)) throw new Error(`内容包 ${manifest.id} 缺少内容文件：${rel}`)
    const value = readJson<unknown>(path)
    if (rel.includes('item')) bundle.items = value as ContentItemDef[]
    else if (rel.includes('recipe')) bundle.recipes = value as ContentRecipeDef[]
    else if (rel.includes('building')) bundle.buildings = value as ContentPackBundle['buildings']
    else if (rel.includes('tech')) bundle.techs = value as ContentPackBundle['techs']
    else if (rel.includes('categor')) bundle.categories = value as ContentPackBundle['categories']
    else if (rel.includes('patch')) bundle.patches = value as ContentPackBundle['patches']
  }
  for (const rel of manifest.locales ?? []) {
    const path = packFile(dir, rel)
    if (!existsSync(path)) throw new Error(`内容包 ${manifest.id} 缺少本地化文件：${rel}`)
    const locale =
      rel
        .split('/')
        .pop()
        ?.replace(/\.json$/i, '') ?? 'zh-CN'
    bundle.locales![locale] = readJson<Record<string, string>>(path)
  }
  if (bundle.assets) {
    for (const assetDir of manifest.assets ?? []) {
      const baseDir = assetDir.replace(/\\/g, '/').replace(/\/+$/, '')
      const root = packFile(dir, baseDir)
      for (const file of listFiles(root)) {
        bundle.assets.files.push(file)
      }
    }
    bundle.assets.files.sort()
  }
  return bundle
}

/** 读取 mods 目录下所有一级子目录；不存在的目录视为没有模组。 */
export function readModsDirectory(modsDir: string, skipDirs: Iterable<string> = []): ContentPackBundle[] {
  if (!existsSync(modsDir)) return []
  const skipped = new Set(skipDirs)
  const out: ContentPackBundle[] = []
  for (const name of readdirSync(modsDir)) {
    if (skipped.has(name)) continue
    const dir = join(modsDir, name)
    if (!statSync(dir).isDirectory()) continue
    if (!existsSync(join(dir, 'pack.json'))) continue
    out.push(readPackDirectory(dir))
  }
  return out
}

export interface ServerContentOptions {
  contentDir?: string
  /** 官方 allowlist 等场景下，连插件包的数据内容一起排除，避免只禁用代码。 */
  excludePackIds?: string[]
  /** 被排除插件所在的目录名；在读取 pack.json 前跳过，坏包不会阻断启动。 */
  excludeDirs?: string[]
  /** 内容包哈希 allowlist；非空时未列出或哈希不符的包会被拒绝 */
  allowedPackHashes?: ContentPackAllowlistEntry[]
  /** 允许的外部资源前缀（http/https）；默认全部拒绝 */
  allowedExternalAssets?: string[]
}

/**
 * 解析内容包 allowlist。
 *
 * 支持 JSON 数组或逗号分隔的 `id@version#sha256`。
 * 返回空数组表示未配置；调用方需自行判断“原始值非空但解析为空”的配置错误。
 */
export function parseContentAllowlist(raw: string | undefined): ContentPackAllowlistEntry[] {
  const value = (raw ?? '').trim()
  if (!value) return []
  if (value.startsWith('[')) {
    try {
      const parsed = JSON.parse(value) as unknown
      if (Array.isArray(parsed)) {
        return parsed
          .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
          .map(entry => ({
            id: String(entry.id ?? '').trim(),
            version: entry.version === undefined ? undefined : String(entry.version).trim(),
            hash: String(entry.hash ?? '').trim()
          }))
          .filter(entry => entry.id.length > 0 && entry.hash.length > 0)
      }
    } catch {
      // 回退到逗号分隔语法
    }
  }
  return value
    .split(',')
    .map(item => {
      const [idVersion, hash = ''] = item.split('#')
      const [id, version] = (idVersion ?? '').split('@')
      return {
        id: (id ?? '').trim(),
        version: (version ?? '').trim() || undefined,
        hash: hash.trim()
      }
    })
    .filter(entry => entry.id.length > 0 && entry.hash.length > 0)
}

/**
 * 服务端启动时调用。内容包错误直接拒绝启动；调用方可以捕获并打印 issues。
 */
export function loadServerContent(options: ServerContentOptions = {}): NodeContentLoadResult {
  const contentDir = resolve(options.contentDir ?? process.env.CONTENT_DIR ?? 'mods')
  const warnings: ContentValidationIssue[] = []
  const excluded = new Set(options.excludePackIds ?? [])
  const bundles = readModsDirectory(contentDir, options.excludeDirs ?? []).filter(
    bundle => bundle.manifest.id !== CORE_PACK_ID && !excluded.has(bundle.manifest.id)
  )
  const index = createContentIndex(bundles, {
    allowExternalBehaviors: true,
    allowedPackHashes: options.allowedPackHashes,
    allowedExternalAssets: options.allowedExternalAssets
  })
  return { index, packs: index.packs, warnings }
}
