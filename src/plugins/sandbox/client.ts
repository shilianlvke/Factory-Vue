/** 可终止 Worker 的通用客户端；浏览器与 Node 只负责提供各自的 Worker 工厂。 */
import type {
  SandboxCaptureResult,
  SandboxCommandRequest,
  SandboxCommandResult,
  SandboxLoadRequest,
  SandboxLoadResult,
  SandboxMutationResult,
  SandboxOperation,
  SandboxOperationMap,
  SandboxPrepareRequest,
  SandboxPrepareResult,
  SandboxRecipeRequest,
  SandboxRestoreRequest,
  SandboxRestoreResult,
  SandboxUiRequest,
  SandboxUiResult
} from './protocol'

export interface WorkerPort {
  postMessage(message: unknown): void
  terminate(): void
  onMessage(listener: (message: unknown) => void): void
  onError(listener: (error: Error) => void): void
}

export interface PluginSandbox {
  load(request: SandboxLoadRequest): Promise<SandboxLoadResult>
  prepare(request: SandboxPrepareRequest): Promise<SandboxPrepareResult>
  recipe(request: SandboxRecipeRequest): Promise<SandboxMutationResult>
  command(request: SandboxCommandRequest): Promise<SandboxCommandResult>
  ui(request: SandboxUiRequest): Promise<SandboxUiResult>
  capture(): Promise<SandboxCaptureResult>
  restore(request: SandboxRestoreRequest): Promise<SandboxRestoreResult>
  dispose(): void
}

export class PluginSandboxTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PluginSandboxTimeoutError'
  }
}

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class SandboxClient implements PluginSandbox {
  private readonly worker: WorkerPort
  private readonly pending = new Map<number, PendingRequest>()
  private nextId = 1
  private closed = false
  private terminated = false

  constructor(factory: () => WorkerPort) {
    this.worker = factory()
    this.worker.onMessage(message => this.handleMessage(message))
    this.worker.onError(error => this.failAll(error))
  }

  get isTerminated(): boolean {
    return this.terminated
  }

  load(request: SandboxLoadRequest): Promise<SandboxLoadResult> {
    return this.request('load', request, Math.max(50, request.limits.loadTimeoutMs))
  }

  prepare(request: SandboxPrepareRequest): Promise<SandboxPrepareResult> {
    return this.request('prepare', request, this.operationTimeout())
  }

  recipe(request: SandboxRecipeRequest): Promise<SandboxMutationResult> {
    return this.request('recipe', request, this.operationTimeout())
  }

  command(request: SandboxCommandRequest): Promise<SandboxCommandResult> {
    return this.request('command', request, this.operationTimeout())
  }

  ui(request: SandboxUiRequest): Promise<SandboxUiResult> {
    return this.request('ui', request, this.operationTimeout())
  }

  capture(): Promise<SandboxCaptureResult> {
    return this.request('capture', {}, this.operationTimeout())
  }

  restore(request: SandboxRestoreRequest): Promise<SandboxRestoreResult> {
    return this.request('restore', request, this.operationTimeout())
  }

  dispose(): void {
    if (this.closed) return
    this.closed = true
    this.failAll(new Error('插件 Worker 已关闭'))
    this.worker.terminate()
  }

  private operationTimeout(): number {
    // 100ms 是“主线程可感知卡顿”的硬阈值；插件内部 4/16ms 的软预算仍由 WASM 宿主检查。
    return 100
  }

  private request<K extends SandboxOperation>(
    op: K,
    payload: unknown,
    timeoutMs: number
  ): Promise<SandboxOperationMap[K]['result']> {
    if (this.closed || this.terminated) return Promise.reject(new PluginSandboxTimeoutError('插件 Worker 已终止'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.terminate(`插件 Worker 操作超时（${op} > ${timeoutMs}ms），已硬终止`)
        reject(new PluginSandboxTimeoutError(`插件 Worker 操作超时（${op} > ${timeoutMs}ms），已硬终止`))
      }, timeoutMs)
      this.pending.set(id, { resolve: value => resolve(value as SandboxOperationMap[K]['result']), reject, timer })
      try {
        this.worker.postMessage({ id, op, payload })
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  private handleMessage(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return
    const message = raw as { id?: unknown; ok?: unknown; result?: unknown; error?: unknown }
    if (typeof message.id !== 'number') return
    const pending = this.pending.get(message.id)
    if (!pending) return
    clearTimeout(pending.timer)
    this.pending.delete(message.id)
    if (message.ok === false) {
      pending.reject(new Error(typeof message.error === 'string' ? message.error : '插件 Worker 操作失败'))
      return
    }
    pending.resolve(message.result)
  }

  private terminate(reason: string): void {
    if (this.terminated) return
    this.terminated = true
    this.worker.terminate()
    this.failAll(new PluginSandboxTimeoutError(reason))
  }

  private failAll(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer)
      pending.reject(error)
      this.pending.delete(id)
    }
  }
}
