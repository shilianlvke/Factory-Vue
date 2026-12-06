/**
 * mods/ 目录清单：只读取 pack.json / manifest.json 的标识信息，
 * 供后台展示与启动时按配置排除内容包，避免启动前后对“模组 ID”理解不一致。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { PluginManifest } from '@/plugins/schema'

export interface ModDirectoryEntry {
  dirName: string
  kind: 'content' | 'plugin'
  id: string
  name: string
  version: string
  hasPack: boolean
  hasPlugin: boolean
}

export const readModDirectoryEntries = (dir: string): ModDirectoryEntry[] => {
  if (!existsSync(dir)) return []
  const out: ModDirectoryEntry[] = []
  for (const name of readdirSync(dir)) {
    const folder = join(dir, name)
    if (!statSync(folder).isDirectory()) continue
    let packId = ''
    let packName = ''
    let packVersion = '0.0.0'
    let plugin: PluginManifest | null = null
    const packFile = join(folder, 'pack.json')
    if (existsSync(packFile)) {
      try {
        const pack = JSON.parse(readFileSync(packFile, 'utf8')) as { id?: string; name?: string; version?: string }
        packId = pack.id ?? ''
        packName = pack.name ?? packId
        packVersion = pack.version ?? '0.0.0'
      } catch {
        // 坏包在插件诊断/启动日志里会体现
      }
    }
    const manifestFile = join(folder, 'manifest.json')
    if (existsSync(manifestFile)) {
      try {
        plugin = JSON.parse(readFileSync(manifestFile, 'utf8')) as PluginManifest
      } catch {
        plugin = null
      }
    }
    const id = plugin?.id || packId || name
    out.push({
      dirName: name,
      kind: plugin ? 'plugin' : 'content',
      id,
      name: plugin?.name || packName || name,
      version: plugin?.version || packVersion,
      hasPack: Boolean(packId),
      hasPlugin: Boolean(plugin)
    })
  }
  return out
}
