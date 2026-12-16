/* ============================================================
   state · local archive, accounts, settings
   ============================================================ */

import { PLANET_TYPES, FACTIONS } from './data'
import { runtime } from './runtime'
import { sceneTypeOfBiome, defaultHomeworld, homeworldInfo, randomHomeworld } from './homeworld'

const KEY = 'factory-vue.arrival.v2'
/** 模组同步等场景留下的“重新验证口令”标记 */
export const ARRIVAL_RELOGIN_KEY = 'factory-vue.arrival.relogin'

export const DEFAULT_SETTINGS = {
  quality: 'high',
  events: 'standard',
  motion: 'full',
  sound: true,
  fps: false
}

const now = () => Date.now()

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

/**
 * 服务器更新后清理本机登录态与本地账号档案。
 *
 * 只清 `accounts` 与 `session`：单机存档、设置和统计留在原存储键里，
 * 重新登录同一账号后仍按建档归属进入原存档。
 */
export function clearLocalAccountRecords() {
  const s = loadStore()
  s.accounts = []
  s.session = null
  persist()
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(ARRIVAL_RELOGIN_KEY)
  } catch {
    // 隐私模式下会话存储可能不可用
  }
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

/**
 * 星球视觉查询：既接受旧的演示星球 ID（世界场景仍在使用），
 * 也接受业务星图的真实地貌 ID。
 */
export const planetById = (id: any): any => {
  const direct = PLANET_TYPES.find((p: any) => p.id === id)
  if (direct) return direct
  const scene = sceneTypeOfBiome(id)
  return PLANET_TYPES.find((p: any) => p.id === scene) || PLANET_TYPES[0]
}
export const factionById = (id: any): any => FACTIONS.find((f: any) => f.id === id) || FACTIONS[0]

export { homeworldInfo, randomHomeworld, defaultHomeworld }

/** 档案坐标 → 数字坐标 + 真实地貌；没有有效坐标时返回 null。 */
export function normalizeHomeworld(raw: any): any | null {
  if (!raw || typeof raw !== 'object') return null
  const galaxy = Number(raw.galaxy)
  const system = Number(raw.system)
  const orbit = Number(raw.orbit)
  if (
    !Number.isInteger(galaxy) ||
    galaxy < 1 ||
    galaxy > 192 ||
    !Number.isInteger(system) ||
    system < 1 ||
    system > 64 ||
    !Number.isInteger(orbit) ||
    orbit < 1 ||
    orbit > 10
  ) {
    return null
  }
  const info = homeworldInfo({ galaxy, system, orbit, planet: raw.planet || raw.planetType || 'lush' })
  return {
    galaxy,
    system,
    orbit,
    planet: info.planetType,
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : info.name
  }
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
  const q = normalizeAccountEmail(email)
  return loadStore().accounts.some((a: any) => a.id !== exceptId && normalizeAccountEmail(a.email) === q)
}

function normalizeAccountEmail(value: any): string {
  return String(value || '')
    .trim()
    .toLowerCase()
}

/** 把旧档案的本地存档迁移到新账号，按存档 ID 去重，避免重注册时丢单人存档。 */
function moveLocalSaves(target: any, fromId: any, toId: any): void {
  const sourceId = String(fromId || '')
  const keepId = String(toId || '')
  if (!sourceId || !keepId || sourceId === keepId) return
  const source = target.saves[sourceId]
  if (!Array.isArray(source) || source.length === 0) {
    delete target.saves[sourceId]
    return
  }
  const kept = Array.isArray(target.saves[keepId]) ? target.saves[keepId] : []
  const seen = new Set(kept.map((row: any) => row?.id).filter(Boolean))
  for (const row of source) {
    if (row?.id && seen.has(row.id)) continue
    kept.push(row)
    if (row?.id) seen.add(row.id)
  }
  target.saves[keepId] = kept
  delete target.saves[sourceId]
}

/** 服务器已确认该邮箱可用时，清掉本地指向旧服务器账号的同邮箱档案，并把存档接过来。 */
function reconcileEmailDuplicates(target: any, email: any, keepId: any): void {
  const q = normalizeAccountEmail(email)
  const keep = String(keepId || '')
  if (!q || !keep) return
  const stale = target.accounts.filter(
    (account: any) => account.id !== keep && normalizeAccountEmail(account.email) === q
  )
  for (const account of stale) {
    moveLocalSaves(target, account.id, keep)
    if (target.session?.accountId === account.id) target.session = { accountId: keep, at: now() }
    target.accounts = target.accounts.filter((item: any) => item.id !== account.id)
  }
}

/** 用服务器账号摘要恢复/接管本地档案；账号 ID 统一使用服务器 ID。 */
async function adoptRemoteAccount(recovered: any, password: any, target: any) {
  const serverId = String(recovered?.id || '')
  if (!serverId) throw new Error('服务器账号摘要缺少 ID')
  const email = normalizeAccountEmail(recovered.email)
  const callsign = String(recovered.callsign || '')
  let account = target.accounts.find((item: any) => item.id === serverId || String(item.serverId || '') === serverId)
  if (!account && email) {
    account = target.accounts.find((item: any) => normalizeAccountEmail(item.email) === email)
  }
  if (!account && callsign) {
    account = target.accounts.find((item: any) => String(item.callsign || '').toLowerCase() === callsign.toLowerCase())
  }
  if (account) {
    account = await mergeRemoteAccount(account, recovered, password)
    const oldId = String(account.id)
    if (oldId !== serverId) {
      moveLocalSaves(target, oldId, serverId)
      if (target.session?.accountId === oldId) target.session = { accountId: serverId, at: now() }
      account.id = serverId
    }
  } else {
    account = {
      id: serverId,
      callsign: recovered.callsign,
      email: recovered.email || '',
      profile: {
        displayName: recovered.profile?.displayName || recovered.callsign,
        faction: recovered.profile?.faction || 'frontier',
        bio: recovered.profile?.bio || '',
        avatar: recovered.profile?.avatar || ''
      },
      homeworld: recovered.homeworld || undefined,
      ...(recovered.region ? { region: recovered.region } : {}),
      createdAt: Number(recovered.createdAt) || now(),
      lastLogin: now()
    }
    account = await mergeRemoteAccount(account, recovered, password)
    target.accounts.push(account)
  }
  reconcileEmailDuplicates(target, email, serverId)
  if (!Array.isArray(target.saves[serverId])) target.saves[serverId] = []
  return account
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

/** 注册确认页：预检即将永久绑定的发行区；不创建账号 */
export async function previewRegistrationRegion() {
  const rt = runtime()
  if (!rt?.previewRegion) return { ok: false, error: 'network' }
  try {
    return await rt.previewRegion()
  } catch {
    return { ok: false, error: 'network' }
  }
}

/** 待复核纠偏：指挥甲板按钮入口；只在服务端确认可用时才发起 */
export async function rebindAccountRegion() {
  const rt = runtime()
  if (!rt?.rebindRegion) return { ok: false, error: 'network' }
  try {
    return await rt.rebindRegion()
  } catch {
    return { ok: false, error: 'network' }
  }
}

/**
 * 删除当前账号在本宇宙的角色：母星释放可再落户，账号与账号级模板保留。
 * `confirm` 需要与服务端呼号一致，服务端会再次校验。
 */
export async function deleteOnlineCharacter(confirm: string) {
  const rt = runtime()
  if (!rt?.deleteCharacter) return { ok: false, error: 'network' }
  try {
    return await rt.deleteCharacter(confirm)
  } catch {
    return { ok: false, error: 'network' }
  }
}

/** 角色删除后清掉本地档案里的母星，指挥甲板回到「尚未选择母星」 */
export function clearAccountCharacter(id: any) {
  const s = loadStore()
  const account = s.accounts.find((a: any) => a.id === id)
  if (!account) return null
  delete account.homeworld
  persist()
  return account
}

export async function createAccount(input: any) {  const rt = runtime()
  const s = loadStore()
  const chosenCallsign = String(input.callsign || '')
    .trim()
    .toUpperCase()
  const chosenHomeworld = input.homeworld ? normalizeHomeworld(input.homeworld) : null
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
        ...(chosenHomeworld ? { homeworld: chosenHomeworld } : {})
      })
    } catch {
      remote = { ok: false, error: 'network' }
    }
    if (!remote || !remote.ok) {
      const code = String(remote?.error || 'network')
      // 注册请求可能已在服务器成功、只是响应丢失；仅当本地没有同邮箱档案时，
      // 用邮箱+密码确认账号归属后直接接管，避免把已有账号的密码错误计入失败次数。
      const hasLocalEmail = s.accounts.some(
        (account: any) => normalizeAccountEmail(account.email) === normalizeAccountEmail(input.email)
      )
      if (code === 'email_taken' && !hasLocalEmail && rt.recoverRemoteAccount) {
        try {
          const recovered = await rt.recoverRemoteAccount(
            String(input.email || '').trim(),
            String(input.password || '')
          )
          if (recovered?.ok && recovered.account?.id) {
            const account = await adoptRemoteAccount(recovered.account, input.password, s)
            s.session = { accountId: account.id, at: now() }
            persist()
            try {
              await rt.accountCreated?.(account, input.password, '')
            } catch (err) {
              console.warn('[arrival] account bridge failed', err)
            }
            return account
          }
        } catch (err) {
          console.warn('[arrival] account adopt failed', err)
        }
      }
      if (transientRegistrationError(code)) {
        const error = new Error('无法连接游戏服务器。单机与联机都必须先创建服务器账号，请检查网络后重试。') as Error & {
          code?: string
        }
        error.code = 'network'
        throw error
      }
      const error = new Error(registrationErrorText(code)) as Error & { code?: string }
      error.code = code
      throw error
    }
  } else {
    const error = new Error('当前入口没有连接游戏服务器，无法创建账号。') as Error & { code?: string }
    error.code = 'network'
    throw error
  }

  const salt = makeSalt()
  const passwordHash = await hashPassword(input.password, salt)
  const account: any = {
    ...remote.account,
    id: String(remote.account.id),
    serverId: String(remote.account.serverId || remote.account.id),
    emailTicket: ''
  }
  account.pass = { salt, hash: passwordHash, iterations: PASSWORD_ITERATIONS }
  account.profile = {
    displayName: account.profile?.displayName || account.callsign,
    faction: account.profile?.faction || 'frontier',
    bio: account.profile?.bio || '',
    avatar: account.profile?.avatar || randomAvatar()
  }
  const homeworld = account.homeworld ? normalizeHomeworld(account.homeworld) : null
  if (homeworld) account.homeworld = homeworld
  else delete account.homeworld
  account.createdAt = Number(account.createdAt) || now()
  account.lastLogin = now()
  if (s.accounts.some((item: any) => item.id === account.id)) {
    s.accounts = s.accounts.filter((item: any) => item.id !== account.id)
  }
  s.accounts.push(account)
  reconcileEmailDuplicates(s, account.email, account.id)
  s.session = { accountId: account.id, at: now() }
  if (!Array.isArray(s.saves[account.id])) s.saves[account.id] = []
  persist()
  if (rt?.accountCreated) {
    try {
      await rt.accountCreated(account, input.password, '')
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
  // 服务器账号已存在/已验证，旧的注册票据不再需要，避免下次登录误带过期票据。
  delete account.emailTicket
  delete account.emailTicketExpiresAt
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
    account.homeworld = normalizeHomeworld(recovered.homeworld)
  }
  if (recovered.region && typeof recovered.region === 'object') account.region = recovered.region
  return account
}

export async function loginAccount(identifier: any, password: any) {
  const q = String(identifier || '')
    .trim()
    .toLowerCase()
  const s = loadStore()
  const emailQuery = q.includes('@')
  const candidates = s.accounts.filter((a: any) =>
    emailQuery ? normalizeAccountEmail(a.email) === q : String(a.callsign || '').toLowerCase() === q
  )
  let account = candidates.sort((a: any, b: any) => Number(b.lastLogin || 0) - Number(a.lastLogin || 0))[0]
  if (!account) {
    account = s.accounts.find((a: any) =>
      emailQuery ? String(a.callsign || '').toLowerCase() === q : normalizeAccountEmail(a.email) === q
    )
  }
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
      account = await adoptRemoteAccount(recovered, password, s)
      verifiedByServer = true
    }
  }
  if (!account) return { ok: false, code: 'not-found', message: '未找到匹配的指挥官档案。' }
  // 单机与联机都要求服务器账号；本地档案必须能从服务器确认归属
  if (!account.serverId) {
    const rt = runtime()
    if (!rt?.recoverRemoteAccount) {
      return {
        ok: false,
        code: 'server-unreachable',
        message: '该档案没有服务器账号。请连接游戏服务器后重新登录。'
      }
    }
    let remote: any = null
    try {
      remote = await rt.recoverRemoteAccount(String(identifier || '').trim(), String(password || ''))
    } catch (err) {
      console.warn('[arrival] remote account verify failed', err)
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
      return {
        ok: false,
        code: 'server-unreachable',
        message: '该档案尚未绑定服务器账号，且当前无法连接服务器。请检查网络后重试。'
      }
    }
    account = await adoptRemoteAccount(remote.account, password, s)
    verifiedByServer = true
  }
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
        account = await adoptRemoteAccount(remote.account, password, s)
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

export function updateAccount(id: any, patch: any) {
  const s = loadStore()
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
  const q = normalizeAccountEmail(email)
  if (!q) return false
  const s = loadStore()
  const account = accountSession()
  if (!account) return false
  account.email = q
  // 换绑到服务器已确认可用的邮箱时，清掉本地同邮箱的旧/孤儿档案，避免下次登录选错账号。
  reconcileEmailDuplicates(s, q, account.id)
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
  delete account.emailTicket
  delete account.emailTicketExpiresAt
  if (server?.id) account.serverId = String(server.id)
  if (server?.email) account.email = String(server.email).trim().toLowerCase()
  if (server?.name) account.callsign = String(server.name)
  if (account.email) reconcileEmailDuplicates(s, account.email, account.id)
  // 发行区由服务器权威；本地只做展示缓存，用于指挥甲板离线提示
  if (server?.region && typeof server.region === 'object') account.region = server.region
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

/** 待复核纠偏成功后回写本地档案里的发行区，供指挥甲板直接显示 */
export function setAccountRegion(id: any, region: any) {
  const s = loadStore()
  const account = s.accounts.find((a: any) => a.id === id)
  if (!account) return null
  if (region && typeof region === 'object') account.region = region
  else delete account.region
  persist()
  return account
}

/** 服务器明确拒绝首次注册时撤销刚落的本地档案，避免留下无法联机的孤儿账号 */export function discardPendingAccount(id: any, allowUnlinked = false) {
  const s = loadStore()
  const index = s.accounts.findIndex((a: any) => a.id === id)
  if (index < 0) return false
  const account = s.accounts[index]
  if (account?.serverId && !allowUnlinked) return false
  if (Array.isArray(s.saves[id]) && s.saves[id].length > 0) return false
  s.accounts.splice(index, 1)
  if (s.session?.accountId === id) s.session = null
  delete s.saves[id]
  persist()
  return true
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

export function stKey() {
  return KEY
}
