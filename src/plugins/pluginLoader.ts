/**
 * 插件加载：manifest/信任校验、WASM/Worker 实例化与扩展注册。
 *
 * 通过 PluginLoadHost 访问监督器状态，便于单独理解与测试。
 */
import type { ContentIndex } from '@/content/runtime'
import type { ExtensionRegistry } from './registry'
import { PluginRegistrationError } from './registry'
import type {
  LoadedPluginPackage,
  PluginCapability,
  PluginDiagnostic,
  PluginHostLimits,
  PluginRegistration
} from './schema'
import { MAX_PLUGIN_WASM_BYTES, PLUGIN_API_VERSION } from './schema'
import { bytesToBase64, hashBytes, hashText, legacyHashBytes, legacyHashText } from './hash'
import { instantiateWasmPlugin, type PluginHostBindings } from './wasmHost'
import { verifyPluginTrust, type PluginTrustPolicy } from './trust'
import { satisfiesVersion } from '@/core/version'
import { CAPABILITY_SET, manifestError, panelError, readRegistration, stableJson } from './manifestValidator'
import type { RuntimePlugin } from './pluginRuntime'
import type { PluginSandbox } from './sandbox/client'

export interface PluginLoadHost {
  plugins: Map<string, RuntimePlugin>
  order: string[]
  registry: ExtensionRegistry
  content?: ContentIndex
  limits: PluginHostLimits
  trustPolicy: PluginTrustPolicy
  safeMode: boolean
  disabledPlugins: Set<string>
  errors: string[]
  sandboxFactory?: (pluginId: string) => PluginSandbox
  fail(runtime: RuntimePlugin, message: string): void
  refreshHashes(): void
  rollbackInventory(runtime: RuntimePlugin): void
  bindingsFor(runtime: RuntimePlugin): PluginHostBindings
}

/** 统一的失败处理：回滚库存、清空注册与运行时、刷新哈希 */
export const failPlugin = (host: PluginLoadHost, runtime: RuntimePlugin, message: string): void => {
  if (runtime.diagnostic.status === 'error' && runtime.diagnostic.error === message) return
  host.rollbackInventory(runtime)
  runtime.diagnostic.status = 'error'
  runtime.diagnostic.error = message
  runtime.diagnostic.disabledReason = message
  host.errors.push(`${runtime.manifest.id}: ${message}`)
  host.registry.unregisterPlugin(runtime.manifest.id)
  runtime.panels.clear()
  runtime.buildingSpeeds.clear()
  runtime.state.clear()
  runtime.events.length = 0
  runtime.diagnostic.behaviors = []
  runtime.diagnostic.systems = []
  runtime.diagnostic.commands = []
  runtime.diagnostic.panels = []
  // 释放失败插件的线性内存；保留 codeHash/memoryBytes 供诊断展示。
  runtime.wasm = undefined
  runtime.sandbox?.dispose()
  runtime.sandbox = undefined
  runtime.pendingFrame = undefined
  runtime.pendingRecipeEvents.length = 0
  host.refreshHashes()
}

export const loadPluginPackage = async (host: PluginLoadHost, pkg: LoadedPluginPackage): Promise<void> => {
  const manifest = pkg.manifest
  const capabilities = new Set(
    (manifest.capabilities ?? []).filter((item): item is PluginCapability => CAPABILITY_SET.has(item))
  )
  const diagnostic: PluginDiagnostic = {
    pluginId: manifest.id,
    name: manifest.name,
    version: manifest.version,
    status: 'loaded',
    side: manifest.side,
    loadOrder: host.order.length,
    capabilities: [...capabilities],
    behaviors: [],
    systems: [],
    commands: [],
    panels: [],
    calls: 0
  }
  const runtime: RuntimePlugin = {
    manifest,
    content: pkg.content,
    capabilities,
    panels: new Map(),
    state: new Map(),
    diagnostic,
    trust: 'unverified',
    buildingSpeeds: new Map(),
    pendingRecipeEvents: [],
    rngCounter: 0,
    logs: [],
    recentLogs: [],
    events: [],
    commandCalls: 0,
    slowTickStreak: 0,
    inventoryJournal: new Map(),
    inventorySpent: 0
  }
  host.plugins.set(manifest.id, runtime)
  host.order.push(manifest.id)
  if (host.order.length > host.limits.maxPlugins) {
    return host.fail(runtime, `插件数量超过上限 ${host.limits.maxPlugins}`)
  }

  if (host.disabledPlugins.has(manifest.id)) {
    diagnostic.status = 'disabled'
    diagnostic.disabledReason = '已在设置中禁用'
    return
  }

  const error = manifestError(manifest)
  if (error) return host.fail(runtime, error)
  if (pkg.loadError) return host.fail(runtime, pkg.loadError)

  if (host.safeMode && manifest.entry) {
    diagnostic.status = 'disabled'
    diagnostic.disabledReason = '安全模式仅允许纯数据插件'
    return
  }

  if (manifest.dependencies?.length) {
    for (const dep of manifest.dependencies) {
      const target = host.plugins.get(dep.id)
      if (!target) return host.fail(runtime, `依赖缺失：${dep.id}`)
      if (target.diagnostic.status !== 'loaded') return host.fail(runtime, `依赖未加载：${dep.id}`)
      if (!satisfiesVersion(target.manifest.version, dep.version)) {
        return host.fail(runtime, `依赖版本不满足：${dep.id}@${target.manifest.version}，需要 ${dep.version ?? '*'}`)
      }
    }
  }

  // UI 面板在 WASM 之前加载：数据驱动面板即使插件行为不可用也能显示诊断。
  for (const declaration of manifest.ui ?? []) {
    const panel = pkg.panels?.[declaration.entry]
    if (!panel) return host.fail(runtime, `UI 入口缺失：${declaration.entry}`)
    const panelProblem = panelError(manifest.id, panel)
    if (panelProblem) return host.fail(runtime, panelProblem)
    runtime.panels.set(panel.id, panel)
    host.registry.registerPanel({ pluginId: manifest.id, capabilities: runtime.capabilities }, panel)
  }

  const wasmBytes = pkg.wasm
  if (!manifest.entry && !pkg.content) return host.fail(runtime, '插件既没有入口也没有内容')
  if (manifest.entry && !wasmBytes) return host.fail(runtime, `插件入口缺失：${manifest.entry}`)
  if (wasmBytes && wasmBytes.byteLength > MAX_PLUGIN_WASM_BYTES) {
    return host.fail(runtime, `WASM 超过上限：${wasmBytes.byteLength}`)
  }

  try {
    const contentJson = pkg.content ? stableJson(pkg.content) : ''
    runtime.contentHash = pkg.content ? hashText(contentJson) : 'no-content'
    runtime.codeHash = wasmBytes ? hashBytes(new Uint8Array(wasmBytes)) : 'no-code'
    // 迁移期双验：旧 manifest 可能仍写 16 位哈希
    runtime.legacyContentHash = pkg.content ? legacyHashText(contentJson) : 'no-content'
    runtime.legacyCodeHash = wasmBytes ? legacyHashBytes(new Uint8Array(wasmBytes)) : 'no-code'
    const manifestCodeOk =
      !manifest.codeHash || manifest.codeHash === runtime.codeHash || manifest.codeHash === runtime.legacyCodeHash
    const manifestContentOk =
      !manifest.contentHash ||
      manifest.contentHash === runtime.contentHash ||
      manifest.contentHash === runtime.legacyContentHash
    if (!manifestCodeOk) throw new Error('manifest codeHash 与包内代码不一致')
    if (!manifestContentOk) throw new Error('manifest contentHash 与包内容不一致')
    const trust = await verifyPluginTrust(manifest, runtime.codeHash, runtime.contentHash, host.trustPolicy, {
      codeHash: runtime.legacyCodeHash,
      contentHash: runtime.legacyContentHash
    })
    runtime.trust = trust.trust
    diagnostic.trust = trust.trust
    diagnostic.publisher = manifest.publisher?.id
    diagnostic.publisherKeyId = manifest.publisher?.keyId
    if (!trust.ok) throw new Error(trust.error ?? '插件信任校验失败')
    diagnostic.codeHash = runtime.codeHash

    // 纯数据插件也要经过签名/allowlist 校验；校验通过后无需实例化 WASM。
    if (!manifest.entry) {
      diagnostic.behaviors = host.registry.behaviorIds(manifest.id)
      diagnostic.systems = host.registry.systemIds(manifest.id)
      diagnostic.commands = host.registry.commandIds(manifest.id)
      diagnostic.panels = host.registry.panelIds(manifest.id)
      return
    }

    let registration: PluginRegistration
    if (!wasmBytes) throw new Error(`插件入口缺失：${manifest.entry ?? ''}`)
    if (host.sandboxFactory) {
      const sandbox = host.sandboxFactory(manifest.id)
      runtime.sandbox = sandbox
      const loaded = await sandbox.load({
        wasm: wasmBytes,
        pluginId: manifest.id,
        contentHash: runtime.contentHash,
        limits: host.limits,
        allowedItems: Object.keys(host.content?.materials ?? {})
      })
      if (!loaded.ok) throw new Error(loaded.error ?? '插件 Worker 加载失败')
      registration = loaded.registration ?? {}
      diagnostic.memoryBytes = loaded.memoryBytes
      diagnostic.terminated = false
      if (loaded.wasmState) {
        runtime.stateMirror = { wasm: bytesToBase64(loaded.wasmState), kv: Object.fromEntries(runtime.state) }
      }
    } else {
      const bindings = host.bindingsFor(runtime)
      const wasm = await instantiateWasmPlugin(wasmBytes, { pluginId: manifest.id, bindings, limits: host.limits })
      runtime.wasm = wasm
      wasm.beginOperation()
      if (wasm.hasExport('plugin_api_version')) {
        const binaryApi = wasm.callNumber('plugin_api_version').value
        if (binaryApi !== PLUGIN_API_VERSION) {
          throw new Error(`WASM API 版本不兼容：${binaryApi}，需要 ${PLUGIN_API_VERSION}`)
        }
      }
      diagnostic.memoryBytes = wasm.memoryBytes
      registration = readRegistration(wasm)
      if (wasm.hasExport('plugin_init')) {
        const seed = hashText(`${manifest.id}:${host.content?.hash ?? 'no-content'}`)
        wasm.callOptional('plugin_init', [Number.parseInt(seed.slice(0, 8), 16) >>> 0])
      }
    }
    const totalMemory = host.order.reduce((sum, id) => sum + (host.plugins.get(id)?.diagnostic.memoryBytes ?? 0), 0)
    if (totalMemory > host.limits.maxTotalMemoryBytes) {
      throw new Error(`插件内存合计超过上限 ${host.limits.maxTotalMemoryBytes}`)
    }
    diagnostic.codeHash = runtime.codeHash
    if (
      manifest.side === 'client' &&
      ((registration.behaviors?.length ?? 0) > 0 ||
        (registration.systems?.length ?? 0) > 0 ||
        (registration.commands?.length ?? 0) > 0)
    ) {
      throw new PluginRegistrationError('client 侧插件不能注册 behavior/system/command')
    }
    const owner = { pluginId: manifest.id, capabilities: runtime.capabilities }
    for (const id of registration.behaviors ?? []) host.registry.registerBehavior(owner, id)
    for (const id of registration.systems ?? []) host.registry.registerSystem(owner, id)
    for (const id of registration.commands ?? []) host.registry.registerCommand(owner, id)
    for (const uiId of registration.ui ?? []) {
      if (!runtime.panels.has(uiId)) throw new PluginRegistrationError(`WASM 注册了未声明的 UI：${uiId}`)
    }
    diagnostic.behaviors = host.registry.behaviorIds(manifest.id)
    diagnostic.systems = host.registry.systemIds(manifest.id)
    diagnostic.commands = host.registry.commandIds(manifest.id)
    diagnostic.panels = host.registry.panelIds(manifest.id)
  } catch (error) {
    host.fail(runtime, error instanceof Error ? error.message : String(error))
  }
}
