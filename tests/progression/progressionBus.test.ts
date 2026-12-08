import { describe, expect, it } from 'vitest'
import { createFactoryAccount } from '@/logic/factory/account'
import { progressionBus } from '@/logic/progression/bus'
import { progressionOf } from '@/logic/progression/state'

describe('progression fact bus', () => {
  it('converges tick snapshots into counters', () => {
    const account = createFactoryAccount()
    account.cycle.launchCount = 5
    account.cycle.cycle = 3
    account.wave.clearCounts = { 4: 2 }
    progressionBus.emit({ type: 'factory.snapshot', account })
    const counters = progressionOf(account).achievements.counters
    expect(counters['launch.count']).toBe(5)
    expect(counters['cycle.max']).toBe(3)
    expect(counters['wave.clear.4']).toBe(2)
  })

  it('records launch and settled wave facts', () => {
    const account = createFactoryAccount()
    progressionBus.emit({ type: 'factory.launch', account, launches: 2, buildings: 10 })
    account.wave.clearCounts = { 7: 1 }
    progressionBus.emit({ type: 'wave.settled', account, wave: 7, won: true })
    const state = progressionOf(account)
    expect(state.achievements.flags.firstLaunch).toBe(true)
    expect(state.achievements.counters['launch.count']).toBe(2)
    expect(state.achievements.counters['wave.clear.7']).toBe(1)
  })

  it('isolates subscriber failures from the producer', () => {
    const unsubscribe = progressionBus.on(() => {
      throw new Error('boom')
    })
    expect(() => progressionBus.emit({ type: 'factory.snapshot', account: createFactoryAccount() })).not.toThrow()
    unsubscribe()
  })
})
