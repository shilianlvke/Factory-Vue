import { computed, ref, watch, type Ref } from 'vue'
import { useFactoryStore } from '@/stores/factoryStore'
import { useGameStore } from '@/stores/gameStore'
import { useNetStore } from '@/stores/netStore'

/** 两次权威结算之间，按当前游戏速度补间最多一秒的画面进度。 */
export function useFactoryProgress(active: Readonly<Ref<boolean>>) {
  const factory = useFactoryStore()
  const game = useGameStore()
  const net = useNetStore()
  const elapsed = ref(0)
  let sampledAt = 0
  const running = computed(() => active.value && !game.isPaused && (!net.enabled || net.status === 'online'))
  watch(() => factory.revision, () => {
    sampledAt = performance.now()
    elapsed.value = 0
  })
  watch(running, (value, _previous, onCleanup) => {
    sampledAt = performance.now()
    elapsed.value = 0
    if (!value) return
    const timer = setInterval(() => {
      elapsed.value = Math.min(1, (performance.now() - sampledAt) / 1000)
    }, 32)
    onCleanup(() => clearInterval(timer))
  }, { immediate: true })

  const elapsedGameSeconds = computed(() => running.value ? elapsed.value * (game.gameSpeed || 1) : 0)
  return { elapsedGameSeconds }
}

/** 循环生产在两次结算之间按速率推进，下一次结算以服务器或本地引擎为准。 */
export function cycleProgressPercent(progress: number, rate: number, elapsed: number): number {
  const settled = Math.max(0, Math.min(1, progress))
  if (rate <= 0 || elapsed <= 0 || settled === 1) return settled * 100
  return ((settled + rate * elapsed) % 1) * 100
}
