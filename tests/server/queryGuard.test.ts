import { describe, expect, it } from 'vitest'
import { QueryGuard } from '../../server/access/queryGuard'
import { Room } from '../../server/room'
import { createState } from '../../server/state'
import { ServerConfigStore } from '../../server/config'

describe('query guard', () => {
  it('同账号超过突发预算后拒绝，并按 refill 给出重试时间', () => {
    const guard = new QueryGuard()
    const now = 1_000
    for (let index = 0; index < 30; index += 1) {
      expect(guard.check('homeworld.candidates', 'account-a', '1.1.1.1', now).ok).toBe(true)
    }
    const blocked = guard.check('homeworld.candidates', 'account-a', '1.1.1.1', now)
    expect(blocked.ok).toBe(false)
    expect(blocked.retryAfterMs).toBe(2_000)
    expect(guard.check('homeworld.candidates', 'account-a', '1.1.1.1', now + 2_000).ok).toBe(true)
    expect(guard.check('homeworld.candidates', 'account-a', '1.1.1.1', now + 2_000).ok).toBe(false)
  })

  it('同 IP 的多账号共享 IP 桶', () => {
    const guard = new QueryGuard()
    for (let index = 0; index < 30; index += 1) {
      expect(guard.check('homeworld.candidates', `account-${index}`, '1.1.1.1', 1_000).ok).toBe(true)
    }
    expect(guard.check('homeworld.candidates', 'account-new', '1.1.1.1', 1_000).ok).toBe(false)
    expect(guard.check('homeworld.candidates', 'account-new', '2.2.2.2', 1_000).ok).toBe(true)
  })

  it('敏感查询突发 3 次，随后每秒恢复一次', () => {
    const guard = new QueryGuard()
    for (let index = 0; index < 3; index += 1) {
      expect(guard.check('invite.resolve', 'account-a', '1.1.1.1', 1_000).ok).toBe(true)
    }
    expect(guard.check('invite.resolve', 'account-a', '1.1.1.1', 1_000)).toEqual({ ok: false, retryAfterMs: 1_000 })
    expect(guard.check('invite.resolve', 'account-a', '1.1.1.1', 2_000).ok).toBe(true)
  })

  it('连续 10 次失败冷却 15 分钟，账号与 IP 双键都生效', () => {
    const guard = new QueryGuard()
    for (let index = 0; index < 9; index += 1) {
      expect(guard.fail('invite.resolve', 'account-a', '1.1.1.1', 10_000 + index).ok).toBe(true)
    }
    expect(guard.fail('invite.resolve', 'account-a', '1.1.1.1', 10_010)).toEqual({
      ok: false,
      retryAfterMs: 15 * 60_000
    })
    expect(guard.check('invite.resolve', 'account-a', '2.2.2.2', 10_011).ok).toBe(false)
    expect(guard.check('invite.resolve', 'account-b', '1.1.1.1', 10_011).ok).toBe(false)
    expect(guard.check('invite.resolve', 'account-b', '2.2.2.2', 10_011).ok).toBe(true)
    expect(guard.check('invite.resolve', 'account-a', '2.2.2.2', 10_010 + 15 * 60_000).ok).toBe(true)
  })

  it('成功清零连续失败，普通请求不会跨动作共享失败次数', () => {
    const guard = new QueryGuard()
    for (let index = 0; index < 9; index += 1) guard.fail('visit.resolve', 'account-a', '1.1.1.1', 1_000 + index)
    guard.succeed('visit.resolve', 'account-a', '1.1.1.1')
    for (let index = 0; index < 9; index += 1) {
      expect(guard.fail('visit.resolve', 'account-a', '1.1.1.1', 2_000 + index).ok).toBe(true)
    }
    expect(guard.check('site.self', 'account-a', '1.1.1.1', 3_000).ok).toBe(true)
  })

  it('失败与限流审计只写来源和凭证哈希', () => {
    const events: Array<{ type: string; detail?: string }> = []
    const room = new Room(createState({ universeId: 'origin' }), {
      config: new ServerConfigStore({}),
      audit: event => events.push(event)
    })
    for (let index = 0; index < 9; index += 1) {
      expect(room.recordAccessResult(
        'invite.resolve', 'account-a', '203.0.113.8', 'failure', 'INVITE_INVALID', 'ABCD-EFGH-JKLM'
      ).ok).toBe(true)
    }
    expect(room.recordAccessResult(
      'invite.resolve', 'account-a', '203.0.113.8', 'failure', 'INVITE_INVALID', 'ABCD-EFGH-JKLM'
    ).ok).toBe(false)
    expect(events.at(-1)?.type).toBe('rate.limited')
    const serialized = JSON.stringify(events)
    expect(serialized).not.toContain('203.0.113.8')
    expect(serialized).not.toContain('ABCD-EFGH-JKLM')
    expect(events[0]?.detail).toContain('action=invite.resolve')
    expect(events[0]?.detail).toContain('universe=origin')
    expect(events[0]?.detail).toMatch(/ip=[0-9a-f]{16}/)
    expect(events[0]?.detail).toMatch(/target=[0-9a-f]{16}/)
  })
})
