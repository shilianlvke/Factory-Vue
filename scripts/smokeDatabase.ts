/** 联机冒烟共用的远程 test 隔离事务。退出时回滚，不接触已有宇宙。 */
import { join } from 'node:path'
import { defaultGameContext } from '@/core/context'
import { type Database, openDatabase } from '../server/db/pool'
import { worldRepository } from '../server/db/repository'
import { initializeCoordinateKeys } from '../server/registry'
import { createState } from '../server/state'

/** 只在空白测试环境运行，不提交模拟资料。 */
export async function withSmokeDatabase(run: (database: Database) => Promise<void>) {
  const universeId = 'default'
  const pool = await openDatabase(universeId, error => {
    console.error(error.message)
    process.exit(1)
  })
  const done = new Error('冒烟结束')
  try {
    await pool.transaction(async client => {
      const existing = await client.query(
        'select 1 from factory.account union all select 1 from factory.universe limit 1'
      )
      if (existing.rowCount) throw new Error('冒烟要求空白 test，已有账号或宇宙，未执行')
      const db: Database = {
        universeId,
        close: async () => {},
        transaction: async work => {
          await client.query('savepoint game_step')
          try {
            const result = await work(client)
            await client.query('release savepoint game_step')
            return result
          } catch (error) {
            await client.query('rollback to savepoint game_step')
            throw error
          }
        }
      }
      await run(db)
      throw done
    })
  } catch (error) {
    if (error !== done) throw error
    console.log('[db] 冒烟数据已回滚')
  } finally {
    await pool.close()
  }
}

/** 仅初始化冒烟脚本刚创建的临时目录。 */
export async function initializeSmoke(database: Database, dir: string) {
  const context = defaultGameContext()
  await worldRepository(database, context).initialize(() =>
    createState({
      universeId: database.universeId,
      context,
      coordinateKeys: initializeCoordinateKeys({}, join(dir, 'keys', 'coordinates.json'))
    })
  )
}
