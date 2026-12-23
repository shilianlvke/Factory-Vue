/** 远程测试库连接、结构核对及单宇宙写锁。 */
import { createHash } from 'node:crypto'
import { Pool, type PoolClient } from 'pg'
import initial from '../../database/migrations/001_initial.sql?raw'
import indexes from '../../database/migrations/002_indexes.sql?raw'

const migrations = [
  ['001_initial.sql', initial],
  ['002_indexes.sql', indexes]
]
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

// 与 TestDatabase.structure 保持相同的列顺序、空值与行分隔符。
const structureSql = `
select 'column', table_name, column_name, data_type, is_nullable, column_default
  from information_schema.columns where table_schema='factory'
union all
select 'constraint', c.relname, k.conname, pg_get_constraintdef(k.oid), null, null
  from pg_constraint k join pg_class c on c.oid=k.conrelid
  where c.relnamespace='factory'::regnamespace
union all
select 'index', tablename, indexname, indexdef, null, null
  from pg_indexes where schemaname='factory' order by 1,2,3`

async function verifyDatabase(client: PoolClient) {
  const {
    rows: [row]
  } = await client.query(`select current_database() as db, current_user as role,
    current_schema() as schema, current_setting('server_version_num')::int as version,
    obj_description('factory'::regnamespace,'pg_namespace') as manifest`)
  if (
    row.db !== 'test' ||
    row.role !== 'factory_test_app' ||
    row.schema !== 'factory' ||
    Math.floor(row.version / 10000) !== 17
  )
    throw new Error('测试库身份、模式或 PostgreSQL 版本不符')
  const [header, ...lines] = String(row.manifest).split('\n')
  if (header !== 'factory-migrations' || lines.length !== migrations.length) throw new Error('数据库结构版本不符')
  for (const [i, [name, sql]] of migrations.entries()) {
    const fields = lines[i].split(' ')
    if (
      fields.length !== 6 ||
      fields[0] !== name ||
      fields[1] !== sha256(sql) ||
      fields[2] !== 'factory_test_owner' ||
      fields[4] !== 'OK'
    )
      throw new Error(`迁移清单异常：${name}`)
  }
  const { rows } = await client.query({ text: structureSql, rowMode: 'array' })
  const digest = sha256(rows.map(values => values.map(String).join('\t') + '\t\n').join(''))
  if (digest !== lines.at(-1)?.split(' ')[5]) throw new Error('实际结构与迁移清单不符')
}

/** 连接丢失后不得自动重连继续写入，重新启动时须重新加载世界。 */
export async function openDatabase(
  universeId: string,
  onLost: (error: Error) => void,
  password = process.env.PGPASSWORD
) {
  const mode = process.env.APP_ENV ?? 'dev'
  const host = process.env.PGHOST ?? (mode === 'dev' ? '127.0.0.1' : '')
  const port = Number(process.env.PGPORT ?? (mode === 'dev' ? 25432 : 5432))
  // 先限制目标再发送凭据，连接后仍要核对实际库名、角色和结构。
  if (mode === 'test') {
    if (!['factory-vue-db-1', 'db'].includes(host) || port !== 5432 || !process.env.UNIVERSE_ID?.trim())
      throw new Error('内测需要数据库容器地址、端口 5432 和明确的宇宙 ID')
  } else if (mode !== 'dev' || host !== '127.0.0.1') {
    throw new Error('仅支持本机开发隧道和内测数据库')
  }
  if (
    !universeId.trim() ||
    universeId.includes(':') ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !password ||
    (process.env.PGDATABASE ?? 'test') !== 'test' ||
    (process.env.PGUSER ?? 'factory_test_app') !== 'factory_test_app'
  )
    throw new Error('缺少测试库凭据或数据库配置不符')
  const pool = new Pool({
    host,
    port,
    database: 'test',
    user: 'factory_test_app',
    password,
    max: 1,
    connectionTimeoutMillis: 5000,
    keepAlive: true,
    statement_timeout: 15000,
    idle_in_transaction_session_timeout: 20000
  })
  let client: PoolClient
  try {
    client = await pool.connect()
  } catch (error) {
    await pool.end()
    throw error
  }
  let closed = false
  let lost = false
  const fail = (error: Error) => {
    if (closed || lost) return
    lost = true
    onLost(error)
  }
  client.on('error', fail)
  client.on('end', () => fail(new Error('宇宙写锁连接已断开')))
  let tail = Promise.resolve()
  async function close() {
    if (closed) return
    closed = true
    await tail
    client.release(true)
    await pool.end()
  }
  try {
    await verifyDatabase(client)
    const result = await client.query('select pg_try_advisory_lock(170018, hashtext($1)) as locked', [universeId])
    if (!result.rows[0].locked) throw new Error('该宇宙已有写进程')
  } catch (error) {
    await close()
    throw error
  }

  // 写锁和所有事务共用这条连接，断线后不会换连接继续提交。
  function transaction<T>(work: (db: PoolClient) => Promise<T>): Promise<T> {
    if (closed || lost) return Promise.reject(new Error('数据库已关闭或写锁失效'))
    const result = tail.then(async () => {
      if (lost) throw new Error('宇宙写锁失效')
      const maxRetries = 2
      for (let attempt = 0; ; attempt++) {
        await client.query('begin isolation level repeatable read')
        let value: T
        try {
          value = await work(client)
        } catch (error) {
          await client.query('rollback').catch(fail)
          // 只重试明确回滚的序列化冲突和死锁，提交结果不明时必须停写。
          const code = (error as { code?: string } | null)?.code
          if (!lost && attempt < maxRetries && (code === '40001' || code === '40P01')) continue
          throw error
        }
        try {
          const result = await client.query('commit')
          if (result.command !== 'COMMIT') throw new Error('事务未提交')
        } catch (cause) {
          const error = new Error('提交结果待核实，停止写入', { cause })
          fail(error)
          throw error
        }
        return value
      }
    })
    tail = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }
  return { universeId, transaction, close }
}

export type Database = Awaited<ReturnType<typeof openDatabase>>
