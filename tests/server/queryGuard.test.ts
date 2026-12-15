import { describe, expect, it } from 'vitest'
import { QueryGuard } from '../../server/access/queryGuard'

describe('query guard', () => {
  it('同账号超过窗口上限后拒绝并给出重试时间', () => {
    const guard = new QueryGuard()
    const now = 1_000
    for (let index = 0; index < 30; index += 1) {
      expect(guard.check('homeworld.candidates', 'account-a', '1.1.1.1', now).ok).toBe(true)
    }
    const blocked = guard.check('homeworld.candidates', 'account-a', '1.1.1.1', now)
    expect(blocked.ok).toBe(false)
    expect(blocked.retryAfterMs).toBe(60_000)
  })

  it('同 IP 的多账号共享 IP 桶', () => {
    const guard = new QueryGuard()
    for (let index = 0; index < 30; index += 1) {
      expect(guard.check('homeworld.candidates', `account-${index}`, '1.1.1.1', 1_000).ok).toBe(true)
    }
    expect(guard.check('homeworld.candidates', 'account-new', '1.1.1.1', 1_000).ok).toBe(false)
    expect(guard.check('homeworld.candidates', 'account-new', '2.2.2.2', 1_000).ok).toBe(true)
  })

  it('窗口结束后恢复', () => {
    const guard = new QueryGuard()
    for (let index = 0; index < 30; index += 1) {
      guard.check('homeworld.candidates', 'account-a', '1.1.1.1', 1_000)
    }
    expect(guard.check('homeworld.candidates', 'account-a', '1.1.1.1', 60_999).ok).toBe(false)
    expect(guard.check('homeworld.candidates', 'account-a', '1.1.1.1', 61_000).ok).toBe(true)
  })
})