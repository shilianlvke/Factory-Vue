import { SandboxClient, type PluginSandbox, type WorkerPort } from './client'

class BrowserWorkerPort implements WorkerPort {
  private readonly worker: Worker

  constructor() {
    this.worker = new Worker(new URL('./browserWorker.ts', import.meta.url), { type: 'module' })
  }

  postMessage(message: unknown): void {
    this.worker.postMessage(message)
  }

  terminate(): void {
    this.worker.terminate()
  }

  onMessage(listener: (message: unknown) => void): void {
    this.worker.onmessage = event => listener(event.data)
  }

  onError(listener: (error: Error) => void): void {
    this.worker.onerror = event => listener(new Error(event.message || '插件 Worker 崩溃'))
  }
}

export function createBrowserSandbox(): PluginSandbox {
  return new SandboxClient(() => new BrowserWorkerPort())
}
