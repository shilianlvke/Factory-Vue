/**
 * 插件监督器：manifest 校验、依赖排序、WASM 生命周期、扩展注册、错误隔离。
 *
 * 设计原则：
 * - 一个插件失败只影响自己，core 始终可启动；
 * - 所有模拟写操作都通过宿主绑定落到当前 PlanetFactory；
 * - 插件内部状态只存在自己的 WASM 线性内存/命名空间中。
 */
import type { ContentIndex } from '@/content/runtime'
import type { MaterialId, PlanetFactory, PluginDataEnvelope } from '@/types/factory'
import type { FactoryContext } from '@/logic/factory/engine'
import { ExtensionRegistry, PluginRegistrationError, type ExtensionOwner } from './registry'
import {
  DEFAULT_PLUGIN_LIMITS,
  MAX_PLUGIN_STATE_BYTES,
  MAX_PLUGIN_UI_BYTES,
  MAX_PLUGIN_WASM_BYTES,
  PLUGIN_API_VERSION,
  PLUGIN_CAPABILITIES,
  type LoadedPluginPackage,
  type PluginCapability,
  type PluginDiagnostic,
  type PluginHostLimits,
  type PluginManifest,
  type PluginRegistration,
  type PluginRuntimeSnapshot,
  type PluginUiPanel,
  type PluginUiSlot
} from './schema'
import {
  base64ToBytes,
  bytesToBase64,
  combineHashes,
  hashBytes,
  hashText,
  legacyHashBytes,
  legacyHashText
} from './hash'
import { WasmPluginInstance, instantiateWasmPlugin, type PluginHostBindings } from './wasmHost'
import { normalizeTrustPolicy, verifyPluginTrust, type PluginTrustPolicy, type PluginUiTrustState } from './trust'
import { migratePluginContent, type PluginContentMigrationReport, type PluginContentPolicy } from './contentPolicy'
import type { PluginSandbox } from './sandbox/client'
import type {
  SandboxEventBatch,
  SandboxJournalEntry,
  SandboxPrepareResult
} from './sandbox/protocol'

const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const UI_SLOTS = new Set<PluginUiSlot>(['factory.sidebar', 'building.inspector', 'tool.panel', 'overlay', 'settings.section'])
const CAPABILITY_SET = new Set<string>(PLUGIN_CAPABILITIES)
const MAX_PANEL_KV_ITEMS = 64
const MAX_PANEL_TEXT = 2048
const MAX_PANEL_BUTTON_ARGS_BYTES = 2048

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(item => stableJson(item)).join(',')}]`
  const record = value as Record<string, unknown>
  const fields = Object.keys(record)
    .sort()
    .filter(key => record[key] !== undefined)
    .map(key => `${JSON.stringify(key)}:${stableJson(record[key])}`)
  return `{${fields.join(',')}}`
}

function textLength(value: unknown): number {
  return typeof value === 'string' ? value.length : 0
}

function validatePanelElements(pluginId: string, panel: PluginUiPanel, elements: unknown[]): string | undefined {
  for (const [index, raw] of elements.entries()) {
    if (!raw || typeof raw !== 'object') return `UI 面板 ${panel.id} 的第 ${index + 1} 个元素不是对象`
    const element = raw as Record<string, unknown>
    const type = element.type
    if (type === 'divider') continue
    if (type === 'text') {
      if (textLength(element.text) > MAX_PANEL_TEXT) return `UI 面板 ${panel.id} 的文本过长`
      continue
    }
    if (type === 'status') {
      if (textLength(element.label) > 256 || textLength(element.value) > MAX_PANEL_TEXT) return `UI 面板 ${panel.id} 的状态文本过长`
      continue
    }
    if (type === 'progress') {
      if (textLength(element.label) > 256 || textLength(element.value) > MAX_PANEL_TEXT) return `UI 面板 ${panel.id} 的进度文本过长`
      if (element.max !== undefined && (typeof element.max !== 'number' || !Number.isFinite(element.max) || element.max < 0)) return `UI 面板 ${panel.id} 的进度上限非法`
      if (element.unit !== undefined && textLength(element.unit) > 32) return `UI 面板 ${panel.id} 的进度单位过长`
      continue
    }
    if (type === 'kv') {
      const items = element.items
      if (!Array.isArray(items) || items.length > MAX_PANEL_KV_ITEMS) return `UI 面板 ${panel.id} 的 kv 项过多或不是数组`
      for (const item of items) {
        if (!item || typeof item !== 'object') return `UI 面板 ${panel.id} 的 kv 项非法`
        const entry = item as Record<string, unknown>
        if (textLength(entry.label) > 256 || textLength(entry.value) > MAX_PANEL_TEXT) return `UI 面板 ${panel.id} 的 kv 文本过长`
      }
      continue
    }
    if (type === 'button') {
      if (textLength(element.label) > 256) return `UI 面板 ${panel.id} 的按钮文本过长`
      if (typeof element.command !== 'string' || textLength(element.command) > 256) return `UI 面板 ${panel.id} 的按钮命令非法`
      if (element.args !== undefined) {
        if (!element.args || typeof element.args !== 'object' || Array.isArray(element.args)) return `UI 面板 ${panel.id} 的按钮参数非法`
        const argsBytes = new TextEncoder().encode(JSON.stringify(element.args)).byteLength
        if (argsBytes > MAX_PANEL_BUTTON_ARGS_BYTES) return `UI 面板 ${panel.id} 的按钮参数过大`
      }
      if (element.variant !== undefined && !['default', 'outline', 'danger'].includes(String(element.variant))) return `UI 面板 ${panel.id} 的按钮样式非法`
      continue
    }
    return `UI 面板 ${panel.id} 的元素类型非法：${String(type)}`
  }
  void pluginId
  return undefined
}

interface RuntimePlugin {
  manifest: PluginManifest
  content?: LoadedPluginPackage['content']
  wasm?: WasmPluginInstance
  sandbox?: PluginSandbox
  codeHash?: string
  contentHash?: string
  /** 旧版 64 位哈希：仅用于迁移期双验（allowlist / 存档 envelope） */
  legacyCodeHash?: string
  legacyContentHash?: string
  trust: PluginUiTrustState
  capabilities: Set<PluginCapability>
  panels: Map<string, PluginUiPanel>
  state: Map<string, string>
  diagnostic: PluginDiagnostic
  /** 每次 tick 的建筑速度倍率缓存 */
  buildingSpeeds: Map<string, number>
  /** Worker 预计算的 tick 结果，由同步 tickFactory 在宿主线程原子应用 */
  pendingFrame?: PreparedPluginFrame
  /** Worker 模式：tick 内产生的配方事件，tick 结束后批量提交 */
  pendingRecipeEvents: SandboxEventBatch[]
  /** Worker 插件最近一次状态镜像；保存时同步读取，避免 pagehide 时等待异步 Worker */
  stateMirror?: { wasm: string; kv: Record<string, string> }
  /** 读档早于首个 tick 时，等下一次 prepareTick 先恢复 Worker 内存 */
  pendingRestore?: Uint8Array
  rngCounter: number
  logs: string[]
  /** 最近一次非空日志，跨 tick 保留，便于诊断页回看命令/错误 */
  recentLogs: string[]
  events: string[]
  commandCalls: number
  /** 当前操作内插件对库存的写入，失败时用于回滚 */
  inventoryJournal: Map<string, { stock: number; produced?: number }>
  inventorySpent: number
}

interface PreparedPluginFrame {
  speeds: Map<string, number>
  journal: SandboxJournalEntry[]
  state: Map<string, string>
  logs: string[]
  events: string[]
  calls: number
  lastTickMs: number
}

export interface PluginSupervisorOptions {
  content?: ContentIndex
  gameVersion?: string
  safeMode?: boolean
  limits?: Partial<PluginHostLimits>
  source?: string
  /** 用户在设置里禁用的插件；仍保留诊断项，但不注册任何扩展。 */
  disabledPlugins?: string[]
  /** 发布者签名/密钥库/哈希 allowlist；undefined 时使用兼容默认值。 */
  trust?: Partial<PluginTrustPolicy>
  /** 内容策略：strict 时禁用/失败插件的内容也会从存档移除。 */
  contentPolicy?: PluginContentPolicy
  /** 传入时每个 WASM 插件在独立 Worker 中运行；不传则使用进程内宿主（测试/离线兼容）。 */
  sandboxFactory?: (pluginId: string) => PluginSandbox
}

export interface PluginCommandResult {
  ok: boolean
  reason?: string
}

/** 语义化版本范围（只支持阶段二需要的几种写法）。 */
export function satisfiesVersion(version: string, range?: string): boolean {
  if (!range || range === '*') return true
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)/)
  if (!match) return false
  const current = match.slice(1).map(Number) as [number, number, number]
  const compare = (target: [number, number, number]): number => {
    for (let i = 0; i < 3; i += 1) {
      if (current[i]! !== target[i]!) return current[i]! - target[i]!
    }
    return 0
  }
  for (const part of range.split('||').map(value => value.trim()).filter(Boolean)) {
    const operator = part.match(/^(>=|<=|>|<|=|\^|~)?\s*(.+)$/)
    if (!operator) continue
    const targetMatch = operator[2]!.match(/^(\d+)\.(\d+)\.(\d+)/)
    if (!targetMatch) continue
    const target = targetMatch.slice(1).map(Number) as [number, number, number]
    const cmp = compare(target)
    const op = operator[1] ?? '='
    if (op === '>=' && cmp >= 0) return true
    if (op === '<=' && cmp <= 0) return true
    if (op === '>' && cmp > 0) return true
    if (op === '<' && cmp < 0) return true
    if (op === '=' && cmp === 0) return true
    if (op === '^' && cmp >= 0 && current[0] === target[0]) return true
    if (op === '~' && cmp >= 0 && current[0] === target[0] && current[1] === target[1]) return true
  }
  return false
}

function manifestError(manifest: PluginManifest): string | undefined {
  if (!ID_PATTERN.test(manifest.id)) return `插件 id 非法：${manifest.id}`
  if (manifest.id === 'core') return '插件不能占用 core 命名空间'
  if (!VERSION_PATTERN.test(manifest.version)) return `插件版本不是语义化版本：${manifest.version}`
  if (manifest.apiVersion !== PLUGIN_API_VERSION) return `API 版本不兼容：${manifest.apiVersion}，需要 ${PLUGIN_API_VERSION}`
  if (!['simulation', 'client', 'both'].includes(manifest.side)) return `插件 side 非法：${String(manifest.side)}`
  for (const capability of manifest.capabilities ?? []) {
    if (!CAPABILITY_SET.has(capability)) return `未知能力：${String(capability)}`
  }
  for (const ui of manifest.ui ?? []) {
    if (!ui.id.startsWith(`${manifest.id}:`)) return `UI id 必须命名空间化：${ui.id}`
    if (!UI_SLOTS.has(ui.slot)) return `UI slot 非法：${String(ui.slot)}`
  }
  if (manifest.publisher) {
    if (!ID_PATTERN.test(manifest.publisher.id)) return `发布者 id 非法：${manifest.publisher.id}`
    if (typeof manifest.publisher.keyId !== 'string' || manifest.publisher.keyId.length === 0 || manifest.publisher.keyId.length > 128) {
      return '发布者 keyId 非法'
    }
    if (manifest.publisher.publicKey !== undefined && typeof manifest.publisher.publicKey !== 'string') return '发布者公钥格式非法'
  }
  if (manifest.signature) {
    if (manifest.signature.algorithm !== 'ed25519') return `签名算法不支持：${String(manifest.signature.algorithm)}`
    if (typeof manifest.signature.keyId !== 'string' || manifest.signature.keyId.length === 0) return '签名 keyId 非法'
    if (typeof manifest.signature.value !== 'string' || manifest.signature.value.length === 0) return '签名值非法'
  }
  // 接受新 SHA-256（64 位）与迁移期旧 64 位哈希（16 位）
  if (manifest.codeHash !== undefined && !/^(?:[0-9a-f]{16}|[0-9a-f]{64})$/.test(manifest.codeHash)) return 'manifest codeHash 格式非法'
  if (manifest.contentHash !== undefined && !/^(?:[0-9a-f]{16}|[0-9a-f]{64})$/.test(manifest.contentHash)) return 'manifest contentHash 格式非法'
  return undefined
}

function panelError(pluginId: string, panel: PluginUiPanel): string | undefined {
  if (!panel.id.startsWith(`${pluginId}:`)) return `UI 面板 id 必须命名空间化：${panel.id}`
  if (!UI_SLOTS.has(panel.slot)) return `UI 面板 slot 非法：${panel.slot}`
  if (typeof panel.title !== 'string' || panel.title.length === 0 || panel.title.length > 256) return `UI 面板 ${panel.id} 的标题非法`
  if (panel.description !== undefined && textLength(panel.description) > MAX_PANEL_TEXT) return `UI 面板 ${panel.id} 的描述过长`
  if (panel.iframe) {
    if (panel.elements) return `UI 面板 ${panel.id} 不能同时声明 elements 和 iframe`
    if (typeof panel.iframe.html !== 'string' || panel.iframe.html.trim().length === 0) return `UI 面板 ${panel.id} 的 iframe HTML 为空`
    if (new TextEncoder().encode(panel.iframe.html).byteLength > MAX_PLUGIN_UI_BYTES) return `UI 面板 ${panel.id} 的 iframe HTML 超过上限`
    return undefined
  }
  if (!Array.isArray(panel.elements)) return `UI 面板 ${panel.id} 缺少 elements`
  if (panel.elements.length > 64) return `UI 面板 ${panel.id} 元素过多`
  return validatePanelElements(pluginId, panel, panel.elements)
}

function readRegistration(wasm: WasmPluginInstance): PluginRegistration {
  const len = wasm.callNumber('plugin_register').value
  if (len <= 0 || len > MAX_PLUGIN_UI_BYTES) throw new Error(`plugin_register 返回长度非法：${len}`)
  const parsed = JSON.parse(wasm.readOutputText(len)) as PluginRegistration
  const readIds = (value: unknown, kind: string): string[] => {
    if (value === undefined) return []
    if (!Array.isArray(value)) throw new Error(`${kind} 注册必须是数组`)
    if (value.length > 128) throw new Error(`${kind} 注册数量超过上限`)
    return value.map(id => {
      if (typeof id !== 'string' || id.length === 0 || id.length > 256) throw new Error(`${kind} 注册 id 非法`)
      return id
    })
  }
  return {
    behaviors: readIds(parsed.behaviors, 'behavior'),
    systems: readIds(parsed.systems, 'system'),
    commands: readIds(parsed.commands, 'command'),
    ui: readIds(parsed.ui, 'ui')
  }
}

export class PluginSupervisor {
  readonly registry = new ExtensionRegistry()
  readonly content?: ContentIndex
  /** 只覆盖“成功加载、且会参与模拟”的 WASM 插件；纯 UI/数据插件不应阻断联机。 */
  simHash: string
  uiHash: string
  readonly gameVersion: string
  readonly safeMode: boolean
  readonly limits: PluginHostLimits
  readonly trustPolicy: PluginTrustPolicy
  readonly contentPolicy: PluginContentPolicy
  readonly sandboxFactory?: (pluginId: string) => PluginSandbox
  readonly source: string

  private readonly plugins = new Map<string, RuntimePlugin>()
  private readonly order: string[] = []
  private readonly disabledPlugins = new Set<string>()
  private currentState: PlanetFactory | null = null
  private currentProduced: Partial<Record<MaterialId, number>> | null = null
  private tickNumber = 0
  private readonly errors: string[] = []
  private readonly orphanedSince = new Set<string>()

  private constructor(
    content: ContentIndex | undefined,
    simHash: string,
    uiHash: string,
    gameVersion: string,
    safeMode: boolean,
    limits: PluginHostLimits,
    trustPolicy: PluginTrustPolicy,
    contentPolicy: PluginContentPolicy,
    sandboxFactory: ((pluginId: string) => PluginSandbox) | undefined,
    source: string
  ) {
    this.content = content
    this.simHash = simHash
    this.uiHash = uiHash
    this.gameVersion = gameVersion
    this.safeMode = safeMode
    this.limits = limits
    this.trustPolicy = trustPolicy
    this.contentPolicy = contentPolicy
    this.sandboxFactory = sandboxFactory
    this.source = source
  }

  static async create(packages: LoadedPluginPackage[], options: PluginSupervisorOptions = {}): Promise<PluginSupervisor> {
    const limits = { ...DEFAULT_PLUGIN_LIMITS, ...(options.limits ?? {}) }
    const gameVersion = options.gameVersion ?? '2.0.0'
    const sorted = sortPackages(packages, gameVersion)
    const initialHash = combineHashes([options.content?.hash ?? 'no-content'])
    const simHash = initialHash
    const uiHash = initialHash
    const trustPolicy = normalizeTrustPolicy(options.trust)
    const supervisor = new PluginSupervisor(
      options.content,
      simHash,
      uiHash,
      gameVersion,
      Boolean(options.safeMode),
      limits,
      trustPolicy,
      options.contentPolicy ?? 'compat',
      options.sandboxFactory,
      options.source ?? 'runtime'
    )
    for (const id of options.disabledPlugins ?? []) supervisor.disabledPlugins.add(id)

    for (const pkg of sorted) {
      try {
        await supervisor.loadPackage(pkg)
      } catch (error) {
        const runtime = supervisor.plugins.get(pkg.manifest.id)
        if (runtime) supervisor.fail(runtime, error instanceof Error ? error.message : String(error))
      }
    }
    supervisor.refreshHashes()
    return supervisor
  }

  /** 加载失败、纯数据或纯客户端插件不参与模拟哈希。 */
  private refreshHashes(): void {
    const contentHash = this.content?.hash ?? 'no-content'
    const simulation = this.order
      .map(id => this.plugins.get(id)!)
      .filter(runtime => (runtime.wasm || runtime.sandbox) && runtime.diagnostic.status === 'loaded' && runtime.manifest.side !== 'client')
      .map(runtime =>
        stableJson({
          id: runtime.manifest.id,
          version: runtime.manifest.version,
          apiVersion: runtime.manifest.apiVersion,
          gameVersion: runtime.manifest.gameVersion ?? '',
          side: runtime.manifest.side,
          capabilities: [...runtime.capabilities].sort(),
          dependencies: [...(runtime.manifest.dependencies ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
          loadAfter: [...(runtime.manifest.loadAfter ?? [])].sort(),
          codeHash: runtime.codeHash ?? 'no-code'
        })
      )
    this.simHash = combineHashes([contentHash, ...simulation])
    const ui = this.order.flatMap(id => {
      const runtime = this.plugins.get(id)!
      if (runtime.diagnostic.status !== 'loaded') return []
      return [...runtime.panels.values()]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(panel => stableJson({ declaration: (runtime.manifest.ui ?? []).find(ui => ui.id === panel.id) ?? null, panel }))
    })
    this.uiHash = combineHashes([contentHash, ...ui])
  }

  private async loadPackage(pkg: LoadedPluginPackage): Promise<void> {
    const manifest = pkg.manifest
    const capabilities = new Set((manifest.capabilities ?? []).filter((item): item is PluginCapability => CAPABILITY_SET.has(item)))
    const diagnostic: PluginDiagnostic = {
      pluginId: manifest.id,
      name: manifest.name,
      version: manifest.version,
      status: 'loaded',
      side: manifest.side,
      loadOrder: this.order.length,
      capabilities: [...capabilities],
      behaviors: [],
      systems: [],
      commands: [],
      panels: [],
      calls: 0
    }
    const runtime: RuntimePlugin = {
      manifest,
      content: pkg.content,
      capabilities,
      panels: new Map(),
      state: new Map(),
      diagnostic,
      trust: 'unverified',
      buildingSpeeds: new Map(),
      pendingRecipeEvents: [],
      rngCounter: 0,
      logs: [],
      recentLogs: [],
      events: [],
      commandCalls: 0,
      inventoryJournal: new Map(),
      inventorySpent: 0
    }
    this.plugins.set(manifest.id, runtime)
    this.order.push(manifest.id)

    if (this.disabledPlugins.has(manifest.id)) {
      diagnostic.status = 'disabled'
      diagnostic.disabledReason = '已在设置中禁用'
      return
    }

    const error = manifestError(manifest)
    if (error) return this.fail(runtime, error)
    if (pkg.loadError) return this.fail(runtime, pkg.loadError)

    if (this.safeMode && manifest.entry) {
      diagnostic.status = 'disabled'
      diagnostic.disabledReason = '安全模式仅允许纯数据插件'
      return
    }

    if (manifest.dependencies?.length) {
      for (const dep of manifest.dependencies) {
        const target = this.plugins.get(dep.id)
        if (!target) return this.fail(runtime, `依赖缺失：${dep.id}`)
        if (target.diagnostic.status !== 'loaded') return this.fail(runtime, `依赖未加载：${dep.id}`)
        if (!satisfiesVersion(target.manifest.version, dep.version)) {
          return this.fail(runtime, `依赖版本不满足：${dep.id}@${target.manifest.version}，需要 ${dep.version ?? '*'}`)
        }
      }
    }

    // UI 面板在 WASM 之前加载：数据驱动面板即使插件行为不可用也能显示诊断。
    for (const declaration of manifest.ui ?? []) {
      const panel = pkg.panels?.[declaration.entry]
      if (!panel) return this.fail(runtime, `UI 入口缺失：${declaration.entry}`)
      const panelProblem = panelError(manifest.id, panel)
      if (panelProblem) return this.fail(runtime, panelProblem)
      runtime.panels.set(panel.id, panel)
      this.registry.registerPanel(this.owner(runtime), panel)
    }

    const wasmBytes = pkg.wasm
    if (!manifest.entry && !pkg.content) return this.fail(runtime, '插件既没有入口也没有内容')
    if (manifest.entry && !wasmBytes) return this.fail(runtime, `插件入口缺失：${manifest.entry}`)
    if (wasmBytes && wasmBytes.byteLength > MAX_PLUGIN_WASM_BYTES) return this.fail(runtime, `WASM 超过上限：${wasmBytes.byteLength}`)

    try {
      const contentJson = pkg.content ? stableJson(pkg.content) : ''
      runtime.contentHash = pkg.content ? hashText(contentJson) : 'no-content'
      runtime.codeHash = wasmBytes ? hashBytes(new Uint8Array(wasmBytes)) : 'no-code'
      // 迁移期双验：旧 manifest 可能仍写 16 位哈希
      runtime.legacyContentHash = pkg.content ? legacyHashText(contentJson) : 'no-content'
      runtime.legacyCodeHash = wasmBytes ? legacyHashBytes(new Uint8Array(wasmBytes)) : 'no-code'
      const manifestCodeOk =
        !manifest.codeHash || manifest.codeHash === runtime.codeHash || manifest.codeHash === runtime.legacyCodeHash
      const manifestContentOk =
        !manifest.contentHash ||
        manifest.contentHash === runtime.contentHash ||
        manifest.contentHash === runtime.legacyContentHash
      if (!manifestCodeOk) {
        throw new Error('manifest codeHash 与包内代码不一致')
      }
      if (!manifestContentOk) {
        throw new Error('manifest contentHash 与包内容不一致')
      }
      const trust = await verifyPluginTrust(
        manifest,
        runtime.codeHash,
        runtime.contentHash,
        this.trustPolicy,
        { codeHash: runtime.legacyCodeHash, contentHash: runtime.legacyContentHash }
      )
      runtime.trust = trust.trust
      diagnostic.trust = trust.trust
      diagnostic.publisher = manifest.publisher?.id
      diagnostic.publisherKeyId = manifest.publisher?.keyId
      if (!trust.ok) throw new Error(trust.error ?? '插件信任校验失败')
      diagnostic.codeHash = runtime.codeHash

      // 纯数据插件也要经过签名/allowlist 校验；校验通过后无需实例化 WASM。
      if (!manifest.entry) {
        diagnostic.behaviors = this.registry.behaviorIds(manifest.id)
        diagnostic.systems = this.registry.systemIds(manifest.id)
        diagnostic.commands = this.registry.commandIds(manifest.id)
        diagnostic.panels = this.registry.panelIds(manifest.id)
        return
      }

      let registration: PluginRegistration
      if (!wasmBytes) throw new Error(`插件入口缺失：${manifest.entry ?? ''}`)
      if (this.sandboxFactory) {
        const sandbox = this.sandboxFactory(manifest.id)
        runtime.sandbox = sandbox
        const loaded = await sandbox.load({
          wasm: wasmBytes,
          pluginId: manifest.id,
          contentHash: runtime.contentHash,
          limits: this.limits,
          allowedItems: Object.keys(this.content?.materials ?? {})
        })
        if (!loaded.ok) throw new Error(loaded.error ?? '插件 Worker 加载失败')
        registration = loaded.registration ?? {}
        diagnostic.memoryBytes = loaded.memoryBytes
        diagnostic.terminated = false
        if (loaded.wasmState) {
          runtime.stateMirror = { wasm: bytesToBase64(loaded.wasmState), kv: Object.fromEntries(runtime.state) }
        }
      } else {
        const bindings = this.bindingsFor(runtime)
        const wasm = await instantiateWasmPlugin(wasmBytes, { pluginId: manifest.id, bindings, limits: this.limits })
        runtime.wasm = wasm
        wasm.beginOperation()
        if (wasm.hasExport('plugin_api_version')) {
          const binaryApi = wasm.callNumber('plugin_api_version').value
          if (binaryApi !== PLUGIN_API_VERSION) throw new Error(`WASM API 版本不兼容：${binaryApi}，需要 ${PLUGIN_API_VERSION}`)
        }
        diagnostic.memoryBytes = wasm.memoryBytes
        registration = readRegistration(wasm)
        if (wasm.hasExport('plugin_init')) {
          const seed = hashText(`${manifest.id}:${this.content?.hash ?? 'no-content'}`)
          wasm.callOptional('plugin_init', [Number.parseInt(seed.slice(0, 8), 16) >>> 0])
        }
      }
      diagnostic.codeHash = runtime.codeHash
      if (
        manifest.side === 'client' &&
        ((registration.behaviors?.length ?? 0) > 0 || (registration.systems?.length ?? 0) > 0 || (registration.commands?.length ?? 0) > 0)
      ) {
        throw new PluginRegistrationError('client 侧插件不能注册 behavior/system/command')
      }
      for (const id of registration.behaviors ?? []) this.registry.registerBehavior(this.owner(runtime), id)
      for (const id of registration.systems ?? []) this.registry.registerSystem(this.owner(runtime), id)
      for (const id of registration.commands ?? []) this.registry.registerCommand(this.owner(runtime), id)
      for (const uiId of registration.ui ?? []) {
        if (!runtime.panels.has(uiId)) throw new PluginRegistrationError(`WASM 注册了未声明的 UI：${uiId}`)
      }
      diagnostic.behaviors = this.registry.behaviorIds(manifest.id)
      diagnostic.systems = this.registry.systemIds(manifest.id)
      diagnostic.commands = this.registry.commandIds(manifest.id)
      diagnostic.panels = this.registry.panelIds(manifest.id)
    } catch (error) {
      this.fail(runtime, error instanceof Error ? error.message : String(error))
    }
  }

  private fail(runtime: RuntimePlugin, message: string): void {
    if (runtime.diagnostic.status === 'error' && runtime.diagnostic.error === message) return
    this.rollbackInventory(runtime)
    runtime.diagnostic.status = 'error'
    runtime.diagnostic.error = message
    runtime.diagnostic.disabledReason = message
    this.errors.push(`${runtime.manifest.id}: ${message}`)
    this.registry.unregisterPlugin(runtime.manifest.id)
    runtime.panels.clear()
    runtime.buildingSpeeds.clear()
    runtime.state.clear()
    runtime.events.length = 0
    runtime.diagnostic.behaviors = []
    runtime.diagnostic.systems = []
    runtime.diagnostic.commands = []
    runtime.diagnostic.panels = []
    // 释放失败插件的线性内存；保留 codeHash/memoryBytes 供诊断展示。
    runtime.wasm = undefined
    runtime.sandbox?.dispose()
    runtime.sandbox = undefined
    runtime.pendingFrame = undefined
    runtime.pendingRecipeEvents.length = 0
    this.refreshHashes()
  }

  private beginOperation(runtime: RuntimePlugin, resetInventoryBudget = false): void {
    runtime.wasm?.beginOperation()
    runtime.inventoryJournal.clear()
    if (resetInventoryBudget) runtime.inventorySpent = 0
  }

  private commitOperation(runtime: RuntimePlugin): void {
    runtime.inventoryJournal.clear()
  }

  private rollbackInventory(runtime: RuntimePlugin): void {
    if (this.currentState) {
      for (const [itemId, before] of runtime.inventoryJournal) {
        const stock = this.currentState.stock as Record<string, number>
        stock[itemId] = before.stock
        if (this.currentProduced && before.produced !== undefined) {
          const produced = this.currentProduced as Record<string, number>
          produced[itemId] = before.produced
        }
      }
    }
    runtime.inventoryJournal.clear()
    runtime.inventorySpent = 0
  }

  private assertStateBudget(runtime: RuntimePlugin, key: string, value: string): void {
    const next = new Map(runtime.state)
    next.set(key, value)
    if (next.size > this.limits.maxStateKeys) throw new Error(`插件状态 key 数量超过上限 ${this.limits.maxStateKeys}`)
    const encoder = new TextEncoder()
    let bytes = 0
    for (const [entryKey, entryValue] of next) bytes += encoder.encode(entryKey).byteLength + encoder.encode(entryValue).byteLength
    if (bytes > this.limits.maxStateBytes) throw new Error(`插件状态总量超过上限 ${this.limits.maxStateBytes}`)
  }

  private owner(runtime: RuntimePlugin): ExtensionOwner {
    return { pluginId: runtime.manifest.id, capabilities: runtime.capabilities }
  }

  private bindingsFor(runtime: RuntimePlugin): PluginHostBindings {
    const can = (capability: PluginCapability): boolean => runtime.capabilities.has(capability)
    return {
      log: message => {
        const text = message.slice(0, 200)
        if (runtime.logs.length >= 20) runtime.logs.shift()
        runtime.logs.push(text)
        if (runtime.recentLogs.length >= 20) runtime.recentLogs.shift()
        runtime.recentLogs.push(text)
      },
      getState: key => (can('storage') ? runtime.state.get(key) : undefined),
      setState: (key, value) => {
        if (!can('storage')) throw new Error('插件未声明 storage 能力')
        if (key.length > 128 || value.length > 2048) throw new Error('插件状态键值超限')
        this.assertStateBudget(runtime, key, value)
        runtime.state.set(key, value)
      },
      inventoryGet: itemId => {
        if (!can('sim:inventory')) return 0
        if (!this.content?.materials[itemId]) return 0
        return this.currentState?.stock[itemId as MaterialId] ?? 0
      },
      inventoryAdd: (itemId, amount) => {
        if (!can('sim:inventory')) return
        if (!this.currentState || !this.content?.materials[itemId]) return
        if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return
        if (runtime.inventorySpent + amount > this.limits.maxInventoryWritePerTick) {
          throw new Error(`插件库存写入超过单 tick 上限 ${this.limits.maxInventoryWritePerTick}`)
        }
        const id = itemId as MaterialId
        if (!runtime.inventoryJournal.has(id)) {
          const produced = this.currentProduced as Record<string, number> | null
          runtime.inventoryJournal.set(id, {
            stock: this.currentState.stock[id] ?? 0,
            produced: produced ? produced[id] : undefined
          })
        }
        runtime.inventorySpent += amount
        this.currentState.stock[id] = (this.currentState.stock[id] ?? 0) + amount
        if (this.currentProduced) this.currentProduced[id] = (this.currentProduced[id] ?? 0) + amount
      },
      inventoryRemove: (itemId, amount) => {
        if (!can('sim:inventory')) return false
        if (!this.currentState || !this.content?.materials[itemId]) return false
        if (!Number.isFinite(amount) || amount <= 0) return false
        const id = itemId as MaterialId
        const current = this.currentState.stock[id] ?? 0
        if (current < amount) return false
        if (!runtime.inventoryJournal.has(id)) {
          const produced = this.currentProduced as Record<string, number> | null
          runtime.inventoryJournal.set(id, {
            stock: current,
            produced: produced ? produced[id] : undefined
          })
        }
        this.currentState.stock[id] = current - amount
        return true
      },
      rngU32: () => {
        runtime.rngCounter = (runtime.rngCounter + 1) >>> 0
        return xorshift32(hashText(`${runtime.manifest.id}:${this.tickNumber}:${runtime.rngCounter}`))
      },
      emit: event => {
        if (!can('sim:event')) return
        if (runtime.events.length >= 50) runtime.events.shift()
        runtime.events.push(event.slice(0, 200))
      }
    }
  }

  /** 引擎每 tick 调用：先全局 system，再自定义建筑行为。 */
  beforeTick(state: PlanetFactory, ctx: FactoryContext, dt: number, ratio: number): void {
    this.currentState = state
    this.currentProduced = null
    void ctx
    void dt
    void ratio
    if (this.safeMode) return
    if (this.sandboxFactory) {
      // Worker 模式下 WASM 已经在 prepareTick() 的 Worker 中执行；这里只应用预计算结果。
      for (const id of this.order) {
        const runtime = this.plugins.get(id)
        if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded') continue
        if (runtime.pendingFrame) this.applyFrame(runtime, state)
      }
      return
    }
    this.tickNumber += 1
    for (const id of this.order) {
      const runtime = this.plugins.get(id)
      if (!runtime?.wasm || runtime.diagnostic.status !== 'loaded') continue
      if (runtime.manifest.side === 'client') continue
      this.beginOperation(runtime, true)
      runtime.logs.length = 0
      runtime.commandCalls = 0
      runtime.rngCounter = 0
      runtime.buildingSpeeds.clear()
      const started = nowMs()
      try {
        if (runtime.wasm.hasExport('plugin_tick')) {
          runtime.wasm.callNumber('plugin_tick', [this.tickNumber >>> 0, Math.max(0, Math.round(dt * 1000))])
        }
        for (const building of state.buildings) {
          if (!building.enabled) continue
          const behavior = this.content?.buildingMap[building.type]?.behavior
          if (!behavior || this.registry.behaviorOwner(behavior) !== id) continue
          const idLen = runtime.wasm.writeInput(building.id)
          const speed = runtime.wasm.callNumber('plugin_building_tick', [idLen, Math.max(0, Math.round(dt * 1000)), Math.max(0, Math.round(ratio * 1000))]).value
          runtime.buildingSpeeds.set(building.id, Number.isFinite(speed) ? Math.max(0, Math.min(4, speed)) : 1)
        }
        runtime.diagnostic.lastTickMs = nowMs() - started
        runtime.diagnostic.calls += runtime.wasm.callCount
        const disabled = runtime.wasm.lastDisabledReason
        if (disabled) {
          this.fail(runtime, disabled)
        } else {
          this.commitOperation(runtime)
        }
      } catch (error) {
        this.fail(runtime, error instanceof Error ? error.message : String(error))
      }
    }
  }

  /**
   * Worker 模式：在 tick 开始前异步执行全局 system 与所有插件建筑行为。
   * 每个插件独立 Worker，超时直接终止；结果只写 pendingFrame，不碰权威库存。
   */
  async prepareTick(state: PlanetFactory, ctx: FactoryContext, dt: number, ratio: number): Promise<void> {
    if (!this.sandboxFactory || this.safeMode) return
    this.currentState = state
    this.currentProduced = null
    this.tickNumber += 1
    void ctx
    for (const id of this.order) {
      const runtime = this.plugins.get(id)
      if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded' || runtime.manifest.side === 'client') continue
      runtime.pendingFrame = undefined
      runtime.pendingRecipeEvents.length = 0
      runtime.commandCalls = 0
      runtime.buildingSpeeds.clear()
      const buildings: string[] = []
      for (const building of state.buildings) {
        if (!building.enabled) continue
        const behavior = this.content?.buildingMap[building.type]?.behavior
        if (!behavior || this.registry.behaviorOwner(behavior) !== id) continue
        buildings.push(building.id)
      }
      try {
        if (runtime.pendingRestore) {
          const restored = await runtime.sandbox.restore({ wasmState: runtime.pendingRestore })
          if (!restored.ok) throw new Error(restored.error ?? '插件 Worker 状态恢复失败')
          runtime.pendingRestore = undefined
        }
        const result: SandboxPrepareResult = await runtime.sandbox.prepare({
          stock: this.stockSnapshot(state),
          state: Object.fromEntries(runtime.state),
          tick: this.tickNumber,
          dtMs: Math.max(0, Math.round(dt * 1000)),
          ratioPermille: Math.max(0, Math.round(ratio * 1000)),
          buildings
        })
        if (!result.ok) throw new Error(result.error ?? '插件 tick 失败')
        this.assertJournal(result.journal)
        this.rememberSandboxState(runtime, result.state, result.wasmState)
        runtime.pendingFrame = {
          speeds: new Map(Object.entries(result.speeds)),
          journal: result.journal,
          state: new Map(Object.entries(result.state)),
          logs: result.logs,
          events: result.events,
          calls: result.calls,
          lastTickMs: result.lastTickMs
        }
      } catch (error) {
        runtime.diagnostic.terminated = error instanceof Error && /超时|terminated|已终止/.test(error.message)
        this.fail(runtime, error instanceof Error ? error.message : String(error))
      }
    }
  }

  /** Worker 模式：把 tick 内积攒的 recipe 事件批量提交，成功后原子写库存。 */
  async commitRecipeEvents(state: PlanetFactory, produced: Partial<Record<MaterialId, number>>): Promise<void> {
    if (!this.sandboxFactory || this.safeMode) return
    this.currentState = state
    this.currentProduced = produced
    for (const id of this.order) {
      const runtime = this.plugins.get(id)
      if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded' || runtime.pendingRecipeEvents.length === 0) continue
      const events = runtime.pendingRecipeEvents.splice(0)
      try {
        const result = await runtime.sandbox.recipe({
          stock: this.stockSnapshot(state),
          state: Object.fromEntries(runtime.state),
          events
        })
        if (!result.ok) throw new Error(result.error ?? '插件配方事件失败')
        this.assertJournal(result.journal)
        this.applyJournal(runtime, result.journal, produced)
        runtime.state = new Map(Object.entries(result.state))
        this.rememberSandboxState(runtime, result.state, result.wasmState)
        this.acceptLogs(runtime, result.logs, result.events)
        runtime.diagnostic.calls += result.calls
      } catch (error) {
        this.fail(runtime, error instanceof Error ? error.message : String(error))
      }
    }
    this.currentProduced = null
  }

  private stockSnapshot(state: PlanetFactory): Record<string, number> {
    const stock: Record<string, number> = {}
    for (const [id, value] of Object.entries(state.stock)) {
      if (typeof value === 'number' && Number.isFinite(value)) stock[id] = value
    }
    return stock
  }

  private assertJournal(journal: SandboxJournalEntry[]): void {
    for (const entry of journal) {
      if (!entry || typeof entry.itemId !== 'string') throw new Error('插件库存 journal 非法')
      if (!Number.isFinite(entry.before) || !Number.isFinite(entry.after) || entry.after < 0) throw new Error('插件库存 journal 数值非法')
    }
  }

  private applyJournal(runtime: RuntimePlugin, journal: SandboxJournalEntry[], produced?: Partial<Record<MaterialId, number>> | null): void {
    if (!this.currentState) throw new Error('插件库存提交缺少当前状态')
    const stock = this.currentState.stock as Record<string, number>
    for (const entry of journal) {
      const current = stock[entry.itemId] ?? 0
      if (Math.abs(current - entry.before) > 1e-9) {
        throw new Error(`插件库存 journal 与当前状态不一致：${entry.itemId}`)
      }
      const id = entry.itemId as MaterialId
      stock[id] = entry.after
      if (produced) produced[id] = (produced[id] ?? 0) + (entry.after - entry.before)
    }
    void runtime
  }

  private applyFrame(runtime: RuntimePlugin, state: PlanetFactory): void {
    const frame = runtime.pendingFrame
    if (!frame) return
    try {
      this.applyJournal(runtime, frame.journal)
      runtime.state = frame.state
      runtime.buildingSpeeds = frame.speeds
      this.acceptLogs(runtime, frame.logs, frame.events)
      runtime.diagnostic.lastTickMs = frame.lastTickMs
      runtime.diagnostic.calls += frame.calls
      runtime.pendingFrame = undefined
    } catch (error) {
      runtime.pendingFrame = undefined
      this.fail(runtime, error instanceof Error ? error.message : String(error))
    }
    void state
  }

  private acceptLogs(runtime: RuntimePlugin, logs: string[], events: string[]): void {
    runtime.logs = logs.slice(-20)
    for (const log of logs) {
      if (runtime.recentLogs.length >= 20) runtime.recentLogs.shift()
      runtime.recentLogs.push(log)
    }
    for (const event of events) {
      if (runtime.events.length >= 50) runtime.events.shift()
      runtime.events.push(event)
    }
  }

  private rememberSandboxState(runtime: RuntimePlugin, kv: Record<string, string>, wasmState?: Uint8Array): void {
    if (!wasmState) return
    runtime.stateMirror = { wasm: bytesToBase64(wasmState), kv: { ...kv } }
  }

  /** 自定义建筑行为的速度倍率；未知/未加载插件返回 undefined，调用方应跳过该建筑。 */
  buildingSpeed(behavior: string, buildingId: string): number | undefined {
    const owner = this.registry.behaviorOwner(behavior)
    if (!owner) return undefined
    return this.plugins.get(owner)?.buildingSpeeds.get(buildingId) ?? 1
  }

  behaviorAvailable(behavior: string): boolean {
    const owner = this.registry.behaviorOwner(behavior)
    return Boolean(owner && this.plugins.get(owner)?.diagnostic.status === 'loaded')
  }

  /** 配方完成 hook：允许插件追加副产物或副作用。 */
  afterRecipe(state: PlanetFactory, buildingId: string, slotIndex: number, recipeId: string, produced: Partial<Record<MaterialId, number>>): void {
    this.currentState = state
    this.currentProduced = produced
    const building = state.buildings.find(item => item.id === buildingId)
    const behavior = building ? this.content?.buildingMap[building.type]?.behavior : undefined
    const owner = behavior ? this.registry.behaviorOwner(behavior) : undefined
    if (!owner) return
    const runtime = this.plugins.get(owner)
    if (!runtime || runtime.diagnostic.status !== 'loaded') return
    if (runtime.sandbox) {
      runtime.pendingRecipeEvents.push({ buildingId, slotIndex, recipeId })
      return
    }
    if (!runtime.wasm) return
    this.beginOperation(runtime)
    try {
      const len = runtime.wasm.writeInput(`${buildingId}|${slotIndex}|${recipeId}`)
      runtime.wasm.callOptional('plugin_recipe_complete', [len, slotIndex])
      this.commitOperation(runtime)
    } catch (error) {
      this.fail(runtime, error instanceof Error ? error.message : String(error))
    }
  }

  runCommand(state: PlanetFactory, pluginId: string, commandId: string, args: Record<string, unknown> = {}): PluginCommandResult {
    const runtime = this.plugins.get(pluginId)
    if (!runtime?.wasm || runtime.diagnostic.status !== 'loaded') return { ok: false, reason: 'plugin.notLoaded' }
    if (this.registry.commandOwner(commandId) !== pluginId) return { ok: false, reason: 'plugin.commandDenied' }
    if (runtime.commandCalls >= 8) return { ok: false, reason: 'plugin.tooManyCommands' }
    runtime.commandCalls += 1
    this.currentState = state
    this.beginOperation(runtime)
    try {
      if (runtime.wasm.hasExport('plugin_command')) {
        const payload = args.buildingId ? `${commandId}:${String(args.buildingId)}` : commandId
        const len = runtime.wasm.writeInput(payload)
        const result = runtime.wasm.callNumber('plugin_command', [len])
        if (result.value < 0) {
          this.rollbackInventory(runtime)
          return { ok: false, reason: 'plugin.commandFailed' }
        }
      }
      this.commitOperation(runtime)
      return { ok: true }
    } catch (error) {
      this.fail(runtime, error instanceof Error ? error.message : String(error))
      return { ok: false, reason: 'plugin.commandFailed' }
    }
  }

  /** Worker 模式命令：超时直接终止插件，不阻塞 UI。 */
  async runCommandAsync(state: PlanetFactory, pluginId: string, commandId: string, args: Record<string, unknown> = {}): Promise<PluginCommandResult> {
    const runtime = this.plugins.get(pluginId)
    if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded') return { ok: false, reason: 'plugin.notLoaded' }
    if (this.registry.commandOwner(commandId) !== pluginId) return { ok: false, reason: 'plugin.commandDenied' }
    if (runtime.commandCalls >= 8) return { ok: false, reason: 'plugin.tooManyCommands' }
    runtime.commandCalls += 1
    this.currentState = state
    try {
      const payload = args.buildingId ? `${commandId}:${String(args.buildingId)}` : commandId
      const result = await runtime.sandbox.command({
        stock: this.stockSnapshot(state),
        state: Object.fromEntries(runtime.state),
        commandId,
        payload
      })
      if (!result.ok || result.value < 0) {
        if (result.error) this.fail(runtime, result.error)
        return { ok: false, reason: 'plugin.commandFailed' }
      }
      this.assertJournal(result.journal)
      this.applyJournal(runtime, result.journal)
      runtime.state = new Map(Object.entries(result.state))
      this.rememberSandboxState(runtime, result.state, result.wasmState)
      this.acceptLogs(runtime, result.logs, result.events)
      runtime.diagnostic.calls += result.calls
      return { ok: true }
    } catch (error) {
      this.fail(runtime, error instanceof Error ? error.message : String(error))
      return { ok: false, reason: 'plugin.commandFailed' }
    } finally {
      this.currentState = null
    }
  }

  /** Worker 模式 UI 快照；读库存但不会写回。 */
  async uiSnapshotAsync(pluginId: string, buildingId: string, stateInput?: PlanetFactory): Promise<Record<string, unknown>> {
    const runtime = this.plugins.get(pluginId)
    if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded') return {}
    const state = stateInput ?? this.currentState
    if (!state) return {}
    try {
      const result = await runtime.sandbox.ui({
        stock: this.stockSnapshot(state),
        state: Object.fromEntries(runtime.state),
        buildingId
      })
      if (!result.ok) {
        if (result.error) this.fail(runtime, result.error)
        return {}
      }
      const snapshot = { ...result.snapshot, tickMs: runtime.diagnostic.lastTickMs ?? 0 }
      runtime.diagnostic.calls += result.calls
      return snapshot
    } catch (error) {
      this.fail(runtime, error instanceof Error ? error.message : String(error))
      return {}
    }
  }

  panelsForBehavior(behavior: string): PluginUiPanel[] {
    return this.registry.panelsForBehavior(behavior)
  }

  /** 通过通用 `plugin_ui_snapshot` 导出读取面板数据；没有该导出时返回空对象。 */
  uiSnapshot(pluginId: string, buildingId: string): Record<string, unknown> {
    const runtime = this.plugins.get(pluginId)
    if (!runtime?.wasm || runtime.diagnostic.status !== 'loaded') return {}
    this.beginOperation(runtime)
    try {
      if (!runtime.wasm.hasExport('plugin_ui_snapshot')) {
        this.commitOperation(runtime)
        return {}
      }
      const len = runtime.wasm.writeInput(buildingId)
      const result = runtime.wasm.callNumber('plugin_ui_snapshot', [len])
      if (result.value <= 0) {
        this.commitOperation(runtime)
        return {}
      }
      const snapshot = JSON.parse(runtime.wasm.readOutputText(result.value)) as Record<string, unknown>
      snapshot.tickMs = runtime.diagnostic.lastTickMs ?? 0
      const disabled = runtime.wasm.lastDisabledReason
      if (disabled) this.fail(runtime, disabled)
      else this.commitOperation(runtime)
      return snapshot
    } catch (error) {
      const disabled = runtime.wasm?.lastDisabledReason
      if (disabled) this.fail(runtime, disabled)
      else this.rollbackInventory(runtime)
      return {}
    }
  }

  captureState(state: PlanetFactory): void {
    this.currentState = state
    state.pluginData ??= {}
    for (const id of this.order) {
      const runtime = this.plugins.get(id)
      if (runtime?.sandbox) {
        if (runtime.diagnostic.status !== 'loaded' || !runtime.stateMirror) continue
        const payload = JSON.stringify({ wasm: runtime.stateMirror.wasm, kv: runtime.stateMirror.kv })
        const payloadBytes = new TextEncoder().encode(payload)
        if (payloadBytes.length > MAX_PLUGIN_STATE_BYTES * 2) {
          this.fail(runtime, '插件状态序列化后超过上限')
          continue
        }
        state.pluginData[id] = {
          schemaVersion: 1,
          codeHash: runtime.codeHash ?? '',
          data: bytesToBase64(payloadBytes)
        }
        continue
      }
      if (!runtime?.wasm || runtime.diagnostic.status !== 'loaded') continue
      this.beginOperation(runtime)
      try {
        const wasmState =
          runtime.wasm.hasExport('plugin_state_ptr') && runtime.wasm.hasExport('plugin_state_len')
            ? runtime.wasm.readState()
            : new Uint8Array(0)
        const payload = JSON.stringify({ wasm: bytesToBase64(wasmState), kv: Object.fromEntries(runtime.state) })
        const payloadBytes = new TextEncoder().encode(payload)
        if (payloadBytes.length > MAX_PLUGIN_STATE_BYTES * 2) throw new Error('插件状态序列化后超过上限')
        const envelope: PluginDataEnvelope = {
          schemaVersion: 1,
          codeHash: runtime.codeHash ?? '',
          data: bytesToBase64(payloadBytes)
        }
        state.pluginData[id] = envelope
        this.commitOperation(runtime)
      } catch (error) {
        delete state.pluginData[id]
        this.fail(runtime, error instanceof Error ? error.message : String(error))
      }
    }
  }

  restoreState(state: PlanetFactory): string[] {
    this.currentState = state
    this.sanitizeFactoryState(state)
    const orphaned: string[] = []
    this.orphanedSince.clear()
    for (const [id, envelope] of Object.entries(state.pluginData ?? {})) {
      const runtime = this.plugins.get(id)
      if (!runtime?.wasm && !runtime?.sandbox) {
        orphaned.push(id)
        this.orphanedSince.add(id)
        continue
      }
      if (runtime.diagnostic.status !== 'loaded') {
        orphaned.push(id)
        this.orphanedSince.add(id)
        continue
      }
      if (
        runtime.codeHash &&
        envelope.codeHash &&
        runtime.codeHash !== envelope.codeHash &&
        runtime.legacyCodeHash !== envelope.codeHash
      ) {
        orphaned.push(id)
        this.orphanedSince.add(id)
        continue
      }
      if (envelope.schemaVersion !== 1) {
        orphaned.push(id)
        this.orphanedSince.add(id)
        continue
      }
      if (typeof envelope.data !== 'string' || envelope.data.length > MAX_PLUGIN_STATE_BYTES * 2 + 8) {
        this.fail(runtime, '插件存档状态长度非法')
        continue
      }
      try {
        const payload = JSON.parse(new TextDecoder().decode(base64ToBytes(envelope.data))) as { wasm?: string; kv?: Record<string, string> }
        if (runtime.sandbox) {
          runtime.state.clear()
          for (const [key, value] of Object.entries(payload.kv ?? {})) {
            if (typeof value === 'string') {
              if (key.length > 128 || value.length > 2048) throw new Error('插件状态键值超限')
              this.assertStateBudget(runtime, key, value)
              runtime.state.set(key, value)
            }
          }
          if (payload.wasm) runtime.pendingRestore = base64ToBytes(payload.wasm)
          runtime.stateMirror = { wasm: payload.wasm ?? '', kv: Object.fromEntries(runtime.state) }
          continue
        }
        this.beginOperation(runtime)
        if (payload.wasm && runtime.wasm!.hasExport('plugin_load')) runtime.wasm!.loadState(base64ToBytes(payload.wasm))
        runtime.state.clear()
        for (const [key, value] of Object.entries(payload.kv ?? {})) {
          if (typeof value === 'string') {
            if (key.length > 128 || value.length > 2048) throw new Error('插件状态键值超限')
            this.assertStateBudget(runtime, key, value)
            runtime.state.set(key, value)
          }
        }
        runtime.diagnostic.status = 'loaded'
        runtime.diagnostic.error = undefined
        runtime.diagnostic.disabledReason = undefined
        this.commitOperation(runtime)
      } catch (error) {
        this.fail(runtime, error instanceof Error ? error.message : String(error))
      }
    }
    return orphaned
  }

  orphaned(state: PlanetFactory): string[] {
    const ids = new Set(this.orphanedSince)
    for (const id of Object.keys(state.pluginData ?? {})) {
      if (!this.plugins.get(id)?.wasm && !this.plugins.get(id)?.sandbox) ids.add(id)
    }
    return [...ids].sort()
  }

  runtimeSnapshot(state?: PlanetFactory): PluginRuntimeSnapshot {
    return {
      plugins: this.order.map(id => {
        const runtime = this.plugins.get(id)!
        return { ...runtime.diagnostic, logs: [...(runtime.logs.length ? runtime.logs : runtime.recentLogs)] }
      }),
      simHash: this.simHash,
      uiHash: this.uiHash,
      tick: this.tickNumber,
      orphaned: state ? this.orphaned(state) : []
    }
  }

  diagnostics(): PluginDiagnostic[] {
    return this.order.map(id => {
      const runtime = this.plugins.get(id)!
      return { ...runtime.diagnostic, logs: [...(runtime.logs.length ? runtime.logs : runtime.recentLogs)] }
    })
  }

  errorsList(): string[] {
    return [...this.errors]
  }

  /** 释放所有 Worker；用于服务端关停、热重载和测试收尾。 */
  dispose(): void {
    for (const runtime of this.plugins.values()) {
      runtime.sandbox?.dispose()
      runtime.sandbox = undefined
      runtime.wasm = undefined
    }
  }

  panel(pluginId: string, panelId: string): PluginUiPanel | undefined {
    return this.plugins.get(pluginId)?.panels.get(panelId)
  }

  pluginIds(): string[] {
    return [...this.order]
  }

  /** 浏览器/服务端握手用：只包含模拟相关插件。 */
  simulationPlugins(): Array<{ id: string; version: string; codeHash: string; side: string }> {
    return this.order
      .map(id => this.plugins.get(id)!)
      .filter(runtime => (runtime.wasm || runtime.sandbox) && runtime.diagnostic.status === 'loaded' && runtime.manifest.side !== 'client')
      .map(runtime => ({
        id: runtime.manifest.id,
        version: runtime.manifest.version,
        codeHash: runtime.codeHash ?? '',
        side: runtime.manifest.side
      }))
  }

  contentAllowedBehaviors(): string[] {
    return this.registry.allBehaviorIds()
  }

  /**
   * strict 内容策略下，只有当前真正加载成功的插件内容可用。
   * compat 保留所有已装配插件包的内容，用于旧存档/单机受信任环境。
   */
  allowedContentPluginIds(): string[] {
    if (this.contentPolicy === 'compat') return [...this.order]
    return this.order.filter(id => this.plugins.get(id)?.diagnostic.status === 'loaded')
  }

  /** 把 strict 内容策略应用到工厂存档；返回移除统计，幂等。 */
  sanitizeFactoryState(state: PlanetFactory): PluginContentMigrationReport {
    return migratePluginContent(state, this.allowedContentPluginIds(), this.contentPolicy)
  }
}

function sortPackages(packages: LoadedPluginPackage[], gameVersion: string): LoadedPluginPackage[] {
  const seen = new Set<string>()
  const valid: LoadedPluginPackage[] = []
  for (const pkg of packages) {
    if (seen.has(pkg.manifest.id)) continue
    seen.add(pkg.manifest.id)
    if (!satisfiesVersion(gameVersion, pkg.manifest.gameVersion)) continue
    valid.push(pkg)
  }
  const byId = new Map(valid.map(pkg => [pkg.manifest.id, pkg]))
  const visited = new Map<string, number>()
  const result: LoadedPluginPackage[] = []
  const visit = (id: string): void => {
    const state = visited.get(id) ?? 0
    if (state === 2) return
    if (state === 1) return
    visited.set(id, 1)
    const pkg = byId.get(id)
    if (!pkg) return
    for (const dep of pkg.manifest.dependencies ?? []) visit(dep.id)
    for (const after of pkg.manifest.loadAfter ?? []) if (after !== 'core') visit(after)
    visited.set(id, 2)
    result.push(pkg)
  }
  for (const pkg of valid) visit(pkg.manifest.id)
  return result
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

function xorshift32(seedHex: string): number {
  let state = Number.parseInt(seedHex.slice(0, 8), 16) >>> 0
  state ^= state << 13
  state >>>= 0
  state ^= state >> 17
  state ^= state << 5
  return state >>> 0
}
