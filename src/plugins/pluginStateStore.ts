/**
 * 插件状态存档：捕获/恢复 WASM 线性内存与 KV，维护孤立插件集合。
 *
 * 只依赖运行时数据结构与哈希工具，不依赖监督器，便于单独测试状态预算与恢复逻辑。
 */
import type { PlanetFactory, PluginDataEnvelope } from '@/types/factory'
import { MAX_PLUGIN_STATE_BYTES, type PluginHostLimits } from './schema'
import { base64ToBytes, bytesToBase64 } from './hash'
import type { PluginSimulationState, RuntimePlugin } from './pluginRuntime'

export interface PluginStateHost {
  plugins: Map<string, RuntimePlugin>
  order: string[]
  limits: PluginHostLimits
  sim: PluginSimulationState
  orphanedSince: Set<string>
  fail(runtime: RuntimePlugin, message: string): void
  beginOperation(runtime: RuntimePlugin): void
  commitOperation(runtime: RuntimePlugin): void
  /** strict 内容策略清理；由监督器注入，避免状态模块依赖内容迁移实现。 */
  sanitize(state: PlanetFactory): void
}

/** 状态 key/总量预算；写入与恢复共用。 */
export const assertPluginStateBudget = (
  runtime: RuntimePlugin,
  limits: PluginHostLimits,
  key: string,
  value: string
): void => {
  const next = new Map(runtime.state)
  next.set(key, value)
  if (next.size > limits.maxStateKeys) throw new Error(`插件状态 key 数量超过上限 ${limits.maxStateKeys}`)
  const encoder = new TextEncoder()
  let bytes = 0
  for (const [entryKey, entryValue] of next) {
    bytes += encoder.encode(entryKey).byteLength + encoder.encode(entryValue).byteLength
  }
  if (bytes > limits.maxStateBytes) throw new Error(`插件状态总量超过上限 ${limits.maxStateBytes}`)
}

/** Worker 插件每个 tick 的状态镜像，保存时同步读取，避免等待异步 Worker。 */
export const rememberPluginSandboxState = (
  runtime: RuntimePlugin,
  kv: Record<string, string>,
  wasmState?: Uint8Array
): void => {
  if (!wasmState) return
  runtime.stateMirror = { wasm: bytesToBase64(wasmState), kv: { ...kv } }
}

/** 存档前捕获所有已加载插件状态；超限插件标记失败并跳过。 */
export const capturePluginState = (host: PluginStateHost, state: PlanetFactory): void => {
  host.sim.current = state
  state.pluginData ??= {}
  for (const id of host.order) {
    const runtime = host.plugins.get(id)
    if (runtime?.sandbox) {
      if (runtime.diagnostic.status !== 'loaded' || !runtime.stateMirror) continue
      const payload = JSON.stringify({ wasm: runtime.stateMirror.wasm, kv: runtime.stateMirror.kv })
      const payloadBytes = new TextEncoder().encode(payload)
      if (payloadBytes.length > MAX_PLUGIN_STATE_BYTES * 2) {
        host.fail(runtime, '插件状态序列化后超过上限')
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
    host.beginOperation(runtime)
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
      host.commitOperation(runtime)
    } catch (error) {
      delete state.pluginData[id]
      host.fail(runtime, error instanceof Error ? error.message : String(error))
    }
  }
}

/** 读档后恢复插件状态；返回孤立插件（缺失/未加载/版本不匹配）。 */
export const restorePluginState = (host: PluginStateHost, state: PlanetFactory): string[] => {
  host.sim.current = state
  host.sanitize(state)
  const orphaned: string[] = []
  host.orphanedSince.clear()
  for (const [id, envelope] of Object.entries(state.pluginData ?? {})) {
    const runtime = host.plugins.get(id)
    if (!runtime?.wasm && !runtime?.sandbox) {
      orphaned.push(id)
      host.orphanedSince.add(id)
      continue
    }
    if (runtime.diagnostic.status !== 'loaded') {
      orphaned.push(id)
      host.orphanedSince.add(id)
      continue
    }
    if (
      runtime.codeHash &&
      envelope.codeHash &&
      runtime.codeHash !== envelope.codeHash &&
      runtime.legacyCodeHash !== envelope.codeHash
    ) {
      orphaned.push(id)
      host.orphanedSince.add(id)
      continue
    }
    if (envelope.schemaVersion !== 1) {
      orphaned.push(id)
      host.orphanedSince.add(id)
      continue
    }
    if (typeof envelope.data !== 'string' || envelope.data.length > MAX_PLUGIN_STATE_BYTES * 2 + 8) {
      host.fail(runtime, '插件存档状态长度非法')
      continue
    }
    try {
      const payload = JSON.parse(new TextDecoder().decode(base64ToBytes(envelope.data))) as {
        wasm?: string
        kv?: Record<string, string>
      }
      if (runtime.sandbox) {
        runtime.state.clear()
        for (const [key, value] of Object.entries(payload.kv ?? {})) {
          if (typeof value === 'string') {
            if (key.length > 128 || value.length > 2048) throw new Error('插件状态键值超限')
            assertPluginStateBudget(runtime, host.limits, key, value)
            runtime.state.set(key, value)
          }
        }
        if (payload.wasm) runtime.pendingRestore = base64ToBytes(payload.wasm)
        runtime.stateMirror = { wasm: payload.wasm ?? '', kv: Object.fromEntries(runtime.state) }
        continue
      }
      host.beginOperation(runtime)
      if (payload.wasm && runtime.wasm!.hasExport('plugin_load')) runtime.wasm!.loadState(base64ToBytes(payload.wasm))
      runtime.state.clear()
      for (const [key, value] of Object.entries(payload.kv ?? {})) {
        if (typeof value === 'string') {
          if (key.length > 128 || value.length > 2048) throw new Error('插件状态键值超限')
          assertPluginStateBudget(runtime, host.limits, key, value)
          runtime.state.set(key, value)
        }
      }
      runtime.diagnostic.status = 'loaded'
      runtime.diagnostic.error = undefined
      runtime.diagnostic.disabledReason = undefined
      host.commitOperation(runtime)
    } catch (error) {
      host.fail(runtime, error instanceof Error ? error.message : String(error))
    }
  }
  return orphaned
}

/** 当前仍缺失实现的插件：读档时记录 + 当前存档里的插件数据。 */
export const orphanedPluginIds = (host: PluginStateHost, state: PlanetFactory): string[] => {
  const ids = new Set(host.orphanedSince)
  for (const id of Object.keys(state.pluginData ?? {})) {
    if (!host.plugins.get(id)?.wasm && !host.plugins.get(id)?.sandbox) ids.add(id)
  }
  return [...ids].sort()
}
