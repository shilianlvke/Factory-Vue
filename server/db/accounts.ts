/** 账号公共资料与单会话使用同一修订号。 */
import type { PoolClient } from 'pg'
import { operation } from './operations'
import { normalizeEmail } from '../accounts'
import type { Account, ServerState } from '../state'

export type Versions = Map<string, { revision: string; body: string }>

/** 当前宇宙落户信息只存 player，其他宇宙的资料按原样保留。 */
function split(account: Account, universe: string) {
  const {
    id,
    name,
    email,
    hasPassword,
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
    hasPassword,
    regionBinding,
    profile: publicProfile,
    templates,
    extra,
    session,
    previousSessionHash
  }
}

/** 密码由数据库维护，查不到账号时不能使用启动时的旧值。 */
export async function readPassword(client: PoolClient, id: string) {
  const { rows } = await client.query('select password_hash, password_salt from factory.account where id=$1', [id])
  const row = rows[0]
  if (!row) return null
  return { passwordHash: row.password_hash ?? undefined, passwordSalt: row.password_salt ?? undefined }
}

/** 在同一数据库快照中读取账号与令牌哈希。 */
export async function readAccounts(client: PoolClient, universe: string) {
  const accounts: ServerState['accounts'] = Object.create(null)
  const versions: Versions = new Map()
  const { rows } =
    await client.query(`select a.id,a.name,a.email,a.region_binding,a.profile,a.templates,a.extra,a.revision,
    a.password_hash is not null as has_password,s.token_hash,s.previous_hash,s.issued_ms,s.last_used_ms,s.expires_ms
    from factory.account a left join factory.account_session s on s.account_id=a.id order by a.id`)
  for (const row of rows) {
    const account: Account = {
      ...row.extra,
      id: row.id,
      name: row.name,
      email: row.email ?? undefined,
      hasPassword: row.has_password,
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
    if (
      Object.keys(row.extra).some(
        key => Object.hasOwn(data, key) || key === 'extra' || key === 'passwordHash' || key === 'passwordSalt'
      )
    )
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
    const password = operation()?.passwordChanges.get(id)
    if (!password && old?.body === body) continue
    // 普通存档和登录回执不写密码列，避免把外部刚改过的密码覆盖掉。
    const values = [
      id,
      data.name,
      data.email,
      data.regionBinding,
      data.profile,
      data.templates ? JSON.stringify(data.templates) : null,
      data.extra
    ]
    const result = old
      ? await client.query(
          `update factory.account set name=$2,email=$3,region_binding=$4,profile=$5,templates=$6,
          extra=$7,revision=revision+1${password ? ',password_hash=$9,password_salt=$10' : ''}
          where id=$1 and revision=$8 returning revision`,
          password ? [...values, old.revision, password.hash, password.salt] : [...values, old.revision]
        )
      : await client.query(
          `insert into factory.account(id,name,email,region_binding,profile,templates,extra,password_hash,password_salt)
          values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning revision`,
          [...values, password?.hash, password?.salt]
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
