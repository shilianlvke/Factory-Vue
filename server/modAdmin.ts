/**
 * 后台模组管理：上传校验、暂存审核、启用（替换并备份）、回滚与版本 pin。
 *
 * 所有操作只改 `mods/` 与 `data/mod-staging|mod-backups|mod-pins.json`；
 * 已加载的内容/插件需要重启服务端才会切换版本（与现有 disabledMods 语义一致）。
 */
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import type { ContentPackManifest } from '@/content/runtime'
import type { PluginManifest } from '@/plugins/schema'
import { invalidateModPackageCache, readModPins } from './modDistribution'

const MAX_UPLOAD_BYTES = 32 * 1024 * 1024
const MAX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
const MAX_FILES = 512
const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const SAFE_VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/

export interface StagedModInfo {
  uploadId: string
  id: string
  name: string
  version: string
  kind: 'content' | 'plugin'
  sha256: string
  bytes: number
  files: string[]
  createdAt: number
}

export interface ModBackupInfo {
  backupId: string
  id: string
  version: string
  dirName: string
  createdAt: number
  files: number
}

export type UploadResult = { ok: true; staged: StagedModInfo } | { ok: false; issues: string[] }

export type EnableResult =
  | { ok: true; id: string; dirName: string; version: string; backupId?: string; restartRequired: true }
  | { ok: false; error: string; issues?: string[] }

const sha256hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

const safeRelativePath = (path: string): boolean => {
  const normalized = path.replace(/\\/g, '/')
  return !normalized.startsWith('/') && !normalized.split('/').includes('..') && normalized.length > 0
}

const stagingRoot = (dataDir: string): string => join(dataDir, 'mod-staging')
const backupsRoot = (dataDir: string): string => join(dataDir, 'mod-backups')
const pinsFile = (dataDir: string): string => join(dataDir, 'mod-pins.json')

const writeJsonAtomic = (file: string, value: unknown): void => {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  renameSync(tmp, file)
}

interface ParsedArchive {
  files: Record<string, Uint8Array>
  pack?: ContentPackManifest
  plugin?: PluginManifest
}

const parseJson = <T>(bytes: Uint8Array): T => JSON.parse(new TextDecoder().decode(bytes)) as T

/** 解压并做路径/数量/体积/清单校验；不写盘。 */
export const readModArchive = (
  bytes: Uint8Array
): { ok: true; archive: ParsedArchive } | { ok: false; issues: string[] } => {
  if (bytes.byteLength === 0) return { ok: false, issues: ['上传文件为空'] }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) return { ok: false, issues: [`上传文件超过 ${MAX_UPLOAD_BYTES} 字节`] }
  let filterError = ''
  let count = 0
  let total = 0
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(bytes, {
      filter: info => {
        if (filterError) return false
        if (!safeRelativePath(info.name)) {
          filterError = `zip 包含非法路径：${info.name}`
          return false
        }
        count += 1
        if (count > MAX_FILES) {
          filterError = `zip 文件数量超过 ${MAX_FILES}`
          return false
        }
        total += info.originalSize
        if (total > MAX_UNCOMPRESSED_BYTES) {
          filterError = `zip 解压后超过 ${MAX_UNCOMPRESSED_BYTES} 字节`
          return false
        }
        return true
      }
    })
  } catch (error) {
    return { ok: false, issues: [error instanceof Error ? error.message : String(error)] }
  }
  if (filterError) return { ok: false, issues: [filterError] }
  const paths = Object.keys(entries).filter(path => !path.endsWith('/'))
  if (paths.length === 0) return { ok: false, issues: ['zip 没有文件'] }

  // 允许包文件位于单一顶层目录；统一剥离该前缀，安装后 pack.json 位于根目录。
  const roots = new Set(paths.map(path => (path.includes('/') ? path.split('/')[0]! : '')))
  const singleRoot = roots.size === 1 ? [...roots][0]! : ''
  const strip = (path: string): string => (singleRoot ? path.slice(singleRoot.length + 1) : path)
  const normalized: Record<string, Uint8Array> = {}
  for (const [path, value] of Object.entries(entries)) {
    if (path.endsWith('/')) continue
    const rel = strip(path)
    if (!rel) continue
    if (!safeRelativePath(rel)) return { ok: false, issues: [`zip 包含非法路径：${rel}`] }
    normalized[rel] = value
  }

  let pack: ContentPackManifest | undefined
  let plugin: PluginManifest | undefined
  if (normalized['pack.json']) {
    try {
      pack = parseJson<ContentPackManifest>(normalized['pack.json'])
    } catch {
      return { ok: false, issues: ['pack.json 不是合法 JSON'] }
    }
    if (!pack || typeof pack.id !== 'string' || typeof pack.version !== 'string') {
      return { ok: false, issues: ['pack.json 缺少 id/version'] }
    }
  }
  if (normalized['manifest.json']) {
    try {
      plugin = parseJson<PluginManifest>(normalized['manifest.json'])
    } catch {
      return { ok: false, issues: ['manifest.json 不是合法 JSON'] }
    }
    if (!plugin || typeof plugin.id !== 'string' || typeof plugin.version !== 'string') {
      return { ok: false, issues: ['manifest.json 缺少 id/version'] }
    }
  }
  if (!pack && !plugin) return { ok: false, issues: ['zip 根目录缺少 pack.json 或 manifest.json'] }

  const id = plugin?.id || pack!.id
  const version = plugin?.version || pack!.version
  if (!SAFE_ID.test(id)) return { ok: false, issues: [`模组 id 非法：${id}`] }
  if (!SAFE_VERSION.test(version)) return { ok: false, issues: [`模组版本不是语义化版本：${version}`] }
  if (pack && plugin && pack.id !== plugin.id) {
    return { ok: false, issues: [`pack.json(${pack.id}) 与 manifest.json(${plugin.id}) 的 id 不一致`] }
  }

  for (const rel of pack?.content ?? []) {
    if (!normalized[rel]) return { ok: false, issues: [`内容文件缺失：${rel}`] }
  }
  for (const rel of pack?.locales ?? []) {
    if (!normalized[rel]) return { ok: false, issues: [`本地化文件缺失：${rel}`] }
  }
  if (plugin) {
    if (plugin.entry) {
      const wasm = normalized[plugin.entry]
      if (!wasm) return { ok: false, issues: [`插件入口缺失：${plugin.entry}`] }
      if (plugin.codeHash && /^[0-9a-f]{64}$/.test(plugin.codeHash)) {
        const actual = sha256hex(wasm)
        if (actual !== plugin.codeHash) {
          return { ok: false, issues: ['manifest.codeHash 与包内 WASM 不一致'] }
        }
      }
    }
    for (const declaration of plugin.ui ?? []) {
      if (!normalized[declaration.entry]) return { ok: false, issues: [`插件 UI 入口缺失：${declaration.entry}`] }
    }
  }

  return { ok: true, archive: { files: normalized, pack, plugin } }
}

const stagedInfoFile = (dir: string): string => join(dir, 'upload.json')

const readStagedInfo = (dir: string): StagedModInfo | null => {
  const file = stagedInfoFile(dir)
  if (!existsSync(file)) return null
  try {
    const info = JSON.parse(readFileSync(file, 'utf8')) as StagedModInfo
    if (!info || typeof info.uploadId !== 'string' || !SAFE_ID.test(info.id)) return null
    return info
  } catch {
    return null
  }
}

/** 上传：校验后写入 `data/mod-staging/<uploadId>/`，等待管理员启用。 */
export const stageModUpload = (dataDir: string, bytes: Uint8Array, now = Date.now()): UploadResult => {
  const parsed = readModArchive(bytes)
  if (!parsed.ok) return parsed
  const { files, pack, plugin } = parsed.archive
  const id = plugin?.id || pack!.id
  const version = plugin?.version || pack!.version
  const uploadId = randomBytes(4).toString('hex')
  const dir = join(stagingRoot(dataDir), uploadId)
  try {
    mkdirSync(dir, { recursive: true })
    for (const [rel, value] of Object.entries(files)) {
      const target = join(dir, rel)
      if (!target.startsWith(`${dir}\\`) && !target.startsWith(`${dir}/`)) {
        rmSync(dir, { recursive: true, force: true })
        return { ok: false, issues: [`文件路径越界：${rel}`] }
      }
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, value)
    }
    const staged: StagedModInfo = {
      uploadId,
      id,
      name: plugin?.name || pack?.name || id,
      version,
      kind: plugin ? 'plugin' : 'content',
      sha256: sha256hex(bytes),
      bytes: bytes.byteLength,
      files: Object.keys(files).sort(),
      createdAt: now
    }
    writeJsonAtomic(stagedInfoFile(dir), staged)
    return { ok: true, staged }
  } catch (error) {
    rmSync(dir, { recursive: true, force: true })
    return { ok: false, issues: [error instanceof Error ? error.message : String(error)] }
  }
}

export const listStagedMods = (dataDir: string): StagedModInfo[] => {
  const root = stagingRoot(dataDir)
  if (!existsSync(root)) return []
  const out: StagedModInfo[] = []
  for (const name of readdirSync(root)) {
    const info = readStagedInfo(join(root, name))
    if (info) out.push(info)
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
}

const copyDirectory = (from: string, to: string, skip?: (path: string) => boolean): void => {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) {
    const source = join(from, name)
    if (skip?.(source)) continue
    const target = join(to, name)
    if (statSync(source).isDirectory()) copyDirectory(source, target)
    else writeFileSync(target, readFileSync(source))
  }
}

const readDirVersion = (dir: string): string => {
  for (const file of ['manifest.json', 'pack.json']) {
    const path = join(dir, file)
    if (!existsSync(path)) continue
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as { version?: string }
      if (typeof parsed.version === 'string') return parsed.version
    } catch {
      // ignore
    }
  }
  return '0.0.0'
}

const backupCurrent = (dataDir: string, contentDir: string, id: string, now: number): string | undefined => {
  const target = join(contentDir, id)
  if (!existsSync(target)) return undefined
  const version = readDirVersion(target)
  const backupId = `${version.replace(/[^0-9A-Za-z.-]/g, '_')}-${now}`
  const backupDir = join(backupsRoot(dataDir), id, backupId)
  mkdirSync(backupDir, { recursive: true })
  copyDirectory(target, join(backupDir, 'files'))
  writeJsonAtomic(join(backupDir, 'meta.json'), {
    backupId,
    id,
    version,
    dirName: id,
    createdAt: now,
    files: 0
  } satisfies ModBackupInfo)
  return backupId
}

/** 启用暂存包：旧版本先备份，再复制到 `mods/<id>`；需要重启生效。 */
export const enableStagedMod = (
  dataDir: string,
  contentDir: string,
  uploadId: string,
  now = Date.now()
): EnableResult => {
  if (!/^[0-9a-f]{8}$/.test(uploadId)) return { ok: false, error: 'invalid_upload' }
  const dir = join(stagingRoot(dataDir), uploadId)
  const info = readStagedInfo(dir)
  if (!info) return { ok: false, error: 'upload_not_found' }
  const pins = readModPins(dataDir)
  const pinned = pins[info.id]
  if (pinned && pinned !== info.version) {
    return { ok: false, error: 'version_pinned', issues: [`${info.id} 已 pin 到 ${pinned}，不能启用 ${info.version}`] }
  }
  const target = join(contentDir, info.id)
  let backupId: string | undefined
  try {
    backupId = backupCurrent(dataDir, contentDir, info.id, now)
    rmSync(target, { recursive: true, force: true })
    copyDirectory(dir, target, path => path.endsWith('upload.json'))
    rmSync(dir, { recursive: true, force: true })
    invalidateModPackageCache()
    return { ok: true, id: info.id, dirName: info.id, version: info.version, backupId, restartRequired: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export const listModBackups = (dataDir: string, id?: string): ModBackupInfo[] => {
  const root = backupsRoot(dataDir)
  if (!existsSync(root)) return []
  const ids = id ? [id] : readdirSync(root)
  const out: ModBackupInfo[] = []
  for (const modId of ids) {
    if (!SAFE_ID.test(modId)) continue
    const dir = join(root, modId)
    if (!existsSync(dir)) continue
    for (const backupId of readdirSync(dir)) {
      const metaFile = join(dir, backupId, 'meta.json')
      if (!existsSync(metaFile)) continue
      try {
        const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as ModBackupInfo
        out.push({ ...meta, backupId })
      } catch {
        // 损坏备份忽略
      }
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
}

export type RollbackResult =
  | { ok: true; id: string; backupId: string; version: string; restartRequired: true }
  | { ok: false; error: string }

/** 回滚到指定备份（默认最新）；当前版本同样先备份，便于再次切回。 */
export const rollbackMod = (
  dataDir: string,
  contentDir: string,
  id: string,
  backupId?: string,
  now = Date.now()
): RollbackResult => {
  if (!SAFE_ID.test(id)) return { ok: false, error: 'invalid_id' }
  const backups = listModBackups(dataDir, id)
  if (backups.length === 0) return { ok: false, error: 'no_backups' }
  const target = backupId ? backups.find(item => item.backupId === backupId) : backups[0]
  if (!target) return { ok: false, error: 'backup_not_found' }
  const source = join(backupsRoot(dataDir), id, target.backupId, 'files')
  if (!existsSync(source)) return { ok: false, error: 'backup_missing_files' }
  try {
    backupCurrent(dataDir, contentDir, id, now)
    const dest = join(contentDir, id)
    rmSync(dest, { recursive: true, force: true })
    copyDirectory(source, dest)
    invalidateModPackageCache()
    return { ok: true, id, backupId: target.backupId, version: target.version, restartRequired: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** 设置/清除版本 pin；pin 只影响分发与启用，不热切换已加载版本。 */
export const setModPin = (dataDir: string, id: string, version: string | null): { ok: boolean; error?: string } => {
  if (!SAFE_ID.test(id)) return { ok: false, error: 'invalid_id' }
  if (version !== null && !SAFE_VERSION.test(version)) return { ok: false, error: 'invalid_version' }
  const pins = readModPins(dataDir)
  if (version === null) delete pins[id]
  else pins[id] = version
  try {
    writeJsonAtomic(pinsFile(dataDir), pins)
    invalidateModPackageCache()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export const readModPinsForAdmin = (dataDir: string): Record<string, string> => readModPins(dataDir)
