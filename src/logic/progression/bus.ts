/**
 * 进度系统的同步事实总线。
 *
 * 设计约束：
 * - 只做同进程、同步派发，不排队、不持久化、不跨 tick；
 * - 订阅者只能修改当前账户的进度镜像，不能反向改工厂/波次状态；
 * - 任何订阅者异常都不得中断 tick（调用方依次 try/catch）。
 */
export type ProgressionFact =
  | { type: 'factory.snapshot'; account: unknown }
  | { type: 'factory.launch'; account: unknown; launches: number; buildings: number }
  | { type: 'wave.settled'; account: unknown; wave: number; won: boolean }
  | { type: 'quest.claimed'; account: unknown; questId: string }
  | { type: 'quest.skipped'; account: unknown; questId: string }

type Handler = (fact: ProgressionFact) => void

export class ProgressionFactBus {
  private handlers = new Set<Handler>()

  on(handler: Handler): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  emit(fact: ProgressionFact): void {
    for (const handler of this.handlers) {
      try {
        handler(fact)
      } catch (error) {
        console.error('[progression] 事实订阅者失败', fact.type, error)
      }
    }
  }

  clear(): void {
    this.handlers.clear()
  }
}

export const progressionBus = new ProgressionFactBus()
