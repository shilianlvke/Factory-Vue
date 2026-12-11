/* ============================================================
   state · local archive, accounts, settings
   ============================================================ */

import { PLANET_TYPES, GALAXIES, ORBITS, FACTIONS, DEMO_ACCOUNT, SAVE_SEED } from './data'
import { runtime } from './runtime'

const KEY = 'factory-vue.arrival.v2'

export const DEFAULT_SETTINGS = {
  quality: 'high',
  events: 'standard',
  motion: 'full',
  sound: true,
  fps: false
}

const now = () => Date.now()

const uid = () => {
  try {
    if (crypto?.randomUUID) return crypto.randomUUID().slice(0, 8)
  } catch {}
  return Math.random().toString(36).slice(2, 10)
}

const safeParse = (raw: any) => {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

let memoryOnly = false
let store: any = null

const blankStore = () => ({
  version: 2,
  accounts: [],
  session: null,
  saves: {},
  settings: { ...DEFAULT_SETTINGS },
  stats: { firstSeen: now(), visits: 0 }
})

export function loadStore() {
  if (store) return store
  let base: any = null
  try {
    base = safeParse(localStorage.getItem(KEY))
  } catch {
    memoryOnly = true
  }
  if (!base || typeof base !== 'object') base = blankStore()
  base.accounts = Array.isArray(base.accounts) ? base.accounts : []
  base.saves = base.saves && typeof base.saves === 'object' ? base.saves : {}
  base.settings = { ...DEFAULT_SETTINGS, ...(base.settings || {}) }
  base.stats = { firstSeen: now(), visits: 0, ...(base.stats || {}) }
  base.stats.visits += 1
  store = base
  persist()
  return store
}

export function persist() {
  if (!store || memoryOnly) return
  try {
    localStorage.setItem(KEY, JSON.stringify(store))
  } catch {
    memoryOnly = true
  }
}

export function isMemoryOnly() {
  return memoryOnly
}

export function resetStore() {
  try {
    localStorage.removeItem(KEY)
  } catch {}
  store = blankStore()
  persist()
  return store
}

/* ---------- hashing ---------- */

const PASSWORD_ITERATIONS = 210_000

function fallbackHash(text: any) {
  let h1 = 0x811c9dc5
  let h2 = 0xc2b2ae35
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 16777619)
    h2 = Math.imul(h2 ^ c, 2246822519)
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
}

const toHex = (buffer: any) =>
  Array.from(new Uint8Array(buffer))
    .map((b: any) => b.toString(16).padStart(2, '0'))
    .join('')

export async function hashPassword(password: any, salt: any, iterations: any = PASSWORD_ITERATIONS) {
  const text = String(password ?? '')
  try {
    if (crypto?.subtle) {
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(text), 'PBKDF2', false, ['deriveBits'])
      const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations, hash: 'SHA-256' },
        key,
        256
      )
      return toHex(bits)
    }
  } catch {}
  let out = fallbackHash(`fv.arrival::${salt}::${text}`)
  for (let i = 0; i < Math.min(iterations, 8000); i++) out = fallbackHash(`${out}:${i}`)
  return out
}

const makeSalt = () => {
  try {
    if (crypto?.getRandomValues) {
      const bytes = crypto.getRandomValues(new Uint8Array(16))
      return toHex(bytes)
    }
  } catch {}
  return `${Math.random().toString(36).slice(2, 10)}${now().toString(36)}`
}

export async function verifyPassword(account: any, password: any) {
  if (!account?.pass?.hash) return false
  const hash = await hashPassword(password, account.pass.salt, account.pass.iterations || PASSWORD_ITERATIONS)
  return hash === account.pass.hash
}

/* ---------- lookups ---------- */

export const planetById = (id: any): any => PLANET_TYPES.find((p: any) => p.id === id) || PLANET_TYPES[0]
export const galaxyById = (id: any): any => GALAXIES.find((g: any) => g.id === id) || GALAXIES[0]
export const factionById = (id: any): any => FACTIONS.find((f: any) => f.id === id) || FACTIONS[0]
export const orbitById = (id: any): any => ORBITS.find((o: any) => o.id === id) || ORBITS[1]

export function systemOf(galaxyId: any, systemId: any): any {
  const g = galaxyById(galaxyId)
  return g.systems.find((s: any) => s.id === systemId) || g.systems[0]
}

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']

export function homeworldInfo(hw: any): any {
  const h = hw || {}
  const g = galaxyById(h.galaxy)
  const s = systemOf(g.id, h.system)
  const o = orbitById(h.orbit)
  const p = planetById(h.planet)
  const orbitIndex = Math.max(
    0,
    ORBITS.findIndex((x: any) => x.id === o.id)
  )
  return {
    galaxy: g,
    system: s,
    orbit: o,
    planet: p,
    planetName: `${p.name}·${s.name}`,
    name: `${p.name}·${s.name} ${ROMAN[orbitIndex]}`,
    code: `${g.code} / ${s.code} / ${o.code}`,
    coords: [g.code, s.code, o.code, p.code],
    orbitIndex
  }
}

export function randomHomeworld(): any {
  const g = GALAXIES[Math.floor(Math.random() * GALAXIES.length)]!
  const s = g.systems[Math.floor(Math.random() * g.systems.length)]!
  const o = ORBITS[Math.floor(Math.random() * ORBITS.length)]!
  const p = PLANET_TYPES[Math.floor(Math.random() * PLANET_TYPES.length)]!
  return { galaxy: g.id, system: s.id, orbit: o.id, planet: p.id }
}

export function randomAvatar() {
  return `sigil-${1 + Math.floor(Math.random() * 6)}`
}

/* ---------- accounts ---------- */

export function accountsList() {
  return loadStore().accounts
}

export function accountByCallsign(callsign: any) {
  const q = String(callsign || '')
    .trim()
    .toLowerCase()
  return loadStore().accounts.find((a: any) => a.callsign.toLowerCase() === q)
}

export function accountSession() {
  const s = loadStore().session
  if (!s) return null
  return loadStore().accounts.find((a: any) => a.id === s.accountId) || null
}

export function isCallsignTaken(callsign: any, exceptId: any = null) {
  const q = String(callsign || '')
    .trim()
    .toLowerCase()
  return loadStore().accounts.some((a: any) => a.id !== exceptId && a.callsign.toLowerCase() === q)
}

export function isEmailTaken(email: any, exceptId: any = null) {
  const q = String(email || '')
    .trim()
    .toLowerCase()
  return loadStore().accounts.some((a: any) => a.id !== exceptId && (a.email || '').toLowerCase() === q)
}

export async function createAccount(input: any) {
  const s = loadStore()
  const salt = makeSalt()
  const passwordHash = await hashPassword(input.password, salt)
  const account = {
    id: uid(),
    callsign: String(input.callsign || '')
      .trim()
      .toUpperCase(),
    email: String(input.email || '')
      .trim()
      .toLowerCase(),
    // 注册票据只用于首次联机建号：60 分钟内有效、绑定本设备，过期后需重新验证
    emailTicket: String(input.emailTicket || ''),
    emailTicketExpiresAt: input.emailTicket ? now() + 60 * 60 * 1000 : 0,
    pass: { salt, hash: passwordHash, iterations: PASSWORD_ITERATIONS },
    profile: {
      displayName: input.displayName || input.callsign,
      faction: input.faction || 'frontier',
      bio: input.bio || '',
      avatar: input.avatar || randomAvatar()
    },
    homeworld: input.homeworld || randomHomeworld(),
    createdAt: now(),
    lastLogin: now()
  }
  account.homeworld = {
    ...account.homeworld,
    label: account.homeworld.label || homeworldInfo(account.homeworld).name
  }
  s.accounts.push(account)
  s.session = { accountId: account.id, at: now() }
  s.saves[account.id] = []
  persist()
  const rt = runtime()
  if (rt?.accountCreated) {
    try {
      await rt.accountCreated(account, input.password, input.emailTicket)
    } catch (err) {
      console.warn('[arrival] account bridge failed', err)
    }
  }
  return account
}

export async function loginAccount(identifier: any, password: any) {
  const q = String(identifier || '')
    .trim()
    .toLowerCase()
  const s = loadStore()
  let account = s.accounts.find((a: any) => a.callsign.toLowerCase() === q || (a.email || '').toLowerCase() === q)
  let verifiedByServer = false
  if (!account) {
    const rt = runtime()
    if (rt?.recoverRemoteAccount) {
      let remote: any = null
      try {
        remote = await rt.recoverRemoteAccount(String(identifier || '').trim(), String(password || ''))
      } catch (err) {
        console.warn('[arrival] remote account recovery failed', err)
      }
      if (!remote?.ok) {
        const error = String(remote?.error || 'network')
        if (error === 'invalid_credentials') {
          return { ok: false, code: 'bad-pass', message: '账号或通行密钥不正确，请重新输入。' }
        }
        if (error === 'account_locked') {
          return { ok: false, code: 'locked', message: '通行密钥连续输错，账号已暂时锁定，请稍后再试。' }
        }
        if (error === 'account_disabled') {
          return { ok: false, code: 'disabled', message: '该账号已被禁用。' }
        }
        if (error === 'too_many_attempts') {
          return { ok: false, code: 'rate-limited', message: '登录失败次数过多，请稍后再试。' }
        }
        if (error === 'password_required') {
          return { ok: false, code: 'password-required', message: '该账号尚未设置密码，请先在原设备登录并设置密码。' }
        }
        return {
          ok: false,
          code: 'server-unreachable',
          message: '未找到本地指挥官档案，且无法连接游戏服务器。请检查网络或服务器地址后重试。'
        }
      }
      const recovered = remote.account
      const existing = s.accounts.find(
        (a: any) =>
          a.id === recovered.id || (a.callsign || '').toLowerCase() === String(recovered.callsign || '').toLowerCase()
      )
      if (existing) {
        account = existing
        const salt = makeSalt()
        existing.pass = { salt, hash: await hashPassword(String(password || ''), salt) }
        verifiedByServer = true
      } else {
        const salt = makeSalt()
        account = {
          id: recovered.id || uid(),
          callsign: recovered.callsign,
          email: recovered.email || '',
          pass: { salt, hash: await hashPassword(String(password || ''), salt) },
          profile: {
            displayName: recovered.profile?.displayName || recovered.callsign,
            faction: recovered.profile?.faction || 'industry',
            bio: recovered.profile?.bio || '',
            avatar: recovered.profile?.avatar || ''
          },
          homeworld: recovered.homeworld || randomHomeworld(),
          createdAt: Number(recovered.createdAt) || now(),
          lastLogin: now()
        }
        s.accounts.push(account)
        if (!Array.isArray(s.saves[account.id])) s.saves[account.id] = []
        verifiedByServer = true
      }
    }
  }
  if (!account) return { ok: false, code: 'not-found', message: '未找到匹配的指挥官档案。' }
  const valid = verifiedByServer || (await verifyPassword(account, password))
  if (!valid) return { ok: false, code: 'bad-pass', message: '通行密钥不正确，请重新输入。' }
  account.lastLogin = now()
  s.session = { accountId: account.id, at: now() }
  persist()
  const rt = runtime()
  if (rt?.accountLoggedIn) rt.accountLoggedIn(account, password)
  return { ok: true, account }
}

export function logout() {
  const s = loadStore()
  s.session = null
  persist()
  runtime()?.loggedOut?.()
}

export function updateAccount(id: any, patch: any) {  const s = loadStore()
  const account = s.accounts.find((a: any) => a.id === id)
  if (!account) return null
  if (patch.profile) account.profile = { ...account.profile, ...patch.profile }
  if (patch.homeworld) account.homeworld = { ...account.homeworld, ...patch.homeworld }
  persist()
  runtime()?.accountUpdated?.(account)
  return account
}

/** 服务端重置密码后同步本地档案摘要，避免下一次本地登录仍按旧密钥校验 */
export async function resetLocalPassword(email: any, password: any) {
  const q = String(email || '')
    .trim()
    .toLowerCase()
  const account = loadStore().accounts.find((a: any) => (a.email || '').toLowerCase() === q)
  if (!account) return false
  const salt = makeSalt()
  account.pass = { salt, hash: await hashPassword(String(password || ''), salt), iterations: PASSWORD_ITERATIONS }
  persist()
  return true
}

/** 首次联机建号成功后清除注册票据，避免长期留在本地存储 */
export function clearEmailTicket(id: any) {
  const account = loadStore().accounts.find((a: any) => a.id === id)
  if (!account || (!account.emailTicket && !account.emailTicketExpiresAt)) return false
  delete account.emailTicket
  delete account.emailTicketExpiresAt
  persist()
  return true
}

/** 换绑成功后同步本地档案邮箱（仅本地命中时更新，不影响其它设备） */
export function updateLocalEmail(email: any) {
  const q = String(email || '')
    .trim()
    .toLowerCase()
  if (!q) return false
  const account = accountSession()
  if (!account) return false
  account.email = q
  persist()
  return true
}

export async function ensureDemoAccount({ signIn = true }: any = {}) {
  const s = loadStore()
  let account = s.accounts.find((a: any) => a.callsign === DEMO_ACCOUNT.callsign)
  if (!account) {
    const salt = makeSalt()
    account = {
      id: uid(),
      callsign: DEMO_ACCOUNT.callsign,
      email: DEMO_ACCOUNT.email,
      pass: { salt, hash: await hashPassword(DEMO_ACCOUNT.password, salt) },
      profile: {
        displayName: DEMO_ACCOUNT.displayName,
        faction: DEMO_ACCOUNT.faction,
        bio: DEMO_ACCOUNT.bio,
        avatar: DEMO_ACCOUNT.avatar
      },
      homeworld: { ...DEMO_ACCOUNT.homeworld },
      createdAt: now() - 1000 * 60 * 60 * 24 * 97,
      lastLogin: now(),
      demo: true
    }
    s.accounts.push(account)
  }
  if (!s.saves[account.id] || s.saves[account.id].length === 0) {
    s.saves[account.id] = SAVE_SEED.map((row: any, i: any) => ({
      id: uid(),
      ...row,
      updated: now() - 1000 * 60 * 60 * (i * 19 + 2)
    }))
  }
  if (signIn) s.session = { accountId: account.id, at: now() }
  persist()
  return account
}

export function getSaves(accountId: any) {
  const rt = runtime()
  if (rt?.getSaves) return rt.getSaves(accountId)
  const s = loadStore()
  if (!s.saves[accountId]) s.saves[accountId] = []
  return s.saves[accountId]
}

export function addSave(accountId: any, save: any) {
  const rt = runtime()
  if (rt?.addSave) return rt.addSave(accountId, save)
  return null
}

export function removeSave(accountId: any, saveId: any) {
  runtime()?.removeSave?.(accountId, saveId)
}

export function touchSave(accountId: any, saveId: any) {
  const rt = runtime()
  if (rt?.touchSave) return rt.touchSave(accountId, saveId)
  return null
}

/* ---------- settings ---------- */

export function getSettings() {
  return loadStore().settings
}

export function setSettings(patch: any) {
  const s = loadStore()
  s.settings = { ...s.settings, ...patch }
  persist()
  applySettings()
  return s.settings
}

export function applySettings() {
  const st = getSettings()
  runtime()?.applySettings?.(st)
}

/* ---------- formatting ---------- */

export function formatClock(date: any = new Date()) {
  return date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function formatDay(date: any = new Date()) {
  const y = date.getFullYear()
  const m = `${date.getMonth() + 1}`.padStart(2, '0')
  const d = `${date.getDate()}`.padStart(2, '0')
  return `${y}.${m}.${d}`
}

export function relativeTime(ts: any) {
  if (!ts) return '刚刚'
  const diff = Math.max(0, now() - ts)
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  if (day === 1) return '昨天'
  if (day < 30) return `${day} 天前`
  return `${Math.floor(day / 30)} 个月前`
}

export function playtimeTotal(saves: any) {
  return (saves || []).reduce((sum: any, s: any) => {
    const m = /(\d+)/.exec(s.playtime || '0')
    return sum + (m ? Number(m[1]) : 0)
  }, 0)
}

export function escapeHTML(value: any) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function roman(n: any) {
  return ROMAN[n] || `${n + 1}`
}

export function stKey() {
  return KEY
}
