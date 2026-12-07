/**
 * Worker 内插件运行时：在这里实例化 WASM，并实现受限 host 门面。
 *
 * 主线程不直接持有任何插件 Instance；Worker 被 terminate() 后线性内存和
 * 正在执行的循环一起消失。库存/状态先写本地 journal，操作成功后才由主线程原子提交。
 */
import { PLUGIN_API_VERSION, MAX_PLUGIN_UI_BYTES, type PluginHostLimits, type PluginRegistration } from '../schema'
import { hashText } from '../hash'
import { instantiateWasmPlugin, type PluginHostBindings, type WasmPluginInstance } from '../wasmHost'
import type {
  SandboxCaptureResult,
  SandboxCommandRequest,
  SandboxCommandResult,
  SandboxJournalEntry,
  SandboxLoadRequest,
  SandboxLoadResult,
  SandboxMutationResult,
  SandboxPrepareRequest,
  SandboxPrepareResult,
  SandboxRecipeRequest,
  SandboxRestoreRequest,
  SandboxRestoreResult,
  SandboxUiRequest,
  SandboxUiResult
} from './protocol'

function xorshift32(seedHex: string): number {
  let state = Number.parseInt(seedHex.slice(0, 8), 16) >>> 0
  state ^= state << 13
  state >>>= 0
  state ^= state >> 17
  state ^= state << 5
  return state >>> 0
}

function readRegistration(wasm: WasmPluginInstance): PluginRegistration {
  const len = wasm.callNumber('plugin_register').value
  if (len <= 0 || len > MAX_PLUGIN_UI_BYTES) throw new Error(`plugin_register 返回长度非法：${len}`)
  const parsed = JSON.parse(wasm.readOutputText(len)) as Record<string, unknown>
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

export class SandboxRuntime {
  private wasm?: WasmPluginInstance
  private pluginId = ''
  private limits?: PluginHostLimits
  private allowedItems = new Set<string>()
  private stock = new Map<string, number>()
  private state = new Map<string, string>()
  private journal = new Map<string, SandboxJournalEntry>()
  private logs: string[] = []
  private events: string[] = []
  private spent = 0
  private tick = 0
  private rngCounter = 0
  private readonly encoder = new TextEncoder()

  async load(request: SandboxLoadRequest): Promise<SandboxLoadResult> {
    this.pluginId = request.pluginId
    this.limits = request.limits
    this.allowedItems = new Set(request.allowedItems)
    this.stock.clear()
    this.state.clear()
    this.logs = []
    this.events = []
    this.journal.clear()
    try {
      const wasm = await instantiateWasmPlugin(request.wasm, {
        pluginId: request.pluginId,
        limits: request.limits,
        bindings: this.bindings()
      })
      this.wasm = wasm
      wasm.beginOperation()
      if (wasm.hasExport('plugin_api_version')) {
        const binaryApi = wasm.callNumber('plugin_api_version').value
        if (binaryApi !== PLUGIN_API_VERSION)
          throw new Error(`WASM API 版本不兼容：${binaryApi}，需要 ${PLUGIN_API_VERSION}`)
      }
      const registration = readRegistration(wasm)
      if (wasm.hasExport('plugin_init')) {
        const seed = hashText(`${request.pluginId}:${request.contentHash}`)
        wasm.callOptional('plugin_init', [Number.parseInt(seed.slice(0, 8), 16) >>> 0])
      }
      return { ok: true, registration, memoryBytes: wasm.memoryBytes, wasmState: this.readWasmState() }
    } catch (error) {
      this.wasm = undefined
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  prepare(request: SandboxPrepareRequest): SandboxPrepareResult {
    this.snapshot(request)
    this.tick = request.tick
    this.rngCounter = 0
    this.beginOperation()
    const started = now()
    const speeds: Record<string, number> = {}
    try {
      const wasm = this.requireWasm()
      if (wasm.hasExport('plugin_tick')) {
        wasm.callNumber('plugin_tick', [request.tick >>> 0, Math.max(0, Math.round(request.dtMs))])
      }
      for (const buildingId of request.buildings) {
        const idLen = wasm.writeInput(buildingId)
        const speed = wasm.callNumber('plugin_building_tick', [
          idLen,
          Math.max(0, Math.round(request.dtMs)),
          Math.max(0, Math.round(request.ratioPermille))
        ]).value
        speeds[buildingId] = Number.isFinite(speed) ? Math.max(0, Math.min(4, speed)) : 1
      }
      const lastTickMs = now() - started
      const result = this.result(true)
      return { ...result, speeds, lastTickMs }
    } catch (error) {
      return { ...this.result(false, error), speeds, lastTickMs: now() - started }
    }
  }

  recipe(request: SandboxRecipeRequest): SandboxMutationResult {
    this.snapshot(request)
    this.beginOperation()
    try {
      const wasm = this.requireWasm()
      for (const event of request.events) {
        const len = wasm.writeInput(`${event.buildingId}|${event.slotIndex}|${event.recipeId}`)
        wasm.callOptional('plugin_recipe_complete', [len, event.slotIndex])
      }
      return this.result(true)
    } catch (error) {
      return this.result(false, error)
    }
  }

  command(request: SandboxCommandRequest): SandboxCommandResult {
    this.snapshot(request)
    this.beginOperation()
    try {
      const wasm = this.requireWasm()
      let value = 0
      if (wasm.hasExport('plugin_command')) {
        const len = wasm.writeInput(request.payload)
        value = wasm.callNumber('plugin_command', [len]).value
      }
      return { ...this.result(true), value }
    } catch (error) {
      return { ...this.result(false, error), value: -1 }
    }
  }

  ui(request: SandboxUiRequest): SandboxUiResult {
    this.snapshot(request)
    this.beginOperation()
    try {
      const wasm = this.requireWasm()
      if (!wasm.hasExport('plugin_ui_snapshot')) {
        return { ok: true, snapshot: {}, calls: wasm.callCount }
      }
      const len = wasm.writeInput(request.buildingId)
      const result = wasm.callNumber('plugin_ui_snapshot', [len])
      if (result.value <= 0) return { ok: true, snapshot: {}, calls: wasm.callCount }
      return {
        ok: true,
        snapshot: JSON.parse(wasm.readOutputText(result.value)) as Record<string, unknown>,
        calls: wasm.callCount
      }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        snapshot: {},
        calls: this.wasm?.callCount ?? 0
      }
    }
  }

  capture(): SandboxCaptureResult {
    try {
      const wasm = this.requireWasm()
      this.beginOperation()
      const wasmState =
        wasm.hasExport('plugin_state_ptr') && wasm.hasExport('plugin_state_len') ? wasm.readState() : new Uint8Array(0)
      return { ok: true, wasmState }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), wasmState: new Uint8Array(0) }
    }
  }

  restore(request: SandboxRestoreRequest): SandboxRestoreResult {
    try {
      const wasm = this.requireWasm()
      this.beginOperation()
      if (request.wasmState.length > 0) {
        if (!wasm.hasExport('plugin_load')) throw new Error('插件未导出 plugin_load')
        wasm.loadState(request.wasmState)
      }
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  private requireWasm(): WasmPluginInstance {
    if (!this.wasm) throw new Error('插件未加载')
    return this.wasm
  }

  private snapshot(request: { stock: Record<string, number>; state: Record<string, string> }): void {
    this.stock.clear()
    for (const [id, value] of Object.entries(request.stock)) {
      if (typeof value === 'number' && Number.isFinite(value)) this.stock.set(id, value)
    }
    this.state.clear()
    for (const [key, value] of Object.entries(request.state)) {
      if (typeof value === 'string') this.state.set(key, value)
    }
  }

  private beginOperation(): void {
    this.wasm?.beginOperation()
    this.journal.clear()
    this.spent = 0
    this.logs = []
    this.events = []
  }

  private result(ok: boolean, error?: unknown): SandboxMutationResult {
    return {
      ok,
      error: error ? (error instanceof Error ? error.message : String(error)) : undefined,
      journal: [...this.journal.values()],
      state: Object.fromEntries(this.state),
      logs: [...this.logs],
      events: [...this.events],
      calls: this.wasm?.callCount ?? 0,
      wasmState: ok ? this.readWasmState() : undefined
    }
  }

  private readWasmState(): Uint8Array | undefined {
    try {
      const wasm = this.wasm
      if (!wasm || !wasm.hasExport('plugin_state_ptr') || !wasm.hasExport('plugin_state_len')) return new Uint8Array(0)
      return wasm.readState()
    } catch {
      return undefined
    }
  }

  private bindings(): PluginHostBindings {
    const canInventory = () => Boolean(this.limits)
    const limit = () => this.limits!
    const canState = () => Boolean(this.limits)
    const stateBytes = (next: Map<string, string>): number => {
      let total = 0
      for (const [key, value] of next)
        total += this.encoder.encode(key).byteLength + this.encoder.encode(value).byteLength
      return total
    }
    const assertState = (key: string, value: string): void => {
      if (key.length > 128 || value.length > 2048) throw new Error('插件状态键值超限')
      const next = new Map(this.state)
      next.set(key, value)
      if (next.size > limit().maxStateKeys) throw new Error(`插件状态 key 数量超过上限 ${limit().maxStateKeys}`)
      if (stateBytes(next) > limit().maxStateBytes) throw new Error(`插件状态总量超过上限 ${limit().maxStateBytes}`)
    }
    return {
      log: message => {
        if (this.logs.length >= 20) this.logs.shift()
        this.logs.push(message.slice(0, 200))
      },
      getState: key => (canState() ? this.state.get(key) : undefined),
      setState: (key, value) => {
        if (!canState()) throw new Error('插件未声明 storage 能力')
        assertState(key, value)
        this.state.set(key, value)
      },
      inventoryGet: itemId => {
        if (!canInventory() || !this.allowedItems.has(itemId)) return 0
        return this.stock.get(itemId) ?? 0
      },
      inventoryAdd: (itemId, amount) => {
        if (!canInventory() || !this.allowedItems.has(itemId)) return
        if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return
        if (this.spent + amount > limit().maxInventoryWritePerTick) {
          throw new Error(`插件库存写入超过单 tick 上限 ${limit().maxInventoryWritePerTick}`)
        }
        this.spent += amount
        const before = this.journal.get(itemId)?.before ?? this.stock.get(itemId) ?? 0
        const after = (this.stock.get(itemId) ?? 0) + amount
        this.stock.set(itemId, after)
        this.journal.set(itemId, { itemId, before, after })
      },
      inventoryRemove: (itemId, amount) => {
        if (!canInventory() || !this.allowedItems.has(itemId)) return false
        if (!Number.isFinite(amount) || amount <= 0) return false
        const current = this.stock.get(itemId) ?? 0
        if (current < amount) return false
        const before = this.journal.get(itemId)?.before ?? current
        const after = current - amount
        this.stock.set(itemId, after)
        this.journal.set(itemId, { itemId, before, after })
        return true
      },
      rngU32: () => {
        this.rngCounter = (this.rngCounter + 1) >>> 0
        return xorshift32(hashText(`${this.pluginId}:${this.tick}:${this.rngCounter}`))
      },
      emit: event => {
        if (this.events.length >= 50) this.events.shift()
        this.events.push(event.slice(0, 200))
      }
    }
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

export function handleSandboxRequest(runtime: SandboxRuntime, request: AnyRequest): unknown {
  switch (request.op) {
    case 'load':
      return runtime.load(request.payload)
    case 'prepare':
      return runtime.prepare(request.payload)
    case 'recipe':
      return runtime.recipe(request.payload)
    case 'command':
      return runtime.command(request.payload)
    case 'ui':
      return runtime.ui(request.payload)
    case 'capture':
      return runtime.capture()
    case 'restore':
      return runtime.restore(request.payload)
    default:
      return { ok: false, error: `未知 Worker 操作：${String((request as { op?: unknown }).op)}` }
  }
}

type AnyRequest = import('./protocol').AnySandboxRequest
