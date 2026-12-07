/**
 * 插件诊断视图：只读汇总运行时状态，供诊断页、握手与内容策略使用。
 */
import type { PluginContentPolicy } from './contentPolicy'
import type { PluginDiagnostic, PluginRuntimeSnapshot } from './schema'
import type { RuntimePlugin } from './pluginRuntime'

export interface PluginHashSnapshot {
  simHash: string
  uiHash: string
}

export interface SimulationPluginInfo {
  id: string
  version: string
  codeHash: string
  side: string
}

const logsOf = (runtime: RuntimePlugin): string[] => [...(runtime.logs.length ? runtime.logs : runtime.recentLogs)]

export const listPluginDiagnostics = (
  order: readonly string[],
  plugins: ReadonlyMap<string, RuntimePlugin>
): PluginDiagnostic[] =>
  order.map(id => {
    const runtime = plugins.get(id)!
    return { ...runtime.diagnostic, logs: logsOf(runtime) }
  })

export const buildRuntimeSnapshot = (
  order: readonly string[],
  plugins: ReadonlyMap<string, RuntimePlugin>,
  hashes: PluginHashSnapshot,
  tick: number,
  orphaned: string[]
): PluginRuntimeSnapshot => ({
  plugins: listPluginDiagnostics(order, plugins),
  simHash: hashes.simHash,
  uiHash: hashes.uiHash,
  tick,
  orphaned
})

/** 浏览器/服务端握手用：只包含参与模拟的插件。 */
export const simulationPluginList = (
  order: readonly string[],
  plugins: ReadonlyMap<string, RuntimePlugin>
): SimulationPluginInfo[] =>
  order
    .map(id => plugins.get(id)!)
    .filter(
      runtime =>
        (runtime.wasm || runtime.sandbox) &&
        runtime.diagnostic.status === 'loaded' &&
        runtime.manifest.side !== 'client'
    )
    .map(runtime => ({
      id: runtime.manifest.id,
      version: runtime.manifest.version,
      codeHash: runtime.codeHash ?? '',
      side: runtime.manifest.side
    }))

/**
 * strict 内容策略下，只有当前真正加载成功的插件内容可用。
 * compat 保留所有已装配插件包的内容，用于旧存档/单机受信任环境。
 */
export const loadedContentPluginIds = (
  order: readonly string[],
  plugins: ReadonlyMap<string, RuntimePlugin>,
  policy: PluginContentPolicy
): string[] => {
  if (policy === 'compat') return [...order]
  return order.filter(id => plugins.get(id)?.diagnostic.status === 'loaded')
}
