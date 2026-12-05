/**
 * 浏览器内容包加载器。
 *
 * 支持导入单文件 `.json` 内容包或 `.zip` 内容包；包被保存在 IndexedDB，
 * 启动时重新装配为 ContentIndex。资源文件以 Blob URL 暴露给图标解析器。
 */
import { strFromU8, unzipSync } from 'fflate'
import {
  createContentIndex,
  validateContentBundle,
  type ContentIndex,
  type ContentPackBundle,
  type ContentPackManifest,
  type ContentValidationIssue
} from './runtime'
import type { ContentItemDef, ContentRecipeDef } from './schema'

const DB_NAME = 'factory-content-packs'
const DB_VERSION = 1
const STORE = 'packs'

export interface InstalledContentPack {
  id: string
  manifest: ContentPackManifest
  enabled: boolean
  installedAt: number
  source: 'file' | 'server'
  bundle: ContentPackBundle
  assetBlobs?: Record<string, Blob>
}

export interface ContentInstallResult {
  ok: boolean
  pack?: InstalledContentPack
  issues: ContentValidationIssue[]
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const request = run(tx.objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function listInstalledPacks(): Promise<InstalledContentPack[]> {
  const list = await withStore<InstalledContentPack[]>('readonly', store => store.getAll())
  return list.sort((a, b) => a.installedAt - b.installedAt)
}

export async function setPackEnabled(id: string, enabled: boolean): Promise<void> {
  const pack = await withStore<InstalledContentPack | undefined>('readonly', store => store.get(id))
  if (!pack) throw new Error(`内容包不存在：${id}`)
  pack.enabled = enabled
  await withStore('readwrite', store => store.put(pack))
}

export async function removePack(id: string): Promise<void> {
  await withStore('readwrite', store => store.delete(id))
}

function assetDirectory(manifest: ContentPackManifest): string {
  const first = manifest.assets?.[0] ?? ''
  return first.replace(/\\/g, '/').replace(/\/+$/, '')
}

function assetKeyFor(path: string, baseDir: string): string {
  const normalized = path.replace(/\\/g, '/')
  if (baseDir && normalized.startsWith(`${baseDir}/`)) return normalized.slice(baseDir.length + 1)
  return normalized
}

function bundleFromJson(raw: string): ContentPackBundle {
  const parsed = JSON.parse(raw) as Partial<ContentPackBundle> & { manifest?: ContentPackManifest }
  if (!parsed.manifest) throw new Error('内容包 JSON 缺少 manifest')
  return {
    manifest: parsed.manifest,
    items: (parsed.items ?? []) as ContentItemDef[],
    recipes: (parsed.recipes ?? []) as ContentRecipeDef[],
    buildings: parsed.buildings ?? [],
    techs: parsed.techs ?? [],
    categories: parsed.categories ?? [],
    patches: parsed.patches,
    assets: parsed.assets,
    locales: parsed.locales
  }
}

export function parseContentPackZip(file: File): Promise<{ bundle: ContentPackBundle; assetBlobs: Record<string, Blob> }> {
  return file.arrayBuffer().then(buffer => {
    const entries = unzipSync(new Uint8Array(buffer))
    const paths = Object.keys(entries).filter(path => !path.endsWith('/'))
    const packPath = paths.find(path => path === 'pack.json' || path.endsWith('/pack.json'))
    if (!packPath) throw new Error('zip 根目录缺少 pack.json')
    const root = packPath.slice(0, -'pack.json'.length).replace(/\/$/, '')
    const readText = (path: string): string => {
      const entry = entries[path]
      if (!entry) throw new Error(`zip 缺少文件：${path}`)
      return strFromU8(entry)
    }
    const manifest = JSON.parse(readText(packPath)) as ContentPackManifest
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
      const path = root ? `${root}/${rel}` : rel
      const value = JSON.parse(readText(path))
      if (rel.includes('item')) bundle.items = value
      else if (rel.includes('recipe')) bundle.recipes = value
      else if (rel.includes('building')) bundle.buildings = value
      else if (rel.includes('tech')) bundle.techs = value
      else if (rel.includes('categor')) bundle.categories = value
      else if (rel.includes('patch')) bundle.patches = value
    }
    for (const rel of manifest.locales ?? []) {
      const path = root ? `${root}/${rel}` : rel
      const locale = rel.split('/').pop()?.replace(/\.json$/i, '') ?? 'zh-CN'
      bundle.locales![locale] = JSON.parse(readText(path))
    }
    const assetBlobs: Record<string, Blob> = {}
    if (bundle.assets) {
      const baseDir = assetDirectory(manifest)
      const assetRoot = root ? `${root}/${baseDir}` : baseDir
      const files: string[] = []
      for (const path of paths) {
        if (assetRoot && !path.startsWith(`${assetRoot}/`)) continue
        if (!assetRoot && !/\.(png|svg|webp|jpe?g|avif|gif)$/i.test(path)) continue
        const key = assetKeyFor(path, assetRoot)
        files.push(key)
        assetBlobs[key] = new Blob([entries[path]!])
      }
      bundle.assets.files = files
    }
    return { bundle, assetBlobs }
  })
}

function mergeAssets(bundle: ContentPackBundle, assetBlobs: Record<string, Blob>): ContentPackBundle {
  const urls: Record<string, string> = {}
  for (const [key, blob] of Object.entries(assetBlobs)) {
    const url = URL.createObjectURL(blob)
    urls[key] = url
    urls[key.replace(/\.[a-z0-9]+$/i, '')] = url
  }
  return {
    ...bundle,
    assets: {
      base: bundle.assets?.base ?? 'icons/',
      files: bundle.assets?.files ?? Object.keys(assetBlobs),
      urls
    }
  }
}

/** 读取文件并安装到 IndexedDB；安装前会与 core + 已启用包一起做完整校验。 */
export async function installPackFromFile(file: File): Promise<ContentInstallResult> {
  try {
    let bundle: ContentPackBundle
    let assetBlobs: Record<string, Blob> = {}
    if (file.name.toLowerCase().endsWith('.zip')) {
      const parsed = await parseContentPackZip(file)
      bundle = parsed.bundle
      assetBlobs = parsed.assetBlobs
    } else if (file.name.toLowerCase().endsWith('.json')) {
      bundle = bundleFromJson(await file.text())
    } else {
      return { ok: false, issues: [{ level: 'error', code: 'PACK_FILE_TYPE', message: '只支持 .json 或 .zip 内容包' }] }
    }

    const existing = await listInstalledPacks()
    // 同 id 再次导入视为更新：先移除旧副本，避免组装时重复 ID
    const others = existing.filter(pack => pack.enabled && pack.id !== bundle.manifest.id)
    const enabledBundles = others.map(pack => mergeAssets(pack.bundle, pack.assetBlobs ?? {}))
    const validation = validateContentBundle(bundle, ['core', ...enabledBundles.map(pack => pack.manifest.id)])
    if (!validation.ok) return { ok: false, issues: validation.issues }

    try {
      createContentIndex([...enabledBundles, bundle])
    } catch (error) {
      return {
        ok: false,
        issues: [{ level: 'error', code: 'PACK_ASSEMBLY_FAILED', message: error instanceof Error ? error.message : String(error) }]
      }
    }

    const installed: InstalledContentPack = {
      id: bundle.manifest.id,
      manifest: bundle.manifest,
      enabled: true,
      installedAt: Date.now(),
      source: 'file',
      bundle,
      assetBlobs
    }
    await withStore('readwrite', store => store.put(installed))
    return { ok: true, pack: installed, issues: validation.issues }
  } catch (error) {
    return {
      ok: false,
      issues: [{ level: 'error', code: 'PACK_IMPORT_FAILED', message: error instanceof Error ? error.message : String(error) }]
    }
  }
}

/** 启动时装配所有已启用内容包；任何包损坏都回退到 core，避免游戏无法启动。 */
export async function bootstrapBrowserContent(): Promise<ContentIndex> {
  try {
    const packs = await listInstalledPacks()
    const bundles = packs
      .filter(pack => pack.enabled)
      .map(pack => mergeAssets(pack.bundle, pack.assetBlobs ?? {}))
    return createContentIndex(bundles)
  } catch (error) {
    console.error('[content] 内容包装配失败，回退 core', error)
    return createContentIndex()
  }
}
