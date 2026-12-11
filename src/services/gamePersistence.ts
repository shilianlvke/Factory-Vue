/**
 * 单机存档节流层。
 *
 * 原实现用 Pinia 持久化插件订阅每一次 mutation：900 实体时每秒都会
 * `JSON.stringify` 255KB + CryptoJS AES（约 45ms），而且联机模式也会把
 * 服务端快照写进本地单机存档。
 *
 * 现在改为：
 * - 启动时同步读取一次（IndexedDB 预载后内存读取，和原插件一样不闪烁）；
 * - 单机每 10 秒保存一次，页面隐藏/关闭时补一次；
 * - 联机模式完全跳过本地写入；
 * - 导出前可调用 `saveLocalGame` 强制落盘。
 */
import { toRaw } from 'vue'
import { APP_ID } from '@/config/brand'
import { encryptData, decryptData } from '@/utils/crypto'
import { contentMetaOf, getActiveContent } from '@/content/active'
import { sanitizeFactoryAccount } from '@/content/saveCompat'
import { flushSaveStorage, saveStorage } from './saveStorage'
import { markFactoryRaw } from './factoryState'
import { getActivePlugins } from '@/plugins/active'
import type { useGameStore } from '@/stores/gameStore'

type GameStore = ReturnType<typeof useGameStore>

const AUTOSAVE_INTERVAL_MS = 10_000
const SAVE_ENVELOPE_VERSION = 1

/** 导入/清除存档时暂停自动保存，避免 pagehide 用旧内存状态覆盖刚落盘的数据 */
let persistenceSuspended = false

export function suspendLocalPersistence(): void {
  persistenceSuspended = true
}

export function resumeLocalPersistence(): void {
  persistenceSuspended = false
}

interface SaveEnvelope {
  version: number
  content: ReturnType<typeof contentMetaOf>
  data: string
  /** 落盘时间；旧存档没有该字段，读取时回退到 saveMeta.savedAt */
  savedAt?: number
}

/** 解析新旧两种存档：旧格式是加密字符串，新格式是带内容元数据的外层 JSON。 */
function readSaveEnvelope(raw: string): {
  data: unknown
  content?: ReturnType<typeof contentMetaOf>
  savedAt?: number
} | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SaveEnvelope>
    if (parsed && typeof parsed === 'object' && typeof parsed.data === 'string') {
      return { data: decryptData(parsed.data), content: parsed.content, savedAt: parsed.savedAt }
    }
  } catch {
    // 不是 JSON，按旧版加密字符串处理
  }
  const data = decryptData(raw)
  return data ? { data } : null
}

export interface LocalSaveSummary {
  id: 'local'
  name: string
  day: number
  planet: string
  playtime: string
  updated: number
  planetId?: string
  cycle: number
}

/** 供入口甲板展示的轻量存档摘要；不启动世界，也不修改 store。 */
export function readLocalSaveSummary(): LocalSaveSummary | null {
  const localRaw = typeof localStorage !== 'undefined' ? localStorage.getItem(APP_ID) : null
  const candidates = [localRaw, saveStorage.getItem(APP_ID)].filter((value): value is string => Boolean(value))
  for (const raw of candidates) {
    const parsed = readSaveEnvelope(raw)
    if (!parsed || !parsed.data || typeof parsed.data !== 'object' || !('player' in parsed.data)) continue
    const data = parsed.data as {
      player?: {
        name?: string
        cycle?: number
        planets?: Array<{ id?: string; name?: string }>
        saveMeta?: { savedAt?: number }
      }
    }
    const player = data.player
    if (!player) continue
    const planets = Array.isArray(player.planets) ? player.planets : []
    if (planets.length === 0) continue
    const planet = planets[0]
    return {
      id: 'local',
      name: player.name || '本机远征',
      day: 1,
      planet: planet?.name || '未知坐标',
      planetId: planet?.id,
      playtime: '—',
      updated: parsed.savedAt ?? player.saveMeta?.savedAt ?? Date.now(),
      cycle: player.cycle ?? 1
    }
  }
  return null
}

/** 启动时水合单机存档；返回是否读到了有效存档 */
export function loadLocalGame(store: GameStore): boolean {
  // 每次保存都会同步写 localStorage；优先读它，只有兜底缺失/损坏时才回退到 IDB 内存。
  const localRaw = typeof localStorage !== 'undefined' ? localStorage.getItem(APP_ID) : null
  const candidates = [localRaw, saveStorage.getItem(APP_ID)].filter((value): value is string => Boolean(value))
  for (const raw of candidates) {
    const parsed = readSaveEnvelope(raw)
    if (!parsed || !parsed.data || typeof parsed.data !== 'object' || !('player' in parsed.data)) continue
    const activeMeta = contentMetaOf(getActiveContent())
    if (parsed.content && parsed.content.hash !== activeMeta.hash) {
      console.warn('[save] 存档内容包与当前内容包不一致，将按当前内容包加载', {
        save: parsed.content.hash,
        current: activeMeta.hash
      })
    }
    store.$patch(parsed.data as Parameters<GameStore['$patch']>[0])
    if (store.player?.factory) sanitizeFactoryAccount(store.player.factory, getActiveContent())
    if (store.player?.factory?.factory) getActivePlugins()?.restoreState(store.player.factory.factory)
    markFactoryRaw(store)
    // 把兜底值同步回内存/IDB，避免设置页立即导出时读到旧值
    if (raw === localRaw) saveStorage.setItem(APP_ID, raw)
    return true
  }
  return false
}

/**
 * 立即保存一次。
 *
 * 每次都同步写一份 localStorage 兜底：IndexedDB 是异步的，pagehide 时可能来不及
 * 完成；而只靠 pagehide 写兜底会留下“上一次关闭时的旧值”，下次启动反而覆盖掉
 * 本轮更新的 IDB 存档。因此让两份存储始终在同一次保存里更新。
 */
export function saveLocalGame(store: GameStore): boolean {
  if (persistenceSuspended) return false
  if (store.isUnstartedLocalGame && store.player.planets.length === 0) return false
  const factory = store.player?.factory?.factory
  if (factory) getActivePlugins()?.captureState(factory)
  const data = encryptData(toRaw(store.$state))
  if (!data) return false
  const envelope: SaveEnvelope = {
    version: SAVE_ENVELOPE_VERSION,
    content: contentMetaOf(getActiveContent()),
    data,
    savedAt: Date.now()
  }
  const value = JSON.stringify(envelope)
  saveStorage.setItem(APP_ID, value)
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(APP_ID, value)
    } catch (error) {
      console.warn('[save] localStorage 兜底写入失败（可能超出配额）', error)
      // 清掉旧兜底，避免下次启动拿旧值覆盖更新的 IDB 存档
      try {
        localStorage.removeItem(APP_ID)
      } catch {
        // 忽略清理失败
      }
    }
  }
  void flushSaveStorage()
  return true
}

/** 注册自动保存；返回清理函数 */
export function setupGamePersistence(store: GameStore, shouldPersist: () => boolean): () => void {
  const persist = (): void => {
    if (!shouldPersist()) return
    saveLocalGame(store)
  }

  const timer = setInterval(persist, AUTOSAVE_INTERVAL_MS)
  const onPageHide = (): void => persist()
  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') persist()
  }

  window.addEventListener('pagehide', onPageHide)
  document.addEventListener('visibilitychange', onVisibilityChange)

  return () => {
    clearInterval(timer)
    window.removeEventListener('pagehide', onPageHide)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
}
