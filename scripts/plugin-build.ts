/**
 * 构建阶段二示例插件：
 * 1. cargo 编译 Rust → wasm32-unknown-unknown；
 * 2. 复制 plugin.wasm 到 mods/example-arc-furnace；
 * 3. 把整个插件目录打成 public/plugins/example-arc-furnace.zip。
 *
 * 产物需要提交，浏览器启动时从 public/plugins 读取。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { zipSync } from 'fflate'

const root = resolve(process.cwd())
const sourceDir = join(root, 'plugins-src/example-arc-furnace')
const modsDir = join(root, 'mods/example-arc-furnace')
const outputDir = join(root, 'public/plugins')
const outputFile = join(outputDir, 'example-arc-furnace.zip')

execFileSync(
  'cargo',
  ['build', '--manifest-path', join(sourceDir, 'Cargo.toml'), '--target', 'wasm32-unknown-unknown', '--release'],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      // 阶段三要求插件必须声明 max memory；未声明 max 的模块会被宿主直接拒绝。
      RUSTFLAGS: '-C link-arg=--max-memory=16777216'
    }
  }
)

const wasmFile = join(sourceDir, 'target/wasm32-unknown-unknown/release/example_arc_furnace.wasm')
if (!existsSync(wasmFile)) throw new Error(`WASM 产物不存在：${wasmFile}`)
mkdirSync(modsDir, { recursive: true })
writeFileSync(join(modsDir, 'plugin.wasm'), readFileSync(wasmFile))

function listFiles(dir: string, prefix = ''): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'target') continue
    const path = join(dir, name)
    const rel = prefix ? `${prefix}/${name}` : name
    if (statSync(path).isDirectory()) out.push(...listFiles(path, rel))
    else out.push(rel)
  }
  return out
}

const files: Record<string, Uint8Array> = {}
for (const rel of listFiles(modsDir)) {
  files[`example-arc-furnace/${rel}`] = new Uint8Array(readFileSync(join(modsDir, rel)))
}
mkdirSync(outputDir, { recursive: true })
writeFileSync(outputFile, Buffer.from(zipSync(files, { level: 9 })))
const size = statSync(outputFile).size
console.log(`[plugin] 已生成 ${outputFile}（${Object.keys(files).length} 个文件，${size} bytes）`)
