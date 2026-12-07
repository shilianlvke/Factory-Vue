/**
 * 插件监督器：编排加载、tick、状态存档与诊断，具体实现分布在各子模块。
 *
 * 设计原则：
 * - 一个插件失败只影响自己，core 始终可启动；
 * - 所有模拟写操作都通过宿主绑定落到当前 PlanetFactory；
 * - 插件内部状态只存在自己的 WASM 线性内存/命名空间中。
 *
 * 模块边界：
 * - manifestValidator：manifest/面板校验、依赖排序、稳定序列化；
 * - pluginLoader：信任校验、WASM/Worker 实例化、扩展注册；
 * - pluginSimulation：tick、配方 hook、命令与 UI 快照；
 * - pluginStateStore：状态捕获/恢复、孤立插件；
 * - pluginBindings：受限宿主 API；
 * - pluginDiagnostics：诊断/握手视图。
 */
import type { ContentIndex } from '@/content/runtime'
import type { MaterialId, PlanetFactory } from '@/types/factory'
import type { FactoryContext } from '@/logic/factory/engine'
import { ExtensionRegistry } from './registry'
import {
  DEFAULT_PLUGIN_LIMITS,
  type LoadedPluginPackage,
  type PluginDiagnostic,
  type PluginHostLimits,
  type PluginRuntimeSnapshot,
  type PluginUiPanel
} from './schema'
import { combineHashes } from './hash'
import type { PluginHostBindings } from './wasmHost'
import { normalizeTrustPolicy, type PluginTrustPolicy } from './trust'
import { migratePluginContent, type PluginContentMigrationReport, type PluginContentPolicy } from './contentPolicy'
import type { PluginSandbox } from './sandbox/client'
import type { PluginCommandResult, PluginSimulationState, RuntimePlugin } from './pluginRuntime'
import { sortPackages, stableJson } from './manifestValidator'
import { failPlugin, loadPluginPackage } from './pluginLoader'
import type { PluginLoadHost } from './pluginLoader'
import { createPluginBindings } from './pluginBindings'
import type { PluginBindingHost } from './pluginBindings'
import {
  afterRecipe,
  beforeTick,
  commitRecipeEvents,
  prepareTick,
  runCommand,
  runCommandAsync,
  uiSnapshot,
  uiSnapshotAsync
} from './pluginSimulation'
import type { PluginSimulationHost } from './pluginSimulation'
import { capturePluginState, orphanedPluginIds, restorePluginState } from './pluginStateStore'
import type { PluginStateHost } from './pluginStateStore'
import {
  buildRuntimeSnapshot,
  listPluginDiagnostics,
  loadedContentPluginIds,
  simulationPluginList
} from './pluginDiagnostics'

export type { PluginCommandResult } from './pluginRuntime'

export interface PluginSupervisorOptions {
  content?: ContentIndex
  gameVersion?: string
  safeMode?: boolean
  limits?: Partial<PluginHostLimits>
  source?: string
  /** 用户在设置里禁用的插件；仍保留诊断项，但不注册任何扩展。 */
  disabledPlugins?: string[]
  /** 发布者签名/密钥库/哈希 allowlist；undefined 时使用兼容默认值。 */
  trust?: Partial<PluginTrustPolicy>
  /** 内容策略：strict 时禁用/失败插件的内容也会从存档移除。 */
  contentPolicy?: PluginContentPolicy
  /** 传入时每个 WASM 插件在独立 Worker 中运行；不传则使用进程内宿主（测试/离线兼容）。 */
  sandboxFactory?: (pluginId: string) => PluginSandbox
}

/** 语义化版本范围（内容包与插件共用，见 @/core/version）。 */
import { satisfiesVersion } from '@/core/version'
export { satisfiesVersion }

export class PluginSupervisor {
  readonly registry = new ExtensionRegistry()
  readonly content?: ContentIndex
  /** 只覆盖“成功加载、且会参与模拟”的 WASM 插件；纯 UI/数据插件不应阻断联机。 */
  simHash: string
  uiHash: string
  readonly gameVersion: string
  readonly safeMode: boolean
  readonly limits: PluginHostLimits
  readonly trustPolicy: PluginTrustPolicy
  readonly contentPolicy: PluginContentPolicy
  readonly sandboxFactory?: (pluginId: string) => PluginSandbox
  readonly source: string

  private readonly plugins = new Map<string, RuntimePlugin>()
  private readonly order: string[] = []
  private readonly disabledPlugins = new Set<string>()
  /** 当前 tick 的共享状态；绑定、状态存档与模拟循环共用。 */
  private readonly sim: PluginSimulationState = { current: null, produced: null, tick: 0 }
  private readonly errors: string[] = []
  private readonly orphanedSince = new Set<string>()
  private simHostCache?: PluginSimulationHost

  private constructor(
    content: ContentIndex | undefined,
    simHash: string,
    uiHash: string,
    gameVersion: string,
    safeMode: boolean,
    limits: PluginHostLimits,
    trustPolicy: PluginTrustPolicy,
    contentPolicy: PluginContentPolicy,
    sandboxFactory: ((pluginId: string) => PluginSandbox) | undefined,
    source: string
  ) {
    this.content = content
    this.simHash = simHash
    this.uiHash = uiHash
    this.gameVersion = gameVersion
    this.safeMode = safeMode
    this.limits = limits
    this.trustPolicy = trustPolicy
    this.contentPolicy = contentPolicy
    this.sandboxFactory = sandboxFactory
    this.source = source
  }

  static async create(
    packages: LoadedPluginPackage[],
    options: PluginSupervisorOptions = {}
  ): Promise<PluginSupervisor> {
    const limits = { ...DEFAULT_PLUGIN_LIMITS, ...(options.limits ?? {}) }
    const gameVersion = options.gameVersion ?? '2.0.0'
    const sorted = sortPackages(packages, gameVersion)
    const initialHash = combineHashes([options.content?.hash ?? 'no-content'])
    const simHash = initialHash
    const uiHash = initialHash
    const trustPolicy = normalizeTrustPolicy(options.trust)
    const supervisor = new PluginSupervisor(
      options.content,
      simHash,
      uiHash,
      gameVersion,
      Boolean(options.safeMode),
      limits,
      trustPolicy,
      options.contentPolicy ?? 'compat',
      options.sandboxFactory,
      options.source ?? 'runtime'
    )
    for (const id of options.disabledPlugins ?? []) supervisor.disabledPlugins.add(id)

    for (const pkg of sorted) {
      try {
        await supervisor.loadPackage(pkg)
      } catch (error) {
        const runtime = supervisor.plugins.get(pkg.manifest.id)
        if (runtime) supervisor.fail(runtime, error instanceof Error ? error.message : String(error))
      }
    }
    supervisor.refreshHashes()
    return supervisor
  }

  /** 加载失败、纯数据或纯客户端插件不参与模拟哈希。 */
  private refreshHashes(): void {
    const contentHash = this.content?.hash ?? 'no-content'
    const simulation = this.order
      .map(id => this.plugins.get(id)!)
      .filter(
        runtime =>
          (runtime.wasm || runtime.sandbox) &&
          runtime.diagnostic.status === 'loaded' &&
          runtime.manifest.side !== 'client'
      )
      .map(runtime =>
        stableJson({
          id: runtime.manifest.id,
          version: runtime.manifest.version,
          apiVersion: runtime.manifest.apiVersion,
          gameVersion: runtime.manifest.gameVersion ?? '',
          side: runtime.manifest.side,
          capabilities: [...runtime.capabilities].sort(),
          dependencies: [...(runtime.manifest.dependencies ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
          loadAfter: [...(runtime.manifest.loadAfter ?? [])].sort(),
          codeHash: runtime.codeHash ?? 'no-code'
        })
      )
    this.simHash = combineHashes([contentHash, ...simulation])
    const ui = this.order.flatMap(id => {
      const runtime = this.plugins.get(id)!
      if (runtime.diagnostic.status !== 'loaded') return []
      return [...runtime.panels.values()]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(panel =>
          stableJson({ declaration: (runtime.manifest.ui ?? []).find(ui => ui.id === panel.id) ?? null, panel })
        )
    })
    this.uiHash = combineHashes([contentHash, ...ui])
  }

  private async loadPackage(pkg: LoadedPluginPackage): Promise<void> {
    await loadPluginPackage(this.loadHost(), pkg)
  }

  private fail(runtime: RuntimePlugin, message: string): void {
    failPlugin(this.loadHost(), runtime, message)
  }

  /** 加载器所需的监督器状态视图（保持字段私有） */
  private loadHost(): PluginLoadHost {
    return {
      plugins: this.plugins,
      order: this.order,
      registry: this.registry,
      content: this.content,
      limits: this.limits,
      trustPolicy: this.trustPolicy,
      safeMode: this.safeMode,
      disabledPlugins: this.disabledPlugins,
      errors: this.errors,
      sandboxFactory: this.sandboxFactory,
      fail: (runtime, message) => this.fail(runtime, message),
      refreshHashes: () => this.refreshHashes(),
      rollbackInventory: runtime => this.rollbackInventory(runtime),
      bindingsFor: runtime => this.bindingsFor(runtime)
    }
  }

  private bindingHost(): PluginBindingHost {
    return { content: this.content, limits: this.limits, sim: this.sim }
  }

  private stateHost(): PluginStateHost {
    return {
      plugins: this.plugins,
      order: this.order,
      limits: this.limits,
      sim: this.sim,
      orphanedSince: this.orphanedSince,
      fail: (runtime, message) => this.fail(runtime, message),
      beginOperation: runtime => this.beginOperation(runtime),
      commitOperation: runtime => this.commitOperation(runtime),
      sanitize: state => {
        this.sanitizeFactoryState(state)
      }
    }
  }

  private simulationHost(): PluginSimulationHost {
    this.simHostCache ??= {
      plugins: this.plugins,
      order: this.order,
      registry: this.registry,
      content: this.content,
      limits: this.limits,
      safeMode: this.safeMode,
      sandboxFactory: this.sandboxFactory,
      sim: this.sim,
      fail: (runtime, message) => this.fail(runtime, message),
      beginOperation: (runtime, reset) => this.beginOperation(runtime, reset),
      commitOperation: runtime => this.commitOperation(runtime),
      rollbackInventory: runtime => this.rollbackInventory(runtime)
    }
    return this.simHostCache
  }

  private beginOperation(runtime: RuntimePlugin, resetInventoryBudget = false): void {
    runtime.wasm?.beginOperation()
    runtime.inventoryJournal.clear()
    if (resetInventoryBudget) runtime.inventorySpent = 0
  }

  private commitOperation(runtime: RuntimePlugin): void {
    runtime.inventoryJournal.clear()
  }

  private rollbackInventory(runtime: RuntimePlugin): void {
    if (this.sim.current) {
      for (const [itemId, before] of runtime.inventoryJournal) {
        const stock = this.sim.current.stock as Record<string, number>
        stock[itemId] = before.stock
        if (this.sim.produced && before.produced !== undefined) {
          const produced = this.sim.produced as Record<string, number>
          produced[itemId] = before.produced
        }
      }
    }
    runtime.inventoryJournal.clear()
    runtime.inventorySpent = 0
  }

  private bindingsFor(runtime: RuntimePlugin): PluginHostBindings {
    return createPluginBindings(this.bindingHost(), runtime)
  }

  /* ------------------------------ 模拟循环 ------------------------------ */

  beforeTick(state: PlanetFactory, ctx: FactoryContext, dt: number, ratio: number): void {
    beforeTick(this.simulationHost(), state, ctx, dt, ratio)
  }

  async prepareTick(state: PlanetFactory, ctx: FactoryContext, dt: number, ratio: number): Promise<void> {
    await prepareTick(this.simulationHost(), state, ctx, dt, ratio)
  }

  async commitRecipeEvents(state: PlanetFactory, produced: Partial<Record<MaterialId, number>>): Promise<void> {
    await commitRecipeEvents(this.simulationHost(), state, produced)
  }

  /** 自定义建筑行为的速度倍率；未知/未加载插件返回 undefined，调用方应跳过该建筑。 */
  buildingSpeed(behavior: string, buildingId: string): number | undefined {
    const owner = this.registry.behaviorOwner(behavior)
    if (!owner) return undefined
    return this.plugins.get(owner)?.buildingSpeeds.get(buildingId) ?? 1
  }

  behaviorAvailable(behavior: string): boolean {
    const owner = this.registry.behaviorOwner(behavior)
    return Boolean(owner && this.plugins.get(owner)?.diagnostic.status === 'loaded')
  }

  /** 配方完成 hook：允许插件追加副产物或副作用。 */
  afterRecipe(
    state: PlanetFactory,
    buildingId: string,
    slotIndex: number,
    recipeId: string,
    produced: Partial<Record<MaterialId, number>>
  ): void {
    afterRecipe(this.simulationHost(), state, buildingId, slotIndex, recipeId, produced)
  }

  runCommand(
    state: PlanetFactory,
    pluginId: string,
    commandId: string,
    args: Record<string, unknown> = {}
  ): PluginCommandResult {
    return runCommand(this.simulationHost(), state, pluginId, commandId, args)
  }

  async runCommandAsync(
    state: PlanetFactory,
    pluginId: string,
    commandId: string,
    args: Record<string, unknown> = {}
  ): Promise<PluginCommandResult> {
    return runCommandAsync(this.simulationHost(), state, pluginId, commandId, args)
  }

  async uiSnapshotAsync(
    pluginId: string,
    buildingId: string,
    stateInput?: PlanetFactory
  ): Promise<Record<string, unknown>> {
    return uiSnapshotAsync(this.simulationHost(), pluginId, buildingId, stateInput)
  }

  panelsForBehavior(behavior: string): PluginUiPanel[] {
    return this.registry.panelsForBehavior(behavior)
  }

  uiSnapshot(pluginId: string, buildingId: string): Record<string, unknown> {
    return uiSnapshot(this.simulationHost(), pluginId, buildingId)
  }

  /* ------------------------------ 状态与诊断 ------------------------------ */

  captureState(state: PlanetFactory): void {
    capturePluginState(this.stateHost(), state)
  }

  restoreState(state: PlanetFactory): string[] {
    return restorePluginState(this.stateHost(), state)
  }

  orphaned(state: PlanetFactory): string[] {
    return orphanedPluginIds(this.stateHost(), state)
  }

  runtimeSnapshot(state?: PlanetFactory): PluginRuntimeSnapshot {
    return buildRuntimeSnapshot(
      this.order,
      this.plugins,
      { simHash: this.simHash, uiHash: this.uiHash },
      this.sim.tick,
      state ? this.orphaned(state) : []
    )
  }

  diagnostics(): PluginDiagnostic[] {
    return listPluginDiagnostics(this.order, this.plugins)
  }

  errorsList(): string[] {
    return [...this.errors]
  }

  /** 释放所有 Worker；用于服务端关停、热重载和测试收尾。 */
  dispose(): void {
    for (const runtime of this.plugins.values()) {
      runtime.sandbox?.dispose()
      runtime.sandbox = undefined
      runtime.wasm = undefined
    }
  }

  panel(pluginId: string, panelId: string): PluginUiPanel | undefined {
    return this.plugins.get(pluginId)?.panels.get(panelId)
  }

  pluginIds(): string[] {
    return [...this.order]
  }

  /** 浏览器/服务端握手用：只包含模拟相关插件。 */
  simulationPlugins(): Array<{ id: string; version: string; codeHash: string; side: string }> {
    return simulationPluginList(this.order, this.plugins)
  }

  contentAllowedBehaviors(): string[] {
    return this.registry.allBehaviorIds()
  }

  /**
   * strict 内容策略下，只有当前真正加载成功的插件内容可用。
   * compat 保留所有已装配插件包的内容，用于旧存档/单机受信任环境。
   */
  allowedContentPluginIds(): string[] {
    return loadedContentPluginIds(this.order, this.plugins, this.contentPolicy)
  }

  /** 把 strict 内容策略应用到工厂存档；返回移除统计，幂等。 */
  sanitizeFactoryState(state: PlanetFactory): PluginContentMigrationReport {
    return migratePluginContent(state, this.allowedContentPluginIds(), this.contentPolicy)
  }
}
