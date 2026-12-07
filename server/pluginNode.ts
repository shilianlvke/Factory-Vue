/**
 * Node 插件包加载器：只读取 `mods/<id>/manifest.json`、WASM 和声明式 UI。
 * 不执行包内 JavaScript；路径只能落在包目录内。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { LoadedPluginPackage, PluginManifest, PluginUiPanel } from '@/plugins/schema'
import { MAX_PLUGIN_UI_BYTES, MAX_PLUGIN_WASM_BYTES } from '@/plugins/schema'
import { readPackDirectory } from './contentNode'

function packFile(dir: string, relativePath: string): string {
  const root = resolve(dir)
  const path = resolve(root, relativePath)
  if (path !== root && !path.startsWith(`${root}${sep}`)) throw new Error(`插件路径越界：${relativePath}`)
  return path
}

export function readPluginDirectory(dir: string): LoadedPluginPackage | null {
  const manifestPath = join(dir, 'manifest.json')
  if (!existsSync(manifestPath)) return null
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PluginManifest
  const files: string[] = []
  let wasm: ArrayBuffer | undefined
  if (manifest.entry) {
    const entry = packFile(dir, manifest.entry)
    if (!existsSync(entry)) throw new Error(`插件缺少入口：${manifest.entry}`)
    const bytes = readFileSync(entry)
    if (bytes.byteLength > MAX_PLUGIN_WASM_BYTES) throw new Error(`插件 WASM 超过上限：${bytes.byteLength}`)
    wasm = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    files.push(manifest.entry)
  }
  const panels: Record<string, PluginUiPanel> = {}
  for (const declaration of manifest.ui ?? []) {
    const path = packFile(dir, declaration.entry)
    if (!existsSync(path)) throw new Error(`插件缺少 UI 入口：${declaration.entry}`)
    const text = readFileSync(path, 'utf8')
    if (new TextEncoder().encode(text).byteLength > MAX_PLUGIN_UI_BYTES) {
      throw new Error(`插件 UI 超过上限：${declaration.entry}`)
    }
    if (declaration.kind === 'iframe' || path.endsWith('.html')) {
      panels[declaration.entry] = {
        id: declaration.id,
        slot: declaration.slot,
        title: declaration.title ?? declaration.id,
        behavior: declaration.behavior,
        iframe: { html: text }
      }
    } else {
      panels[declaration.entry] = JSON.parse(text) as PluginUiPanel
    }
    files.push(declaration.entry)
  }
  let content: LoadedPluginPackage['content']
  if (existsSync(join(dir, 'pack.json'))) content = readPackDirectory(dir)
  return { manifest, content, wasm, panels, source: 'server', files }
}

export function readPluginDirectoryPackages(modsDir: string): LoadedPluginPackage[] {
  if (!existsSync(modsDir)) return []
  const out: LoadedPluginPackage[] = []
  for (const name of readdirSync(modsDir)) {
    const dir = join(modsDir, name)
    if (!statSync(dir).isDirectory()) continue
    try {
      const plugin = readPluginDirectory(dir)
      if (plugin) {
        plugin.dirName = name
        out.push(plugin)
      }
    } catch (error) {
      // 坏插件不阻塞 core 启动；保留诊断给调用方展示。
      out.push({
        manifest: {
          id: name,
          name,
          version: '0.0.0',
          apiVersion: 1,
          side: 'simulation',
          capabilities: []
        },
        source: 'server',
        dirName: name,
        loadError: error instanceof Error ? error.message : String(error),
        files: []
      })
      console.error(`[plugin] 读取失败：${name}`, error)
    }
  }
  return out
}
