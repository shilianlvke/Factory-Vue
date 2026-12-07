/**
 * 最小 WASM 宿主。
 *
 * 只暴露 ABI 白名单里的 host imports，不提供 WASI、网络、文件或 DOM。
 * 同一份实现被浏览器与 Node 复用，保证两端调用结果一致。
 */
import {
  DEFAULT_PLUGIN_LIMITS,
  MAX_PLUGIN_STATE_BYTES,
  MAX_PLUGIN_UI_BYTES,
  MAX_PLUGIN_WASM_BYTES,
  type PluginHostLimits
} from './schema'

const HOST_IMPORTS = new Set([
  'host_log',
  'host_state_get',
  'host_state_set',
  'host_inventory_get',
  'host_inventory_add',
  'host_inventory_remove',
  'host_rng_u32',
  'host_emit'
])

export interface PluginHostBindings {
  log(message: string): void
  getState(key: string): string | undefined
  setState(key: string, value: string): void
  inventoryGet(itemId: string): number
  inventoryAdd(itemId: string, amount: number): void
  inventoryRemove(itemId: string, amount: number): boolean
  rngU32(): number
  emit(event: string): void
}

export interface WasmCallResult {
  value: number
  ms: number
}

interface LogBudget {
  count: number
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

function requireExport(exports: WebAssembly.Exports, name: string): WebAssembly.ExportValue {
  const value = exports[name]
  if (value === undefined) throw new Error(`WASM 缺少导出：${name}`)
  return value
}

function requireFunction(exports: WebAssembly.Exports, name: string): CallableFunction {
  const value = requireExport(exports, name)
  if (typeof value !== 'function') throw new Error(`WASM 导出不是函数：${name}`)
  return value as CallableFunction
}

function requireMemory(exports: WebAssembly.Exports): WebAssembly.Memory {
  const value = requireExport(exports, 'memory')
  if (!(value instanceof WebAssembly.Memory)) throw new Error('WASM 缺少 memory 导出')
  return value
}

export class WasmPluginInstance {
  readonly pluginId: string
  readonly module: WebAssembly.Module
  readonly instance: WebAssembly.Instance
  readonly memory: WebAssembly.Memory
  readonly limits: PluginHostLimits

  private calls = 0
  private phaseElapsedMs = 0
  private disabledReason: string | undefined
  private readonly encoder = new TextEncoder()
  private readonly decoder = new TextDecoder()
  private readonly logBudget: LogBudget

  constructor(
    pluginId: string,
    module: WebAssembly.Module,
    instance: WebAssembly.Instance,
    limits: PluginHostLimits = DEFAULT_PLUGIN_LIMITS,
    logBudget: LogBudget = { count: 0 }
  ) {
    this.pluginId = pluginId
    this.module = module
    this.instance = instance
    this.memory = requireMemory(instance.exports)
    this.limits = limits
    this.logBudget = logBudget
    if (this.memory.buffer.byteLength > limits.maxMemoryBytes) {
      throw new Error(`插件内存 ${this.memory.buffer.byteLength} 超过上限 ${limits.maxMemoryBytes}`)
    }
  }

  get memoryBytes(): number {
    return this.memory.buffer.byteLength
  }

  get callCount(): number {
    return this.calls
  }

  get lastDisabledReason(): string | undefined {
    return this.disabledReason
  }

  beginTick(): void {
    this.beginOperation()
  }

  /** 每次 tick、命令、UI 快照或存档读写前重置本阶段预算。 */
  beginOperation(): void {
    this.calls = 0
    this.phaseElapsedMs = 0
    this.logBudget.count = 0
  }

  hasExport(name: string): boolean {
    return typeof this.instance.exports[name] === 'function'
  }

  callNumber(name: string, args: number[] = []): WasmCallResult {
    if (this.disabledReason) throw new Error(`插件已禁用：${this.disabledReason}`)
    if (this.calls >= this.limits.maxCallsPerTick) {
      this.disable('超过单次操作调用预算')
      throw new Error('插件超过单次操作调用预算')
    }
    const fn = requireFunction(this.instance.exports, name)
    this.calls += 1
    const started = now()
    const value = fn(...args)
    const elapsed = now() - started
    this.phaseElapsedMs += elapsed
    if (this.memory.buffer.byteLength > this.limits.maxMemoryBytes) {
      this.disable(`插件内存 ${this.memory.buffer.byteLength} 超过上限 ${this.limits.maxMemoryBytes}`)
      throw new Error('插件超过内存上限')
    }
    if (elapsed > this.limits.tickBudgetMs) {
      this.disable(`单次调用耗时 ${elapsed.toFixed(2)}ms 超过预算 ${this.limits.tickBudgetMs}ms`)
      throw new Error('插件超过单次调用时间预算')
    }
    if (this.phaseElapsedMs > this.limits.maxOperationMs) {
      this.disable(`单次操作累计耗时 ${this.phaseElapsedMs.toFixed(2)}ms 超过预算 ${this.limits.maxOperationMs}ms`)
      throw new Error('插件超过单次操作总时间预算')
    }
    if (typeof value !== 'number') throw new Error(`WASM 导出 ${name} 未返回数值`)
    return { value, ms: elapsed }
  }

  callOptional(name: string, args: number[] = []): number | undefined {
    if (!this.hasExport(name)) return undefined
    return this.callNumber(name, args).value
  }

  writeInput(text: string): number {
    const bytes = this.encoder.encode(text)
    const ptr = this.callNumber('plugin_input_ptr').value >>> 0
    const cap = this.callNumber('plugin_input_cap').value >>> 0
    if (bytes.length > cap) throw new Error(`插件输入 ${bytes.length} 超过缓冲区 ${cap}`)
    new Uint8Array(this.memory.buffer, ptr, bytes.length).set(bytes)
    return bytes.length
  }

  writeBytes(bytes: Uint8Array): number {
    const ptr = this.callNumber('plugin_input_ptr').value >>> 0
    const cap = this.callNumber('plugin_input_cap').value >>> 0
    if (bytes.length > cap) throw new Error(`插件输入 ${bytes.length} 超过缓冲区 ${cap}`)
    new Uint8Array(this.memory.buffer, ptr, bytes.length).set(bytes)
    return bytes.length
  }

  readOutput(length: number): Uint8Array {
    const max = Math.max(this.limits.maxStateBytes, MAX_PLUGIN_UI_BYTES)
    if (length < 0 || length > max) throw new Error(`插件输出长度非法：${length}`)
    const ptr = this.callNumber('plugin_output_ptr').value >>> 0
    const cap = this.callNumber('plugin_output_cap').value >>> 0
    if (length > cap) throw new Error(`插件输出 ${length} 超过缓冲区 ${cap}`)
    return new Uint8Array(this.memory.buffer, ptr, length).slice()
  }

  readOutputText(length: number): string {
    return this.decoder.decode(this.readOutput(length))
  }

  /** 读取插件导出的原始状态区；用于 pluginData 存档。 */
  readState(): Uint8Array {
    const ptr = this.callNumber('plugin_state_ptr').value >>> 0
    const len = this.callNumber('plugin_state_len').value >>> 0
    if (len > MAX_PLUGIN_STATE_BYTES) throw new Error(`插件状态 ${len} 超过上限`)
    return new Uint8Array(this.memory.buffer, ptr, len).slice()
  }

  loadState(bytes: Uint8Array): void {
    if (bytes.length > MAX_PLUGIN_STATE_BYTES) throw new Error(`插件状态 ${bytes.length} 超过上限`)
    this.writeBytes(bytes)
    this.callNumber('plugin_load', [bytes.length])
  }

  private disable(reason: string): void {
    this.disabledReason = reason
  }
}

export interface InstantiateOptions {
  pluginId: string
  bindings: PluginHostBindings
  limits?: Partial<PluginHostLimits>
}

function readVarUint(bytes: Uint8Array, state: { offset: number }, end: number, bytesLimit: number): number {
  let result = 0
  let shift = 0
  for (let i = 0; i < bytesLimit; i += 1) {
    if (state.offset >= end) throw new Error('WASM 内存段截断')
    const byte = bytes[state.offset++]!
    result += (byte & 0x7f) * 2 ** shift
    if ((byte & 0x80) === 0) return result
    shift += 7
  }
  throw new Error('WASM 变长整数过长')
}

/**
 * 在实例化前读取 memory 段的初始页数与声明最大页数。
 *
 * WebAssembly 会在实例化时先按初始页数分配内存；如果等到构造函数再检查，
 * 恶意模块可以先申请 4 GiB 才被宿主拒绝。声明的最大内存也必须受预算约束，
 * 避免合法初始内存的模块把上限声明得过大。这里只解析标准 memory 段。
 */
function assertInitialMemoryWithinLimit(bytes: Uint8Array, maxBytes: number): void {
  if (!WebAssembly.validate(bytes.buffer as ArrayBuffer)) throw new Error('WASM 二进制无效')
  if (bytes.byteLength < 8) throw new Error('WASM 文件过短')
  let offset = 8
  let sawMemory = false
  while (offset < bytes.byteLength) {
    const sectionId = bytes[offset++]!
    const sizeState = { offset }
    const sectionSize = readVarUint(bytes, sizeState, bytes.byteLength, 5)
    offset = sizeState.offset
    const sectionEnd = offset + sectionSize
    if (sectionEnd > bytes.byteLength) throw new Error('WASM section 截断')
    // start section 会在实例化时同步执行，绕过 tick/加载预算；初始化统一走 plugin_init。
    if (sectionId === 8) throw new Error('插件 WASM 不允许 start section')
    if (sectionId === 5) {
      const state = { offset }
      const count = readVarUint(bytes, state, sectionEnd, 5)
      let totalBytes = 0
      for (let i = 0; i < count; i += 1) {
        sawMemory = true
        const flags = readVarUint(bytes, state, sectionEnd, 5)
        const is64 = (flags & 0x04) !== 0
        const minPages = readVarUint(bytes, state, sectionEnd, is64 ? 10 : 5)
        const minBytes = minPages * 65536
        if (!Number.isSafeInteger(minBytes) || totalBytes + minBytes > maxBytes) {
          throw new Error(`WASM 初始内存超过上限 ${maxBytes}`)
        }
        totalBytes += minBytes
        // 阶段三起必须声明 max：未声明 max 的模块可在运行中无界增长，
        // 仅靠单次调用后的 memoryBytes 检查无法阻止下一次分配。
        if (!(flags & 0x01)) {
          throw new Error('插件 WASM 必须声明线性内存 max 上限')
        }
        const maxPages = readVarUint(bytes, state, sectionEnd, is64 ? 10 : 5)
        const maxBytesDeclared = maxPages * 65536
        if (!Number.isSafeInteger(maxBytesDeclared) || maxBytesDeclared > maxBytes) {
          throw new Error(`WASM 声明最大内存超过上限 ${maxBytes}`)
        }
      }
      if (!sawMemory) throw new Error('插件 WASM 缺少线性内存')
      return
    }
    offset = sectionEnd
  }
  if (!sawMemory) throw new Error('插件 WASM 缺少线性内存')
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise
  void promise.catch(() => undefined)
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

export async function instantiateWasmPlugin(
  bytes: ArrayBuffer,
  options: InstantiateOptions
): Promise<WasmPluginInstance> {
  const limits = { ...DEFAULT_PLUGIN_LIMITS, ...(options.limits ?? {}) }
  if (bytes.byteLength > MAX_PLUGIN_WASM_BYTES) throw new Error('WASM 文件过大')
  assertInitialMemoryWithinLimit(new Uint8Array(bytes), limits.maxMemoryBytes)
  const module = await withTimeout(WebAssembly.compile(bytes), limits.loadTimeoutMs, 'WASM 编译超时')
  const imports = WebAssembly.Module.imports(module)
  for (const entry of imports) {
    if (entry.module !== 'env' || !HOST_IMPORTS.has(entry.name)) {
      throw new Error(`插件请求了未授权 import：${entry.module}.${entry.name}`)
    }
    if (entry.kind !== 'function') throw new Error(`插件 import 类型不受支持：${entry.name}`)
  }
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const logBudget: LogBudget = { count: 0 }
  let memory: WebAssembly.Memory | null = null

  const importsObject: WebAssembly.Imports = {
    env: {
      host_log: (ptr: number, len: number): void => {
        if (logBudget.count >= limits.maxLogsPerTick || !memory) return
        logBudget.count += 1
        try {
          options.bindings.log(decoder.decode(new Uint8Array(memory.buffer, ptr, len)))
        } catch {
          // 日志失败不影响模拟
        }
      },
      host_state_get: (keyPtr: number, keyLen: number, outPtr: number, outCap: number): number => {
        if (!memory) return -1
        const key = decoder.decode(new Uint8Array(memory.buffer, keyPtr, keyLen))
        const value = options.bindings.getState(key)
        if (value === undefined) return -1
        const encoded = encoder.encode(value)
        if (encoded.length > outCap) return -2
        new Uint8Array(memory.buffer, outPtr, encoded.length).set(encoded)
        return encoded.length
      },
      host_state_set: (keyPtr: number, keyLen: number, valuePtr: number, valueLen: number): void => {
        if (!memory) return
        const key = decoder.decode(new Uint8Array(memory.buffer, keyPtr, keyLen))
        const value = decoder.decode(new Uint8Array(memory.buffer, valuePtr, valueLen))
        options.bindings.setState(key, value)
      },
      host_inventory_get: (itemPtr: number, itemLen: number): number => {
        if (!memory) return 0
        return options.bindings.inventoryGet(decoder.decode(new Uint8Array(memory.buffer, itemPtr, itemLen)))
      },
      host_inventory_add: (itemPtr: number, itemLen: number, amount: number): void => {
        if (!memory) return
        options.bindings.inventoryAdd(decoder.decode(new Uint8Array(memory.buffer, itemPtr, itemLen)), amount)
      },
      host_inventory_remove: (itemPtr: number, itemLen: number, amount: number): number => {
        if (!memory) return 0
        return options.bindings.inventoryRemove(decoder.decode(new Uint8Array(memory.buffer, itemPtr, itemLen)), amount)
          ? 1
          : 0
      },
      host_rng_u32: (): number => options.bindings.rngU32() >>> 0,
      host_emit: (eventPtr: number, eventLen: number): void => {
        if (!memory) return
        options.bindings.emit(decoder.decode(new Uint8Array(memory.buffer, eventPtr, eventLen)))
      }
    }
  }

  const instance = await withTimeout(
    WebAssembly.instantiate(module, importsObject),
    limits.loadTimeoutMs,
    'WASM 实例化超时'
  )
  memory = requireMemory(instance.exports)
  return new WasmPluginInstance(options.pluginId, module, instance, limits, logBudget)
}
