/**
 * 阶段二插件契约。
 *
 * 插件包 = 数据内容包 + 可选 WASM 入口 + 声明式 UI。
 * 宿主只认识 manifest、ABI 导出和 UI schema，不执行插件自带 JavaScript。
 */
import type { ContentPackBundle } from '@/content/runtime'

export const PLUGIN_API_VERSION = 1
/** 单插件 WASM 上限，防止导入超大二进制拖垮启动 */
export const MAX_PLUGIN_WASM_BYTES = 4 * 1024 * 1024
/** 单插件持久化状态上限 */
export const MAX_PLUGIN_STATE_BYTES = 64 * 1024
/** 单个 UI 面板 JSON 上限 */
export const MAX_PLUGIN_UI_BYTES = 256 * 1024

export type PluginSide = 'simulation' | 'client' | 'both'

export type PluginCapability =
  | 'content:write'
  | 'sim:building'
  | 'sim:tick'
  | 'sim:command'
  | 'sim:event'
  | 'sim:inventory'
  | 'sim:fluid'
  | 'sim:power'
  | 'ui:panel'
  | 'storage'

export const PLUGIN_CAPABILITIES: readonly PluginCapability[] = [
  'content:write',
  'sim:building',
  'sim:tick',
  'sim:command',
  'sim:event',
  'sim:inventory',
  'sim:fluid',
  'sim:power',
  'ui:panel',
  'storage'
]

export type PluginUiSlot = 'factory.sidebar' | 'building.inspector' | 'tool.panel' | 'overlay' | 'settings.section'

export interface PluginDependency {
  id: string
  version?: string
}

export interface PluginUiDeclaration {
  id: string
  slot: PluginUiSlot
  entry: string
  titleKey?: string
  /** iframe 面板显示标题；声明式面板以 JSON 内 title 为准 */
  title?: string
  /** 仅支持声明式 JSON 或 sandbox iframe HTML */
  kind?: 'declarative' | 'iframe'
  /** 仅在指定建筑行为上显示（building.inspector） */
  behavior?: string
}

export interface PluginManifest {
  id: string
  name: string
  version: string
  apiVersion: number
  /** 语义化版本范围；缺省表示不限制 */
  gameVersion?: string
  side: PluginSide
  dependencies?: PluginDependency[]
  loadAfter?: string[]
  capabilities?: PluginCapability[]
  /** WASM 入口；纯数据插件可省略 */
  entry?: string
  /** 内容文件；实际以同目录 pack.json 为准 */
  content?: string[]
  /** 声明式 UI 入口 */
  ui?: PluginUiDeclaration[]
  /** 发布者身份与用于校验签名的密钥标识 */
  publisher?: PluginPublisher
  /** 包内 WASM 代码哈希；签名与 allowlist 都会覆盖 */
  codeHash?: string
  /** 包内内容装配结果的稳定哈希；签名与 allowlist 都会覆盖 */
  contentHash?: string
  /** Ed25519 签名；value 为 base64url 编码的 64 字节签名 */
  signature?: PluginSignature
}

export interface PluginPublisher {
  id: string
  keyId: string
  /** 可选：必须与受信任密钥库中的 keyId 公钥一致 */
  publicKey?: string
}

export interface PluginSignature {
  algorithm: 'ed25519'
  keyId: string
  value: string
}

export type PluginUiElement =
  | { type: 'text'; text: string; tone?: 'muted' | 'default' | 'danger' }
  | { type: 'status'; label: string; value: string; tone?: 'ok' | 'warn' | 'danger' | 'muted' }
  | { type: 'progress'; label: string; value: string; max?: number; unit?: string }
  | { type: 'kv'; items: Array<{ label: string; value: string; tone?: 'ok' | 'warn' | 'danger' | 'muted' }> }
  | {
      type: 'button'
      label: string
      command: string
      args?: Record<string, unknown>
      variant?: 'default' | 'outline' | 'danger'
    }
  | { type: 'divider' }

export interface PluginUiPanel {
  id: string
  slot: PluginUiSlot
  title: string
  description?: string
  behavior?: string
  /** 声明式面板；与 iframe 二选一 */
  elements?: PluginUiElement[]
  /** sandbox iframe 面板；宿主只渲染 srcdoc，不赋予同源权限 */
  iframe?: { html: string }
}

/** 插件注册结果：WASM 只能注册 manifest 能力允许的扩展点 */
export interface PluginRegistration {
  behaviors?: string[]
  systems?: string[]
  commands?: string[]
  ui?: string[]
}

export interface LoadedPluginPackage {
  manifest: PluginManifest
  /** 同目录 pack.json 装配出的内容包 */
  content?: ContentPackBundle
  wasm?: ArrayBuffer
  /** UI 入口路径 → 已解析的面板 */
  panels?: Record<string, PluginUiPanel>
  source: 'builtin' | 'file' | 'server'
  /** 服务端包目录名；allowlist 需要在读取 pack.json 前跳过未授权目录 */
  dirName?: string
  /** 包读取阶段的错误；存在时监督器直接标记失败 */
  loadError?: string
  /** 包内文件清单，用于诊断 */
  files?: string[]
}

export type PluginStatus = 'loaded' | 'disabled' | 'error'

export interface PluginDiagnostic {
  pluginId: string
  name: string
  version: string
  status: PluginStatus
  side: PluginSide
  loadOrder: number
  codeHash?: string
  capabilities: PluginCapability[]
  behaviors: string[]
  systems: string[]
  commands: string[]
  panels: string[]
  error?: string
  /** 最近一个 tick 的插件调用耗时，毫秒 */
  lastTickMs?: number
  /** 累计调用次数 */
  calls: number
  /** WASM 线性内存字节数 */
  memoryBytes?: number
  /** 发布者签名状态；未签名不等于已信任 */
  trust?: 'verified' | 'unsigned' | 'unverified'
  /** 发布者 id / 密钥 id，仅用于诊断，不展示公钥 */
  publisher?: string
  publisherKeyId?: string
  /** 最近一次 Worker 操作是否超时被硬终止 */
  terminated?: boolean
  /** 因超预算/异常被自动禁用 */
  disabledReason?: string
  /** 因全局 tick 预算不足被跳过的 tick 数 */
  skippedTicks?: number
  /** 连续慢 tick 次数（达到阈值后熔断） */
  slowTicks?: number
  /** 是否因连续慢调用被熔断 */
  circuitBroken?: boolean
  /** 最近一个 tick 的插件日志（已限流） */
  logs?: string[]
}

export interface PluginRuntimeSnapshot {
  plugins: PluginDiagnostic[]
  simHash: string
  uiHash: string
  tick: number
  /** 当前存档里存在但未加载的插件命名空间 */
  orphaned: string[]
}

export interface PluginHostLimits {
  /** 单插件 WASM 内存上限 */
  maxMemoryBytes: number
  /** 进程内插件数量上限 */
  maxPlugins: number
  /** 所有插件内存合计上限 */
  maxTotalMemoryBytes: number
  /** 同步 tick 内所有插件的总预算；超出后跳过剩余插件 */
  globalTickBudgetMs: number
  /** 单插件 tick 超过该耗时记为慢 tick */
  slowTickMs: number
  /** 连续慢 tick 达到该值后熔断插件 */
  slowTickLimit: number
  /** 单次导出调用预算；超时后禁用插件（同步宿主只能在返回后判定） */
  tickBudgetMs: number
  /** 单个 tick / 命令 / UI / 存档阶段的总耗时预算 */
  maxOperationMs: number
  /** WASM 编译、实例化和注册阶段的墙钟超时；无法中止已经开始的同步执行 */
  loadTimeoutMs: number
  maxCallsPerTick: number
  maxLogsPerTick: number
  maxStateBytes: number
  /** 单插件状态 key 数量上限，防止运行时 Map 无界增长 */
  maxStateKeys: number
  /** 单插件每 tick 可写入库存的总量上限 */
  maxInventoryWritePerTick: number
}

export const DEFAULT_PLUGIN_LIMITS: PluginHostLimits = {
  maxMemoryBytes: 16 * 1024 * 1024,
  maxPlugins: 64,
  maxTotalMemoryBytes: 64 * 1024 * 1024,
  globalTickBudgetMs: 32,
  slowTickMs: 50,
  slowTickLimit: 3,
  tickBudgetMs: 4,
  maxOperationMs: 16,
  loadTimeoutMs: 5000,
  maxCallsPerTick: 4096,
  maxLogsPerTick: 32,
  maxStateBytes: MAX_PLUGIN_STATE_BYTES,
  maxStateKeys: 128,
  maxInventoryWritePerTick: 1_000_000
}
