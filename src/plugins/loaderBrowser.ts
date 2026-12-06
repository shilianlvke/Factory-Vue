/** 浏览器插件包加载：内置示例从 public/plugins 读取，第三方从 IndexedDB 中已安装的 zip 读取。 */
import type { ContentPackBundle } from '@/content/runtime'
import { parseContentPackZip, installedPluginPackages } from '@/content/loaderBrowser'
import type { LoadedPluginPackage } from './schema'

let builtinPromise: Promise<{ bundle: ContentPackBundle; plugin: LoadedPluginPackage } | null> | null = null

export async function loadBuiltinPlugin(): Promise<{ bundle: ContentPackBundle; plugin: LoadedPluginPackage } | null> {
  if (import.meta.env.VITE_DISABLE_BUILTIN_PLUGIN === '1') return null
  if (builtinPromise) return builtinPromise
  builtinPromise = (async () => {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}plugins/example-arc-furnace.zip`)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const file = new File([await response.arrayBuffer()], 'example-arc-furnace.zip', { type: 'application/zip' })
      const parsed = await parseContentPackZip(file)
      if (!parsed.plugin) throw new Error('内置插件包缺少 manifest.json')
      return {
        bundle: parsed.bundle,
        plugin: {
          manifest: parsed.plugin.manifest,
          content: parsed.bundle,
          wasm: parsed.plugin.wasm,
          panels: parsed.plugin.panels,
          source: 'builtin',
          files: parsed.plugin.files
        }
      }
    } catch (error) {
      console.warn('[plugin] 内置示例插件加载失败，按纯内容包启动', error)
      return null
    }
  })()
  return builtinPromise
}

export async function bootstrapBrowserPlugins(): Promise<LoadedPluginPackage[]> {
  const [builtin, installed] = await Promise.all([loadBuiltinPlugin(), installedPluginPackages()])
  return [...(builtin ? [builtin.plugin] : []), ...installed]
}
