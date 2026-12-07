/**
 * 插件运行时数据结构：监督器与状态/加载模块共享。
 */
import type { MaterialId, PlanetFactory } from '@/types/factory'
import type { WasmPluginInstance } from './wasmHost'
import type { PluginSandbox } from './sandbox/client'
import type { SandboxEventBatch, SandboxJournalEntry } from './sandbox/protocol'
import type { PluginUiTrustState } from './trust'
import type { LoadedPluginPackage, PluginCapability, PluginDiagnostic, PluginManifest, PluginUiPanel } from './schema'

/** 监督器当前 tick 的共享状态；绑定、状态存档与模拟循环共用同一份引用。 */
export interface PluginSimulationState {
  current: PlanetFactory | null
  produced: Partial<Record<MaterialId, number>> | null
  tick: number
}

/** 插件命令执行结果；reason 为 i18n key。 */
export interface PluginCommandResult {
  ok: boolean
  reason?: string
}

export interface RuntimePlugin {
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
  /** 连续慢 tick 次数；正常 tick 会清零 */
  slowTickStreak: number
  /** 当前操作内插件对库存的写入，失败时用于回滚 */
  inventoryJournal: Map<string, { stock: number; produced?: number }>
  inventorySpent: number
}

export interface PreparedPluginFrame {
  speeds: Map<string, number>
  journal: SandboxJournalEntry[]
  state: Map<string, string>
  logs: string[]
  events: string[]
  calls: number
  lastTickMs: number
}
