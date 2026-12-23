/**
 * WebSocket 客户端
 *
 * 只负责「连接 / 重连 / 收发消息」，不碰任何游戏状态，便于单独测试与复用。
 */

import { contentMetaOf, getActiveContent } from '@/content/active'
import type { CommandResult, GameCommand } from '@/core/commands'
import type {
  AccountProfile,
  AccountRequestMessage,
  AccountResultMessage,
  ClientMessage,
  HomeworldCandidatesResultMessage,
  HomeworldClaimResultMessage,
  InviteClaimResultMessage,
  InviteCreateResultMessage,
  InviteListResultMessage,
  InviteResolveResultMessage,
  InviteRevokeResultMessage,
  ServerMessage,
  SiteSelfResultMessage,
  StarmapLocalResultMessage,
  StarmapSystemResultMessage,
  TemplateCustomDeleteResultMessage,
  TemplateCustomSaveResultMessage,
  TemplateListResultMessage,
  TemplatePreviewResultMessage,
  TemplateShareCreateResultMessage,
  TemplateShareImportResultMessage,
  TemplateShareRevokeResultMessage,
  VisitGrantResultMessage,
  VisitResolveResultMessage,
  VisitRevokeResultMessage,
  WarpExecuteResultMessage,
  WarpPlanResultMessage
} from '@/core/protocol'
import { PROTOCOL_VERSION } from '@/core/protocol'
import type { Locale } from '@/locales'
import type { GenerationConfig } from '@/logic/worldgen'
import { getActivePlugins } from '@/plugins/active'
import { getFactoryDiagnostics } from '@/utils/factoryDiagnostics'

export type NetStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'error'

export interface OnlineClientOptions {
  url: string
  name: string
  /** 统一账号邮箱 */
  email?: string
  /** 新账号注册时提交的抵达档案 */
  profile?: Partial<AccountProfile>
  /** 密码（新账号注册 / 换设备登录） */
  password?: string
  /** 注册前完成邮箱验证得到的票据（仅新账号首次注册需要） */
  emailTicket?: string
  locale: Locale
  token?: string
  onWelcome: (message: Extract<ServerMessage, { t: 'welcome' }>) => void
  onProgressionCatalog?: (message: Extract<ServerMessage, { t: 'progression.catalog' }>) => void
  onPatch: (message: Extract<ServerMessage, { t: 'patch' }>) => void
  onSnapshot?: (message: Extract<ServerMessage, { t: 'snapshot' }>) => void
  onReject: (message: Extract<ServerMessage, { t: 'reject' }>) => void
  onAccount?: (message: AccountResultMessage) => void
  onError: (message: string) => void
  onStatus: (status: NetStatus, detail?: string) => void
}

const RECONNECT_BASE_MS = 1000
const RECONNECT_MAX_MS = 15000
const PING_INTERVAL_MS = 20000

export class OnlineClient {
  private ws: WebSocket | null = null
  private readonly options: OnlineClientOptions
  private reconnectAttempt = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private manuallyClosed = false
  private seq = 0
  private marketScope = ''
  private readonly pendingMarket = new Map<number, string>()

  private sendGameCommand(seq: number, command: GameCommand): boolean {
    if (!command.type.startsWith('factory.market.')) return this.send({ t: 'cmd', seq, command })
    const random = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
    const marketId = Date.now() + '.' + random
    this.pendingMarket.set(seq, marketId)
    this.rememberMarket()
    const sent = this.send({ t: 'cmd', seq, command, marketId })
    if (!sent) this.finishMarket(seq)
    return sent
  }

  private finishMarket(seq: number) {
    if (this.pendingMarket.delete(seq)) this.rememberMarket()
  }

  private rememberMarket() {
    if (!this.marketScope) return
    try {
      sessionStorage.setItem(this.marketScope, JSON.stringify([...this.pendingMarket.values()]))
    } catch {
      /* 隐私模式下仅保留本连接内的待查编号。 */
    }
  }

  private resumeMarket(player: string, universe: string) {
    const scope = JSON.stringify(['market', this.options.url, universe, player])
    if (this.marketScope !== scope) {
      this.marketScope = scope
      this.pendingMarket.clear()
      try {
        const ids: unknown = JSON.parse(sessionStorage.getItem(scope) ?? '[]')
        if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string') this.pendingMarket.set(++this.seq, id)
      } catch {
        /* 损坏的本地记录不得触发重新交易。 */
      }
    }
    for (const [seq, marketId] of this.pendingMarket) this.send({ t: 'market.status', seq, marketId })
  }
  private token: string | undefined
  /** 主菜单期间暂停补丁；重连后需要重新告诉服务端 */
  private paused = false
  /** 当前打开的建筑；服务端只为它下发槽位 progress */
  private focusBuildingId: string | undefined
  private readonly commandWaiters = new Map<number, (result: CommandResult) => void>()
  private selfSite?: {
    requestId: number
    finish: (result: SiteSelfResultMessage | null) => void
  }
  private visit?: {
    requestId: number
    finish: (result: VisitGrantResultMessage | VisitResolveResultMessage | VisitRevokeResultMessage | null) => void
  }
  private candidates?: {
    requestId: number
    finish: (result: HomeworldCandidatesResultMessage | null) => void
  }
  private claim?: {
    requestId: number
    finish: (result: HomeworldClaimResultMessage | null) => void
  }
  private invite?: {
    t: 'invite.create' | 'invite.list' | 'invite.revoke' | 'invite.resolve' | 'invite.claim'
    requestId: number
    finish: (
      result:
        | InviteCreateResultMessage
        | InviteListResultMessage
        | InviteRevokeResultMessage
        | InviteResolveResultMessage
        | InviteClaimResultMessage
        | null
    ) => void
  }
  private starmap?: {
    requestId: number
    finish: (result: StarmapLocalResultMessage | StarmapSystemResultMessage | null) => void
  }
  private warp?: {
    requestId: number
    finish: (result: WarpPlanResultMessage | WarpExecuteResultMessage | null) => void
  }
  private templateList?: {
    requestId: number
    finish: (result: TemplateListResultMessage | null) => void
  }
  private templatePreview?: {
    requestId: number
    finish: (result: TemplatePreviewResultMessage | null) => void
  }
  private templateMutation?: {
    t:
      | 'template.custom.save'
      | 'template.custom.delete'
      | 'template.share.create'
      | 'template.share.revoke'
      | 'template.share.import'
    requestId: number
    finish: (
      result:
        | TemplateCustomSaveResultMessage
        | TemplateCustomDeleteResultMessage
        | TemplateShareCreateResultMessage
        | TemplateShareRevokeResultMessage
        | TemplateShareImportResultMessage
        | null
    ) => void
  }
  private accountSeq = 0
  private readonly accountWaiters = new Map<
    string,
    {
      resolve: (message: AccountResultMessage) => void
      timer: ReturnType<typeof setTimeout>
    }
  >()

  constructor(options: OnlineClientOptions) {
    this.options = options
    this.token = options.token
  }

  /** 建立连接 */
  connect(): void {
    this.manuallyClosed = false
    this.clearReconnect()
    this.options.onStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting')

    let socket: WebSocket
    try {
      socket = new WebSocket(this.options.url)
    } catch (error) {
      this.options.onStatus('error', error instanceof Error ? error.message : String(error))
      this.scheduleReconnect()
      return
    }

    this.ws = socket

    socket.onopen = () => {
      getFactoryDiagnostics()?.record('WebSocket 已打开')
      this.reconnectAttempt = 0
      const meta = contentMetaOf(getActiveContent())
      const plugins = getActivePlugins()
      this.send({
        t: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        name: this.options.name,
        email: this.options.email,
        profile: this.options.profile,
        password: this.options.password,
        emailTicket: this.options.emailTicket,
        locale: this.options.locale,
        token: this.token,
        contentHash: meta.hash,
        hashAlgorithm: meta.hashAlgorithm,
        contentPacks: meta.packs,
        simHash: plugins?.simHash,
        uiHash: plugins?.uiHash,
        plugins: plugins?.simulationPlugins()
      })
      this.startPing()
    }

    socket.onmessage = event => {
      let message: ServerMessage
      try {
        message = JSON.parse(String(event.data)) as ServerMessage
      } catch {
        this.options.onError('invalid server message')
        return
      }

      switch (message.t) {
        case 'welcome':
          this.token = message.token
          this.options.onStatus('online')
          if (!message.pending) this.resumeMarket(message.playerId, message.universeId ?? 'default')
          this.options.onWelcome(message)
          // 如果重连发生在主菜单，握手完成后立刻恢复暂停状态
          if (this.paused) this.send({ t: 'pause' })
          if (this.focusBuildingId) this.send({ t: 'focus', buildingId: this.focusBuildingId })
          break
        case 'snapshot':
          this.options.onSnapshot?.(message)
          break
        case 'progression.catalog':
          this.options.onProgressionCatalog?.(message)
          break
        case 'patch':
          this.options.onPatch(message)
          break
        case 'ack':
          this.finishMarket(message.seq)
          this.commandWaiters.get(message.seq)?.({
            ok: true,
            batchAction: message.batchAction,
            batchBuild: message.batchBuild,
            batchConfig: message.batchConfig
          })
          break
        case 'reject': {
          if (message.seq !== undefined) this.finishMarket(message.seq)
          const waiter = message.seq === undefined ? undefined : this.commandWaiters.get(message.seq)
          if (waiter) waiter({ ok: false, reason: message.reason })
          else this.options.onReject(message)
          break
        }
        case 'account': {
          const waiter = message.requestId ? this.accountWaiters.get(message.requestId) : undefined
          if (waiter && message.requestId) {
            clearTimeout(waiter.timer)
            this.accountWaiters.delete(message.requestId)
            waiter.resolve(message)
          }
          this.options.onAccount?.(message)
          break
        }
        case 'site.self':
          if (this.selfSite?.requestId === message.requestId) this.selfSite.finish(message)
          break
        case 'visit.grant':
        case 'visit.resolve':
        case 'visit.revoke':
          if (this.visit?.requestId === message.requestId) this.visit.finish(message)
          break
        case 'homeworld.candidates':
          if (this.candidates?.requestId === message.requestId) this.candidates.finish(message)
          break
        case 'homeworld.claim':
          if (this.claim?.requestId === message.requestId) this.claim.finish(message)
          break
        case 'invite.create':
        case 'invite.list':
        case 'invite.revoke':
        case 'invite.resolve':
        case 'invite.claim':
          if (this.invite?.requestId === message.requestId && this.invite.t === message.t) {
            this.invite.finish(message)
          }
          break
        case 'starmap.local':
        case 'starmap.system':
          if (this.starmap?.requestId === message.requestId) this.starmap.finish(message)
          break
        case 'warp.plan':
        case 'warp.execute':
          if (this.warp?.requestId === message.requestId) this.warp.finish(message)
          break
        case 'template.list':
          if (this.templateList?.requestId === message.requestId) this.templateList.finish(message)
          break
        case 'template.preview':
          if (this.templatePreview?.requestId === message.requestId) this.templatePreview.finish(message)
          break
        case 'template.custom.save':
        case 'template.custom.delete':
        case 'template.share.create':
        case 'template.share.revoke':
        case 'template.share.import':
          if (this.templateMutation?.requestId === message.requestId && this.templateMutation.t === message.t) {
            this.templateMutation.finish(message)
          }
          break
        case 'error':
          this.options.onError(message.message)
          break
        case 'pong': {
          const elapsed = Date.now() - message.time
          if (elapsed >= 1000) {
            const detail = elapsed + ' ms'
            getFactoryDiagnostics()?.suspect('联机往返延迟偏高', detail)
            getFactoryDiagnostics()?.record('WebSocket ping 往返较慢', detail)
          }
          break
        }
        default:
          break
      }
    }

    socket.onclose = event => {
      if (!this.manuallyClosed) {
        const detail = '关闭码 ' + event.code + (event.wasClean ? '，正常关闭帧' : '，未收到完整关闭帧')
        getFactoryDiagnostics()?.suspect('联机会话断开', detail)
        getFactoryDiagnostics()?.record('WebSocket 断开', detail)
      }
      for (const [seq, finish] of this.commandWaiters)
        if (!this.pendingMarket.has(seq)) finish({ ok: false, reason: 'connection_lost' })
      this.stopPing()
      this.ws = null
      this.selfSite?.finish(null)
      this.visit?.finish(null)
      this.candidates?.finish(null)
      this.claim?.finish(null)
      this.starmap?.finish(null)
      this.templateList?.finish(null)
      this.templatePreview?.finish(null)
      this.templateMutation?.finish(null)
      this.rejectAccountWaiters('connection_closed')
      if (this.manuallyClosed) {
        this.options.onStatus('idle')
        return
      }
      // 以下关闭原因代表账号状态已变化，不能自动重连
      const stopReasons = new Set([
        'replaced',
        'account_closed',
        'account_disabled',
        'password_reset',
        'save_reset',
        'save_deleted',
        'character_deleted',
        'save_restored',
        'save_migrated',
        'account_merged'
      ])
      if (stopReasons.has(event.reason)) {
        this.manuallyClosed = true
        this.options.onError(`session:${event.reason}`)
        this.options.onStatus('error')
        return
      }
      this.options.onStatus('reconnecting')
      this.scheduleReconnect()
    }

    socket.onerror = () => {
      getFactoryDiagnostics()?.suspect('联机传输异常', 'WebSocket error')
      getFactoryDiagnostics()?.record('WebSocket 传输异常')
      this.options.onError('connection_failed')
    }
  }

  /** 主动断开（不再重连） */
  disconnect(): void {
    this.manuallyClosed = true
    this.clearReconnect()
    this.stopPing()
    this.selfSite?.finish(null)
    this.visit?.finish(null)
    this.candidates?.finish(null)
    this.claim?.finish(null)
    this.starmap?.finish(null)
    this.templateList?.finish(null)
    this.templatePreview?.finish(null)
    this.templateMutation?.finish(null)
    this.rejectAccountWaiters('client_closed')
    if (this.ws) {
      try {
        this.ws.close()
      } catch {
        // ignore
      }
      this.ws = null
    }
    this.options.onStatus('idle')
  }

  /**
   * 账号管理请求（登录后可用）。
   * 同一时间允许多个请求；按 requestId 匹配响应，超时 reject。
   */
  accountRequest(
    request: Omit<AccountRequestMessage, 't' | 'requestId'>,
    timeoutMs = 10_000
  ): Promise<AccountResultMessage> {
    const requestId = `acc_${++this.accountSeq}_${Date.now().toString(36)}`
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.accountWaiters.delete(requestId)
        reject(new Error('account_timeout'))
      }, timeoutMs)
      this.accountWaiters.set(requestId, { resolve, timer })
      if (!this.send({ ...request, t: 'account', requestId })) {
        clearTimeout(timer)
        this.accountWaiters.delete(requestId)
        reject(new Error('not_connected'))
      }
    })
  }

  /** 查询当前账号自己的母星位置；空响应表示断线或超时。 */
  locateSelf(): Promise<SiteSelfResultMessage | null> {
    this.selfSite?.finish(null)
    const requestId = ++this.seq
    return new Promise(resolve => {
      const finish = (result: SiteSelfResultMessage | null): void => {
        clearTimeout(timer)
        if (this.selfSite?.requestId === requestId) this.selfSite = undefined
        resolve(result)
      }
      const timer = setTimeout(() => finish(null), 8000)
      this.selfSite = { requestId, finish }
      if (!this.send({ t: 'site.self', requestId })) finish(null)
    })
  }

  private requestVisit<T extends VisitGrantResultMessage | VisitResolveResultMessage | VisitRevokeResultMessage>(
    send: (requestId: number) => boolean
  ): Promise<T | null> {
    this.visit?.finish(null)
    const requestId = ++this.seq
    return new Promise(resolve => {
      const finish = (result: T | null): void => {
        clearTimeout(timer)
        if (this.visit?.requestId === requestId) this.visit = undefined
        resolve(result)
      }
      const timer = setTimeout(() => finish(null), 8000)
      this.visit = { requestId, finish: result => finish(result as T | null) }
      if (!send(requestId)) finish(null)
    })
  }

  grantVisit(): Promise<VisitGrantResultMessage | null> {
    return this.requestVisit<VisitGrantResultMessage>(requestId => this.send({ t: 'visit.grant', requestId }))
  }

  resolveVisit(token: string): Promise<VisitResolveResultMessage | null> {
    return this.requestVisit<VisitResolveResultMessage>(requestId =>
      this.send({ t: 'visit.resolve', requestId, token })
    )
  }

  revokeVisit(token: string): Promise<VisitRevokeResultMessage | null> {
    return this.requestVisit<VisitRevokeResultMessage>(requestId => this.send({ t: 'visit.revoke', requestId, token }))
  }

  requestCandidates(input: {
    universeId: string
    templateId: string
    templateVersion?: number
    config?: GenerationConfig
    refresh?: boolean
    candidateId?: string
  }): Promise<HomeworldCandidatesResultMessage | null> {
    this.candidates?.finish(null)
    const requestId = ++this.seq
    return new Promise(resolve => {
      const finish = (result: HomeworldCandidatesResultMessage | null): void => {
        clearTimeout(timer)
        if (this.candidates?.requestId === requestId) this.candidates = undefined
        resolve(result)
      }
      const timer = setTimeout(() => finish(null), 8000)
      this.candidates = { requestId, finish }
      if (!this.send({ t: 'homeworld.candidates', requestId, ...input })) finish(null)
    })
  }

  claimHomeworld(input: {
    universeId: string
    candidateId: string
    planetIndex: number
    /** 跨重试保持不变的幂等键 */
    claimId?: string
    name?: string
  }): Promise<HomeworldClaimResultMessage | null> {
    this.claim?.finish(null)
    const requestId = ++this.seq
    return new Promise(resolve => {
      const finish = (result: HomeworldClaimResultMessage | null): void => {
        clearTimeout(timer)
        if (this.claim?.requestId === requestId) this.claim = undefined
        resolve(result)
      }
      const timer = setTimeout(() => finish(null), 10000)
      this.claim = { requestId, finish }
      if (!this.send({ t: 'homeworld.claim', requestId, ...input })) finish(null)
    })
  }

  createInvite(input: {
    universeId: string
    ttlDays?: 7 | 30
    maxUses?: 1 | 3 | 5
    note?: string
  }): Promise<InviteCreateResultMessage | null> {
    return this.requestInvite<InviteCreateResultMessage>('invite.create', input)
  }

  listInvites(universeId: string): Promise<InviteListResultMessage | null> {
    return this.requestInvite<InviteListResultMessage>('invite.list', { universeId })
  }

  revokeInvite(code: string): Promise<InviteRevokeResultMessage | null> {
    return this.requestInvite<InviteRevokeResultMessage>('invite.revoke', { code })
  }

  resolveInvite(
    code: string,
    options: { refresh?: boolean; candidateId?: string; config?: Partial<GenerationConfig> } = {}
  ): Promise<InviteResolveResultMessage | null> {
    return this.requestInvite<InviteResolveResultMessage>('invite.resolve', { code, ...options })
  }

  claimInvite(input: {
    universeId: string
    code: string
    candidateId: string
    planetIndex: number
    claimId?: string
    name?: string
  }): Promise<InviteClaimResultMessage | null> {
    return this.requestInvite<InviteClaimResultMessage>('invite.claim', input, 10000)
  }

  private requestInvite<T extends ServerMessage>(
    t: 'invite.create' | 'invite.list' | 'invite.revoke' | 'invite.resolve' | 'invite.claim',
    payload: Record<string, unknown>,
    timeoutMs = 8000
  ): Promise<T | null> {
    this.invite?.finish(null)
    const requestId = ++this.seq
    return new Promise(resolve => {
      const finish = (result: ServerMessage | null): void => {
        clearTimeout(timer)
        if (this.invite?.requestId === requestId) this.invite = undefined
        resolve(result as T | null)
      }
      const timer = setTimeout(() => finish(null), timeoutMs)
      this.invite = { t, requestId, finish }
      if (!this.send({ t, requestId, ...payload } as ClientMessage)) finish(null)
    })
  }

  requestStarmapLocal(universeId: string, region: number): Promise<StarmapLocalResultMessage | null> {
    return this.requestStarmap({ t: 'starmap.local', universeId, region }) as Promise<StarmapLocalResultMessage | null>
  }

  requestStarmapSystem(
    universeId: string,
    region: number,
    galaxy: string,
    system: string
  ): Promise<StarmapSystemResultMessage | null> {
    return this.requestStarmap({
      t: 'starmap.system',
      universeId,
      region,
      galaxy,
      system
    }) as Promise<StarmapSystemResultMessage | null>
  }

  requestWarpPlan(universeId: string, region: number, system: string): Promise<WarpPlanResultMessage | null> {
    return this.requestWarp({ t: 'warp.plan', universeId, region, system }) as Promise<WarpPlanResultMessage | null>
  }

  requestWarpExecute(universeId: string, region: number, system: string): Promise<WarpExecuteResultMessage | null> {
    return this.requestWarp({
      t: 'warp.execute',
      universeId,
      region,
      system
    }) as Promise<WarpExecuteResultMessage | null>
  }

  private requestWarp(
    message:
      | { t: 'warp.plan'; universeId: string; region: number; system: string }
      | { t: 'warp.execute'; universeId: string; region: number; system: string }
  ): Promise<WarpPlanResultMessage | WarpExecuteResultMessage | null> {
    this.warp?.finish(null)
    const requestId = ++this.seq
    return new Promise(resolve => {
      const finish = (result: WarpPlanResultMessage | WarpExecuteResultMessage | null): void => {
        clearTimeout(timer)
        if (this.warp?.requestId === requestId) this.warp = undefined
        resolve(result)
      }
      const timer = setTimeout(() => finish(null), 8000)
      this.warp = { requestId, finish }
      if (!this.send({ ...message, requestId } as ClientMessage)) finish(null)
    })
  }

  private requestStarmap(
    message:
      | { t: 'starmap.local'; universeId: string; region: number }
      | { t: 'starmap.system'; universeId: string; region: number; galaxy: string; system: string }
  ): Promise<StarmapLocalResultMessage | StarmapSystemResultMessage | null> {
    this.starmap?.finish(null)
    const requestId = ++this.seq
    return new Promise(resolve => {
      const finish = (result: StarmapLocalResultMessage | StarmapSystemResultMessage | null): void => {
        clearTimeout(timer)
        if (this.starmap?.requestId === requestId) this.starmap = undefined
        resolve(result)
      }
      const timer = setTimeout(() => finish(null), 8000)
      this.starmap = { requestId, finish }
      if (!this.send({ ...message, requestId } as ClientMessage)) finish(null)
    })
  }

  requestTemplates(scope: 'homeworld' | 'library' = 'homeworld'): Promise<TemplateListResultMessage | null> {
    this.templateList?.finish(null)
    const requestId = ++this.seq
    return new Promise(resolve => {
      const finish = (result: TemplateListResultMessage | null): void => {
        clearTimeout(timer)
        if (this.templateList?.requestId === requestId) this.templateList = undefined
        resolve(result)
      }
      const timer = setTimeout(() => finish(null), 8000)
      this.templateList = { requestId, finish }
      if (!this.send({ t: 'template.list', requestId, scope })) finish(null)
    })
  }

  previewTemplate(
    templateId: string,
    config?: GenerationConfig,
    templateVersion?: number
  ): Promise<TemplatePreviewResultMessage | null> {
    this.templatePreview?.finish(null)
    const requestId = ++this.seq
    return new Promise(resolve => {
      const finish = (result: TemplatePreviewResultMessage | null): void => {
        clearTimeout(timer)
        if (this.templatePreview?.requestId === requestId) this.templatePreview = undefined
        resolve(result)
      }
      const timer = setTimeout(() => finish(null), 8000)
      this.templatePreview = { requestId, finish }
      if (!this.send({ t: 'template.preview', requestId, templateId, templateVersion, config })) finish(null)
    })
  }

  private requestTemplateMutation<T>(
    t:
      | 'template.custom.save'
      | 'template.custom.delete'
      | 'template.share.create'
      | 'template.share.revoke'
      | 'template.share.import',
    send: (requestId: number) => boolean
  ): Promise<T | null> {
    this.templateMutation?.finish(null)
    const requestId = ++this.seq
    return new Promise<T | null>(resolve => {
      const finish = (
        result:
          | TemplateCustomSaveResultMessage
          | TemplateCustomDeleteResultMessage
          | TemplateShareCreateResultMessage
          | TemplateShareRevokeResultMessage
          | TemplateShareImportResultMessage
          | null
      ): void => {
        clearTimeout(timer)
        if (this.templateMutation?.requestId === requestId) this.templateMutation = undefined
        resolve(result as T | null)
      }
      const timer = setTimeout(() => finish(null), 8000)
      this.templateMutation = { t, requestId, finish }
      if (!send(requestId)) finish(null)
    })
  }

  saveTemplate(input: {
    name: string
    baseTemplateId: string
    config?: Partial<GenerationConfig>
  }): Promise<TemplateCustomSaveResultMessage | null> {
    return this.requestTemplateMutation<TemplateCustomSaveResultMessage>('template.custom.save', requestId =>
      this.send({ t: 'template.custom.save', requestId, ...input })
    )
  }

  deleteTemplate(templateId: string): Promise<TemplateCustomDeleteResultMessage | null> {
    return this.requestTemplateMutation<TemplateCustomDeleteResultMessage>('template.custom.delete', requestId =>
      this.send({ t: 'template.custom.delete', requestId, templateId })
    )
  }

  shareTemplate(templateId: string): Promise<TemplateShareCreateResultMessage | null> {
    return this.requestTemplateMutation<TemplateShareCreateResultMessage>('template.share.create', requestId =>
      this.send({ t: 'template.share.create', requestId, templateId })
    )
  }

  revokeTemplateShare(templateId: string): Promise<TemplateShareRevokeResultMessage | null> {
    return this.requestTemplateMutation<TemplateShareRevokeResultMessage>('template.share.revoke', requestId =>
      this.send({ t: 'template.share.revoke', requestId, templateId })
    )
  }

  importTemplate(code: string, name?: string): Promise<TemplateShareImportResultMessage | null> {
    return this.requestTemplateMutation<TemplateShareImportResultMessage>('template.share.import', requestId =>
      this.send({ t: 'template.share.import', requestId, code, name })
    )
  }

  private rejectAccountWaiters(reason: string): void {
    for (const [id, waiter] of this.accountWaiters) {
      clearTimeout(waiter.timer)
      this.accountWaiters.delete(id)
      waiter.resolve({
        t: 'account',
        action: 'get',
        ok: false,
        error: reason
      })
    }
  }

  /** 发送命令；未连接时立即失败 */
  sendCommand(command: GameCommand): CommandResult {
    const sent = this.sendGameCommand(++this.seq, command)
    return sent ? { ok: true } : { ok: false }
  }

  /** 等待服务端按命令序号回传结果。 */
  sendCommandAndWait(command: GameCommand): Promise<CommandResult> {
    return new Promise(resolve => {
      const seq = ++this.seq
      const finish = (result: CommandResult) => {
        clearTimeout(timer)
        this.commandWaiters.delete(seq)
        resolve(result)
      }
      const timer = setTimeout(() => {
        const diagnostics = getFactoryDiagnostics()
        diagnostics?.suspect('游戏指令确认超时', '8 秒内未收到服务器确认')
        diagnostics?.record(`游戏指令确认超时 ${command.type} #${seq}`)
        finish({ ok: false, reason: 'upgrade_timeout' })
      }, 8000)
      this.commandWaiters.set(seq, finish)
      if (!this.sendGameCommand(seq, command)) finish({ ok: false, reason: 'connection_lost' })
    })
  }

  /**
   * 暂停/恢复服务端增量补丁。
   * 未连接时只记录状态，握手成功后再补发 pause。
   */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return
    this.paused = paused
    this.send({ t: paused ? 'pause' : 'resume' })
  }

  /** 切换当前打开的建筑；未连接时记录，握手成功后自动补发 */
  setFocus(buildingId: string | undefined): void {
    const next = buildingId?.trim() || undefined
    if (this.focusBuildingId === next) return
    this.focusBuildingId = next
    this.send({ t: 'focus', buildingId: next })
  }

  get isOpen(): boolean {
    return this.ws?.readyState === 1
  }

  /** 当前令牌（重连后再读一次，服务端可能续发） */
  get currentToken(): string | undefined {
    return this.token
  }

  private send(message: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== 1) return false
    try {
      this.ws.send(JSON.stringify(message))
      return true
    } catch {
      return false
    }
  }

  private startPing(): void {
    this.stopPing()
    this.pingTimer = setInterval(() => {
      this.send({ t: 'ping', time: Date.now() })
    }, PING_INTERVAL_MS)
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer)
      this.pingTimer = null
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnect()
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.reconnectAttempt, RECONNECT_MAX_MS)
    this.reconnectAttempt += 1
    this.reconnectTimer = setTimeout(() => this.connect(), delay)
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }
}
