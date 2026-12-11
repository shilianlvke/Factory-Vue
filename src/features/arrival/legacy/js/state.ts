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

function registrationErrorText(code: string): string {
  switch (code) {
    case 'name_taken':
      return '该呼号已被占用，请换一个。'
    case 'email_taken':
      return '该邮箱已注册，请返回登录；忘记密码可用邮箱重置。'
    case 'email_ticket_invalid':
      return '邮箱验证票据无效，请返回身份步骤重新获取验证码。'
    case 'email_ticket_expired':
      return '邮箱验证已过期，请返回身份步骤重新获取验证码。'
    case 'email_verification_required':
      return '服务器要求邮箱验证，请返回身份步骤完成验证。'
    case 'email_verification_unavailable':
      return '服务器尚未配置官方发件邮箱，暂时无法注册。'
    case 'registration_closed':
      return '服务器当前关闭了注册。'
    case 'server_full':
      return '服务器账号数量已达上限。'
    case 'password_required':
      return '通行密钥不符合服务器要求。'
    case 'email_invalid':
      return '邮箱格式不正确。'
    default:
      return '服务器拒绝了本次注册，请稍后重试。'
  }
}

/** 只有网络不可达时才允许退回本地档案；服务器明确拒绝时不能落本地账号 */
const transientRegistrationError = (code: string): boolean =>
  code === 'network' || code === 'timeout' || code === 'invalid_response'

export async function createAccount(input: any) {
  const rt = runtime()
  const chosenCallsign = String(input.callsign || '')
    .trim()
    .toUpperCase()
  const chosenHomeworld = input.homeworld || randomHomeworld()
  const chosenAvatar = input.avatar || randomAvatar()
  let remote: any = null
  if (rt?.registerRemoteAccount) {
    try {
      remote = await rt.registerRemoteAccount({
        callsign: chosenCallsign,
        email: input.email,
        password: input.password,
        emailTicket: input.emailTicket,
        displayName: input.displayName || chosenCallsign,
        faction: input.faction,
        bio: input.bio,
        avatar: chosenAvatar,
        homeworld: chosenHomeworld
      })
    } catch {
      remote = { ok: false, error: 'network' }
    }
    if (remote && !remote.ok && !transientRegistrationError(String(remote.error || ''))) {
      const error = new Error(registrationErrorText(String(remote.error || ''))) as Error & { code?: string }
      error.code = String(remote.error || '')
      throw error
    }
  }

  const s = loadStore()
  const salt = makeSalt()
  const passwordHash = await hashPassword(input.password, salt)
  const online = Boolean(remote?.ok && remote.account?.id)
  const account: any = online
    ? {
        ...remote.account,
        id: String(remote.account.id),
        serverId: String(remote.account.serverId || remote.account.id),
        pendingServer: false,
        emailTicket: ''
      }
    : {
        id: uid(),
        serverId: '',
        pendingServer: Boolean(rt?.registerRemoteAccount),
        callsign: chosenCallsign,
        email: String(input.email || '')
          .trim()
          .toLowerCase(),
        // 注册票据只用于首次联机建号：60 分钟内有效、绑定本设备，过期后需重新验证
        emailTicket: String(input.emailTicket || ''),
        emailTicketExpiresAt: input.emailTicket ? now() + 60 * 60 * 1000 : 0,
        profile: {
          displayName: input.displayName || chosenCallsign,
          faction: input.faction || 'frontier',
          bio: input.bio || '',
          avatar: chosenAvatar
        },
        homeworld: chosenHomeworld,
        createdAt: now(),
        lastLogin: now()
      }
  account.pass = { salt, hash: passwordHash, iterations: PASSWORD_ITERATIONS }
  account.profile = {
    displayName: account.profile?.displayName || account.callsign,
    faction: account.profile?.faction || 'frontier',
    bio: account.profile?.bio || '',
    avatar: account.profile?.avatar || randomAvatar()
  }
  const homeworld = account.homeworld || randomHomeworld()
  account.homeworld = {
    ...homeworld,
    label: homeworld.label || homeworldInfo(homeworld).name
  }
  account.createdAt = Number(account.createdAt) || now()
  account.lastLogin = now()
  s.accounts.push(account)
  s.session = { accountId: account.id, at: now() }
  s.saves[account.id] = []
  persist()
  if (rt?.accountCreated) {
    try {
      await rt.accountCreated(account, input.password, online ? '' : input.emailTicket)
    } catch (err) {
      console.warn('[arrival] account bridge failed', err)
    }
  }
  return account
}

async function mergeRemoteAccount(account: any, recovered: any, password: any) {
  const salt = makeSalt()
  account.pass = { salt, hash: await hashPassword(String(password || ''), salt), iterations: PASSWORD_ITERATIONS }
  account.serverId = String(recovered.id || account.serverId || '')
  account.pendingServer = false
  if (recovered.email) account.email = String(recovered.email).trim().toLowerCase()
  if (recovered.callsign) account.callsign = String(recovered.callsign)
  if (recovered.profile && typeof recovered.profile === 'object') {
    account.profile = {
      ...account.profile,
      displayName: String(recovered.profile.displayName || account.profile?.displayName || account.callsign),
      faction: recovered.profile.faction || account.profile?.faction || 'frontier',
      bio: String(recovered.profile.bio || account.profile?.bio || ''),
      avatar:
        typeof recovered.profile.avatar === 'string' && recovered.profile.avatar
          ? recovered.profile.avatar
          : account.profile?.avatar || ''
    }
  }
  if (recovered.homeworld) {
    account.homeworld = {
      ...recovered.homeworld,
      label: recovered.homeworld.label || homeworldInfo(recovered.homeworld).name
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
        account = await mergeRemoteAccount(existing, recovered, password)
        verifiedByServer = true
      } else {
        account = {
          id: recovered.id || uid(),
          callsign: recovered.callsign,
          email: recovered.email || '',
          profile: {
            displayName: recovered.profile?.displayName || recovered.callsign,
            faction: recovered.profile?.faction || 'frontier',
            bio: recovered.profile?.bio || '',
            avatar: recovered.profile?.avatar || ''
          },
          homeworld: recovered.homeworld || randomHomeworld(),
          createdAt: Number(recovered.createdAt) || now(),
          lastLogin: now()
        }
        account = await mergeRemoteAccount(account, recovered, password)
        s.accounts.push(account)
        if (!Array.isArray(s.saves[account.id])) s.saves[account.id] = []
        verifiedByServer = true
      }
    }
  }
  if (!account) return { ok: false, code: 'not-found', message: '未找到匹配的指挥官档案。' }
  let valid = verifiedByServer || (await verifyPassword(account, password))
  // 本地哈希可能因在线改密/重置而过期：本地校验失败时让服务器做最终裁决
  if (!valid) {
    const rt = runtime()
    if (rt?.recoverRemoteAccount) {
      let remote: any = null
      try {
        remote = await rt.recoverRemoteAccount(String(identifier || '').trim(), String(password || ''))
      } catch (err) {
        console.warn('[arrival] remote account verify failed', err)
      }
      if (remote?.ok) {
        account = await mergeRemoteAccount(account, remote.account, password)
        valid = true
      } else {
        const error = String(remote?.error || 'network')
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
        if (error === 'network' || error === 'timeout') {
          return {
            ok: false,
            code: 'server-unreachable',
            message: '本地档案的通行密钥已过期，且无法连接服务器校验。请检查网络后重试。'
          }
        }
      }
    }
  }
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

/** 在线改密后同步本地档案摘要，避免入口登录仍校验旧通行密钥 */
export async function updateLocalPassword(id: any, password: any) {
  const s = loadStore()
  const account = id ? s.accounts.find((a: any) => a.id === id) : accountSession()
  if (!account || !password) return false
  const salt = makeSalt()
  account.pass = { salt, hash: await hashPassword(String(password), salt), iterations: PASSWORD_ITERATIONS }
  persist()
  return true
}

/** 联机成功后把服务器账号 ID / 邮箱 / 呼号回写到本地档案 */
export function markAccountLinked(id: any, server: any) {
  const s = loadStore()
  const account = s.accounts.find((a: any) => a.id === id)
  if (!account) return null
  account.pendingServer = false
  if (server?.id) account.serverId = String(server.id)
  if (server?.email) account.email = String(server.email).trim().toLowerCase()
  if (server?.name) account.callsign = String(server.name)
  if (server?.profile && typeof server.profile === 'object') {
    account.profile = {
      ...account.profile,
      displayName: String(server.profile.displayName || account.profile?.displayName || account.callsign),
      bio: typeof server.profile.bio === 'string' ? server.profile.bio : account.profile?.bio || '',
      avatar:
        typeof server.profile.avatarUrl === 'string' && server.profile.avatarUrl.startsWith('data:image/')
          ? server.profile.avatarUrl
          : account.profile?.avatar || ''
    }
  }
  persist()
  return account
}

/** 服务器明确拒绝首次注册时撤销刚落的本地档案，避免留下无法联机的孤儿账号 */
export function discardPendingAccount(id: any, allowUnlinked = false) {
  const s = loadStore()
  const index = s.accounts.findIndex((a: any) => a.id === id)
  if (index < 0) return false
  const account = s.accounts[index]
  if (!account?.pendingServer && !allowUnlinked) return false
  if (Array.isArray(s.saves[id]) && s.saves[id].length > 0) return false
  s.accounts.splice(index, 1)
  if (s.session?.accountId === id) s.session = null
  delete s.saves[id]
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
