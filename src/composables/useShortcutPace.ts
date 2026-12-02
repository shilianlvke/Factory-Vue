import { toast } from 'vue-sonner'

const nextUse = new Map<string, number>()
let nextHintAt = 0

export function allowShortcut(action: string, delay: number): boolean {
  const now = performance.now()
  if (now >= (nextUse.get(action) ?? 0)) {
    nextUse.set(action, now + delay)
    return true
  }

  if (now >= nextHintAt) {
    nextHintAt = now + 3000
    toast.info('按键太快，稍等一下', { id: 'factory-shortcut-pace', duration: 1000 })
  }
  return false
}
