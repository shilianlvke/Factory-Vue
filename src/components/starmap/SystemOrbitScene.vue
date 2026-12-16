<template>
  <div ref="host" class="starmap-orbit-scene" role="img" :aria-label="ariaLabel" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createOrbitScene, type OrbitSceneHandle, type OrbitScenePlanet } from './systemOrbitScene'

const props = defineProps<{
  starClass?: string
  planets: OrbitScenePlanet[]
  selected?: number | null
}>()

const emit = defineEmits<{
  (event: 'select', lane: number | null): void
}>()

const host = ref<HTMLElement | null>(null)
let scene: OrbitSceneHandle | null = null

const ariaLabel = '恒星系三维轨道视图：中心恒星与行星轨道，行星沿轨道运行'

const sync = () => {
  scene?.setSystem({ starClass: props.starClass, planets: props.planets })
  scene?.select(props.selected ?? null)
}

onMounted(() => {
  if (!host.value) return
  scene = createOrbitScene(host.value, {
    onPick: lane => emit('select', lane)
  })
  sync()
})

watch(
  () => props.planets,
  () => sync(),
  { deep: true }
)

watch(
  () => props.selected,
  value => scene?.select(value ?? null)
)

onBeforeUnmount(() => {
  scene?.dispose()
  scene = null
})
</script>

<style scoped>
.starmap-orbit-scene {
  position: absolute;
  inset: 0;
}

.starmap-orbit-scene :deep(canvas) {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
