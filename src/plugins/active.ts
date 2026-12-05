import type { PluginSupervisor } from './supervisor'

let active: PluginSupervisor | null = null

export function setActivePlugins(supervisor: PluginSupervisor | null): void {
  active = supervisor
}

export function getActivePlugins(): PluginSupervisor | null {
  return active
}

export function activeSimHash(): string | undefined {
  return active?.simHash
}

export function activeUiHash(): string | undefined {
  return active?.uiHash
}
