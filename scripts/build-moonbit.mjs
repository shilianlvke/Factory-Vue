/**
 * 构建 MoonBit 确定性内核的 JS / Wasm GC / Native 三份产物。
 * 用法：
 *   node scripts/build-moonbit.mjs            # 构建三后端
 *   node scripts/build-moonbit.mjs --js-only  # 只构建 Web 使用的 JS 产物
 *   node scripts/build-moonbit.mjs --test     # 只跑 MoonBit 单元测试
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const moonDir = path.join(root, 'moonbit')
const moon = process.platform === 'win32' ? 'moon.exe' : 'moon'

const run = (args) => {
  console.log(`\n[moonbit] moon ${args.join(' ')}`)
  execFileSync(moon, args, {
    cwd: moonDir,
    stdio: 'inherit',
    env: { ...process.env, RUST_LOG: process.env.RUST_LOG ?? 'warn' }
  })
}

const printArtifacts = (relativePaths) => {
  for (const relative of relativePaths) {
    const file = path.join(root, relative)
    const size = fs.statSync(file).size
    console.log(`[moonbit] ${relative}  ${(size / 1024).toFixed(1)} KiB`)
  }
}

try {
  if (process.argv.includes('--test')) {
    run(['test'])
  } else if (process.argv.includes('--js-only')) {
    run(['build', '.', '--target', 'js', '--release', '--quiet'])
    printArtifacts(['moonbit/_build/js/release/build/core.js'])
  } else {
    run(['build', '.', '--target', 'js', '--release', '--quiet'])
    run(['build', '.', '--target', 'wasm-gc', '--release', '--quiet'])
    run(['build', 'cmd/parity', '--target', 'native', '--release', '--quiet'])

    printArtifacts([
      'moonbit/_build/js/release/build/core.js',
      'moonbit/_build/wasm-gc/release/build/core.wasm',
      `moonbit/_build/native/release/build/cmd/parity/${process.platform === 'win32' ? 'parity.exe' : 'parity'}`
    ])
  }
} catch (error) {
  console.error(`[moonbit] 构建失败：${error instanceof Error ? error.message : String(error)}`)
  console.error('[moonbit] 请确认 moon 工具链已安装并在 PATH 中。')
  process.exit(1)
}
