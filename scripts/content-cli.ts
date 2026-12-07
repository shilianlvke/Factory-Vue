/**
 * 内容包命令行工具。
 *
 *   pnpm content:validate  校验 core + mods 目录
 *   pnpm content:hash      输出活动内容哈希
 *   pnpm content:pack      把 mods/example 打成可导入的 zip
 */
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { zipSync } from 'fflate'
import { ContentValidationError, contentPackHash, createContentIndex } from '@/content/runtime'
import { loadServerContent, readModsDirectory, readPackDirectory } from '../server/contentNode'

function collectFiles(dir: string, root = dir): Array<{ path: string; data: Uint8Array }> {
  const out: Array<{ path: string; data: Uint8Array }> = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...collectFiles(path, root))
    else out.push({ path: path.slice(root.length + 1).replace(/\\/g, '/'), data: new Uint8Array(readFileSync(path)) })
  }
  return out
}

const command = process.argv[2]

try {
  if (command === 'validate') {
    const loaded = loadServerContent()
    console.log(`内容包：${loaded.packs.map(pack => `${pack.id}@${pack.version}`).join(', ')}`)
    console.log(`hash=${loaded.index.hash}`)
    console.log(
      `物品 ${loaded.index.materialIds.length}、配方 ${loaded.index.recipeList.length}、` +
        `建筑 ${loaded.index.buildingIds.length}、科技 ${loaded.index.techList.length}、分类 ${loaded.index.categoryOrder.length}`
    )
    for (const warning of loaded.warnings) console.warn(`${warning.code}: ${warning.message}`)
  } else if (command === 'hash') {
    const loaded = loadServerContent()
    console.log(loaded.index.hash)
  } else if (command === 'pack-hashes') {
    const dir = resolve(process.env.CONTENT_DIR ?? 'mods')
    const bundles = readModsDirectory(dir).filter(bundle => bundle.manifest.id !== 'core')
    for (const bundle of bundles) {
      console.log(`${bundle.manifest.id}@${bundle.manifest.version}#${contentPackHash(bundle)}`)
    }
    if (bundles.length === 0) console.log('（mods/ 下没有内容包）')
  } else if (command === 'pack') {
    const dir = resolve('mods/example')
    const bundle = readPackDirectory(dir)
    createContentIndex([bundle])
    const files = collectFiles(dir)
    const zipped = zipSync(Object.fromEntries(files.map(file => [file.path, file.data])), { level: 6 })
    mkdirSync(resolve('public/content-packs'), { recursive: true })
    const out = resolve('public/content-packs/example-pack.zip')
    writeFileSync(out, zipped)
    console.log(`已生成 ${out}（${files.length} 个文件）`)
  } else {
    console.error('用法：content-cli.ts <validate|hash|pack-hashes|pack>')
    process.exitCode = 1
  }
} catch (error) {
  if (error instanceof ContentValidationError) {
    for (const issue of error.issues) console.error(`${issue.level} ${issue.code}: ${issue.message}`)
  } else {
    console.error(error)
  }
  process.exitCode = 1
}
