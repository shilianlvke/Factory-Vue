/** 账号公共资料与单会话使用同一修订号。 */
import type { PoolClient } from 'pg'
import { normalizeEmail } from '../accounts'
import type { Account, ServerState } from '../state'

export type Versions = Map<string, { revision: string; body: string }>

/** 当前宇宙落户信息只存 player，其他宇宙的资料按原样保留。 */
function split(account: Account, universe: string) {
  const {
    id,
    name,
    email,
    passwordHash,
    passwordSalt,
    regionBinding,
    profile,
    templates,
    session,
    previousSessionHash,
    ...extra
  } = account
  const publicProfile = structuredClone(profile)
  if (publicProfile?.spawns) {
    delete publicProfile.spawns[universe]
    if (!Object.keys(publicProfile.spawns).length) delete publicProfile.spawns
  }
  const address = normalizeEmail(email)
  if (email && !address) throw new Error(`账号邮箱无效：${id}`)
  return {
    id,
    name,
    email: address || null,
    passwordHash,
    passwordSalt,
    regionBinding,
    profile: publicProfile,
    templates,
    extra,
    session,
    previousSessionHash
  }
}

/** 在同一数据库快照中读取账号与令牌哈希。 */
export async function readAccounts(client: PoolClient, universe: string) {
  const accounts: ServerState['accounts'] = Object.create(null)
  const versions: Versions = new Map()
  const { rows } = await client.query(`select a.*,s.token_hash,s.previous_hash,s.issued_ms,s.last_used_ms,s.expires_ms
    from factory.account a left join factory.account_session s on s.account_id=a.id order by a.id`)
  for (const row of rows) {
    const account: Account = {
      ...row.extra,
      id: row.id,
      name: row.name,
      email: row.email ?? undefined,
      passwordHash: row.password_hash ?? undefined,
      passwordSalt: row.password_salt ?? undefined,
      regionBinding: row.region_binding ?? undefined,
      profile: row.profile ?? undefined,
      templates: row.templates ?? undefined,
      previousSessionHash: row.previous_hash ?? undefined,
      session: row.token_hash
        ? {
            hash: row.token_hash,
            issuedAt: Number(row.issued_ms),
            lastUsedAt: Number(row.last_used_ms),
            expiresAt: Number(row.expires_ms)
          }
        : undefined
    }
    const data = split(account, universe)
    if (Object.keys(row.extra).some(key => Object.hasOwn(data, key) || key === 'extra'))
      throw new Error(`账号扩展字段冲突：${row.id}`)
    accounts[row.id] = account
    versions.set(row.id, { revision: row.revision, body: JSON.stringify(data) })
  }
  return { accounts, versions }
}

/** 提交后再替换调用方的版本表。 */
export async function writeAccounts(client: PoolClient, state: ServerState, previous: Versions) {
  const next = new Map(previous)
  for (const id of Object.keys(state.accounts).sort()) {
    const data = split(state.accounts[id], state.universeId)
    if (id !== data.id) throw new Error('账号标识不一致')
    const body = JSON.stringify(data)
    const old = previous.get(id)
    if (old?.body === body) continue
    const values = [
      id,
      data.name,
      data.email,
      data.passwordHash,
      data.passwordSalt,
      data.regionBinding,
      data.profile,
      data.templates ? JSON.stringify(data.templates) : null,
      data.extra
    ]
    const result = old
      ? await client.query(
          `update factory.account set name=$2,email=$3,password_hash=$4,password_salt=$5,
      region_binding=$6,profile=$7,templates=$8,extra=$9,revision=revision+1 where id=$1 and revision=$10 returning revision`,
          [...values, old.revision]
        )
      : await client.query(
          `insert into factory.account(id,name,email,password_hash,password_salt,region_binding,profile,templates,extra)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning revision`,
          values
        )
    if (result.rowCount !== 1) throw new Error(`账号修订冲突：${id}`)
    const session = data.session
    if (session || data.previousSessionHash) {
      await client.query(
        `insert into factory.account_session(account_id,token_hash,previous_hash,issued_ms,last_used_ms,expires_ms)
        values($1,$2,$3,$4,$5,$6) on conflict(account_id) do update set token_hash=excluded.token_hash,
        previous_hash=excluded.previous_hash,issued_ms=excluded.issued_ms,last_used_ms=excluded.last_used_ms,expires_ms=excluded.expires_ms`,
        [id, session?.hash, data.previousSessionHash, session?.issuedAt, session?.lastUsedAt, session?.expiresAt]
      )
    } else await client.query('delete from factory.account_session where account_id=$1', [id])
    next.set(id, { revision: result.rows[0].revision, body })
  }
  return next
}

/** 角色外键仍存在时拒绝注销。 */
export async function removeAccounts(client: PoolClient, state: ServerState, versions: Versions) {
  for (const [id, old] of versions) {
    if (Object.hasOwn(state.accounts, id)) continue
    const result = await client.query('delete from factory.account where id=$1 and revision=$2', [id, old.revision])
    if (result.rowCount !== 1) throw new Error(`注销时账号修订冲突：${id}`)
    versions.delete(id)
  }
}
