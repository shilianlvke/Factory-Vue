/**
 * 内容索引的实时视图。
 *
 * `BUILDINGS` / `RECIPES` 等常量需要在内容包切换后读到最新快照，因此这里用
 * Proxy 把属性读取、遍历与展开转发到 `getActiveContent()`，而不是在模块加载时
 * 复制一份快照。业务层只通过这些视图读取内容，不直接持有旧快照。
 */

/** 以对象形式暴露当前内容，属性读取、遍历、展开都转发到最新快照。 */
export function liveRecord<T>(get: () => Record<string, T>): Record<string, T> {
  const target: Record<string, T> = {}
  return new Proxy(target, {
    get(_target, prop) {
      if (prop === Symbol.toStringTag) return 'Object'
      return get()[prop as string]
    },
    set() {
      return false
    },
    deleteProperty() {
      return false
    },
    has(_target, prop) {
      return prop in get()
    },
    ownKeys() {
      return Reflect.ownKeys(get())
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (!(prop in get())) return undefined
      return { configurable: true, enumerable: true, writable: false, value: get()[prop as string] }
    }
  })
}

export function liveArray<T>(get: () => readonly T[]): T[] {
  const target: T[] = []
  return new Proxy(target, {
    get(_target, prop) {
      const list = get()
      if (prop === 'length') return list.length
      const value = (list as unknown as Record<PropertyKey, unknown>)[prop as PropertyKey]
      return typeof value === 'function' ? value.bind(list) : value
    },
    set() {
      return false
    },
    deleteProperty() {
      return false
    },
    has(_target, prop) {
      if (prop === 'length') return true
      if (typeof prop === 'string' && /^\d+$/.test(prop)) return Number(prop) < get().length
      return prop in (get() as unknown as object)
    },
    ownKeys() {
      const keys: Array<string | symbol> = []
      const list = get()
      for (let index = 0; index < list.length; index += 1) keys.push(String(index))
      keys.push('length')
      return keys
    },
    getOwnPropertyDescriptor(_target, prop) {
      const list = get()
      if (prop === 'length') {
        return { configurable: false, enumerable: false, writable: false, value: list.length }
      }
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        const index = Number(prop)
        if (index >= list.length) return undefined
        return { configurable: true, enumerable: true, writable: false, value: list[index] }
      }
      return undefined
    }
  })
}
