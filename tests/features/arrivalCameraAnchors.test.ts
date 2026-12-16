import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 到达流程的相机机位守卫。
 *
 * 新增界面场景时如果漏配机位，`director.moveTo` 会同步抛错；曾经的实现让这个异常
 * 逃出 `go()`，导航锁永远不释放，导致“新建存档”“跃迁”等入口全部点了没反应。
 * 这里直接对照源码，保证每个场景都有可用机位，且导航锁一定在 finally 里释放。
 */

const root = resolve(__dirname, '../..')
const appSource = readFileSync(resolve(root, 'src/features/arrival/app/ui/app.ts'), 'utf8')
const worldSource = readFileSync(resolve(root, 'src/features/arrival/app/engine/world.ts'), 'utf8')

const scenes = Array.from(appSource.matchAll(/^ {2}(\w+): create\w+,$/gm)).map(match => match[1])

const anchors = new Set(
  Array.from(worldSource.matchAll(/^\s+(\w+): \{ pos: V\(/gm)).map(match => match[1])
)
for (const kind of Array.from(worldSource.matchAll(/^ {2}(\w+): \{ angle: \d+/gm)).map(match => match[1])) {
  anchors.add(kind)
}

const mapped = new Map(
  Array.from(appSource.matchAll(/^ {2}(\w+): '(\w+)'$/gm)).map(match => [match[1], match[2]] as const)
)

describe('到达流程相机机位', () => {
  it('每个界面场景都有对应机位', () => {
    expect(scenes.length).toBeGreaterThan(5)
    expect(anchors.size).toBeGreaterThan(5)
    const missing = scenes.filter(scene => !anchors.has(mapped.get(scene) ?? scene))
    expect(missing).toEqual([])
  })

  it('导航锁在 finally 中释放', () => {
    const start = appSource.indexOf('async function go(')
    const end = appSource.indexOf('async function waitForNavReady(')
    const body = appSource.slice(start, end)
    expect(body).toContain('finally')
    expect(/finally \{[\s\S]{0,400}navLock = false/.test(body)).toBe(true)
  })

  it('相机转场失败不会打断页面切换', () => {
    expect(appSource).toContain('function cameraMove(')
    expect(/catch \(err\) \{\s*console\.warn\('\[arrival\] camera anchor missing'/.test(appSource)).toBe(true)
  })
})
