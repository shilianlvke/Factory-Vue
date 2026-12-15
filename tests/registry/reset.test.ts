import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { prepareWorldReset } from '../../server/registry/reset'

const roots: string[] = []

const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-reset-'))
  roots.push(dir)
  return dir
}

afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

describe('world reset boundary', () => {
  it('未确认时拒绝移动旧世界', () => {
    const dataDir = tempDir()
    writeFileSync(join(dataDir, 'world.json'), '{}')
    expect(() => prepareWorldReset({ dataDir, universeId: 'origin', env: {} })).toThrowError(/WORLD_RESET_CONFIRM/)
    expect(existsSync(join(dataDir, 'world.json'))).toBe(true)
  })

  it('确认后把旧世界与玩家分片移入备份', () => {
    const dataDir = tempDir()
    mkdirSync(join(dataDir, 'players'), { recursive: true })
    writeFileSync(join(dataDir, 'world.json'), '{}')
    writeFileSync(join(dataDir, 'players', 'p1.json'), '{}')
    const result = prepareWorldReset({
      dataDir,
      universeId: 'origin',
      now: Date.UTC(2026, 11, 15, 3, 0, 0),
      env: { WORLD_RESET_CONFIRM: '1' }
    })
    expect(result?.movedWorld).toBe(true)
    expect(result?.movedPlayers).toBe(true)
    expect(existsSync(join(dataDir, 'world.json'))).toBe(false)
    expect(existsSync(join(result!.backupDir, 'world.json'))).toBe(true)
    expect(existsSync(join(result!.backupDir, 'players', 'p1.json'))).toBe(true)
  })
})