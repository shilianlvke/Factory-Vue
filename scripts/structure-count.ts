/**
 * 目录结构与代码行数统计（`项目结构基线.md` 的唯一数据源）。
 *
 * 口径与文档一致：排除 `node_modules`、`scripts/.smoke-out`、构建产物 `docs/assets`；
 * 代码文件为 `.ts`、`.vue`、`.css`、`.js`，代码行数为物理行数（含 CSS）。
 *
 * 用法：`node --experimental-strip-types scripts/structure-count.ts`
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'

const CODE_EXTENSIONS = new Set(['.ts', '.vue', '.css', '.js'])
const EXCLUDED = ['node_modules', '.smoke-out', join('docs', 'assets')]

const excluded = (path: string): boolean => EXCLUDED.some(part => path.includes(part))

const walk = (dir: string, out: string[]): void => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (excluded(path)) continue
    if (statSync(path).isDirectory()) walk(path, out)
    else out.push(path)
  }
}

interface Stats {
  files: number
  codeFiles: number
  lines: number
}

const stats = (dir: string): Stats => {
  const files: string[] = []
  walk(dir, files)
  let codeFiles = 0
  let lines = 0
  for (const file of files) {
    if (!CODE_EXTENSIONS.has(extname(file))) continue
    codeFiles += 1
    lines += readFileSync(file, 'utf8').split('\n').length
  }
  return { files: files.length, codeFiles, lines }
}

const row = (label: string, value: Stats, withFiles: boolean): string =>
  withFiles
    ? `${label}\t${value.files}\t${value.codeFiles}\t${value.lines}`
    : `${label}\t${value.codeFiles}\t${value.lines}`

const TOP_LEVEL = ['src', 'server', 'tests', 'scripts', 'mods', 'plugins-src', 'public', 'database']

console.log('顶层目录\t文件数\t代码文件数\t代码行数')
for (const dir of TOP_LEVEL) console.log(row(dir, stats(dir), true))

console.log('')
console.log('src 子目录\t代码文件数\t代码行数')
for (const child of readdirSync('src').sort()) {
  const path = join('src', child)
  if (!statSync(path).isDirectory()) continue
  console.log(row(child, stats(path), false))
}
