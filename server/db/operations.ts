/** 同一宇宙串行处理业务，提交后再发送当前操作的回执和广播。 */
import { AsyncLocalStorage } from 'node:async_hooks'

interface Operation {
  passwordChanges: Map<string, { hash: string; salt: string }>
  backups: import('./backups').BackupRecord[]
  audit: import('./backups').AuditRecord[]
  trades: import('./market').Trade[]
  completed?: boolean
  write: boolean
  publish: Array<() => void>
  rollback: Array<() => void>
}
const active = new AsyncLocalStorage<Operation>()
export const operation = () => active.getStore()

/** 同步领域代码只登记写入，外层请求等待提交。 */
export function requestSave(): boolean {
  const operation = active.getStore()
  if (!operation) return false
  operation.write = true
  return true
}

/** 内存测试没有数据库事务，直接发送。 */
export function afterCommit(send: () => void) {
  const operation = active.getStore()
  if (operation && !operation.completed) operation.publish.push(send)
  else send()
}

/** 不在数据库事务中等待客户端或邮件服务。 */
export function operationQueue(save: () => Promise<void>, stop: (error: unknown) => void) {
  let tail = Promise.resolve()
  let failed = false
  let closing = false
  function run(work: () => Promise<void> | void, write = false) {
    if (closing || failed) return Promise.reject(new Error('宇宙已停止接单'))
    const result = tail.then(async () => {
      if (failed) throw new Error('写入失败，等待重新加载')
      const op: Operation = {
        passwordChanges: new Map(),
        write,
        publish: [],
        trades: [],
        rollback: [],
        backups: [],
        audit: []
      }
      try {
        await active.run(op, async () => {
          await work()
          if (op.write) await save()
        })
      } catch (error) {
        // 内存可能已改变，不允许后续自动保存把失败的操作重新写回。
        failed = true
        for (const undo of op.rollback.reverse()) undo()
        stop(error)
        throw error
      } finally {
        op.passwordChanges.clear()
      }
      op.completed = true
      for (const send of op.publish) send()
    })
    tail = result.catch(() => undefined)
    return result
  }
  async function close() {
    closing = true
    await tail
    if (failed) throw new Error('宇宙写入异常，跳过停服覆盖')
    await save()
  }
  return { run, close }
}
export type OperationQueue = ReturnType<typeof operationQueue>
