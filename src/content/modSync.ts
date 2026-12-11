/**
 * 加入服务器前的模组同步。
 *
 * 只做三件事：
 * 1. 读取服务端 `/api/mods/manifest`，计算本地缺少/多余的包；
 * 2. 在用户明确同意后下载 zip，按清单 SHA-256 校验后走本地导入流程；
 * 3. 返回结果，由调用方刷新页面以重新装配内容与插件。
 *
 * 不在用户同意前下载任何内容；服务端没有分发接口时静默跳过（兼容旧服务端）。
 */
import { getActivePlugins } from '@/plugins/active'
import { getActiveContent } from './active'
import { installPackFromFile, listInstalledPacks, setPackEnabled } from './loaderBrowser'

export interface ServerModPackage {
  id: string
  name: string
  version: string
  kind: 'content' | 'plugin'
  fileName: string
  sha256: string
  bytes: number
  pinnedTo?: string
}

export interface ServerModPlugin {
  id: string
  version: string
  codeHash: string
}

export interface ServerModManifest {
  generatedAt: number
  content: { hash: string; packs: Array<{ id: string; version: string }> }
  plugins?: { simHash: string; uiHash: string; items: ServerModPlugin[] }
  packages: ServerModPackage[]
  warnings?: string[]
}

export interface LocalModPack {
  id: string
  version: string
  enabled: boolean
}

export interface LocalModPlugin {
  id: string
  version: string
  codeHash?: string
  status?: string
}

export interface LocalModState {
  packs: LocalModPack[]
  plugins: LocalModPlugin[]
}

export interface ModSyncPlan {
  manifest: ServerModManifest
  /** 需要下载安装或升级的包 */
  need: ServerModPackage[]
  /** 本地已有但未启用、需要重新启用的包 */
  enable: LocalModPack[]
  /** 本地多余、需要禁用才能与服务端哈希一致 */
  disable: LocalModPack[]
  /** 服务端已加载但没有可下载包（无法自动同步） */
  unavailable: string[]
  upToDate: boolean
}

/** ws(s)://host:port/ws → http(s)://host:port */
export const httpBaseOf = (serverUrl: string): string => {
  const trimmed = serverUrl.trim().replace(/\/+$/, '')
  return trimmed.replace(/^ws/i, 'http').replace(/\/ws$/i, '')
}

export const fetchModManifest = async (
  serverUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<ServerModManifest> => {
  const response = await fetchImpl(`${httpBaseOf(serverUrl)}/api/mods/manifest`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store'
  })
  if (!response.ok) throw new Error(`mod_manifest_http_${response.status}`)
  const parsed = (await response.json()) as ServerModManifest
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.packages) || !parsed.content) {
    throw new Error('mod_manifest_invalid')
  }
  return parsed
}

export const collectLocalModState = async (): Promise<LocalModState> => {
  const installed = await listInstalledPacks()
  const supervisor = getActivePlugins()
  const packs = new Map<string, LocalModPack>()
  // 构建期 / 开发期内置的内容包同样属于“本地已有”，否则开发环境会误判缺包并反复要求下载。
  for (const pack of getActiveContent().packs) {
    packs.set(pack.id, { id: pack.id, version: pack.version, enabled: true })
  }
  for (const pack of installed) {
    packs.set(pack.id, { id: pack.id, version: pack.manifest.version, enabled: pack.enabled })
  }
  return {
    packs: [...packs.values()],
    plugins:
      supervisor?.diagnostics().map(item => ({
        id: item.pluginId,
        version: item.version,
        codeHash: item.codeHash,
        status: item.status
      })) ?? []
  }
}

/** 纯函数：比较服务端清单与本地安装状态。 */
export const planModSync = (manifest: ServerModManifest, local: LocalModState): ModSyncPlan => {
  const packages = new Map(manifest.packages.map(pkg => [pkg.id, pkg]))
  // core 内置，不在分发清单里，也不需要下载。
  const required = new Set<string>([
    ...manifest.content.packs.map(pack => pack.id).filter(id => id !== 'core'),
    ...(manifest.plugins?.items ?? []).map(plugin => plugin.id)
  ])
  const need: ServerModPackage[] = []
  const enable: LocalModPack[] = []
  const unavailable: string[] = []
  for (const id of required) {
    const pkg = packages.get(id)
    if (!pkg) {
      unavailable.push(id)
      continue
    }
    const installed = local.packs.find(pack => pack.id === id)
    if (!installed) {
      need.push(pkg)
      continue
    }
    if (installed.version !== pkg.version) {
      need.push(pkg)
      continue
    }
    if (!installed.enabled) enable.push(installed)
  }
  // 插件版本相同但代码哈希不同：同样需要重新安装分发包。
  for (const plugin of manifest.plugins?.items ?? []) {
    const installed = local.plugins.find(item => item.id === plugin.id)
    if (!installed) continue
    if (installed.version === plugin.version && plugin.codeHash && installed.codeHash !== plugin.codeHash) {
      const pkg = packages.get(plugin.id)
      if (pkg && !need.some(item => item.id === pkg.id)) need.push(pkg)
    }
  }
  const disable = local.packs.filter(
    pack =>
      pack.id !== 'core' &&
      pack.enabled &&
      !required.has(pack.id) &&
      !manifest.packages.some(pkg => pkg.id === pack.id)
  )
  const upToDate = need.length === 0 && enable.length === 0 && disable.length === 0 && unavailable.length === 0
  return { manifest, need, enable, disable, unavailable, upToDate }
}

const sha256Hex = async (bytes: ArrayBuffer): Promise<string> => {
  if (!globalThis.crypto?.subtle) throw new Error('crypto_subtle_unavailable')
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export interface ModSyncProgress {
  phase: 'disable' | 'enable' | 'download' | 'install'
  id?: string
  index?: number
  total?: number
}

/** 用户同意后执行：禁用多余包 → 启用已有包 → 下载校验并安装缺失包。 */
export const applyModSync = async (
  serverUrl: string,
  plan: ModSyncPlan,
  onProgress?: (progress: ModSyncProgress) => void
): Promise<void> => {
  const base = httpBaseOf(serverUrl)
  for (const pack of plan.disable) {
    onProgress?.({ phase: 'disable', id: pack.id })
    await setPackEnabled(pack.id, false)
  }
  for (const pack of plan.enable) {
    onProgress?.({ phase: 'enable', id: pack.id })
    await setPackEnabled(pack.id, true)
  }
  for (const [index, pkg] of plan.need.entries()) {
    onProgress?.({ phase: 'download', id: pkg.id, index: index + 1, total: plan.need.length })
    const response = await fetch(
      `${base}/api/mods/download?id=${encodeURIComponent(pkg.id)}&version=${encodeURIComponent(pkg.version)}`,
      { cache: 'no-store' }
    )
    if (!response.ok) throw new Error(`mod_download_http_${response.status}`)
    const bytes = await response.arrayBuffer()
    const headerHash = response.headers.get('X-Mod-Sha256')
    if (headerHash && headerHash !== pkg.sha256) throw new Error(`mod_hash_header_mismatch:${pkg.id}`)
    if ((await sha256Hex(bytes)) !== pkg.sha256) throw new Error(`mod_hash_mismatch:${pkg.id}`)
    onProgress?.({ phase: 'install', id: pkg.id, index: index + 1, total: plan.need.length })
    const file = new File([bytes], pkg.fileName || `${pkg.id}-${pkg.version}.zip`, { type: 'application/zip' })
    const installed = await installPackFromFile(file)
    if (!installed.ok) {
      throw new Error(installed.issues.map(issue => issue.message).join('；') || `mod_install_failed:${pkg.id}`)
    }
  }
}
