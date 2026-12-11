/**
 * 部署管理：后台只负责排队与展示，真正的构建/启停由宿主机上的
 * `deploy-fnos.sh --agent` 执行。
 *
 * 为什么不在后台直接执行：
 * - 后台跑在容器内（node 用户），没有 docker CLI / git 仓库 / compose 文件；
 * - 把 docker.sock 挂进容器等于把宿主机 root 权限交给 Web 进程，代价大于收益。
 *
 * 文件协议（`data/deploy/`，行式 KV，值统一 encodeURIComponent）：
 *   requests/<id>.req  后台写入的排队请求
 *   jobs/<id>.job      代理回写的任务状态
 *   jobs/<id>.log      代理回写的任务输出
 *   jobs/<id>.req      代理领取后保留的请求副本（用于审计与取消）
 *   agent.state        代理心跳、仓库与镜像信息
 *   last-options       上一次成功部署的参数，页面用它回填表单
 *
 * 代理只接受白名单动作与严格校验过的参数，不解析任意 JSON，也不执行任意命令。
 */
import { randomBytes } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'

export const DEPLOY_ACTIONS = [
  'deploy',
  'update',
  'start',
  'stop',
  'restart',
  'status',
  'logs',
  'git_fetch',
  'git_pull',
  'git_reset'
] as const
export type DeployAction = (typeof DEPLOY_ACTIONS)[number]

export const DEPLOY_ACTION_LABEL: Record<DeployAction, string> = {
  deploy: '部署',
  update: '更新部署',
  start: '启动',
  stop: '停止',
  restart: '重启',
  status: '查看状态',
  logs: '拉取日志',
  git_fetch: '拉取远端',
  git_pull: '快进更新',
  git_reset: '强制同步'
}

export type DeployState = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'

export const DEPLOY_STATE_LABEL: Record<DeployState, string> = {
  queued: '排队中',
  running: '执行中',
  succeeded: '成功',
  failed: '失败',
  canceled: '已取消'
}

/** 任务状态超过这个时间没有心跳就视为离线；代理每 5 秒写一次 */
const AGENT_ONLINE_MS = 20_000
const MAX_QUEUE = 5
const MAX_AGENT_BYTES = 64 * 1024
const MAX_JOB_BYTES = 64 * 1024
const MAX_LOG_BYTES = 128 * 1024
const MAX_NOTE = 160
const MAX_JOBS = 40

export interface DeployPaths {
  root: string
  requests: string
  jobs: string
  cancel: string
  agent: string
  lastOptions: string
}

export const deployPaths = (dataDir: string): DeployPaths => {
  const root = join(dataDir, 'deploy')
  return {
    root,
    requests: join(root, 'requests'),
    jobs: join(root, 'jobs'),
    cancel: join(root, 'cancel'),
    agent: join(root, 'agent.state'),
    lastOptions: join(root, 'last-options')
  }
}

export interface DeployAgentInfo {
  online: boolean
  state: 'idle' | 'busy' | 'unknown'
  pid: number | null
  lastSeen: number | null
  ageMs: number | null
  startedAt: number | null
  repo: string
  branch: string
  commit: string
  branches: string[]
  branchesAt: number | null
  tag: string
  image: string
  docker: string
  compose: string
  hostname: string
  currentJob: string
  lastResult: string
  gamePort: number | null
  adminPort: number | null
  deployedAt: number | null
}

export interface DeployJob {
  id: string
  action: string
  state: string
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
  exitCode: number | null
  message: string
  note: string
  actor: string
  tree: string
  port: number | null
  adminPort: number | null
  clear: boolean
  /** 请求还在 requests/ 里等待代理领取 */
  pending: boolean
  logSize: number
}

export interface DeployJobDetail extends DeployJob {
  log: string
  logBytes: number
  logTruncated: boolean
}

export interface DeployDefaults {
  tree: string
  port: number | null
  adminPort: number | null
  registry: string
  baseImage: string
  china: boolean
  force: boolean
}

export interface DeployLocalInfo {
  inContainer: boolean
  hostname: string
  node: string
  serverPort: number
  adminPort: number
  dataDir: string
  contentDir: string
  deployDir: string
  version: string
  buildTime: string
}

export interface DeploySnapshot {
  agent: DeployAgentInfo | null
  local: DeployLocalInfo
  jobs: DeployJob[]
  current: DeployJobDetail | null
  defaults: DeployDefaults
  limits: { queue: number; note: number; logBytes: number }
  paths: { deployDir: string; agentFile: string }
}

export type DeployTransition =
  | { type: 'agent'; online: boolean; agent: DeployAgentInfo | null }
  | { type: 'job'; job: DeployJob }

export interface DeployRequestInput {
  action?: unknown
  options?: unknown
  note?: unknown
  confirm?: unknown
}

export type CreateResult = { ok: true; job: DeployJob } | { ok: false; error: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const numberOrNull = (value: string | undefined): number | null => {
  if (!value) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const secondsToMs = (value: string | undefined): number | null => {
  const parsed = numberOrNull(value)
  if (!parsed || parsed <= 0) return null
  // 兼容秒与毫秒两种写法
  return parsed > 10_000_000_000 ? parsed : parsed * 1000
}

const parseKv = (text: string): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\r$/, '')
    const index = line.indexOf('=')
    if (index <= 0) continue
    const key = line.slice(0, index).trim()
    if (!/^[a-z0-9_]+$/i.test(key)) continue
    out[key] = line.slice(index + 1)
  }
  return out
}

const decodeValue = (value: string | undefined): string => {
  if (!value) return ''
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const encodeValue = (value: string | number | boolean): string => encodeURIComponent(String(value))

const readText = (file: string, limit: number): string => {
  try {
    const stat = statSync(file)
    if (!stat.isFile() || stat.size <= 0) return ''
    const size = Math.min(stat.size, limit)
    const fd = openSync(file, 'r')
    try {
      const buffer = Buffer.alloc(size)
      readSync(fd, buffer, 0, size, Math.max(0, stat.size - size))
      return buffer.toString('utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return ''
  }
}

const readTail = (
  file: string,
  maxBytes: number
): { text: string; truncated: boolean; size: number } => {
  try {
    const stat = statSync(file)
    if (!stat.isFile() || stat.size <= 0) return { text: '', truncated: false, size: 0 }
    const size = Math.min(stat.size, maxBytes)
    const fd = openSync(file, 'r')
    try {
      const buffer = Buffer.alloc(size)
      readSync(fd, buffer, 0, size, Math.max(0, stat.size - size))
      return { text: buffer.toString('utf8'), truncated: stat.size > size, size: stat.size }
    } finally {
      closeSync(fd)
    }
  } catch {
    return { text: '', truncated: false, size: 0 }
  }
}

const writeAtomic = (file: string, content: string, mode = 0o600): void => {
  const tmp = `${file}.${process.pid}.${randomBytes(2).toString('hex')}.tmp`
  writeFileSync(tmp, content, { encoding: 'utf8', mode })
  renameSync(tmp, file)
}

const ensureDir = (dir: string): void => {
  mkdirSync(dir, { recursive: true })
}

const cleanNote = (value: unknown): string => {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_NOTE)
}

const validPort = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535

const TREE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/
const REGISTRY_PATTERN = /^https?:\/\/[A-Za-z0-9._:/-]{1,200}$/
const IMAGE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,199}$/

/** 代理与后台共用的参数校验；代理侧还会再校验一次 */
export interface NormalizedDeployRequest {
  action: DeployAction
  tree: string
  port: number | null
  adminPort: number | null
  registry: string
  baseImage: string
  china: boolean
  force: boolean
  clear: boolean
  clean: boolean
  note: string
}

export const normalizeDeployRequest = (
  input: DeployRequestInput
): { ok: true; request: NormalizedDeployRequest } | { ok: false; error: string } => {
  const body = isRecord(input) ? input : {}
  const action = typeof body.action === 'string' ? body.action : ''
  if (!(DEPLOY_ACTIONS as readonly string[]).includes(action)) {
    return { ok: false, error: 'unknown_action' }
  }
  const options = isRecord(body.options) ? body.options : {}
  const note = cleanNote(body.note)
  const request = {
    action: action as DeployAction,
    tree: '',
    port: null as number | null,
    adminPort: null as number | null,
    registry: '',
    baseImage: '',
    china: false,
    force: false,
    clear: false,
    clean: false,
    note
  }

  const allowed = new Set<string>()
  if (action === 'deploy' || action === 'update') {
    for (const key of ['tree', 'port', 'adminPort', 'registry', 'baseImage', 'china', 'force']) allowed.add(key)
  } else if (action === 'start') {
    for (const key of ['port', 'adminPort', 'china']) allowed.add(key)
  } else if (action === 'git_reset') {
    allowed.add('clean')
  }
  for (const key of Object.keys(options)) {
    if (!allowed.has(key)) return { ok: false, error: `unsupported_option:${key}` }
  }

  if (options.tree !== undefined) {
    if (typeof options.tree !== 'string') return { ok: false, error: 'invalid_tree' }
    const tree = options.tree.trim()
    if (tree) {
      if (!TREE_PATTERN.test(tree) || tree.includes('..')) return { ok: false, error: 'invalid_tree' }
      request.tree = tree
    }
  }

  if (options.port !== undefined) {
    const port = typeof options.port === 'string' ? Number(options.port) : options.port
    if (!validPort(port)) return { ok: false, error: 'invalid_port' }
    request.port = port
  }
  if (options.adminPort !== undefined) {
    const port = typeof options.adminPort === 'string' ? Number(options.adminPort) : options.adminPort
    if (!validPort(port)) return { ok: false, error: 'invalid_admin_port' }
    request.adminPort = port
  }
  if (request.port !== null && request.adminPort !== null && request.port === request.adminPort) {
    return { ok: false, error: 'port_conflict' }
  }

  if (options.registry !== undefined) {
    if (typeof options.registry !== 'string') return { ok: false, error: 'invalid_registry' }
    const registry = options.registry.trim()
    if (registry) {
      if (!REGISTRY_PATTERN.test(registry)) return { ok: false, error: 'invalid_registry' }
      request.registry = registry
    }
  }
  if (options.baseImage !== undefined) {
    if (typeof options.baseImage !== 'string') return { ok: false, error: 'invalid_base_image' }
    const image = options.baseImage.trim()
    if (image) {
      if (!IMAGE_PATTERN.test(image)) return { ok: false, error: 'invalid_base_image' }
      request.baseImage = image
    }
  }
  if (options.china !== undefined) {
    if (typeof options.china !== 'boolean') return { ok: false, error: 'invalid_china' }
    request.china = options.china
  }
  if (options.force !== undefined) {
    if (typeof options.force !== 'boolean') return { ok: false, error: 'invalid_force' }
    request.force = options.force
  }
  if (options.clean !== undefined) {
    if (typeof options.clean !== 'boolean') return { ok: false, error: 'invalid_clean' }
    request.clean = options.clean
  }

  const confirmRaw = body.confirm
  if (confirmRaw !== undefined && confirmRaw !== null && typeof confirmRaw !== 'string') {
    return { ok: false, error: 'invalid_confirm' }
  }
  const confirmText = typeof confirmRaw === 'string' ? confirmRaw.trim() : ''
  // 强制同步会丢弃本地改动，必须输入口令并填写备注；清档沿用原有确认流程。
  if (action === 'git_reset') {
    if (confirmText !== '强制同步') return { ok: false, error: 'confirm_mismatch' }
    if (!note) return { ok: false, error: 'note_required' }
    return { ok: true, request }
  }
  if (confirmText) {
    if (action !== 'deploy' && action !== 'update') return { ok: false, error: 'clear_not_supported' }
    if (confirmText !== '清空存档') return { ok: false, error: 'confirm_mismatch' }
    if (!note) return { ok: false, error: 'note_required' }
    request.clear = true
  }
  return { ok: true, request }
}

const jobId = (): string => {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(
    now.getMinutes()
  )}${pad(now.getSeconds())}`
  return `d${stamp}-${randomBytes(3).toString('hex')}`
}

const validJobId = (id: string): boolean => /^d[0-9]{14}-[a-f0-9]{6}$/.test(id)

export interface DeployServiceOptions {
  dataDir: string
  serverPort: number
  adminPort: number
  contentDir: string
  /** 前端构建产物目录，用于读取 version.json；缺省时版本显示为空 */
  staticDir?: string
}

export class DeployService {
  readonly paths: DeployPaths
  private readonly options: DeployServiceOptions
  private readonly seenJobs = new Map<string, string>()
  private lastAgentOnline: boolean | null = null
  private seeded = false

  constructor(options: DeployServiceOptions) {
    this.options = options
    this.paths = deployPaths(options.dataDir)
    this.ensure()
  }

  ensure(): void {
    ensureDir(this.paths.root)
    ensureDir(this.paths.requests)
    ensureDir(this.paths.jobs)
    ensureDir(this.paths.cancel)
  }

  private readAgentFile(): Record<string, string> {
    return parseKv(readText(this.paths.agent, MAX_AGENT_BYTES))
  }

  private readRequestFile(id: string): Record<string, string> | null {
    if (!validJobId(id)) return null
    const file = join(this.paths.requests, `${id}.req`)
    if (!existsSync(file)) return null
    return parseKv(readText(file, MAX_JOB_BYTES))
  }

  private readRequestCopy(id: string): Record<string, string> | null {
    if (!validJobId(id)) return null
    const file = join(this.paths.jobs, `${id}.req`)
    if (!existsSync(file)) return null
    return parseKv(readText(file, MAX_JOB_BYTES))
  }

  private readJobFile(id: string): Record<string, string> | null {
    if (!validJobId(id)) return null
    const file = join(this.paths.jobs, `${id}.job`)
    if (!existsSync(file)) return null
    return parseKv(readText(file, MAX_JOB_BYTES))
  }

  private readLogSize(id: string): number {
    try {
      const stat = statSync(join(this.paths.jobs, `${id}.log`))
      return stat.isFile() ? stat.size : 0
    } catch {
      return 0
    }
  }

  agent(): DeployAgentInfo | null {
    const data = this.readAgentFile()
    if (!data.last_seen && !data.pid) return null
    const lastSeen = secondsToMs(data.last_seen)
    const ageMs = lastSeen === null ? null : Date.now() - lastSeen
    const state = data.state === 'busy' ? 'busy' : data.state === 'idle' ? 'idle' : 'unknown'
    const online = state !== 'unknown' && ageMs !== null && ageMs >= 0 && ageMs <= AGENT_ONLINE_MS
    return {
      online,
      state,
      pid: numberOrNull(data.pid),
      lastSeen,
      ageMs,
      startedAt: secondsToMs(data.started_at),
      repo: data.repo ?? '',
      branch: data.branch ?? '',
      commit: data.commit ?? '',
      branches: (data.branches ?? '')
        .split('\t')
        .map(name => name.trim())
        .filter(Boolean)
        .slice(0, 200),
      branchesAt: secondsToMs(data.branches_at),
      tag: data.tag ?? '',
      image: data.image ?? '',
      docker: data.docker ?? '',
      compose: data.compose ?? '',
      hostname: data.hostname ?? '',
      currentJob: data.current_job ?? '',
      lastResult: data.last_result ?? '',
      gamePort: numberOrNull(data.game_port),
      adminPort: numberOrNull(data.admin_port),
      deployedAt: secondsToMs(data.last_deploy_at)
    }
  }

  private jobFromRequest(id: string, data: Record<string, string>): DeployJob {
    return {
      id,
      action: decodeValue(data.action) || 'deploy',
      state: 'queued',
      createdAt: numberOrNull(data.created_at) ?? 0,
      startedAt: null,
      finishedAt: null,
      exitCode: null,
      message: '',
      note: decodeValue(data.note),
      actor: decodeValue(data.actor),
      tree: decodeValue(data.tree),
      port: numberOrNull(decodeValue(data.port)),
      adminPort: numberOrNull(decodeValue(data.admin_port)),
      clear: decodeValue(data.clear) === '1',
      pending: true,
      logSize: 0
    }
  }

  private jobFromState(id: string, data: Record<string, string>, pending: boolean): DeployJob {
    const copy = this.readRequestCopy(id)
    return {
      id,
      action: data.action || (copy ? decodeValue(copy.action) : 'deploy'),
      state: data.state || 'queued',
      createdAt: numberOrNull(data.created_at) ?? (copy ? numberOrNull(copy.created_at) ?? 0 : 0),
      startedAt: numberOrNull(data.started_at),
      finishedAt: numberOrNull(data.finished_at),
      exitCode: numberOrNull(data.exit_code),
      message: data.message ?? '',
      note: data.note || (copy ? decodeValue(copy.note) : ''),
      actor: data.actor || (copy ? decodeValue(copy.actor) : ''),
      tree: data.tree || (copy ? decodeValue(copy.tree) : ''),
      port: numberOrNull(data.port) ?? (copy ? numberOrNull(decodeValue(copy.port)) : null),
      adminPort: numberOrNull(data.admin_port) ?? (copy ? numberOrNull(decodeValue(copy.admin_port)) : null),
      clear: data.clear === '1' || (copy ? decodeValue(copy.clear) === '1' : false),
      pending,
      logSize: this.readLogSize(id)
    }
  }

  private requestIds(): string[] {
    try {
      return readdirSync(this.paths.requests)
        .filter(name => name.endsWith('.req'))
        .map(name => name.slice(0, -4))
        .filter(validJobId)
    } catch {
      return []
    }
  }

  private stateIds(): string[] {
    try {
      return readdirSync(this.paths.jobs)
        .filter(name => name.endsWith('.job'))
        .map(name => name.slice(0, -4))
        .filter(validJobId)
    } catch {
      return []
    }
  }

  listJobs(limit = 20): DeployJob[] {
    const jobs: DeployJob[] = []
    const seen = new Set<string>()
    for (const id of this.requestIds()) {
      const data = this.readRequestFile(id)
      if (!data) continue
      jobs.push(this.jobFromRequest(id, data))
      seen.add(id)
    }
    for (const id of this.stateIds()) {
      if (seen.has(id)) {
        // 同一个 id 已有请求文件说明代理刚领取但还没写 running；以请求为准
        continue
      }
      const data = this.readJobFile(id)
      if (!data) continue
      jobs.push(this.jobFromState(id, data, false))
    }
    jobs.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
    return jobs.slice(0, Math.max(1, Math.min(limit, MAX_JOBS)))
  }

  readJob(id: string, tailLines = 400): DeployJobDetail | null {
    if (!validJobId(id)) return null
    const request = this.readRequestFile(id)
    const state = this.readJobFile(id)
    if (!request && !state) return null
    const job = request
      ? this.jobFromRequest(id, request)
      : this.jobFromState(id, state ?? {}, false)
    const tail = Math.max(20, Math.min(tailLines, 2000))
    const maxBytes = Math.min(MAX_LOG_BYTES, tail * 512)
    const log = readTail(join(this.paths.jobs, `${id}.log`), maxBytes)
    const lines = log.text.split('\n')
    const sliced = lines.length > tail ? lines.slice(lines.length - tail) : lines
    return {
      ...job,
      logBytes: log.size,
      logTruncated: log.truncated || lines.length > tail,
      log: sliced.join('\n')
    }
  }

  private readDefaults(): DeployDefaults {
    const data = parseKv(readText(this.paths.lastOptions, MAX_AGENT_BYTES))
    const agent = this.agent()
    return {
      tree: data.tree ?? '',
      port: numberOrNull(data.port) ?? agent?.gamePort ?? this.options.serverPort,
      adminPort: numberOrNull(data.admin_port) ?? agent?.adminPort ?? this.options.adminPort,
      registry: data.registry ?? '',
      baseImage: data.base_image ?? '',
      // 没有历史选择时默认开启国内加速；用户上次主动取消则保留 false。
      china: data.china !== '0',
      force: false
    }
  }

  private readVersion(): { version: string; buildTime: string } {
    const staticDir = this.options.staticDir
    if (!staticDir) return { version: '', buildTime: '' }
    try {
      const raw = readFileSync(join(staticDir, 'version.json'), 'utf8')
      const parsed = JSON.parse(raw) as { version?: unknown; buildTime?: unknown }
      return {
        version: typeof parsed.version === 'string' ? parsed.version : '',
        buildTime: typeof parsed.buildTime === 'string' ? parsed.buildTime : ''
      }
    } catch {
      return { version: '', buildTime: '' }
    }
  }

  snapshot(): DeploySnapshot {
    const agent = this.agent()
    const jobs = this.listJobs(20)
    const running = jobs.find(job => job.state === 'running')
    const queued = jobs.find(job => job.state === 'queued')
    const active = running ?? queued
    const target = active ?? jobs[0] ?? null
    const current = target ? this.readJob(target.id, active ? 300 : 160) : null
    const version = this.readVersion()
    return {
      agent,
      local: {
        inContainer: existsSync('/.dockerenv'),
        hostname: process.env.HOSTNAME ?? '',
        node: process.version,
        serverPort: this.options.serverPort,
        adminPort: this.options.adminPort,
        dataDir: this.options.dataDir,
        contentDir: this.options.contentDir,
        deployDir: this.paths.root,
        version: version.version,
        buildTime: version.buildTime
      },
      jobs,
      current,
      defaults: this.readDefaults(),
      limits: { queue: MAX_QUEUE, note: MAX_NOTE, logBytes: MAX_LOG_BYTES },
      paths: { deployDir: this.paths.root, agentFile: this.paths.agent }
    }
  }

  createRequest(input: DeployRequestInput, actor: string): CreateResult {
    const normalized = normalizeDeployRequest(input)
    if (!normalized.ok) return { ok: false, error: normalized.error }
    const request = normalized.request
    if (this.requestIds().length >= MAX_QUEUE) return { ok: false, error: 'queue_full' }

    const id = jobId()
    const createdAt = Date.now()
    const confirm = request.clear ? '清空存档' : request.action === 'git_reset' ? '强制同步' : ''
    const lines = [
      'v=1',
      `id=${encodeValue(id)}`,
      `action=${encodeValue(request.action)}`,
      `tree=${encodeValue(request.tree)}`,
      `port=${encodeValue(request.port ?? '')}`,
      `admin_port=${encodeValue(request.adminPort ?? '')}`,
      `registry=${encodeValue(request.registry)}`,
      `base_image=${encodeValue(request.baseImage)}`,
      `china=${encodeValue(request.china ? 1 : 0)}`,
      `force=${encodeValue(request.force ? 1 : 0)}`,
      `clear=${encodeValue(request.clear ? 1 : 0)}`,
      `clean=${encodeValue(request.clean ? 1 : 0)}`,
      `confirm=${encodeValue(confirm)}`,
      `note=${encodeValue(request.note)}`,
      `actor=${encodeValue(actor)}`,
      `created_at=${encodeValue(createdAt)}`
    ]
    writeAtomic(join(this.paths.requests, `${id}.req`), `${lines.join('\n')}\n`)
    const job = this.readJob(id, 20)
    if (!job) return { ok: false, error: 'queue_write_failed' }
    return { ok: true, job }
  }

  cancel(id: string): { ok: true; job: DeployJob } | { ok: false; error: string } {
    if (!validJobId(id)) return { ok: false, error: 'not_found' }
    if (this.readJobFile(id)) return { ok: false, error: 'job_already_started' }
    const request = this.readRequestFile(id)
    if (!request) return { ok: false, error: 'not_found' }
    const job = this.jobFromRequest(id, request)
    try {
      renameSync(join(this.paths.requests, `${id}.req`), join(this.paths.jobs, `${id}.req`))
    } catch {
      return { ok: false, error: 'not_found' }
    }
    const finishedAt = Date.now()
    // 状态文件与代理回写保持一致：值使用原始 UTF-8，只有请求文件才做 URL 编码。
    const lines = [
      'v=1',
      `id=${id}`,
      `action=${job.action}`,
      'state=canceled',
      `created_at=${job.createdAt}`,
      'started_at=',
      `finished_at=${finishedAt}`,
      'exit_code=',
      'message=后台取消，未交给代理执行',
      `note=${job.note}`,
      `actor=${job.actor}`,
      `tree=${job.tree}`,
      `port=${job.port ?? ''}`,
      `admin_port=${job.adminPort ?? ''}`,
      `clear=${job.clear ? 1 : 0}`
    ]
    writeAtomic(join(this.paths.jobs, `${id}.job`), `${lines.join('\n')}\n`)
    return {
      ok: true,
      job: { ...job, state: 'canceled', finishedAt, message: '后台取消，未交给代理执行', pending: false }
    }
  }

  /**
   * 轮询状态变化，供 SSE 事件流播报。
   * 第一次调用只建立基线，不补发历史；之后只返回真正发生变化的条目。
   */
  pollTransitions(): DeployTransition[] {
    const agent = this.agent()
    const online = Boolean(agent?.online)
    const jobs = this.listJobs(MAX_JOBS)
    const transitions: DeployTransition[] = []
    if (this.seeded && this.lastAgentOnline !== null && this.lastAgentOnline !== online) {
      transitions.push({ type: 'agent', online, agent })
    }
    for (const job of jobs) {
      const previous = this.seenJobs.get(job.id)
      if (this.seeded && previous !== job.state) transitions.push({ type: 'job', job })
      this.seenJobs.set(job.id, job.state)
    }
    this.lastAgentOnline = online
    this.seeded = true
    return transitions
  }
}
