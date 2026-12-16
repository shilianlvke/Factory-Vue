/**
 * 抵达协议 ↔ 真实项目 的唯一桥接层。
 *
 * 入口原型保留自己成熟的 DOM/Three 场景实现；账号、存档、联机、路由与游戏运行时
 * 全部从这里进入 Pinia / 服务端，避免两套业务状态互相覆盖。
 */
import { nextTick } from 'vue'
import router from '@/router'
import { enterGameSession, leaveGameSession } from '@/core/gameSession'
import { configureArrivalLaunch } from '@/composables/useGameRuntime'
import { useGameStore } from '@/stores/gameStore'
import { useNetStore } from '@/stores/netStore'
import { defaultServerUrl } from '@/stores/netStore'
import { useProfileStore } from '@/stores/profileStore'
import { useUiStore } from '@/stores/uiStore'
import {
  createLocalSaveId,
  getActiveLocalSaveId,
  loadLocalGame,
  localSaveMatchesOwner,
  localSaveOwnerOf,
  localSaveOwnerOfAccount,
  readLocalSaveSummaries,
  setActiveLocalSaveId,
  setLocalSaveOwner,
  type LocalSaveOwner
} from '@/services/gamePersistence'
import { remoteLogin } from '@/services/accountRecovery'
import { flushSaveStorage, saveStorage } from '@/services/saveStorage'
import { APP_ID } from '@/config/brand'
import type {
  AccountRegionSummary,
  AccountSummary,
  ArrivalFactionId,
  ArrivalPlanetType,
  HomeworldCandidatesResultMessage,
  HomeworldClaimResultMessage,
  InviteClaimResultMessage,
  InviteResolveResultMessage,
  HomeworldSelection,
  TemplateCustomDeleteResultMessage,
  TemplateCustomSaveResultMessage,
  TemplateListResultMessage,
  TemplatePreviewResultMessage,
  TemplateShareCreateResultMessage,
  TemplateShareImportResultMessage,
  TemplateShareRevokeResultMessage
} from '@/core/protocol'
import { positionOfHomeworld, visualForHomeworldBiome } from '@/core/arrivalHomeworld'
import { homeworldLabelOf } from '@/logic/homeworld'

export interface ArrivalHomeworld {
  galaxy: number
  system: number
  orbit: number
  planet: ArrivalPlanetType
  label?: string
}

export interface ArrivalAccount {
  id: string
  /** 服务端账号 ID；本地档案在首次联机成功后回写 */
  serverId?: string
  callsign: string
  email: string
  profile: {
    displayName: string
    faction: ArrivalFactionId
    bio: string
    avatar: string
  }
  homeworld?: ArrivalHomeworld | null
  /** 服务端账号的发行区绑定；离线档案或旧服务端为空 */
  region?: ArrivalRegion
  createdAt: number
  lastLogin?: number
}

/** 账号发行区（坐标第一段）；`2e00` 为无法判定，需要复核 */
export interface ArrivalRegion {
  code: string
  name: string
  country?: string
  confidence: string
  needsReview: boolean
  /** 待复核纠偏是否已用过 */
  reviewUsed: boolean
}

export interface ArrivalSaveSummary {
  id: string
  name: string
  day: number
  planet: string
  playtime: string
  updated: number
  planetId?: string
  cycle?: number
  /** 当前登录账号不是建档玩家时锁定，不可载入 */
  locked?: boolean
  /** 建档账号呼号，用于锁定卡展示 */
  ownerName?: string
}

export interface ArrivalUniverse {
  id: string
  code: string
  name: string
  en: string
  status: 'online' | 'locked' | 'maintenance'
  builtin?: boolean
  address: string
  pop: number
  cap: number
  latency: string
  cycle: string
  desc: string
  tags: string[]
  lock?: string
}

export interface ArrivalVoyage {
  mode: 'single' | 'multi'
  save?: ArrivalSaveSummary | null
  /** 新建存档的预分配 id；仅在 voyage.save === null 时使用 */
  saveId?: string
  universe?: ArrivalUniverse
}

export interface ArrivalBridge {
  accountCreated(account: ArrivalAccount, password: string, emailTicket?: string): Promise<void>
  accountLoggedIn(account: ArrivalAccount, password: string): void
  /** 注册/找回密码：向邮箱发送 6 位验证码（HTTP，不依赖 WS 会话） */
  requestEmailCode(input: {
    email: string
    purpose: 'register' | 'reset'
  }): Promise<
    { ok: true; maskedEmail: string; cooldownSec: number; expiresInSec: number } | { ok: false; error: string }
  >
  /** 校验验证码，换取注册/重置票据 */
  verifyEmailCode(input: {
    email: string
    purpose: 'register' | 'reset'
    code: string
  }): Promise<{ ok: true; ticket: string; expiresAt: number } | { ok: false; error: string }>
  /** 凭重置票据直接修改服务端密码，并同步本地档案摘要 */
  resetPassword(input: {
    email: string
    ticket: string
    password: string
  }): Promise<{ ok: true } | { ok: false; error: string }>
  /** 新设备首次登录：向游戏服务器校验账号密码并取回档案 */
  recoverRemoteAccount(
    identifier: string,
    password: string
  ): Promise<{ ok: true; account: ArrivalAccount } | { ok: false; error: string }>
  /** 注册前预检：展示即将永久绑定的发行区，不创建账号 */
  previewRegion(): Promise<
    | { ok: true; region: { code: string; name: string; country?: string; confidence: string; needsReview: boolean } }
    | { ok: false; error: string }
  >
  /**
   * 待复核账号的首次纠偏：用当前出口 IP 重解析发行区，仅一次、且只在落户前可用。
   * 成功返回新的发行区，供指挥甲板就地刷新。
   */
  rebindRegion(): Promise<{ ok: true; region: ArrivalRegion; message?: string } | { ok: false; error: string }>
  /**
   * 删除当前账号在本宇宙的角色：母星释放可再落户，清空玩家分片、挂单、邀请码与来访票据。
   * 账号本体与账号级模板保留；`confirm` 必须等于呼号（服务端按大写比较）。
   */
  deleteCharacter(confirm: string): Promise<
    | { ok: true; releasedPlanets: string[]; marketOrders: number; invites: number }
    | { ok: false; error: string }
  >
  /** 注册：先在服务器创建账号，成功后才落本地档案；网络不可达时由调用方决定是否离线建档 */
  registerRemoteAccount(input: {
    callsign: string
    email: string
    password: string
    emailTicket?: string
    displayName?: string
    faction?: ArrivalFactionId
    bio?: string
    avatar?: string
    homeworld?: ArrivalHomeworld
  }): Promise<{ ok: true; account: ArrivalAccount; token: string } | { ok: false; error: string }>
  /** 开局候选：由服务器按账号、宇宙与模板生成，不写注册表 */
  requestCandidates(
    universe: ArrivalUniverse,
    options?: {
      templateId?: string
      templateVersion?: number
      config?: Partial<import('@/logic/worldgen').GenerationConfig>
      refresh?: boolean
      candidateId?: string
    }
  ): Promise<HomeworldCandidatesResultMessage | { ok: false; error: string }>
  /** 确认落位：成功后服务器写入注册表与账号 spawn */
  claimHomeworld(
    universe: ArrivalUniverse,
    input: { candidateId: string; planetIndex: number; claimId: string; name?: string }
  ): Promise<HomeworldClaimResultMessage | { ok: false; error: string }>
  /** 邀请码预览：只到恒星系层级，行星仅列未占可落户对象 */
  resolveInvite(
    universe: ArrivalUniverse,
    code: string,
    options?: { refresh?: boolean; candidateId?: string; config?: Partial<import('@/logic/worldgen').GenerationConfig> }
  ): Promise<InviteResolveResultMessage | { ok: false; error: string }>
  /** 邀请码落位：成功后服务器扣减邀请次数并写入 spawn */
  claimInvite(
    universe: ArrivalUniverse,
    input: { code: string; candidateId: string; planetIndex: number; claimId: string; name?: string }
  ): Promise<InviteClaimResultMessage | { ok: false; error: string }>
  requestTemplates(universe: ArrivalUniverse): Promise<TemplateListResultMessage | { ok: false; error: string }>
  previewTemplate(
    universe: ArrivalUniverse,
    templateId: string,
    config?: Partial<import('@/logic/worldgen').GenerationConfig>
  ): Promise<TemplatePreviewResultMessage | { ok: false; error: string }>
  saveTemplate(
    universe: ArrivalUniverse,
    input: { name: string; baseTemplateId: string; config?: Partial<import('@/logic/worldgen').GenerationConfig> }
  ): Promise<TemplateCustomSaveResultMessage | { ok: false; error: string }>
  shareTemplate(universe: ArrivalUniverse, templateId: string): Promise<TemplateShareCreateResultMessage | { ok: false; error: string }>
  revokeTemplateShare(
    universe: ArrivalUniverse,
    templateId: string
  ): Promise<TemplateShareRevokeResultMessage | { ok: false; error: string }>
  deleteTemplate(
    universe: ArrivalUniverse,
    templateId: string
  ): Promise<TemplateCustomDeleteResultMessage | { ok: false; error: string }>
  importTemplate(
    universe: ArrivalUniverse,
    code: string,
    name?: string
  ): Promise<TemplateShareImportResultMessage | { ok: false; error: string }>
  accountAuthenticated(account: ArrivalAccount): Promise<void>
  loggedOut(): void
  accountUpdated(account: ArrivalAccount): void
  applySettings(settings: { quality?: string; motion?: string; events?: string; fps?: boolean }): void
  getSaves(accountId: string): ArrivalSaveSummary[]
  listUniverses(): ArrivalUniverse[]
  /** 以服务器玩家存档为准，返回当前账号是否已在该宇宙入驻 */
  universeArrivalState(
    universe: ArrivalUniverse,
    account: ArrivalAccount
  ): Promise<{ ok: true; joined: boolean; homeworld: ArrivalHomeworld | null } | { ok: false; error: string }>
  connectUniverse(universe: ArrivalUniverse, account: ArrivalAccount): Promise<void>
  enterGame(voyage: ArrivalVoyage, account: ArrivalAccount): Promise<void>
  openDataManager(account: ArrivalAccount): Promise<void>
  resetLocalData(): void
}

let activeAccount: ArrivalAccount | null = null
let activePassword = ''
/** 注册时换到的邮箱票据；首次接入宇宙时随 hello 提交 */
let activeEmailTicket = ''

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

/** 服务器明确拒绝首次注册：撤销本地待联机档案，避免卡在无法注册的孤儿账号上 */
const DISCARD_PENDING_ERRORS = new Set([
  'auth:name_taken',
  'auth:email_taken',
  'auth:email_ticket_invalid',
  'auth:email_ticket_expired',
  'auth:email_verification_required',
  'auth:invalid_credentials',
  'auth:password_required',
  'auth:account_locked',
  'auth:account_disabled',
  'auth:registration_closed',
  'auth:server_full'
])

function readSavesFor(account: ArrivalAccount | null): ArrivalSaveSummary[] {
  if (!account) return []
  const owner = localSaveOwnerOfAccount(account)
  return readLocalSaveSummaries(owner).map(summary => ({
    ...summary,
    planetId: summary.planetId,
    cycle: summary.cycle,
    locked: summary.locked === true,
    ownerName: summary.owner?.callsign || ''
  }))
}

/** 只有建档账号（呼号 + 邮箱一致）才能载入该存档 */
function assertLocalSaveAccess(saveId: string, owner: LocalSaveOwner): void {
  if (localSaveMatchesOwner(saveId, owner)) return
  const actual = localSaveOwnerOf(saveId)
  throw new Error(
    actual ? `该存档属于 ${actual.callsign}，只有建档玩家能进入。` : '该存档没有归属记录，无法确认建档玩家。'
  )
}

const homeworldBase = (homeworld: ArrivalHomeworld): HomeworldSelection => ({
  galaxy: Number(homeworld.galaxy) || 1,
  system: Number(homeworld.system) || 1,
  orbit: Number(homeworld.orbit) || 1,
  planetType: (homeworld.planet as ArrivalPlanetType) || 'lush'
})

export const homeworldLabel = (homeworld: ArrivalHomeworld): string =>
  homeworld.label || homeworldLabelOf(homeworldBase(homeworld))

export const toHomeworldSelection = (homeworld: ArrivalHomeworld): HomeworldSelection => {
  const selection = homeworldBase(homeworld)
  return { ...selection, label: homeworldLabel(homeworld) }
}

const fromServerHomeworld = (homeworld?: HomeworldSelection): ArrivalHomeworld | null => {
  if (!homeworld) return null
  const base = homeworldBase({
    galaxy: homeworld.galaxy,
    system: homeworld.system,
    orbit: homeworld.orbit,
    planet: homeworld.planetType,
    label: homeworld.label
  })
  return {
    galaxy: base.galaxy,
    system: base.system,
    orbit: base.orbit,
    planet: base.planetType,
    label: homeworld.label || homeworldLabelOf(base)
  }
}

/** 服务端账号摘要 → 指挥甲板展示用的发行区；旧服务端没有 region 时返回 undefined。 */
const fromServerRegion = (region?: AccountRegionSummary): ArrivalRegion | undefined => {
  if (!region || typeof region.code !== 'string' || !region.code) return undefined
  return {
    code: region.code,
    name: region.name || region.code,
    ...(region.country ? { country: region.country } : {}),
    confidence: region.confidence || 'low',
    needsReview: region.needsReview === true,
    reviewUsed: region.reviewUsed === true
  }
}

/** 程序化徽记 → 服务端头像 data URL；用户上传的 data URL 原样保留。 */
async function resolveAvatar(account: ArrivalAccount): Promise<string> {
  const avatar = account.profile.avatar || ''
  if (avatar.startsWith('data:image/')) return avatar
  try {
    const { sigilDataUrl } = await import('./app/ui/components')
    return sigilDataUrl(avatar, 192)
  } catch {
    return ''
  }
}

/** 宇宙标识以服务端握手为准：内置宇宙列表里的 id 只是界面占位。 */
function universeIdOf(universe: ArrivalUniverse): string {
  return useNetStore().universeId || universe.id
}

function clearNetSession(): void {
  const netStore = useNetStore()
  if (netStore.enabled || netStore.status !== 'idle') {
    netStore.disconnect()
  }
}

/**
 * 开局链路失败统一返回“机器码 + 原因”。
 *
 * 只回中文句子会让界面无法区分断线、超时与服务端拒绝，最后只能显示
 * “请检查网络”——用户看不到真正的问题。
 */
function failureOf(error: unknown): { ok: false; error: string; message: string } {
  const code = (error as { code?: string })?.code
  const message = String((error as Error)?.message || '').trim()
  return { ok: false, error: code || 'network', message }
}

/** 联机请求没有回包：区分“链路已断”与“服务端超时未响应”。 */
function noReplyOf(action: string): { ok: false; error: string; message: string } {
  if (useNetStore().status !== 'online') {
    return {
      ok: false,
      error: 'connection_failed',
      message: '联机服务器连接已断开，请确认服务端已启动或宇宙地址可访问。'
    }
  }
  return { ok: false, error: 'timeout', message: `${action}没有在限定时间内返回结果，请稍后重试。` }
}

async function waitForOnline(timeoutMs = 18_000): Promise<void> {
  const netStore = useNetStore()
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (netStore.status === 'online' && netStore.account) return
    if (netStore.modSync?.status === 'needed') {
      const err = new Error('服务器模组清单与本地不一致。请先确认模组同步，同步完成后会自动刷新。') as Error & {
        code?: string
      }
      err.code = 'mods_mismatch'
      throw err
    }
    if (netStore.status === 'error' || netStore.error) {
      const error = netStore.error || '服务器拒绝连接'
      const fail = (code: string, message: string) => {
        const err = new Error(message) as Error & { code?: string }
        err.code = code
        return err
      }
      if (error === 'auth:name_taken') throw fail('name_taken', '该呼号已被其他账号使用。')
      if (error === 'auth:email_taken') throw fail('email_taken', '该邮箱已绑定其他账号。')
      if (error === 'auth:email_required')
        throw fail('email_required', '该服务器要求邮箱注册，请返回入口页填写并验证邮箱。')
      if (error === 'auth:email_verification_required')
        throw fail('email_verification_required', '邮箱验证票据缺失或已过期，请返回入口页重新完成邮箱验证。')
      if (error === 'auth:email_ticket_invalid')
        throw fail('email_ticket_invalid', '邮箱验证票据无效，请返回入口页重新获取验证码。')
      if (error === 'auth:email_ticket_expired')
        throw fail('email_ticket_expired', '邮箱验证已过期（有效期 60 分钟），请返回入口页重新验证。')
      if (error === 'auth:email_verification_unavailable')
        throw fail('email_verification_unavailable', '服务器尚未配置官方发件邮箱，暂时无法验证邮箱，请联系管理员。')
      if (error === 'auth:invalid_credentials')
        throw fail('invalid_credentials', '该呼号或邮箱已存在，但通行密钥不匹配。')
      if (error === 'auth:password_required') throw fail('password_required', '该账号需要密码才能在新设备登录。')
      if (error === 'auth:account_locked')
        throw fail('account_locked', '通行密钥连续输错，联机账号暂时锁定。请等待锁定期结束后用正确的密钥重试。')
      if (error === 'auth:too_many_attempts')
        throw fail('too_many_attempts', '登录失败次数过多，请暂停重试，稍后再试。')
      if (error === 'auth:homeworld_occupied')
        throw fail('homeworld_occupied', '所选母星轨道在本宇宙已被占用，请改选坐标后重新跃迁。')
      if (error === 'auth:homeworld_required')
        throw fail('homeworld_required', '该账号还没有母星坐标，请先选择母星再入驻。')
      if (error === 'auth:homeworld_invalid')
        throw fail('homeworld_invalid', '所选母星坐标不在当前周目的星图内，请重新选择。')
      if (error === 'connection_failed' || error === 'invalid_url')
        throw fail('connection_failed', '服务器不可达，请检查宇宙地址与网络。')
      throw fail(error, error)
    }
    await sleep(120)
  }
  const timeout = new Error('连接宇宙服务器超时，请稍后重试。') as Error & { code?: string }
  timeout.code = 'timeout'
  throw timeout
}

function buildProfile(account: ArrivalAccount, avatarUrl: string) {
  const homeworld = account.homeworld ? toHomeworldSelection(account.homeworld) : undefined
  return {
    bio: account.profile.bio || '',
    avatarUrl,
    displayName: account.profile.displayName || account.callsign,
    faction: account.profile.faction,
    ...(homeworld ? { homeworld } : {})
  }
}

async function attemptConnect(account: ArrivalAccount): Promise<void> {
  const netStore = useNetStore()
  netStore.enabled = true
  netStore.name = account.callsign
  netStore.email = account.email
  netStore.emailTicket = activeEmailTicket
  netStore.password = activePassword
  netStore.pendingProfile = buildProfile(account, await resolveAvatar(account))
  netStore.accountName = account.callsign
  netStore.connect()
  try {
    await waitForOnline()
  } catch (error) {
    const code = netStore.error
    if (code && DISCARD_PENDING_ERRORS.has(code) && !account.serverId) {
      try {
        const state = await import('./app/state')
        // 旧版本可能已留下无 serverId 的孤儿档案；仅在没有单机存档时允许清理
        state.discardPendingAccount(account.id, !account.serverId)
      } catch {
        // 本地清理失败时保留档案，至少不阻塞下次登录
      }
      activeAccount = null
      activePassword = ''
      activeEmailTicket = ''
    }
    throw error
  }
  // 服务器已确认账号存在：回写 serverId / 邮箱 / 呼号，并清除「待联机」标记
  let linked = account
  try {
    const state = await import('./app/state')
    const server = netStore.account
    linked =
      state.markAccountLinked(account.id, {
        id: server?.id || netStore.accountId,
        name: server?.name || account.callsign,
        email: server?.email || account.email,
        profile: server?.profile,
        region: server?.region
      }) || account
    activeAccount = linked
  } catch {
    // 本地档案只影响下次登录提示，不影响已建立的服务端会话
  }
  // 首次建号成功后票据即失效，主动从内存与本地档案清除
  if (activeEmailTicket) {
    activeEmailTicket = ''
    netStore.emailTicket = ''
    try {
      const state = await import('./app/state')
      state.clearEmailTicket(linked.id)
    } catch {
      // 本地清理失败不影响已建立的服务端会话
    }
  }
}

function universeHttpBase(universe: ArrivalUniverse): string {
  const raw = universe.address === '—' ? defaultServerUrl() : universe.address
  const url = new URL(raw)
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
  return url.origin
}

/** 邮件接口走 HTTP（同源反代后与 WS 同主机），不依赖已建立的联机会话 */
const emailHttpBase = (): string => {
  try {
    const url = new URL(defaultServerUrl())
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
    return url.origin
  } catch {
    return 'http://localhost:25122'
  }
}

async function emailApi(path: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(`${emailHttpBase()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    })
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null
    if (!data || typeof data !== 'object') return { ok: false, error: 'invalid_response' }
    return data
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === 'AbortError'
    return { ok: false, error: aborted ? 'timeout' : 'network' }
  } finally {
    clearTimeout(timer)
  }
}

/** 换绑成功后同步抵达档案里的邮箱，避免下次本地登录仍匹配旧地址 */
export async function syncArrivalAccountEmail(email: string): Promise<void> {
  if (activeAccount) activeAccount = { ...activeAccount, email }
  try {
    const state = await import('./app/state')
    state.updateLocalEmail(email)
  } catch {
    // 本地存储不可用时只影响本机登录提示，不影响服务端账号
  }
}

/** 在线改密成功后同步本地档案哈希，避免入口登录仍按旧密钥校验 */
export async function syncArrivalAccountPassword(password: string): Promise<void> {
  if (!password) return
  activePassword = password
  try {
    const state = await import('./app/state')
    await state.updateLocalPassword(activeAccount?.id || '', password)
  } catch {
    // 本地同步失败只影响离线登录，不影响服务端已生效的新密码
  }
}

export function createArrivalBridge(): ArrivalBridge {
  return {
    async accountCreated(account, password, emailTicket) {
      activeAccount = account
      activePassword = password
      activeEmailTicket = emailTicket || ''
    },

    accountLoggedIn(account, password) {
      activeAccount = account
      activePassword = password
      // 注册后未立即联机就重启客户端时，仍可从本地档案恢复注册票据
      const ticket = (account as { emailTicket?: string }).emailTicket
      const expiresAt = (account as { emailTicketExpiresAt?: number }).emailTicketExpiresAt
      activeEmailTicket = ticket && Number(expiresAt) > Date.now() ? ticket : ''
    },

    async requestEmailCode(input) {
      const locale = useGameStore().locale
      const result = await emailApi('/api/account/email/code', {
        email: input.email,
        purpose: input.purpose,
        locale
      })
      if (!result.ok) return { ok: false, error: String(result.error || 'request_failed') }
      return {
        ok: true,
        maskedEmail: String(result.maskedEmail || input.email),
        cooldownSec: Number(result.cooldownSec) || 60,
        expiresInSec: Number(result.expiresInSec) || 600
      }
    },

    async verifyEmailCode(input) {
      const result = await emailApi('/api/account/email/verify', {
        email: input.email,
        purpose: input.purpose,
        code: input.code
      })
      if (!result.ok) return { ok: false, error: String(result.error || 'code_invalid') }
      return {
        ok: true,
        ticket: String(result.ticket || ''),
        expiresAt: Number(result.expiresAt) || 0
      }
    },

    async resetPassword(input) {
      const result = await emailApi('/api/account/password/reset', {
        email: input.email,
        ticket: input.ticket,
        password: input.password
      })
      if (!result.ok) return { ok: false, error: String(result.error || 'request_failed') }
      try {
        const state = await import('./app/state')
        await state.resetLocalPassword(input.email, input.password)
      } catch {
        // 本地摘要同步失败时，仍可用新密码向服务器登录
      }
      return { ok: true }
    },

    async previewRegion() {
      const result = await emailApi('/api/account/region/preview', {})
      if (!result.ok) return { ok: false as const, error: String(result.error || 'request_failed') }
      const raw = result.region as
        | { code?: unknown; name?: unknown; country?: unknown; confidence?: unknown; needsReview?: unknown }
        | undefined
      if (!raw || typeof raw.code !== 'string' || !raw.code) return { ok: false as const, error: 'invalid_response' }
      return {
        ok: true as const,
        region: {
          code: raw.code,
          name: String(raw.name || raw.code),
          ...(typeof raw.country === 'string' ? { country: raw.country } : {}),
          confidence: String(raw.confidence || 'low'),
          needsReview: raw.needsReview === true
        }
      }
    },

    async rebindRegion() {
      const netStore = useNetStore()
      const token = netStore.tokenUsable ? netStore.token : ''
      if (!token) return { ok: false as const, error: 'unauthorized' }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15_000)
      try {
        const response = await fetch(`${emailHttpBase()}/api/account/region/rebind`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: '{}',
          signal: controller.signal
        })
        const data = (await response.json().catch(() => null)) as
          | { ok?: boolean; error?: string; message?: string; account?: AccountSummary }
          | null
        if (!data || data.ok !== true || !data.account) {
          return { ok: false as const, error: String(data?.error || 'request_failed') }
        }
        netStore.account = data.account
        const region = fromServerRegion(data.account.region)
        if (!region) return { ok: false as const, error: 'invalid_response' }
        if (activeAccount) {
          activeAccount = { ...activeAccount, region }
          try {
            const state = await import('./app/state')
            state.setAccountRegion(activeAccount.id, region)
          } catch {
            // 本地缓存失败只影响下次进入指挥甲板时的展示，服务端已生效
          }
        }
        return { ok: true as const, region, ...(data.message ? { message: data.message } : {}) }
      } catch (error) {
        const aborted = error instanceof DOMException && error.name === 'AbortError'
        return { ok: false as const, error: aborted ? 'timeout' : 'network' }
      } finally {
        clearTimeout(timer)
      }
    },

    async deleteCharacter(confirm) {
      const netStore = useNetStore()
      const token = netStore.tokenUsable ? netStore.token : ''
      if (!token) return { ok: false as const, error: 'unauthorized' }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 20_000)
      try {
        const response = await fetch(`${emailHttpBase()}/api/account/character/delete`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirm }),
          signal: controller.signal
        })
        const data = (await response.json().catch(() => null)) as
          | {
              ok?: boolean
              error?: string
              universeId?: string
              releasedPlanets?: unknown
              marketOrders?: unknown
              invites?: unknown
            }
          | null
        if (!data || data.ok !== true) return { ok: false as const, error: String(data?.error || 'request_failed') }
        const releasedPlanets = Array.isArray(data.releasedPlanets)
          ? data.releasedPlanets.filter((item): item is string => typeof item === 'string')
          : []
        // 本地档案同步清掉母星，指挥甲板随即回到「尚未选择母星」状态
        if (netStore.account) {
          netStore.account = {
            ...netStore.account,
            profile: { ...netStore.account.profile, homeworld: undefined }
          }
        }
        if (activeAccount) {
          activeAccount = { ...activeAccount, homeworld: null }
          try {
            const state = await import('./app/state')
            state.clearAccountCharacter(activeAccount.id)
          } catch {
            // 本地缓存失败只影响本机旧缓存，服务端已删除
          }
        }
        return {
          ok: true as const,
          releasedPlanets,
          marketOrders: Number(data.marketOrders) || 0,
          invites: Number(data.invites) || 0
        }
      } catch (error) {
        const aborted = error instanceof DOMException && error.name === 'AbortError'
        return { ok: false as const, error: aborted ? 'timeout' : 'network' }
      } finally {
        clearTimeout(timer)
      }
    },

    async registerRemoteAccount(input) {
      const locale = useGameStore().locale
      let avatarUrl = input.avatar || ''
      if (avatarUrl && !avatarUrl.startsWith('data:image/')) {
        try {
          const { sigilDataUrl } = await import('./app/ui/components')
          avatarUrl = sigilDataUrl(avatarUrl, 192)
        } catch {
          avatarUrl = ''
        }
      }
      const result = await emailApi('/api/account/register', {
        name: input.callsign,
        email: input.email,
        password: input.password,
        emailTicket: input.emailTicket || '',
        locale,
        profile: {
          displayName: input.displayName || input.callsign,
          faction: input.faction || 'frontier',
          bio: input.bio || '',
          avatarUrl,
          ...(input.homeworld ? { homeworld: toHomeworldSelection(input.homeworld) } : {})
        }
      })
      if (!result.ok) return { ok: false, error: String(result.error || 'request_failed') }
      const raw = result.account as
        | {
            id?: unknown
            name?: unknown
            email?: unknown
            createdAt?: unknown
            lastSeenAt?: unknown
            profile?: Record<string, unknown>
          }
        | undefined
      if (!raw || typeof raw.id !== 'string' || !raw.id) return { ok: false, error: 'invalid_response' }
      const profile = raw.profile ?? {}
      const callsign = String(raw.name || input.callsign)
      const netStore = useNetStore()
      netStore.name = callsign
      netStore.accountName = callsign
      if (result.token) netStore.token = String(result.token)
      return {
        ok: true,
        token: String(result.token || ''),
        account: {
          id: raw.id,
          serverId: raw.id,
          callsign,
          email: String(raw.email || input.email)
            .trim()
            .toLowerCase(),
          profile: {
            displayName: String(profile.displayName || input.displayName || input.callsign),
            faction: (profile.faction as ArrivalFactionId) || input.faction || 'frontier',
            bio: String(profile.bio || input.bio || ''),
            avatar: String(profile.avatarUrl || input.avatar || '')
          },
          homeworld: fromServerHomeworld(
            (profile.homeworld as HomeworldSelection | undefined) ??
              (input.homeworld ? toHomeworldSelection(input.homeworld) : undefined)
          ),
          region: fromServerRegion((raw as { region?: AccountRegionSummary }).region),
          createdAt: Number(raw.createdAt) || Date.now(),
          lastLogin: Number(raw.lastSeenAt) || Date.now()
        }
      }
    },

    async recoverRemoteAccount(identifier, password) {
      const result = await remoteLogin(identifier, password)
      if (!result.ok) return { ok: false, error: result.error }
      const summary = result.account
      const netStore = useNetStore()
      netStore.name = summary.name
      netStore.accountName = summary.name
      if (result.token) netStore.token = result.token
      return {
        ok: true,
        account: {
          id: summary.id,
          serverId: summary.id,
          callsign: summary.name,
          email: summary.email ?? (identifier.includes('@') ? identifier.trim() : ''),
          profile: {
            displayName: summary.profile.displayName || summary.name,
            faction: summary.profile.faction ?? 'industry',
            bio: summary.profile.bio || '',
            avatar: summary.profile.avatarUrl || ''
          },
          homeworld: fromServerHomeworld(summary.profile.homeworld),
          region: fromServerRegion(summary.region),
          createdAt: summary.createdAt,
          lastLogin: summary.lastSeenAt
        }
      }
    },

    async accountAuthenticated(account) {
      activeAccount = account
      const profileStore = useProfileStore()
      profileStore.init()
      profileStore.syncAccountLink(account.id, account.callsign)
      profileStore.applyLocalAccount({
        nickname: account.profile.displayName || account.callsign,
        bio: account.profile.bio || '',
        avatarUrl: await resolveAvatar(account)
      })
    },

    loggedOut() {
      activeAccount = null
      activePassword = ''
      clearNetSession()
      leaveGameSession()
      void router.replace('/')
    },

    accountUpdated(account) {
      if (activeAccount?.id === account.id) activeAccount = account
    },

    applySettings() {
      // 画质与动效由到达场景统一消费；这里保留桥接入口。
    },

    getSaves(accountId) {
      if (!activeAccount || activeAccount.id !== accountId) return []
      return readSavesFor(activeAccount)
    },

    listUniverses() {
      const netStore = useNetStore()
      const info = netStore.serverInfo
      const online = info?.online ?? 0
      const players = info?.players ?? 0
      return [
        {
          id: 'origin',
          code: 'ORIGIN-01',
          name: '起源',
          en: 'THE ORIGIN',
          status: 'online',
          builtin: true,
          address: defaultServerUrl(),
          pop: online,
          cap: players || 64,
          latency: netStore.status === 'online' ? 'LINKED' : '—',
          cycle: '01',
          desc: '本机配置的内置服务器宇宙。星图、市场与产线由服务器实时推进，是当前唯一可跃迁的共享世界。',
          tags: ['内置', '实时', '长周期']
        },
        {
          id: 'nexus',
          code: 'NEXUS-02',
          name: '星环',
          en: 'THE NEXUS',
          status: 'locked',
          address: '—',
          pop: 0,
          cap: 64,
          latency: '—',
          cycle: '—',
          desc: '高密度工业宇宙。所有产线共享一份全局市场；需要议会邀请函后才能写入地址。',
          tags: ['邀请制', '市场', '未开放'],
          lock: '尚未开放 · 需要邀请函'
        },
        {
          id: 'echo',
          code: 'ECHO-03',
          name: '回声',
          en: 'THE ECHO',
          status: 'maintenance',
          address: '—',
          pop: 0,
          cap: 32,
          latency: '—',
          cycle: '—',
          desc: '镜像宇宙，等待下一轮周期结算。当前不接受新的跃迁请求。',
          tags: ['镜像', '维护中', '未开放'],
          lock: '尚未开放 · 维护中'
        }
      ]
    },

    async universeArrivalState(universe, account) {
      const netStore = useNetStore()
      const token = netStore.tokenUsable ? netStore.token : ''
      if (!token && !activePassword) return { ok: false, error: 'no_token' }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 8000)
      const request = async (bearer?: string) => {
        const response = await fetch(new URL('/api/world/arrival-state', universeHttpBase(universe)), {
          method: bearer ? 'GET' : 'POST',
          headers: bearer ? { Authorization: `Bearer ${bearer}` } : { 'Content-Type': 'application/json' },
          body: bearer ? undefined : JSON.stringify({ identifier: account.callsign, password: activePassword }),
          signal: controller.signal
        })
        const data = (await response.json().catch(() => null)) as {
          ok?: boolean
          accountId?: string
          callsign?: string
          joined?: boolean
          homeworld?: HomeworldSelection | null
          error?: string
        } | null
        return { response, data }
      }
      try {
        let { response, data } = await (token ? request(token) : request())
        // 切换账号后浏览器可能仍保留上一个账号的令牌；当前会话改用呼号与密码只读核对一次。
        if (response.status === 401 && token && activePassword) {
          ;({ response, data } = await request())
        }
        if (!data || data.ok !== true) {
          return {
            ok: false,
            error: String(data?.error || (response.status === 401 ? 'unauthorized' : 'request_failed'))
          }
        }
        if (
          (data.accountId && account.serverId && data.accountId !== account.serverId) ||
          (data.callsign && data.callsign !== account.callsign)
        ) {
          return { ok: false, error: 'identity_mismatch' }
        }
        const homeworld = fromServerHomeworld(data.homeworld || undefined)
        if (homeworld) {
          try {
            const state = await import('./app/state')
            state.updateAccount(account.id, { homeworld })
          } catch {
            // 服务端存档仍是权威；本地档案回写失败不影响锁定判断
          }
        }
        return { ok: true, joined: data.joined === true, homeworld }
      } catch (error) {
        const aborted = error instanceof DOMException && error.name === 'AbortError'
        return { ok: false, error: aborted ? 'timeout' : 'network' }
      } finally {
        clearTimeout(timer)
      }
    },

    async requestCandidates(universe, options = {}) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required', message: '本次会话没有账号信息，请重新登录。' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      const result = await useNetStore().requestCandidates({
        universeId: universeIdOf(universe),
        templateId: options.templateId || 'temperate',
        ...(options.templateVersion !== undefined ? { templateVersion: options.templateVersion } : {}),
        ...(options.config ? { config: options.config as import('@/logic/worldgen').GenerationConfig } : {}),
        ...(options.refresh ? { refresh: true } : {})
      })
      return result ?? noReplyOf('候选批次请求')
    },

    async claimHomeworld(universe, input) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required', message: '本次会话没有账号信息，请重新登录。' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      const result = await useNetStore().claimHomeworld({ universeId: universeIdOf(universe), ...input })
      return result ?? noReplyOf('落户请求')
    },

    async resolveInvite(universe, code, options = {}) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required', message: '本次会话没有账号信息，请重新登录。' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      const result = await useNetStore().resolveInvite(code, options)
      return result ?? noReplyOf('邀请码校验请求')
    },

    async claimInvite(universe, input) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required', message: '本次会话没有账号信息，请重新登录。' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      const result = await useNetStore().claimInvite({ universeId: universeIdOf(universe), ...input })
      return result ?? noReplyOf('邀请落户请求')
    },

    async requestTemplates(universe) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      const result = await useNetStore().requestTemplates('homeworld')
      return result ?? noReplyOf('模板请求')
    },

    async previewTemplate(universe, templateId, config) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      const result = await useNetStore().previewTemplate(
        templateId,
        config as import('@/logic/worldgen').GenerationConfig | undefined
      )
      return result ?? noReplyOf('模板请求')
    },

    async saveTemplate(universe, input) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      return (await useNetStore().saveTemplate(input)) ?? noReplyOf('模板保存请求')
    },

    async shareTemplate(universe, templateId) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      return (await useNetStore().shareTemplate(templateId)) ?? noReplyOf('模板分享请求')
    },

    async revokeTemplateShare(universe, templateId) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      return (await useNetStore().revokeTemplateShare(templateId)) ?? noReplyOf('分享撤销请求')
    },

    async deleteTemplate(universe, templateId) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      return (await useNetStore().deleteTemplate(templateId)) ?? noReplyOf('模板删除请求')
    },

    async importTemplate(universe, code, name) {
      const account = activeAccount
      if (!account) return { ok: false, error: 'account_required' }
      try {
        await this.connectUniverse(universe, account)
      } catch (error) {
        return failureOf(error)
      }
      return (await useNetStore().importTemplate(code, name)) ?? noReplyOf('分享码导入请求')
    },

    async connectUniverse(universe, account) {
      activeAccount = account
      const netStore = useNetStore()
      if (universe.status !== 'online') {
        const unavailable = new Error(universe.lock || '该宇宙当前不可接入。') as Error & { code?: string }
        unavailable.code = 'universe_unavailable'
        throw unavailable
      }
      if (netStore.status === 'online') {
        // 到达会话只是“账号已登录、还没落户”；落位后必须重新握手才能拿到玩家与快照
        const sameAccount = netStore.account?.name === account.callsign || netStore.account?.email === account.email
        const needsSpawn = netStore.arrivalPending && Boolean(account.homeworld)
        if (sameAccount && !needsSpawn) return
        // 落位成功要重新握手拿快照，但仍是同一次登录：保留令牌，别走退出登录的清理
        if (needsSpawn) netStore.restartForArrival()
        else clearNetSession()
        await nextTick()
      }
      // 会话凭据（密码或已保存的令牌）由服务端裁定：这里不预判，避免刷新后
      // 令牌还没水合就误报“没有通行密钥”。
      netStore.serverUrl = universe.address === '—' ? defaultServerUrl() : universe.address
      // 服务端已通过呼号和邮箱查找账号，同一密钥只提交一次。
      await attemptConnect(account)
    },

    async enterGame(voyage, account) {
      const diagnostics = window.factoryDiagnostics
      activeAccount = account
      const gameStore = useGameStore()
      const netStore = useNetStore()
      const displayName = account.profile.displayName || account.callsign
      const saveOwner = localSaveOwnerOfAccount(account)
      setLocalSaveOwner(saveOwner)

      if (voyage.mode === 'multi') {
        if (netStore.status !== 'online') throw new Error('联机链路尚未建立，请重新选择宇宙。')
        if (netStore.arrivalPending) throw new Error('该账号还没有在本宇宙落户，请先完成母星落位。')
        // 联机模式同样属于“已确认进入游戏”；否则路由守卫会把 /overview 退回入口页，
        // 跃迁动画结束后只剩星空背景。
        gameStore.player.privacyAgreed = true
        enterGameSession('online')
        diagnostics?.record('切换到游戏总览')
        await router.replace('/overview')
        if (router.currentRoute.value.name !== 'overview') {
          leaveGameSession()
          throw new Error('未能进入游戏总览，仍停留在入口页。请重试。')
        }
        return
      }

      const requestedSave = voyage.save
      const explicitSave = requestedSave !== undefined
      if (explicitSave) {
        // 选择存档或新建存档都必须从干净状态开始，避免上一个存档的工厂残留在内存里。
        if (netStore.enabled || netStore.status === 'online') clearNetSession()
        diagnostics?.record('重置当前游戏界面状态')
        gameStore.$reset()
        const targetId = requestedSave?.id || voyage.saveId || createLocalSaveId()
        // 已有存档必须由建档账号本人进入；新建存档写入当前账号归属
        if (requestedSave) {
          diagnostics?.record('检查单机存档归属')
          try {
            assertLocalSaveAccess(targetId, saveOwner)
          } catch (error) {
            diagnostics?.suspect('单机存档归属校验失败', '当前账号与建档记录不匹配，或缺少归属记录')
            throw error
          }
        }
        setActiveLocalSaveId(targetId)
        if (requestedSave) {
          diagnostics?.record('读取并恢复单机存档')
          if (!loadLocalGame(gameStore, targetId, saveOwner)) {
            diagnostics?.suspect('单机存档读取失败', '未读到可载入的数据')
            throw new Error('无法读取所选单机存档，请返回存档阵列重新选择。')
          }
          diagnostics?.record('单机存档恢复完成')
        }
      } else {
        // 没有明确目标（例如从数据管理进入）：退出联机并载入当前账号自己的存档
        if (netStore.enabled || netStore.status === 'online') {
          clearNetSession()
          gameStore.$reset()
        }
        const currentId = getActiveLocalSaveId()
        if (currentId && localSaveMatchesOwner(currentId, saveOwner)) {
          loadLocalGame(gameStore, currentId, saveOwner)
        } else if (!loadLocalGame(gameStore, undefined, saveOwner)) {
          // 当前指针不可用且没有自己的存档：换一个全新 id，绝不覆盖别人的存档
          setActiveLocalSaveId(createLocalSaveId())
        }
      }

      // 已有行星的存档可能仍保留新建标记，恢复时直接沿用存档中的母星。
      const hasSave = gameStore.player.planets.length > 0
      if (hasSave) {
        gameStore.isUnstartedLocalGame = false
        configureArrivalLaunch(null)
        diagnostics?.record('沿用现有存档的母星')
      }
      gameStore.player.privacyAgreed = true
      gameStore.player.name = displayName
      gameStore.player.profile = {
        bio: account.profile.bio || '',
        avatarUrl: await resolveAvatar(account)
      }

      if (!hasSave) {
        if (!account.homeworld) {
          diagnostics?.suspect('缺少母星坐标', '恢复后没有行星，账号也没有待创建的母星')
          diagnostics?.record('缺少母星坐标')
          throw new Error('该账号尚未选择母星坐标，无法建立第一颗行星。')
        }
        const hw = toHomeworldSelection(account.homeworld)
        configureArrivalLaunch({
          playerName: displayName,
          bio: account.profile.bio,
          avatarUrl: await resolveAvatar(account),
          planetName: homeworldLabel(account.homeworld),
          visualId: visualForHomeworldBiome(hw.planetType),
          position: positionOfHomeworld(hw)
        })
        gameStore.isUnstartedLocalGame = true
      }

      leaveGameSession()
      enterGameSession('single')
      diagnostics?.record('切换到游戏总览')
      try {
        await router.replace('/overview')
      } catch (error) {
        leaveGameSession()
        const chunkFailed = error instanceof Error && /dynamically imported module|chunk|module script|CSS preload/i.test(error.message)
        diagnostics?.suspect('游戏总览加载失败', chunkFailed ? '页面代码或样式资源加载失败' : '路由切换过程中发生异常')
        if (chunkFailed) throw new Error('游戏总览资源没加载完，请刷新页面后重试。')
        throw error
      }
      if (router.currentRoute.value.name !== 'overview') {
        leaveGameSession()
        throw new Error('未能进入游戏总览，仍停留在入口页。请重试。')
      }
    },

    async openDataManager(account) {
      const voyage: ArrivalVoyage = { mode: 'single' }
      if (!activeAccount) activeAccount = account
      if (!useGameStore().player.planets.length) {
        await this.enterGame(voyage, account)
      } else if (useNetStore().enabled) {
        clearNetSession()
        await this.enterGame(voyage, account)
      } else {
        enterGameSession('single')
        await router.replace('/overview')
      }
      await nextTick()
      useUiStore().openSettings('data')
    },

    resetLocalData() {
      // 到达档案清空后，必须同步清掉真实游戏存档，
      // 否则“清空本地档案”会留下一个仍能被新账号继承的旧殖民地。
      clearNetSession()
      leaveGameSession()
      saveStorage.clear()
      try {
        localStorage.removeItem(APP_ID)
      } catch {
        // 隐私模式下 localStorage 可能不可用，忽略即可
      }
      useGameStore().$reset()
      void flushSaveStorage()
    }
  }
}
