/**
 * 插件 manifest / UI 面板校验与依赖排序（纯函数，无运行时状态）。
 */
import { satisfiesVersion } from '@/core/version'
import { stableJson } from './trust'
import type { WasmPluginInstance } from './wasmHost'
import {
  MAX_PLUGIN_UI_BYTES,
  PLUGIN_API_VERSION,
  PLUGIN_CAPABILITIES,
  type LoadedPluginPackage,
  type PluginManifest,
  type PluginRegistration,
  type PluginUiPanel,
  type PluginUiSlot
} from './schema'

const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const UI_SLOTS = new Set<PluginUiSlot>([
  'factory.sidebar',
  'building.inspector',
  'tool.panel',
  'overlay',
  'settings.section'
])
export const CAPABILITY_SET = new Set<string>(PLUGIN_CAPABILITIES)
const MAX_PANEL_KV_ITEMS = 64
const MAX_PANEL_TEXT = 2048
const MAX_PANEL_BUTTON_ARGS_BYTES = 2048

const textLength = (value: unknown): number => (typeof value === 'string' ? value.length : 0)

const validatePanelElements = (pluginId: string, panel: PluginUiPanel, elements: unknown[]): string | undefined => {
  for (const [index, raw] of elements.entries()) {
    if (!raw || typeof raw !== 'object') return `UI 面板 ${panel.id} 的第 ${index + 1} 个元素不是对象`
    const element = raw as Record<string, unknown>
    const type = element.type
    if (type === 'divider') continue
    if (type === 'text') {
      if (textLength(element.text) > MAX_PANEL_TEXT) return `UI 面板 ${panel.id} 的文本过长`
      continue
    }
    if (type === 'status') {
      if (textLength(element.label) > 256 || textLength(element.value) > MAX_PANEL_TEXT)
        return `UI 面板 ${panel.id} 的状态文本过长`
      continue
    }
    if (type === 'progress') {
      if (textLength(element.label) > 256 || textLength(element.value) > MAX_PANEL_TEXT)
        return `UI 面板 ${panel.id} 的进度文本过长`
      if (
        element.max !== undefined &&
        (typeof element.max !== 'number' || !Number.isFinite(element.max) || element.max < 0)
      )
        return `UI 面板 ${panel.id} 的进度上限非法`
      if (element.unit !== undefined && textLength(element.unit) > 32) return `UI 面板 ${panel.id} 的进度单位过长`
      continue
    }
    if (type === 'kv') {
      const items = element.items
      if (!Array.isArray(items) || items.length > MAX_PANEL_KV_ITEMS)
        return `UI 面板 ${panel.id} 的 kv 项过多或不是数组`
      for (const item of items) {
        if (!item || typeof item !== 'object') return `UI 面板 ${panel.id} 的 kv 项非法`
        const entry = item as Record<string, unknown>
        if (textLength(entry.label) > 256 || textLength(entry.value) > MAX_PANEL_TEXT)
          return `UI 面板 ${panel.id} 的 kv 文本过长`
      }
      continue
    }
    if (type === 'button') {
      if (textLength(element.label) > 256) return `UI 面板 ${panel.id} 的按钮文本过长`
      if (typeof element.command !== 'string' || textLength(element.command) > 256)
        return `UI 面板 ${panel.id} 的按钮命令非法`
      if (element.args !== undefined) {
        if (!element.args || typeof element.args !== 'object' || Array.isArray(element.args))
          return `UI 面板 ${panel.id} 的按钮参数非法`
        const argsBytes = new TextEncoder().encode(JSON.stringify(element.args)).byteLength
        if (argsBytes > MAX_PANEL_BUTTON_ARGS_BYTES) return `UI 面板 ${panel.id} 的按钮参数过大`
      }
      if (element.variant !== undefined && !['default', 'outline', 'danger'].includes(String(element.variant)))
        return `UI 面板 ${panel.id} 的按钮样式非法`
      continue
    }
    return `UI 面板 ${panel.id} 的元素类型非法：${String(type)}`
  }
  void pluginId
  return undefined
}

export function manifestError(manifest: PluginManifest): string | undefined {
  if (!ID_PATTERN.test(manifest.id)) return `插件 id 非法：${manifest.id}`
  if (manifest.id === 'core') return '插件不能占用 core 命名空间'
  if (!VERSION_PATTERN.test(manifest.version)) return `插件版本不是语义化版本：${manifest.version}`
  if (manifest.apiVersion !== PLUGIN_API_VERSION)
    return `API 版本不兼容：${manifest.apiVersion}，需要 ${PLUGIN_API_VERSION}`
  if (!['simulation', 'client', 'both'].includes(manifest.side)) return `插件 side 非法：${String(manifest.side)}`
  for (const capability of manifest.capabilities ?? []) {
    if (!CAPABILITY_SET.has(capability)) return `未知能力：${String(capability)}`
  }
  for (const ui of manifest.ui ?? []) {
    if (!ui.id.startsWith(`${manifest.id}:`)) return `UI id 必须命名空间化：${ui.id}`
    if (!UI_SLOTS.has(ui.slot)) return `UI slot 非法：${String(ui.slot)}`
  }
  if (manifest.publisher) {
    if (!ID_PATTERN.test(manifest.publisher.id)) return `发布者 id 非法：${manifest.publisher.id}`
    if (
      typeof manifest.publisher.keyId !== 'string' ||
      manifest.publisher.keyId.length === 0 ||
      manifest.publisher.keyId.length > 128
    ) {
      return '发布者 keyId 非法'
    }
    if (manifest.publisher.publicKey !== undefined && typeof manifest.publisher.publicKey !== 'string')
      return '发布者公钥格式非法'
  }
  if (manifest.signature) {
    if (manifest.signature.algorithm !== 'ed25519') return `签名算法不支持：${String(manifest.signature.algorithm)}`
    if (typeof manifest.signature.keyId !== 'string' || manifest.signature.keyId.length === 0) return '签名 keyId 非法'
    if (typeof manifest.signature.value !== 'string' || manifest.signature.value.length === 0) return '签名值非法'
  }
  // 接受新 SHA-256（64 位）与迁移期旧 64 位哈希（16 位）
  if (manifest.codeHash !== undefined && !/^(?:[0-9a-f]{16}|[0-9a-f]{64})$/.test(manifest.codeHash))
    return 'manifest codeHash 格式非法'
  if (manifest.contentHash !== undefined && !/^(?:[0-9a-f]{16}|[0-9a-f]{64})$/.test(manifest.contentHash))
    return 'manifest contentHash 格式非法'
  return undefined
}

export function panelError(pluginId: string, panel: PluginUiPanel): string | undefined {
  if (!panel.id.startsWith(`${pluginId}:`)) return `UI 面板 id 必须命名空间化：${panel.id}`
  if (!UI_SLOTS.has(panel.slot)) return `UI 面板 slot 非法：${panel.slot}`
  if (typeof panel.title !== 'string' || panel.title.length === 0 || panel.title.length > 256)
    return `UI 面板 ${panel.id} 的标题非法`
  if (panel.description !== undefined && textLength(panel.description) > MAX_PANEL_TEXT)
    return `UI 面板 ${panel.id} 的描述过长`
  if (panel.iframe) {
    if (panel.elements) return `UI 面板 ${panel.id} 不能同时声明 elements 和 iframe`
    if (typeof panel.iframe.html !== 'string' || panel.iframe.html.trim().length === 0)
      return `UI 面板 ${panel.id} 的 iframe HTML 为空`
    if (new TextEncoder().encode(panel.iframe.html).byteLength > MAX_PLUGIN_UI_BYTES)
      return `UI 面板 ${panel.id} 的 iframe HTML 超过上限`
    return undefined
  }
  if (!Array.isArray(panel.elements)) return `UI 面板 ${panel.id} 缺少 elements`
  if (panel.elements.length > 64) return `UI 面板 ${panel.id} 元素过多`
  return validatePanelElements(pluginId, panel, panel.elements)
}

export function readRegistration(wasm: WasmPluginInstance): PluginRegistration {
  const len = wasm.callNumber('plugin_register').value
  if (len <= 0 || len > MAX_PLUGIN_UI_BYTES) throw new Error(`plugin_register 返回长度非法：${len}`)
  const parsed = JSON.parse(wasm.readOutputText(len)) as PluginRegistration
  const readIds = (value: unknown, kind: string): string[] => {
    if (value === undefined) return []
    if (!Array.isArray(value)) throw new Error(`${kind} 注册必须是数组`)
    if (value.length > 128) throw new Error(`${kind} 注册数量超过上限`)
    return value.map(id => {
      if (typeof id !== 'string' || id.length === 0 || id.length > 256) throw new Error(`${kind} 注册 id 非法`)
      return id
    })
  }
  return {
    behaviors: readIds(parsed.behaviors, 'behavior'),
    systems: readIds(parsed.systems, 'system'),
    commands: readIds(parsed.commands, 'command'),
    ui: readIds(parsed.ui, 'ui')
  }
}

/** 去重 + gameVersion 过滤 + 依赖/loadAfter 拓扑排序 */
export function sortPackages(packages: LoadedPluginPackage[], gameVersion: string): LoadedPluginPackage[] {
  const seen = new Set<string>()
  const valid: LoadedPluginPackage[] = []
  for (const pkg of packages) {
    if (seen.has(pkg.manifest.id)) continue
    seen.add(pkg.manifest.id)
    if (!satisfiesVersion(gameVersion, pkg.manifest.gameVersion)) continue
    valid.push(pkg)
  }
  const byId = new Map(valid.map(pkg => [pkg.manifest.id, pkg]))
  const visited = new Map<string, number>()
  const result: LoadedPluginPackage[] = []
  const visit = (id: string): void => {
    const state = visited.get(id) ?? 0
    if (state === 2) return
    if (state === 1) return
    visited.set(id, 1)
    const pkg = byId.get(id)
    if (!pkg) return
    for (const dep of pkg.manifest.dependencies ?? []) visit(dep.id)
    for (const after of pkg.manifest.loadAfter ?? []) if (after !== 'core') visit(after)
    visited.set(id, 2)
    result.push(pkg)
  }
  for (const pkg of valid) visit(pkg.manifest.id)
  return result
}

export { stableJson }
