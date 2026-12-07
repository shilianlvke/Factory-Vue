/**
 * 插件模拟循环：tick、配方完成 hook、命令与 UI 快照。
 *
 * 进程内 WASM 与 Worker 两条路径都在这里收敛；写入权威库存前先校验 journal，
 * 失败统一交给监督器的 fail 流程（回滚库存、标记错误、释放实例）。
 */
import type { ContentIndex } from '@/content/runtime'
import type { MaterialId, PlanetFactory } from '@/types/factory'
import type { FactoryContext } from '@/logic/factory/engine'
import type { ExtensionRegistry } from './registry'
import type { PluginHostLimits } from './schema'
import type { PluginSandbox } from './sandbox/client'
import type { SandboxJournalEntry, SandboxPrepareResult } from './sandbox/protocol'
import type { PluginCommandResult, PluginSimulationState, RuntimePlugin } from './pluginRuntime'
import { rememberPluginSandboxState } from './pluginStateStore'

export interface PluginSimulationHost {
  plugins: Map<string, RuntimePlugin>
  order: string[]
  registry: ExtensionRegistry
  content?: ContentIndex
  limits: PluginHostLimits
  safeMode: boolean
  sandboxFactory?: (pluginId: string) => PluginSandbox
  sim: PluginSimulationState
  fail(runtime: RuntimePlugin, message: string): void
  beginOperation(runtime: RuntimePlugin, resetInventoryBudget?: boolean): void
  commitOperation(runtime: RuntimePlugin): void
  rollbackInventory(runtime: RuntimePlugin): void
}

/** 引擎每 tick 调用：先全局 system，再自定义建筑行为。 */
export const beforeTick = (
  host: PluginSimulationHost,
  state: PlanetFactory,
  ctx: FactoryContext,
  dt: number,
  ratio: number
): void => {
  host.sim.current = state
  host.sim.produced = null
  void ctx
  void dt
  void ratio
  if (host.safeMode) return
  if (host.sandboxFactory) {
    // Worker 模式下 WASM 已经在 prepareTick() 的 Worker 中执行；这里只应用预计算结果。
    for (const id of host.order) {
      const runtime = host.plugins.get(id)
      if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded') continue
      if (runtime.pendingFrame) applyFrame(host, runtime)
    }
    return
  }
  host.sim.tick += 1
  const globalStarted = nowMs()
  for (const id of host.order) {
    const runtime = host.plugins.get(id)
    if (!runtime?.wasm || runtime.diagnostic.status !== 'loaded') continue
    if (runtime.manifest.side === 'client') continue
    // 全局预算：同步宿主无法抢占已开始的 WASM 调用，只能在插件之间停止调度。
    if (nowMs() - globalStarted > host.limits.globalTickBudgetMs) {
      runtime.diagnostic.skippedTicks = (runtime.diagnostic.skippedTicks ?? 0) + 1
      continue
    }
    host.beginOperation(runtime, true)
    runtime.logs.length = 0
    runtime.commandCalls = 0
    runtime.rngCounter = 0
    runtime.buildingSpeeds.clear()
    const started = nowMs()
    try {
      if (runtime.wasm.hasExport('plugin_tick')) {
        runtime.wasm.callNumber('plugin_tick', [host.sim.tick >>> 0, Math.max(0, Math.round(dt * 1000))])
      }
      for (const building of state.buildings) {
        if (!building.enabled) continue
        const behavior = host.content?.buildingMap[building.type]?.behavior
        if (!behavior || host.registry.behaviorOwner(behavior) !== id) continue
        const idLen = runtime.wasm.writeInput(building.id)
        const speed = runtime.wasm.callNumber('plugin_building_tick', [
          idLen,
          Math.max(0, Math.round(dt * 1000)),
          Math.max(0, Math.round(ratio * 1000))
        ]).value
        runtime.buildingSpeeds.set(building.id, Number.isFinite(speed) ? Math.max(0, Math.min(4, speed)) : 1)
      }
      const elapsed = nowMs() - started
      runtime.diagnostic.lastTickMs = elapsed
      runtime.diagnostic.calls += runtime.wasm.callCount
      const disabled = runtime.wasm.lastDisabledReason
      const slow = elapsed > host.limits.slowTickMs
      runtime.slowTickStreak = slow ? runtime.slowTickStreak + 1 : 0
      runtime.diagnostic.slowTicks = runtime.slowTickStreak
      const circuitBroken = runtime.slowTickStreak >= host.limits.slowTickLimit
      if (circuitBroken) runtime.diagnostic.circuitBroken = true
      if (disabled) {
        host.fail(runtime, disabled)
      } else if (circuitBroken) {
        // 熔断前库存 journal 尚未提交，fail 会一并回滚。
        host.fail(runtime, `插件连续慢 tick 已熔断（${elapsed.toFixed(1)}ms）`)
      } else {
        host.commitOperation(runtime)
      }
    } catch (error) {
      host.fail(runtime, error instanceof Error ? error.message : String(error))
    }
  }
}

/**
 * Worker 模式：在 tick 开始前异步执行全局 system 与所有插件建筑行为。
 * 每个插件独立 Worker，超时直接终止；结果只写 pendingFrame，不碰权威库存。
 */
export const prepareTick = async (
  host: PluginSimulationHost,
  state: PlanetFactory,
  ctx: FactoryContext,
  dt: number,
  ratio: number
): Promise<void> => {
  if (!host.sandboxFactory || host.safeMode) return
  host.sim.current = state
  host.sim.produced = null
  host.sim.tick += 1
  void ctx
  const tick = host.sim.tick
  // 每个插件有独立 Worker：并行执行，结果只写各自 pendingFrame，合并顺序仍按 host.order。
  const jobs = host.order.map(async id => {
    const runtime = host.plugins.get(id)
    if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded' || runtime.manifest.side === 'client') return
    runtime.pendingFrame = undefined
    runtime.pendingRecipeEvents.length = 0
    runtime.commandCalls = 0
    runtime.buildingSpeeds.clear()
    const buildings: string[] = []
    for (const building of state.buildings) {
      if (!building.enabled) continue
      const behavior = host.content?.buildingMap[building.type]?.behavior
      if (!behavior || host.registry.behaviorOwner(behavior) !== id) continue
      buildings.push(building.id)
    }
    const started = nowMs()
    try {
      if (runtime.pendingRestore) {
        const restored = await runtime.sandbox.restore({ wasmState: runtime.pendingRestore })
        if (!restored.ok) throw new Error(restored.error ?? '插件 Worker 状态恢复失败')
        runtime.pendingRestore = undefined
      }
      const result: SandboxPrepareResult = await runtime.sandbox.prepare({
        stock: stockSnapshot(state),
        state: Object.fromEntries(runtime.state),
        tick,
        dtMs: Math.max(0, Math.round(dt * 1000)),
        ratioPermille: Math.max(0, Math.round(ratio * 1000)),
        buildings
      })
      if (!result.ok) throw new Error(result.error ?? '插件 tick 失败')
      assertJournal(result.journal)
      const elapsed = nowMs() - started
      runtime.diagnostic.lastTickMs = elapsed
      runtime.slowTickStreak = elapsed > host.limits.slowTickMs ? runtime.slowTickStreak + 1 : 0
      runtime.diagnostic.slowTicks = runtime.slowTickStreak
      if (runtime.slowTickStreak >= host.limits.slowTickLimit) {
        runtime.diagnostic.circuitBroken = true
        throw new Error(`插件连续慢 tick 已熔断（${elapsed.toFixed(1)}ms）`)
      }
      rememberPluginSandboxState(runtime, result.state, result.wasmState)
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
      host.fail(runtime, error instanceof Error ? error.message : String(error))
    }
  })
  await Promise.allSettled(jobs)
}

/** Worker 模式：把 tick 内积攒的 recipe 事件批量提交，成功后原子写库存。 */
export const commitRecipeEvents = async (
  host: PluginSimulationHost,
  state: PlanetFactory,
  produced: Partial<Record<MaterialId, number>>
): Promise<void> => {
  if (!host.sandboxFactory || host.safeMode) return
  host.sim.current = state
  host.sim.produced = produced
  for (const id of host.order) {
    const runtime = host.plugins.get(id)
    if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded' || runtime.pendingRecipeEvents.length === 0)
      continue
    const events = runtime.pendingRecipeEvents.splice(0)
    try {
      const result = await runtime.sandbox.recipe({
        stock: stockSnapshot(state),
        state: Object.fromEntries(runtime.state),
        events
      })
      if (!result.ok) throw new Error(result.error ?? '插件配方事件失败')
      assertJournal(result.journal)
      applyJournal(host, result.journal, produced)
      runtime.state = new Map(Object.entries(result.state))
      rememberPluginSandboxState(runtime, result.state, result.wasmState)
      acceptLogs(runtime, result.logs, result.events)
      runtime.diagnostic.calls += result.calls
    } catch (error) {
      host.fail(runtime, error instanceof Error ? error.message : String(error))
    }
  }
  host.sim.produced = null
}

/** 配方完成 hook：允许插件追加副产物或副作用。 */
export const afterRecipe = (
  host: PluginSimulationHost,
  state: PlanetFactory,
  buildingId: string,
  slotIndex: number,
  recipeId: string,
  produced: Partial<Record<MaterialId, number>>
): void => {
  host.sim.current = state
  host.sim.produced = produced
  const building = state.buildings.find(item => item.id === buildingId)
  const behavior = building ? host.content?.buildingMap[building.type]?.behavior : undefined
  const owner = behavior ? host.registry.behaviorOwner(behavior) : undefined
  if (!owner) return
  const runtime = host.plugins.get(owner)
  if (!runtime || runtime.diagnostic.status !== 'loaded') return
  if (runtime.sandbox) {
    runtime.pendingRecipeEvents.push({ buildingId, slotIndex, recipeId })
    return
  }
  if (!runtime.wasm) return
  host.beginOperation(runtime)
  try {
    const len = runtime.wasm.writeInput(`${buildingId}|${slotIndex}|${recipeId}`)
    runtime.wasm.callOptional('plugin_recipe_complete', [len, slotIndex])
    host.commitOperation(runtime)
  } catch (error) {
    host.fail(runtime, error instanceof Error ? error.message : String(error))
  }
}

export const runCommand = (
  host: PluginSimulationHost,
  state: PlanetFactory,
  pluginId: string,
  commandId: string,
  args: Record<string, unknown> = {}
): PluginCommandResult => {
  const runtime = host.plugins.get(pluginId)
  if (!runtime?.wasm || runtime.diagnostic.status !== 'loaded') return { ok: false, reason: 'plugin.notLoaded' }
  if (host.registry.commandOwner(commandId) !== pluginId) return { ok: false, reason: 'plugin.commandDenied' }
  if (runtime.commandCalls >= 8) return { ok: false, reason: 'plugin.tooManyCommands' }
  runtime.commandCalls += 1
  host.sim.current = state
  host.beginOperation(runtime)
  try {
    if (runtime.wasm.hasExport('plugin_command')) {
      const payload = args.buildingId ? `${commandId}:${String(args.buildingId)}` : commandId
      const len = runtime.wasm.writeInput(payload)
      const result = runtime.wasm.callNumber('plugin_command', [len])
      if (result.value < 0) {
        host.rollbackInventory(runtime)
        return { ok: false, reason: 'plugin.commandFailed' }
      }
    }
    host.commitOperation(runtime)
    return { ok: true }
  } catch (error) {
    host.fail(runtime, error instanceof Error ? error.message : String(error))
    return { ok: false, reason: 'plugin.commandFailed' }
  }
}

/** Worker 模式命令：超时直接终止插件，不阻塞 UI。 */
export const runCommandAsync = async (
  host: PluginSimulationHost,
  state: PlanetFactory,
  pluginId: string,
  commandId: string,
  args: Record<string, unknown> = {}
): Promise<PluginCommandResult> => {
  const runtime = host.plugins.get(pluginId)
  if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded') return { ok: false, reason: 'plugin.notLoaded' }
  if (host.registry.commandOwner(commandId) !== pluginId) return { ok: false, reason: 'plugin.commandDenied' }
  if (runtime.commandCalls >= 8) return { ok: false, reason: 'plugin.tooManyCommands' }
  runtime.commandCalls += 1
  host.sim.current = state
  try {
    const payload = args.buildingId ? `${commandId}:${String(args.buildingId)}` : commandId
    const result = await runtime.sandbox.command({
      stock: stockSnapshot(state),
      state: Object.fromEntries(runtime.state),
      commandId,
      payload
    })
    if (!result.ok || result.value < 0) {
      if (result.error) host.fail(runtime, result.error)
      return { ok: false, reason: 'plugin.commandFailed' }
    }
    assertJournal(result.journal)
    applyJournal(host, result.journal)
    runtime.state = new Map(Object.entries(result.state))
    rememberPluginSandboxState(runtime, result.state, result.wasmState)
    acceptLogs(runtime, result.logs, result.events)
    runtime.diagnostic.calls += result.calls
    return { ok: true }
  } catch (error) {
    host.fail(runtime, error instanceof Error ? error.message : String(error))
    return { ok: false, reason: 'plugin.commandFailed' }
  } finally {
    host.sim.current = null
  }
}

/** Worker 模式 UI 快照；读库存但不会写回。 */
export const uiSnapshotAsync = async (
  host: PluginSimulationHost,
  pluginId: string,
  buildingId: string,
  stateInput?: PlanetFactory
): Promise<Record<string, unknown>> => {
  const runtime = host.plugins.get(pluginId)
  if (!runtime?.sandbox || runtime.diagnostic.status !== 'loaded') return {}
  const state = stateInput ?? host.sim.current
  if (!state) return {}
  try {
    const result = await runtime.sandbox.ui({
      stock: stockSnapshot(state),
      state: Object.fromEntries(runtime.state),
      buildingId
    })
    if (!result.ok) {
      if (result.error) host.fail(runtime, result.error)
      return {}
    }
    const snapshot = { ...result.snapshot, tickMs: runtime.diagnostic.lastTickMs ?? 0 }
    runtime.diagnostic.calls += result.calls
    return snapshot
  } catch (error) {
    host.fail(runtime, error instanceof Error ? error.message : String(error))
    return {}
  }
}

/** 通过通用 `plugin_ui_snapshot` 导出读取面板数据；没有该导出时返回空对象。 */
export const uiSnapshot = (
  host: PluginSimulationHost,
  pluginId: string,
  buildingId: string
): Record<string, unknown> => {
  const runtime = host.plugins.get(pluginId)
  if (!runtime?.wasm || runtime.diagnostic.status !== 'loaded') return {}
  host.beginOperation(runtime)
  try {
    if (!runtime.wasm.hasExport('plugin_ui_snapshot')) {
      host.commitOperation(runtime)
      return {}
    }
    const len = runtime.wasm.writeInput(buildingId)
    const result = runtime.wasm.callNumber('plugin_ui_snapshot', [len])
    if (result.value <= 0) {
      host.commitOperation(runtime)
      return {}
    }
    const snapshot = JSON.parse(runtime.wasm.readOutputText(result.value)) as Record<string, unknown>
    snapshot.tickMs = runtime.diagnostic.lastTickMs ?? 0
    const disabled = runtime.wasm.lastDisabledReason
    if (disabled) host.fail(runtime, disabled)
    else host.commitOperation(runtime)
    return snapshot
  } catch {
    const disabled = runtime.wasm?.lastDisabledReason
    if (disabled) host.fail(runtime, disabled)
    else host.rollbackInventory(runtime)
    return {}
  }
}

const stockSnapshot = (state: PlanetFactory): Record<string, number> => {
  const stock: Record<string, number> = {}
  for (const [id, value] of Object.entries(state.stock)) {
    if (typeof value === 'number' && Number.isFinite(value)) stock[id] = value
  }
  return stock
}

const assertJournal = (journal: SandboxJournalEntry[]): void => {
  for (const entry of journal) {
    if (!entry || typeof entry.itemId !== 'string') throw new Error('插件库存 journal 非法')
    if (!Number.isFinite(entry.before) || !Number.isFinite(entry.after) || entry.after < 0) {
      throw new Error('插件库存 journal 数值非法')
    }
  }
}

const applyJournal = (
  host: PluginSimulationHost,
  journal: SandboxJournalEntry[],
  produced?: Partial<Record<MaterialId, number>> | null
): void => {
  if (!host.sim.current) throw new Error('插件库存提交缺少当前状态')
  const stock = host.sim.current.stock as Record<string, number>
  for (const entry of journal) {
    const current = stock[entry.itemId] ?? 0
    if (Math.abs(current - entry.before) > 1e-9) {
      throw new Error(`插件库存 journal 与当前状态不一致：${entry.itemId}`)
    }
    const id = entry.itemId as MaterialId
    stock[id] = entry.after
    if (produced) produced[id] = (produced[id] ?? 0) + (entry.after - entry.before)
  }
}

const applyFrame = (host: PluginSimulationHost, runtime: RuntimePlugin): void => {
  const frame = runtime.pendingFrame
  if (!frame) return
  try {
    applyJournal(host, frame.journal)
    runtime.state = frame.state
    runtime.buildingSpeeds = frame.speeds
    acceptLogs(runtime, frame.logs, frame.events)
    runtime.diagnostic.lastTickMs = frame.lastTickMs
    runtime.diagnostic.calls += frame.calls
    runtime.pendingFrame = undefined
  } catch (error) {
    runtime.pendingFrame = undefined
    host.fail(runtime, error instanceof Error ? error.message : String(error))
  }
}

const acceptLogs = (runtime: RuntimePlugin, logs: string[], events: string[]): void => {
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

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())
