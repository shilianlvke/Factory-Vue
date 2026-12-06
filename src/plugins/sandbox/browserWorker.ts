import { SandboxRuntime, handleSandboxRequest } from './workerRuntime'
import type { AnySandboxRequest } from './protocol'

const runtime = new SandboxRuntime()

self.onmessage = async (event: MessageEvent<AnySandboxRequest>) => {
  const request = event.data
  if (!request || typeof request.id !== 'number') return
  try {
    const result = await handleSandboxRequest(runtime, request)
    self.postMessage({ id: request.id, ok: true, result })
  } catch (error) {
    self.postMessage({ id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}
