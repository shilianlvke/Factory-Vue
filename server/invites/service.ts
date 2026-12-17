/**
 * 邀请码：服务端短引用，锚定邀请人母星所在恒星系。
 *
 * 邀请码只负责定位，不授予邀请人基地权限；状态与使用次数在落位事务内更新。
 */
import { createShortCode, isValidShortCode, normalizeShortCode, shortCodeData } from '@/core/shortCode'

export type InviteStatus = 'active' | 'expired' | 'revoked' | 'exhausted'

export const INVITE_DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const INVITE_LONG_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const INVITE_MAX_USES = [1, 3, 5] as const
/** 每次邀请落位成功后发给邀请人的星际市场交易币；当前暂定 200 万。 */
export const INVITE_REWARD_CREDIT = 2_000_000

/** 把一次邀请奖励计入交易币余额，保持与市场金额一致的两位小数。 */
export const applyInviteReward = (credit: number): number =>
  Math.round((credit + INVITE_REWARD_CREDIT) * 100) / 100

export interface InviteRecord {
  /** 11 位短码数据段；全局唯一。 */
  inviteId: string
  /** 4-4-4 显示码，含校验位。 */
  code: string
  inviterId: string
  universeId: string
  regionCode: string
  galaxyId: string
  systemId: string
  createdAt: number
  expiresAt: number
  maxUses: number
  usedCount: number
  status: InviteStatus
  note?: string
}

export type InviteScopeReason = 'INVITE_UNIVERSE_MISMATCH' | 'INVITE_REGION_MISMATCH'

export type InviteResolution =
  | { ok: true; scope: 'invite'; record: InviteRecord }
  | { ok: true; scope: 'system'; reason: InviteScopeReason; record: InviteRecord }
  | { ok: false; error: 'INVITE_INVALID' }

export interface CreateInviteInput {
  inviterId: string
  universeId: string
  regionCode: string
  galaxyId: bigint
  systemId: bigint
  ttlMs?: number
  maxUses?: number
  note?: string
  now?: number
  /** 测试注入；生产不传。 */
  codeSeed?: string
}

const randomInviteSeed = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}-${Math.random()}`

const compactOf = (code: string): string | null => {
  try {
    return normalizeShortCode(code)
  } catch {
    return null
  }
}

export const inviteStatusOf = (record: InviteRecord, now = Date.now()): InviteStatus => {
  if (record.status === 'revoked') return 'revoked'
  if (now >= record.expiresAt) return 'expired'
  if (record.usedCount >= record.maxUses) return 'exhausted'
  return 'active'
}

export const createInvite = (records: InviteRecord[], input: CreateInviteInput): InviteRecord => {
  const now = input.now ?? Date.now()
  const maxUses = INVITE_MAX_USES.includes((input.maxUses ?? 1) as (typeof INVITE_MAX_USES)[number])
    ? input.maxUses ?? 1
    : 1
  const ttlMs = input.ttlMs === INVITE_LONG_TTL_MS ? INVITE_LONG_TTL_MS : INVITE_DEFAULT_TTL_MS
  const used = new Set(records.map(record => record.inviteId))
  let code = ''
  for (let attempt = 0; attempt < 8; attempt += 1) {
    code = createShortCode(
      input.codeSeed
        ? `${input.codeSeed}:${attempt}`
        : `${input.inviterId}:${input.universeId}:${randomInviteSeed()}:${attempt}`
    )
    if (!used.has(shortCodeData(code))) break
    code = ''
  }
  if (!code) throw new Error('INVITE_CODE_EXHAUSTED')
  const note = input.note?.trim()
  return {
    inviteId: shortCodeData(code),
    code,
    inviterId: input.inviterId,
    universeId: input.universeId,
    regionCode: input.regionCode,
    galaxyId: input.galaxyId.toString(),
    systemId: input.systemId.toString(),
    createdAt: now,
    expiresAt: now + ttlMs,
    maxUses,
    usedCount: 0,
    status: 'active',
    ...(note ? { note: Array.from(note).slice(0, 80).join('') } : {})
  }
}

export const findInvite = (records: InviteRecord[], code: string): InviteRecord | undefined => {
  const compact = compactOf(code)
  if (!compact) return undefined
  return records.find(record => record.code.replace(/-/g, '') === compact)
}

/**
 * 兑换前校验。
 *
 * 失效、过期、撤销、耗尽统一返回 `INVITE_INVALID`；跨区/跨宇宙只降到恒星系层级。
 */
export const resolveInvite = (
  records: InviteRecord[],
  input: { code: string; universeId: string; regionCode: string; now?: number }
): InviteResolution => {
  if (!isValidShortCode(input.code)) return { ok: false, error: 'INVITE_INVALID' }
  const record = findInvite(records, input.code)
  if (!record) return { ok: false, error: 'INVITE_INVALID' }
  if (inviteStatusOf(record, input.now ?? Date.now()) !== 'active') {
    return { ok: false, error: 'INVITE_INVALID' }
  }
  if (record.universeId !== input.universeId) {
    return { ok: true, scope: 'system', reason: 'INVITE_UNIVERSE_MISMATCH', record }
  }
  if (record.regionCode !== input.regionCode) {
    return { ok: true, scope: 'system', reason: 'INVITE_REGION_MISMATCH', record }
  }
  return { ok: true, scope: 'invite', record }
}

/** 落位成功后扣次；调用方必须先完成注册表与 spawn 写入。 */
export const consumeInvite = (record: InviteRecord, now = Date.now()): boolean => {
  if (inviteStatusOf(record, now) !== 'active') return false
  record.usedCount += 1
  record.status = record.usedCount >= record.maxUses ? 'exhausted' : 'active'
  return true
}

export const revokeInvite = (record: InviteRecord, now = Date.now()): void => {
  if (inviteStatusOf(record, now) === 'active') record.status = 'revoked'
}

export const normalizeInviteRecords = (raw: unknown): InviteRecord[] => {
  if (!Array.isArray(raw)) return []
  const output: InviteRecord[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const source = item as Partial<InviteRecord>
    if (
      typeof source.inviteId !== 'string' ||
      typeof source.code !== 'string' ||
      typeof source.inviterId !== 'string' ||
      typeof source.universeId !== 'string' ||
      typeof source.regionCode !== 'string' ||
      typeof source.galaxyId !== 'string' ||
      typeof source.systemId !== 'string' ||
      seen.has(source.inviteId)
    ) {
      continue
    }
    if (!isValidShortCode(source.code) || shortCodeData(source.code) !== source.inviteId) continue
    const createdAt = Number(source.createdAt)
    const expiresAt = Number(source.expiresAt)
    const maxUses = Number(source.maxUses)
    const usedCount = Number(source.usedCount)
    if (![createdAt, expiresAt, maxUses, usedCount].every(Number.isFinite)) continue
    if (!INVITE_MAX_USES.includes(maxUses as (typeof INVITE_MAX_USES)[number])) continue
    seen.add(source.inviteId)
    output.push({
      inviteId: source.inviteId,
      code: source.code,
      inviterId: source.inviterId,
      universeId: source.universeId,
      regionCode: source.regionCode,
      galaxyId: source.galaxyId,
      systemId: source.systemId,
      createdAt,
      expiresAt,
      maxUses,
      usedCount: Math.max(0, Math.floor(usedCount)),
      status: source.status === 'revoked' ? 'revoked' : 'active',
      ...(typeof source.note === 'string' && source.note ? { note: source.note } : {})
    })
  }
  return output
}