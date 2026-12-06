import { Worker } from 'node:worker_threads'
import { SandboxClient, type PluginSandbox, type WorkerPort } from '@/plugins/sandbox/client'

class NodeWorkerPort implements WorkerPort {
  private readonly worker: Worker

  constructor() {
    this.worker = new Worker(new URL('./plugin-worker.js', import.meta.url))
  }

  postMessage(message: unknown): void {
    this.worker.postMessage(message)
  }

  terminate(): void {
    void this.worker.terminate()
  }

  onMessage(listener: (message: unknown) => void): void {
    this.worker.on('message', message => listener(message))
  }

  onError(listener: (error: Error) => void): void {
    this.worker.on('error', error => listener(error))
    this.worker.on('exit', code => {
      if (code !== 0) listener(new Error(`插件 Worker 退出：${code}`))
    })
  }
}

export function createNodeSandbox(): PluginSandbox {
  return new SandboxClient(() => new NodeWorkerPort())
}
