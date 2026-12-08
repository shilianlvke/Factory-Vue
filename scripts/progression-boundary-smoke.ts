/**
 * 进度领域边界冒烟测试。
 *
 * 对应 DESIGN_PROGRESSION.md §8.2：
 * - `logic/progression/rules` 只能依赖契约与相对模块，不反向依赖工厂运行时；
 * - `core/protocol` 只消费排行榜类型，不直接 import 排行榜服务或算分实现；
 * - `server/progression` 不依赖客户端 store / Vue 运行时。
 *
 * 运行：pnpm smoke:progression-boundary
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve('.')
const read = (path: string): string => readFileSync(join(root, path), 'utf8')

const main = (): void => {
  const rulesDir = join(root, 'src/logic/progression/rules')
  const rulesFiles = readdirSync(rulesDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.ts'))
    .map(entry => join(rulesDir, entry.name))
  assert.ok(rulesFiles.length > 0, '进度规则目录为空')

  for (const file of rulesFiles) {
    const source = readFileSync(file, 'utf8')
    const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]!)
    const forbidden = imports.filter(
      path =>
        !path.startsWith('../') &&
        !path.startsWith('./') &&
        !path.startsWith('node:')
    )
    assert.deepEqual(forbidden, [], `${file} 引用了规则层之外的模块：${forbidden.join(', ')}`)
    for (const path of imports) {
      assert.ok(!path.includes('@/logic/factory'), `${file} 反向依赖工厂运行时：${path}`)
      assert.ok(!path.includes('@/stores'), `${file} 引用了客户端 store：${path}`)
    }
  }

  const protocol = read('src/core/protocol.ts')
  assert.ok(!/from\s+['"][^'"]*leaderboard/.test(protocol), 'core/protocol 不应 import 排行榜服务')
  assert.ok(!/from\s+['"][^'"]*factory\/leaderboard/.test(protocol), 'core/protocol 不应 import 排行榜算分')
  assert.ok(!/factoryScoreOf/.test(protocol), 'core/protocol 不应依赖工厂算分实现')

  const serverProgressionDir = join(root, 'server/progression')
  const serverFiles = readdirSync(serverProgressionDir)
    .filter(name => name.endsWith('.ts'))
    .map(name => join(serverProgressionDir, name))
  for (const file of serverFiles) {
    const source = readFileSync(file, 'utf8')
    assert.ok(!/from\s+['"][^'"]*@\/stores/.test(source), `${file} 不应依赖客户端 store`)
    assert.ok(!/from\s+['"][^'"]*\.vue['"]/.test(source), `${file} 不应依赖 Vue 组件`)
  }

  console.log(`[progression-boundary] 通过：${rulesFiles.length} 个规则文件、${serverFiles.length} 个服务端进度文件`)
}

try {
  main()
  console.log('✅ 进度领域边界冒烟测试通过')
} catch (error) {
  console.error('[progression-boundary] 冒烟测试失败', error)
  process.exit(1)
}
