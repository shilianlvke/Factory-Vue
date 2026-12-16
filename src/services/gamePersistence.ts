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
 *
 * 多存档：旧版 `APP_ID` 键继续代表 id 为 `local` 的存档；新建存档使用
 * `APP_ID-local-save:<id>`，当前存档 id 单独记录在 `APP_ID-active-save`。
 */
import { toRaw } from 'vue'
import { APP_ID } from '@/config/brand'
import { encryptData, decryptData } from '@/utils/crypto'
import { contentMetaOf, getActiveContent } from '@/content/active'
import { sanitizeFactoryAccount } from '@/content/saveSanitize'
import { flushSaveStorage, saveStorage } from './saveStorage'
import { markFactoryRaw } from './factoryState'
import { getActivePlugins } from '@/plugins/active'
import type { useGameStore } from '@/stores/gameStore'

type GameStore = ReturnType<typeof useGameStore>

/** 建档账号：呼号 + 邮箱，本地单机存档的唯一归属凭据 */
export interface LocalSaveOwner {
  callsign: string
  email: string
}

const normalizeOwnerText = (value: string): string => value.trim().toLowerCase()

/** 呼号与邮箱同时一致才算同一建档账号 */
export const sameLocalSaveOwner = (
  left: LocalSaveOwner | null | undefined,
  right: LocalSaveOwner | null | undefined
): boolean =>
  Boolean(
    left &&
      right &&
      normalizeOwnerText(left.callsign) === normalizeOwnerText(right.callsign) &&
      normalizeOwnerText(left.email) === normalizeOwnerText(right.email)
  )

export const localSaveOwnerOfAccount = (account: { callsign: string; email?: string }): LocalSaveOwner => ({
  callsign: String(account.callsign ?? '').trim(),
  email: String(account.email ?? '').trim()
})

let saveOwnerContext: LocalSaveOwner | null = null

/** 进入单机存档时由入口桥设置；新建存档据此写入归属 */
export const setLocalSaveOwner = (owner: LocalSaveOwner | null): void => {
  saveOwnerContext = owner ? { ...owner } : null
}

const normalizeLocalSaveOwner = (raw: unknown): LocalSaveOwner | undefined => {
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as Partial<LocalSaveOwner>
  if (typeof source.callsign !== 'string' || typeof source.email !== 'string') return undefined
  const callsign = source.callsign.trim()
  if (!callsign) return undefined
  return { callsign, email: source.email.trim() }
}

const AUTOSAVE_INTERVAL_MS = 10_000
const SAVE_ENVELOPE_VERSION = 1
const LEGACY_SAVE_ID = 'local'
const LOCAL_SAVE_PREFIX = `${APP_ID}-local-save:`
const ACTIVE_SAVE_KEY = `${APP_ID}-active-save`

/** 导入/清除存档时暂停自动保存，避免 pagehide 用旧内存状态覆盖刚落盘的数据 */
let persistenceSuspended = false
/** 当前会话的存档 id；由入口选择存档或创建新存档时设置 */
let activeSaveId: string | null = null

export function suspendLocalPersistence(): void {
  persistenceSuspended = true
}

export function resumeLocalPersistence(): void {
  persistenceSuspended = false
}

export function createLocalSaveId(): string {
  return `save-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function localSaveStorageKey(id: string): string {
  return id === LEGACY_SAVE_ID ? APP_ID : `${LOCAL_SAVE_PREFIX}${id}`
}

export function getActiveLocalSaveId(): string | null {
  const fromStorage = saveStorage.getItem(ACTIVE_SAVE_KEY)
  if (fromStorage) return fromStorage
  if (typeof localStorage !== 'undefined') {
    return localStorage.getItem(ACTIVE_SAVE_KEY)
  }
  return null
}

export function setActiveLocalSaveId(id: string): void {
  activeSaveId = id
  saveStorage.setItem(ACTIVE_SAVE_KEY, id)
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ACTIVE_SAVE_KEY, id)
    } catch {
      // 隐私模式下 localStorage 可能不可用，IDB 或内存仍然有效
    }
  }
}

/** 数据页导出/导入使用的当前存档键。没有活动存档时回退到旧版键。 */
export function activeLocalSaveStorageKey(): string {
  return localSaveStorageKey(getActiveLocalSaveId() || activeSaveId || LEGACY_SAVE_ID)
}

/** 数据页导入时写回当前存档，同时维护 localStorage 兜底；没有归属的导入档绑定当前账号。 */
export function writeActiveLocalSaveRaw(value: string): void {
  writeLocalSaveRaw(getActiveLocalSaveId() || activeSaveId || LEGACY_SAVE_ID, stampLocalSaveOwner(value))
}

/** 给旧外层补写建档账号；裸加密字符串包成新的存档外层 */
function stampLocalSaveOwner(raw: string): string {
  const owner = saveOwnerContext
  if (!owner) return raw
  try {
    const parsed = JSON.parse(raw) as Partial<SaveEnvelope>
    if (parsed && typeof parsed === 'object' && typeof parsed.data === 'string') {
      if (normalizeLocalSaveOwner(parsed.owner)) return raw
      return JSON.stringify({ ...parsed, owner })
    }
    return raw
  } catch {
    return JSON.stringify({
      version: SAVE_ENVELOPE_VERSION,
      content: contentMetaOf(getActiveContent()),
      data: raw,
      savedAt: Date.now(),
      owner
    } satisfies SaveEnvelope)
  }
}

function writeLocalSaveRaw(id: string, value: string): void {
  const key = localSaveStorageKey(id)
  saveStorage.setItem(key, value)
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(key, value)
    } catch (error) {
      console.warn('[save] localStorage 兜底写入失败（可能超出配额）', error)
      try {
        localStorage.removeItem(key)
      } catch {
        // 忽略清理失败
      }
    }
  }
}

interface SaveEnvelope {
  version: number
  content: ReturnType<typeof contentMetaOf>
  data: string
  /** 落盘时间；旧存档没有该字段，读取时回退到 saveMeta.savedAt */
  savedAt?: number
  /** 建档账号；没有归属记录的存档不允许进入 */
  owner?: LocalSaveOwner
}

/** 解析新旧两种存档：旧格式是加密字符串，新格式是带内容元数据的外层 JSON。 */
function readSaveEnvelope(raw: string): {
  data: unknown
  content?: ReturnType<typeof contentMetaOf>
  savedAt?: number
  owner?: LocalSaveOwner
} | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SaveEnvelope>
    if (parsed && typeof parsed === 'object' && typeof parsed.data === 'string') {
      return {
        data: decryptData(parsed.data),
        content: parsed.content,
        savedAt: parsed.savedAt,
        owner: normalizeLocalSaveOwner(parsed.owner)
      }
    }
  } catch {
    // 不是 JSON，按旧版加密字符串处理
  }
  const data = decryptData(raw)
  return data ? { data } : null
}

export interface LocalSaveSummary {
  id: string
  name: string
  day: number
  planet: string
  playtime: string
  updated: number
  planetId?: string
  cycle: number
  /** 建档账号；旧档没有归属时为空 */
  owner?: LocalSaveOwner
  /** 相对当前账号是否被锁定；查询时未指定账号则不计算 */
  locked?: boolean
}

function saveSummaryFromRaw(id: string, raw: string): LocalSaveSummary | null {
  const parsed = readSaveEnvelope(raw)
  if (!parsed || !parsed.data || typeof parsed.data !== 'object' || !('player' in parsed.data)) return null
  const data = parsed.data as {
    player?: {
      name?: string
      cycle?: number
      planets?: Array<{ id?: string; name?: string }>
      saveMeta?: { savedAt?: number }
    }
  }
  const player = data.player
  if (!player) return null
  const planets = Array.isArray(player.planets) ? player.planets : []
  if (planets.length === 0) return null
  const planet = planets[0]
  return {
    id,
    name: player.name || '本机远征',
    day: 1,
    planet: planet?.name || '未知坐标',
    planetId: planet?.id,
    playtime: '—',
    updated: parsed.savedAt ?? player.saveMeta?.savedAt ?? Date.now(),
    cycle: player.cycle ?? 1,
    owner: parsed.owner
  }
}

function readRawFor(id: string): string[] {
  const key = localSaveStorageKey(id)
  const localRaw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  return [localRaw, saveStorage.getItem(key)].filter((value): value is string => Boolean(value))
}

/** 只读外层归属，不解密存档数据 */
function readOwnerFromRaw(raw: string): LocalSaveOwner | undefined {
  try {
    const parsed = JSON.parse(raw) as Partial<SaveEnvelope>
    return normalizeLocalSaveOwner(parsed.owner)
  } catch {
    return undefined
  }
}

/** 读取指定存档的建档账号；没有归属记录时返回 null */
export function localSaveOwnerOf(id: string): LocalSaveOwner | null {
  for (const raw of readRawFor(id)) {
    const owner = readOwnerFromRaw(raw)
    if (owner) return owner
  }
  return null
}

/** 当前账号是否为该存档的建档玩家 */
export const localSaveMatchesOwner = (id: string, owner: LocalSaveOwner): boolean =>
  sameLocalSaveOwner(localSaveOwnerOf(id), owner)

/** 列出本机所有单机存档摘要；不启动世界，也不修改 store。 */
export function readLocalSaveSummaries(account?: LocalSaveOwner): LocalSaveSummary[] {
  const keys = new Set(saveStorage.keys())
  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key) keys.add(key)
    }
  }

  const ids = new Map<string, string>()
  for (const key of keys) {
    if (key === APP_ID) ids.set(LEGACY_SAVE_ID, key)
    else if (key.startsWith(LOCAL_SAVE_PREFIX)) ids.set(key.slice(LOCAL_SAVE_PREFIX.length), key)
  }

  const summaries: LocalSaveSummary[] = []
  for (const id of ids.keys()) {
    for (const raw of readRawFor(id)) {
      const summary = saveSummaryFromRaw(id, raw)
      if (summary) {
        summaries.push(
          account ? { ...summary, locked: !sameLocalSaveOwner(summary.owner, account) } : summary
        )
        break
      }
    }
  }
  return summaries.sort((a, b) => b.updated - a.updated)
}

function applySaveRaw(store: GameStore, raw: string): boolean {
  const parsed = readSaveEnvelope(raw)
  if (!parsed || !parsed.data || typeof parsed.data !== 'object' || !('player' in parsed.data)) return false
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
  return true
}

/** 启动或选择存档时水合单机存档；返回是否读到了有效存档 */
export function loadLocalGame(store: GameStore, saveId?: string, owner?: LocalSaveOwner): boolean {
  const preferredIds = [
    saveId,
    activeSaveId,
    getActiveLocalSaveId(),
    typeof localStorage !== 'undefined' && localStorage.getItem(APP_ID) ? LEGACY_SAVE_ID : null
  ].filter((value): value is string => Boolean(value))

  let targetId: string | null
  if (owner) {
    // 只加载当前账号的存档；活动指针指向别人的存档时自动回退到自己的最近存档
    targetId = preferredIds.find(id => localSaveMatchesOwner(id, owner)) ?? null
    if (!targetId) targetId = readLocalSaveSummaries(owner).find(summary => !summary.locked)?.id ?? null
  } else {
    targetId = preferredIds[0] ?? readLocalSaveSummaries()[0]?.id ?? null
  }
  if (!targetId) return false
  if (owner && !localSaveMatchesOwner(targetId, owner)) return false

  const candidates = readRawFor(targetId)
  for (const raw of candidates) {
    if (!applySaveRaw(store, raw)) continue
    activeSaveId = targetId
    setActiveLocalSaveId(targetId)
    // 把兜底值同步回内存/IDB，避免设置页立即导出时读到旧值
    if (typeof localStorage !== 'undefined' && localStorage.getItem(localSaveStorageKey(targetId)) === raw) {
      saveStorage.setItem(localSaveStorageKey(targetId), raw)
    }
    return true
  }
  return false
}

/**
 * 删除一份本机单机存档。
 *
 * 同时清 IndexedDB 与 localStorage 兜底，并在活动指针指向它时清空指针，
 * 避免下次启动把已删除的档当成"当前存档"再次载入。账号与在线角色不受影响。
 */
export async function deleteLocalSave(id: string): Promise<boolean> {
  if (!id) return false
  const key = localSaveStorageKey(id)
  const existed = readRawFor(id).length > 0
  saveStorage.removeItem(key)
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(key)
    } catch {
      // 隐私模式下 localStorage 不可用，IDB 已删除即可
    }
  }
  if ((getActiveLocalSaveId() || activeSaveId) === id) {
    saveStorage.removeItem(ACTIVE_SAVE_KEY)
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(ACTIVE_SAVE_KEY)
      } catch {
        // 同上
      }
    }
    activeSaveId = null
  }
  await flushSaveStorage()
  return existed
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
  const id = activeSaveId || getActiveLocalSaveId() || LEGACY_SAVE_ID
  // 归属一经写入不再变更：已有存档保留原建档玩家，新存档使用当前账号
  const owner = localSaveOwnerOf(id) ?? saveOwnerContext
  if (!owner) {
    console.warn('[save] 当前没有建档账号，跳过本地存档写入')
    return false
  }
  activeSaveId = id
  setActiveLocalSaveId(id)
  const factory = store.player?.factory?.factory
  if (factory) getActivePlugins()?.captureState(factory)
  const data = encryptData(toRaw(store.$state))
  if (!data) return false
  const envelope: SaveEnvelope = {
    version: SAVE_ENVELOPE_VERSION,
    content: contentMetaOf(getActiveContent()),
    data,
    savedAt: Date.now(),
    owner
  }
  writeLocalSaveRaw(id, JSON.stringify(envelope))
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
