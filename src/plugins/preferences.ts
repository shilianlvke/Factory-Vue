/**
 * 浏览器侧的插件启停偏好。
 *
 * 只存插件 id，不存任何可执行内容；监督器在启动时读取并跳过被禁用插件。
 * 服务端对应环境变量 `FACTORY_DISABLED_PLUGINS`（逗号分隔）。
 */
const STORAGE_KEY = 'factory:disabled-plugins'

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readDisabledPlugins(): string[] {
  const raw = storage()?.getItem(STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function isPluginDisabled(pluginId: string): boolean {
  return readDisabledPlugins().includes(pluginId)
}

export function setPluginDisabled(pluginId: string, disabled: boolean): void {
  const current = new Set(readDisabledPlugins())
  if (disabled) current.add(pluginId)
  else current.delete(pluginId)
  storage()?.setItem(STORAGE_KEY, JSON.stringify([...current].sort()))
}
