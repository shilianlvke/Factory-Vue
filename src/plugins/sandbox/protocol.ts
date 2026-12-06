/**
 * 插件 Worker 协议。
 *
 * 主线程只传快照并接收 journal；插件 WASM 永远在 Worker/线程内运行，
 * 超时由主线程 terminate() 硬终止，不依赖 WASM 自身配合。
 */
import type { PluginHostLimits, PluginRegistration } from '../schema'

export interface SandboxStateSnapshot {
  stock: Record<string, number>
  state: Record<string, string>
}

export interface SandboxJournalEntry {
  itemId: string
  before: number
  after: number
}

export interface SandboxEventBatch {
  buildingId: string
  slotIndex: number
  recipeId: string
}

export interface SandboxLoadRequest {
  wasm: ArrayBuffer
  pluginId: string
  contentHash: string
  limits: PluginHostLimits
  allowedItems: string[]
}

export interface SandboxLoadResult {
  ok: boolean
  error?: string
  registration?: PluginRegistration
  memoryBytes?: number
  wasmState?: Uint8Array
}

export interface SandboxPrepareRequest extends SandboxStateSnapshot {
  tick: number
  dtMs: number
  ratioPermille: number
  buildings: string[]
}

export interface SandboxPrepareResult {
  ok: boolean
  error?: string
  speeds: Record<string, number>
  journal: SandboxJournalEntry[]
  state: Record<string, string>
  logs: string[]
  events: string[]
  calls: number
  lastTickMs: number
  wasmState?: Uint8Array
}

export interface SandboxRecipeRequest extends SandboxStateSnapshot {
  events: SandboxEventBatch[]
}

export interface SandboxMutationResult {
  ok: boolean
  error?: string
  journal: SandboxJournalEntry[]
  state: Record<string, string>
  logs: string[]
  events: string[]
  calls: number
  wasmState?: Uint8Array
}

export interface SandboxCommandRequest extends SandboxStateSnapshot {
  commandId: string
  payload: string
}

export interface SandboxCommandResult extends SandboxMutationResult {
  value: number
}

export interface SandboxUiRequest extends SandboxStateSnapshot {
  buildingId: string
}

export interface SandboxUiResult {
  ok: boolean
  error?: string
  snapshot: Record<string, unknown>
  calls: number
}

export interface SandboxCaptureResult {
  ok: boolean
  error?: string
  wasmState: Uint8Array
}

export interface SandboxRestoreRequest {
  wasmState: Uint8Array
}

export interface SandboxRestoreResult {
  ok: boolean
  error?: string
}

export interface SandboxOperationMap {
  load: { request: SandboxLoadRequest; result: SandboxLoadResult }
  prepare: { request: SandboxPrepareRequest; result: SandboxPrepareResult }
  recipe: { request: SandboxRecipeRequest; result: SandboxMutationResult }
  command: { request: SandboxCommandRequest; result: SandboxCommandResult }
  ui: { request: SandboxUiRequest; result: SandboxUiResult }
  capture: { request: Record<string, never>; result: SandboxCaptureResult }
  restore: { request: SandboxRestoreRequest; result: SandboxRestoreResult }
}

export type SandboxOperation = keyof SandboxOperationMap

export interface SandboxRequestMessage<K extends SandboxOperation = SandboxOperation> {
  id: number
  op: K
  payload: SandboxOperationMap[K]['request']
}

export interface SandboxResponseMessage<K extends SandboxOperation = SandboxOperation> {
  id: number
  ok: boolean
  result?: SandboxOperationMap[K]['result']
  error?: string
}

export type AnySandboxRequest = {
  [K in SandboxOperation]: SandboxRequestMessage<K>
}[SandboxOperation]

export type AnySandboxResponse = {
  [K in SandboxOperation]: SandboxResponseMessage<K>
}[SandboxOperation]
