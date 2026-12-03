import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const CORE_JS = 'moonbit/_build/js/release/build/core.js'

function latestSourceMtime(moonDir: string): number {
  let latest = 0
  for (const entry of fs.readdirSync(moonDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    if (!/\.(mbt|pkg|mod)$/.test(entry.name) || entry.name.endsWith('_test.mbt')) continue
    const mtime = fs.statSync(path.join(moonDir, entry.name)).mtimeMs
    if (mtime > latest) latest = mtime
  }
  return latest
}

function ensureCore(root: string): void {
  const output = path.join(root, CORE_JS)
  const moonDir = path.join(root, 'moonbit')
  if (!fs.existsSync(moonDir)) return

  const sourceMtime = latestSourceMtime(moonDir)
  if (fs.existsSync(output) && sourceMtime <= fs.statSync(output).mtimeMs) return

  console.log('[moonbit] 检测到内核源文件变化，重建 JS 产物…')
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/build-moonbit.mjs'), '--js-only'], {
    cwd: root,
    stdio: 'inherit'
  })
  if (result.status !== 0) {
    throw new Error('MoonBit 内核构建失败：请确认 moon 工具链已安装并在 PATH 中')
  }
}

export function moonbitCore(): Plugin {
  return {
    name: 'moonbit-core',
    configResolved(config) {
      ensureCore(config.root)
    }
  }
}
