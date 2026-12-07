/**
 * 宿主绑定：插件通过受限 API 读写状态、库存、随机数与日志。
 *
 * 所有写操作都受能力声明与预算限制；库存写入记录 journal，失败时由监督器回滚。
 */
import type { ContentIndex } from '@/content/runtime'
import type { MaterialId } from '@/types/factory'
import type { PluginCapability, PluginHostLimits } from './schema'
import { hashText } from './hash'
import type { PluginHostBindings } from './wasmHost'
import type { PluginSimulationState, RuntimePlugin } from './pluginRuntime'
import { assertPluginStateBudget } from './pluginStateStore'

export interface PluginBindingHost {
  content?: ContentIndex
  limits: PluginHostLimits
  sim: PluginSimulationState
}

export const createPluginBindings = (host: PluginBindingHost, runtime: RuntimePlugin): PluginHostBindings => {
  const can = (capability: PluginCapability): boolean => runtime.capabilities.has(capability)
  return {
    log: message => {
      const text = message.slice(0, 200)
      if (runtime.logs.length >= 20) runtime.logs.shift()
      runtime.logs.push(text)
      if (runtime.recentLogs.length >= 20) runtime.recentLogs.shift()
      runtime.recentLogs.push(text)
    },
    getState: key => (can('storage') ? runtime.state.get(key) : undefined),
    setState: (key, value) => {
      if (!can('storage')) throw new Error('插件未声明 storage 能力')
      if (key.length > 128 || value.length > 2048) throw new Error('插件状态键值超限')
      assertPluginStateBudget(runtime, host.limits, key, value)
      runtime.state.set(key, value)
    },
    inventoryGet: itemId => {
      if (!can('sim:inventory')) return 0
      if (!host.content?.materials[itemId]) return 0
      return host.sim.current?.stock[itemId as MaterialId] ?? 0
    },
    inventoryAdd: (itemId, amount) => {
      if (!can('sim:inventory')) return
      if (!host.sim.current || !host.content?.materials[itemId]) return
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return
      if (runtime.inventorySpent + amount > host.limits.maxInventoryWritePerTick) {
        throw new Error(`插件库存写入超过单 tick 上限 ${host.limits.maxInventoryWritePerTick}`)
      }
      const id = itemId as MaterialId
      if (!runtime.inventoryJournal.has(id)) {
        const produced = host.sim.produced as Record<string, number> | null
        runtime.inventoryJournal.set(id, {
          stock: host.sim.current.stock[id] ?? 0,
          produced: produced ? produced[id] : undefined
        })
      }
      runtime.inventorySpent += amount
      host.sim.current.stock[id] = (host.sim.current.stock[id] ?? 0) + amount
      if (host.sim.produced) host.sim.produced[id] = (host.sim.produced[id] ?? 0) + amount
    },
    inventoryRemove: (itemId, amount) => {
      if (!can('sim:inventory')) return false
      if (!host.sim.current || !host.content?.materials[itemId]) return false
      if (!Number.isFinite(amount) || amount <= 0) return false
      const id = itemId as MaterialId
      const current = host.sim.current.stock[id] ?? 0
      if (current < amount) return false
      if (!runtime.inventoryJournal.has(id)) {
        const produced = host.sim.produced as Record<string, number> | null
        runtime.inventoryJournal.set(id, {
          stock: current,
          produced: produced ? produced[id] : undefined
        })
      }
      host.sim.current.stock[id] = current - amount
      return true
    },
    rngU32: () => {
      runtime.rngCounter = (runtime.rngCounter + 1) >>> 0
      return xorshift32(hashText(`${runtime.manifest.id}:${host.sim.tick}:${runtime.rngCounter}`))
    },
    emit: event => {
      if (!can('sim:event')) return
      if (runtime.events.length >= 50) runtime.events.shift()
      runtime.events.push(event.slice(0, 200))
    }
  }
}

const xorshift32 = (seedHex: string): number => {
  let state = Number.parseInt(seedHex.slice(0, 8), 16) >>> 0
  state ^= state << 13
  state >>>= 0
  state ^= state >> 17
  state ^= state << 5
  return state >>> 0
}
