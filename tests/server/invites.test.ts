import { describe, expect, it } from 'vitest'
import {
  applyInviteReward,
  consumeInvite,
  createInvite,
  findInvite,
  INVITE_REWARD_CREDIT,
  inviteStatusOf,
  normalizeInviteRecords,
  resolveInvite,
  revokeInvite,
  type InviteRecord
} from '../../server/invites/service'
import { createShortCode } from '@/core/shortCode'
import { initializePlayer } from '@/logic/playerBootstrap'
import { ServerConfigStore } from '../../server/config'
import { Room } from '../../server/room'
import { createState, parseState, serializeState } from '../../server/state'

const base = {
  inviterId: 'account-a',
  universeId: 'origin',
  regionCode: '240e',
  galaxyId: 0x19e2n,
  systemId: 0xd34f56n,
  now: 1_000
}

const create = (seed: string, extra: Partial<Parameters<typeof createInvite>[1]> = {}): InviteRecord => {
  const records: InviteRecord[] = []
  const record = createInvite(records, { ...base, codeSeed: seed, ...extra })
  records.push(record)
  return record
}

describe('invite codec', () => {
  it('生成 4-4-4 显示码，且 inviteId 为短码数据段', () => {
    const record = create('invite-a')
    expect(record.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(record.inviteId).toBe(record.code.replace(/-/g, '').slice(0, 11))
    expect(record.status).toBe('active')
  })

  it('同一码重复生成会换码，不覆盖已有记录', () => {
    const records: InviteRecord[] = []
    const first = createInvite(records, { ...base, codeSeed: 'same' })
    records.push(first)
    const second = createInvite(records, { ...base, codeSeed: 'same' })
    expect(second.code).not.toBe(first.code)
  })
})

describe('invite reward', () => {
  it('每次成功邀请增加 200 万交易币', () => {
    expect(INVITE_REWARD_CREDIT).toBe(2_000_000)
    expect(applyInviteReward(0)).toBe(2_000_000)
    expect(applyInviteReward(2_000_000)).toBe(4_000_000)
  })

  it('金额按两位小数收口，不引入浮点尾差', () => {
    expect(applyInviteReward(0.1)).toBe(2_000_000.1)
    expect(applyInviteReward(12.34)).toBe(2_000_012.34)
  })

  it('直接记入邀请人交易币并写审计', () => {
    const state = createState({ universeId: 'origin' })
    state.accounts.inviter = {
      id: 'inviter',
      name: 'Inviter',
      locale: 'zh-CN',
      createdAt: 0,
      lastSeenAt: 0
    }
    state.players.inviter = initializePlayer('inviter', 'Inviter')
    const events: Array<{ type: string }> = []
    const room = new Room(state, {
      config: new ServerConfigStore({}),
      audit: event => events.push(event)
    })
    const grant = (
      room as unknown as { grantInviteReward(record: Pick<InviteRecord, 'inviterId' | 'code'>, inviteeId: string): void }
    ).grantInviteReward.bind(room)
    grant({ inviterId: 'inviter', code: 'ABCD-EFGH-JKLM' }, 'invitee')
    expect(state.players.inviter!.factory.market.credit).toBe(INVITE_REWARD_CREDIT)
    expect(events.some(event => event.type === 'invite.rewarded')).toBe(true)
  })
})

describe('invite resolve', () => {
  it('同区同宇宙返回邀请作用域', () => {
    const record = create('invite-b')
    const result = resolveInvite([record], {
      code: record.code,
      universeId: 'origin',
      regionCode: '240e',
      now: 2_000
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.scope).toBe('invite')
      expect(result.record.code).toBe(record.code)
    }
  })

  it('跨区/跨宇宙只返回恒星系作用域', () => {
    const record = create('invite-c')
    const crossRegion = resolveInvite([record], {
      code: record.code,
      universeId: 'origin',
      regionCode: '2a00',
      now: 2_000
    })
    expect(crossRegion.ok).toBe(true)
    if (crossRegion.ok) {
      expect(crossRegion.scope).toBe('system')
      expect(crossRegion.reason).toBe('INVITE_REGION_MISMATCH')
    }
    const crossUniverse = resolveInvite([record], {
      code: record.code,
      universeId: 'other',
      regionCode: '240e',
      now: 2_000
    })
    expect(crossUniverse.ok).toBe(true)
    if (crossUniverse.ok) expect(crossUniverse.reason).toBe('INVITE_UNIVERSE_MISMATCH')
  })

  it('过期、撤销、耗尽统一拒绝', () => {
    const expired = create('invite-d')
    expired.expiresAt = 5_000
    expect(resolveInvite([expired], {
      code: expired.code,
      universeId: 'origin',
      regionCode: '240e',
      now: 10_000
    })).toEqual({ ok: false, error: 'INVITE_INVALID' })

    const revoked = create('invite-e', { now: Date.now() })
    revokeInvite(revoked)
    expect(inviteStatusOf(revoked)).toBe('revoked')

    const exhausted = create('invite-f', { maxUses: 1, now: Date.now() })
    expect(consumeInvite(exhausted)).toBe(true)
    expect(inviteStatusOf(exhausted)).toBe('exhausted')
    expect(consumeInvite(exhausted)).toBe(false)
    expect(resolveInvite([exhausted], {
      code: exhausted.code,
      universeId: 'origin',
      regionCode: '240e'
    })).toEqual({ ok: false, error: 'INVITE_INVALID' })
  })

  it('非法格式与不存在都返回 INVITE_INVALID', () => {
    expect(resolveInvite([], { code: 'BAD', universeId: 'origin', regionCode: '240e' })).toEqual({
      ok: false,
      error: 'INVITE_INVALID'
    })
  })
})

describe('invite persistence', () => {
  it('规范化保留有效记录并丢弃坏码', () => {
    const record = create('invite-g')
    const good = createShortCode('invite-g')
    const normalized = normalizeInviteRecords([
      record,
      { ...record, inviteId: '00000000000', code: good },
      { ...record, code: 'BAD' },
      null
    ])
    expect(normalized).toHaveLength(1)
    expect(normalized[0]!.code).toBe(record.code)
    expect(findInvite(normalized, record.code)?.inviteId).toBe(record.inviteId)
  })

  it('随世界状态序列化后可恢复', () => {
    const record = create('invite-h')
    const state = createState({})
    state.invites = [record]
    const parsed = parseState(serializeState(state))
    expect(parsed?.invites).toHaveLength(1)
    expect(parsed?.invites?.[0]?.code).toBe(record.code)
  })
})