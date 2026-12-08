import type { FactoryAccount } from '@/types/factory'
import type { ProgressionFact } from './bus'
import { progressionBus } from './bus'
import { progressionOf } from './state'

/**
 * 进度事实订阅者：把 tick 内的瞬时事件收敛成稳定的计数器/标志。
 * 成就算法的判定仍在 rules/achievements，这里只负责事实归一化。
 */
export class ProgressionService {
  private started = false
  private unsubscribe?: () => void
  private readonly bus: typeof progressionBus

  constructor(bus = progressionBus) {
    this.bus = bus
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.unsubscribe = this.bus.on(fact => this.capture(fact))
  }

  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.started = false
  }

  private capture(fact: ProgressionFact): void {
    if (fact.type === 'factory.launch') {
      const account = fact.account as FactoryAccount
      const state = progressionOf(account)
      state.achievements.flags.firstLaunch = true
      state.achievements.counters['launch.count'] = Math.max(
        state.achievements.counters['launch.count'] ?? 0,
        fact.launches
      )
      state.revision += 1
      return
    }

    if (fact.type === 'wave.settled') {
      if (!fact.won) return
      const state = progressionOf(fact.account as FactoryAccount)
      const key = `wave.clear.${fact.wave}`
      const account = fact.account as FactoryAccount
      state.achievements.counters[key] = Math.max(
        state.achievements.counters[key] ?? 0,
        account.wave.clearCounts[fact.wave] ?? 0
      )
      state.revision += 1
      return
    }

    if (fact.type !== 'factory.snapshot') return
    const account = fact.account as FactoryAccount
    const state = progressionOf(account)
    const counters = state.achievements.counters
    counters['launch.count'] = Math.max(counters['launch.count'] ?? 0, account.cycle.launchCount)
    counters['cycle.max'] = Math.max(counters['cycle.max'] ?? 0, account.cycle.cycle)
    counters['outpost.max'] = Math.max(counters['outpost.max'] ?? 0, account.outposts.length)
    for (const [wave, count] of Object.entries(account.wave.clearCounts)) {
      counters[`wave.clear.${wave}`] = Math.max(counters[`wave.clear.${wave}`] ?? 0, count)
    }
  }
}

export const progressionService = new ProgressionService()
