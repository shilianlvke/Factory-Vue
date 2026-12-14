/**
 * 浏览器端版本自更新
 *
 * 构建时 Vite 会同时写入：
 * - 当前 bundle 里的 `__APP_VERSION__` / `__BUILD_TIME__`
 * - 站点根目录的 `version.json`
 *
 * 运行时轮询 `version.json`，只要 version 或 buildTime 与当前 bundle 不同，
 * 就认为服务端已经部署了新构建，提示并（空闲/切后台时）自动刷新。
 * 单机存档在 IndexedDB/localStorage，刷新不会丢档。
 */
import { flushSaveStorage, saveStorage } from '@/services/saveStorage'
import { clearAllDeviceSecrets } from '@/net/deviceIdentity'

export interface BuildInfo {
  version: string
  buildTime: string
}

/** 当前 bundle 的版本与构建时间（由 Vite define 注入） */
export const CURRENT_BUILD_INFO: BuildInfo = {
  version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0',
  buildTime: typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : new Date(0).toISOString()
}

/** 只有 http(s) 页面才做“部署更新”检测；Electron file://、原生 App 跳过 */
export const isBrowserRuntime = (): boolean => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  return window.location.protocol === 'http:' || window.location.protocol === 'https:'
}

/** 读取站点上的 version.json（带时间戳，绕过 HTTP / CDN 缓存） */
export const fetchLatestBuildInfo = async (): Promise<BuildInfo | null> => {
  if (!isBrowserRuntime()) return null

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? window.setTimeout(() => controller.abort(), 5000) : null
  try {
    const url = new URL('version.json', document.baseURI)
    url.searchParams.set('_', String(Date.now()))
    const response = await fetch(url.toString(), {
      cache: 'no-store',
      signal: controller?.signal
    })
    if (!response.ok) return null

    const data = (await response.json()) as Partial<BuildInfo>
    if (typeof data.version !== 'string' || typeof data.buildTime !== 'string') return null
    return { version: data.version, buildTime: data.buildTime }
  } catch {
    window.factoryDiagnostics?.record(controller?.signal.aborted ? '版本检查超时（5 秒）' : '版本检查请求失败')
    return null
  } finally {
    if (timer !== null) window.clearTimeout(timer)
  }
}

/** 版本号或构建时间不同都视为新构建 */
export const isBuildChanged = (latest: BuildInfo, current: BuildInfo = CURRENT_BUILD_INFO): boolean =>
  latest.version !== current.version || latest.buildTime !== current.buildTime

let reloading = false

/**
 * 服务器更新后清理本机账户信息（单机存档不动）。
 *
 * - 抵达协议：清本地账号档案与登录会话，保留 `saves` / 设置 / 统计；
 * - 联机：清令牌、账号名与设备密钥，保留服务器地址；
 * - 单机存档文件、WebDAV 配置与界面偏好不在清理范围内。
 */
const clearLocalAccountInfo = async (): Promise<void> => {
  try {
    const { clearLocalAccountRecords } = await import('@/features/arrival/app/state')
    clearLocalAccountRecords()
  } catch (error) {
    console.warn('[update] 清理本地账号档案失败', error)
  }

  try {
    const { NET_STORAGE_KEY, TOKEN_STORAGE_KEY } = await import('@/stores/netStore')
    if (typeof localStorage !== 'undefined') {
      let serverUrl = ''
      const raw = localStorage.getItem(NET_STORAGE_KEY)
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as { serverUrl?: unknown }
          if (typeof parsed.serverUrl === 'string') serverUrl = parsed.serverUrl
        } catch {
          // 旧配置损坏时按空服务器地址回退；登录页会使用默认地址
        }
      }
      localStorage.setItem(
        NET_STORAGE_KEY,
        JSON.stringify({ enabled: false, serverUrl, name: '', accountName: '' })
      )
      localStorage.removeItem(TOKEN_STORAGE_KEY)
    }
    saveStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch (error) {
    console.warn('[update] 清理联机账号缓存失败', error)
  }

  clearAllDeviceSecrets()
}

/** 刷新前落盘、清理旧 Service Worker / CacheStorage，再带版本参数重载 */
export const reloadForUpdate = async (): Promise<void> => {
  if (!isBrowserRuntime() || reloading) return
  reloading = true
  window.factoryDiagnostics?.record('检测到应用更新，准备刷新')

  try {
    await clearLocalAccountInfo()
  } catch (error) {
    // 账号层不可用时也继续刷新
    console.warn('[update] 清理本机账户信息失败', error)
  }

  try {
    await flushSaveStorage()
  } catch {
    // 存档层不可用时也继续刷新
  }

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(registrations.map(registration => registration.unregister()))
    }
  } catch {
    // 某些 WebView 不支持 serviceWorker
  }

  try {
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map(key => caches.delete(key)))
    }
  } catch {
    // 忽略 CacheStorage 异常
  }

  const url = new URL(window.location.href)
  url.searchParams.set('_v', String(Date.now()))
  window.location.replace(url.toString())
}

/** 用于 About 面板展示的构建时间 */
export const formatBuildTime = (buildTime: string): string => {
  const date = new Date(buildTime)
  return Number.isNaN(date.getTime()) ? buildTime : date.toLocaleString()
}
