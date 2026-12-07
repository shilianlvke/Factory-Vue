import { parentPort } from 'node:worker_threads'
import { SandboxRuntime, handleSandboxRequest } from '@/plugins/sandbox/workerRuntime'
import type { AnySandboxRequest } from '@/plugins/sandbox/protocol'

const runtime = new SandboxRuntime()
if (!parentPort) throw new Error('plugin worker 缺少 parentPort')

parentPort.on('message', async (request: AnySandboxRequest) => {
  if (!request || typeof request.id !== 'number') return
  try {
    const result = await handleSandboxRequest(runtime, request)
    parentPort!.postMessage({ id: request.id, ok: true, result })
  } catch (error) {
    parentPort!.postMessage({
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    })
  }
})
