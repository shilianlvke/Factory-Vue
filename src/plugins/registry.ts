/**
 * 扩展注册表：把插件声明的 behavior / system / command / UI 挂到稳定扩展点。
 *
 * 注册表只保存元数据，不持有插件实例；执行由 PluginSupervisor 转交给 WASM 宿主。
 */
import type { PluginCapability, PluginUiPanel } from './schema'

export interface ExtensionOwner {
  pluginId: string
  capabilities: Set<PluginCapability>
}

export class PluginRegistrationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PluginRegistrationError'
  }
}

function assertNamespaced(pluginId: string, id: string, kind: string): void {
  if (!id.startsWith(`${pluginId}:`)) {
    throw new PluginRegistrationError(`${kind} 必须使用插件命名空间：${id}`)
  }
}

export class ExtensionRegistry {
  private readonly behaviors = new Map<string, string>()
  private readonly systems = new Map<string, string>()
  private readonly commands = new Map<string, string>()
  private readonly panels = new Map<string, { pluginId: string; panel: PluginUiPanel }>()

  registerBehavior(owner: ExtensionOwner, id: string): void {
    this.assertCapability(owner, 'sim:building', 'behavior')
    assertNamespaced(owner.pluginId, id, 'behavior')
    this.assertUnique(this.behaviors, id, 'behavior', owner.pluginId)
    this.behaviors.set(id, owner.pluginId)
  }

  registerSystem(owner: ExtensionOwner, id: string): void {
    this.assertCapability(owner, 'sim:tick', 'system')
    assertNamespaced(owner.pluginId, id, 'system')
    this.assertUnique(this.systems, id, 'system', owner.pluginId)
    this.systems.set(id, owner.pluginId)
  }

  registerCommand(owner: ExtensionOwner, id: string): void {
    this.assertCapability(owner, 'sim:command', 'command')
    assertNamespaced(owner.pluginId, id, 'command')
    this.assertUnique(this.commands, id, 'command', owner.pluginId)
    this.commands.set(id, owner.pluginId)
  }

  registerPanel(owner: ExtensionOwner, panel: PluginUiPanel): void {
    this.assertCapability(owner, 'ui:panel', 'UI panel')
    assertNamespaced(owner.pluginId, panel.id, 'UI panel')
    const existing = this.panels.get(panel.id)
    if (existing && existing.pluginId !== owner.pluginId) {
      throw new PluginRegistrationError(`UI panel 重复：${panel.id}`)
    }
    this.panels.set(panel.id, { pluginId: owner.pluginId, panel })
  }

  behaviorOwner(id: string): string | undefined {
    return this.behaviors.get(id)
  }

  commandOwner(id: string): string | undefined {
    return this.commands.get(id)
  }

  behaviorIds(pluginId: string): string[] {
    return [...this.behaviors]
      .filter(([, owner]) => owner === pluginId)
      .map(([id]) => id)
      .sort()
  }

  systemIds(pluginId: string): string[] {
    return [...this.systems]
      .filter(([, owner]) => owner === pluginId)
      .map(([id]) => id)
      .sort()
  }

  commandIds(pluginId: string): string[] {
    return [...this.commands]
      .filter(([, owner]) => owner === pluginId)
      .map(([id]) => id)
      .sort()
  }

  panelIds(pluginId: string): string[] {
    return [...this.panels]
      .filter(([, entry]) => entry.pluginId === pluginId)
      .map(([id]) => id)
      .sort()
  }

  panelsForBehavior(behavior: string): PluginUiPanel[] {
    return [...this.panels.values()]
      .filter(entry => entry.panel.slot === 'building.inspector' && entry.panel.behavior === behavior)
      .map(entry => entry.panel)
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  allBehaviorIds(): string[] {
    return [...this.behaviors.keys()].sort()
  }

  /** 插件失败/禁用时移除它的所有扩展点，避免留下幽灵面板和半注册行为。 */
  unregisterPlugin(pluginId: string): void {
    for (const [id, owner] of [...this.behaviors]) if (owner === pluginId) this.behaviors.delete(id)
    for (const [id, owner] of [...this.systems]) if (owner === pluginId) this.systems.delete(id)
    for (const [id, owner] of [...this.commands]) if (owner === pluginId) this.commands.delete(id)
    for (const [id, entry] of [...this.panels]) if (entry.pluginId === pluginId) this.panels.delete(id)
  }

  clear(): void {
    this.behaviors.clear()
    this.systems.clear()
    this.commands.clear()
    this.panels.clear()
  }

  private assertCapability(owner: ExtensionOwner, capability: PluginCapability, kind: string): void {
    if (!owner.capabilities.has(capability)) {
      throw new PluginRegistrationError(`插件 ${owner.pluginId} 缺少 ${capability} 能力，不能注册 ${kind}`)
    }
  }

  private assertUnique(map: Map<string, string>, id: string, kind: string, pluginId: string): void {
    const owner = map.get(id)
    if (owner) throw new PluginRegistrationError(`${kind} 重复注册：${id}（已由 ${owner} 注册）`)
    void pluginId
  }
}
