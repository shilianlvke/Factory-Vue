<template>
  <div class="starmap-canvas" :class="`is-${level}`">
    <div class="starmap-grid" aria-hidden="true" />
    <div class="starmap-vignette" aria-hidden="true" />

    <template v-if="level !== 'system'">
      <button
        v-for="(node, index) in nodes"
        :key="node.id"
        type="button"
        class="starmap-node"
        :class="{ 'is-selected': selectedNodeId === node.id, 'is-scanned': node.scanned }"
        :style="nodeStyle(index, nodes.length)"
        :aria-label="`${node.label} ${node.sub}`"
        @click="$emit('select-node', node)"
      >
        <span class="starmap-node-core"><i /></span>
        <span class="starmap-node-copy">
          <strong>{{ node.label }}</strong>
          <small>{{ node.sub }}</small>
        </span>
      </button>
    </template>

    <template v-else>
      <SystemOrbitScene
        :star-class="starClass"
        :planets="orbitPlanets"
        :selected="selectedPosition ?? null"
        @select="lane => selectLane(lane)"
      />
    </template>

    <div v-if="nodes.length === 0 && level !== 'system'" class="starmap-empty">
      <span class="starmap-empty-mark" aria-hidden="true">◇</span>
      <span>当前层级没有已注册对象</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { GalaxyMapView } from '@/components/galaxy/types'
import type { StarMapNode, StarMapPlanetSlot } from '@/composables/useGalaxyView'
import SystemOrbitScene from './SystemOrbitScene.vue'
import type { OrbitScenePlanet } from './systemOrbitScene'

const props = defineProps<{
  level: GalaxyMapView
  nodes: StarMapNode[]
  slots: StarMapPlanetSlot[]
  selectedNodeId?: string
  selectedPosition?: number | null
  starClass?: string
}>()

const emit = defineEmits<{
  (event: 'select-node', node: StarMapNode): void
  (event: 'select-planet', slot: StarMapPlanetSlot): void
}>()

/** 恒星系层级交给共用 3D 场景：槽位只描述轨道与行星外观，动画由场景自己推进。 */
const orbitPlanets = computed<OrbitScenePlanet[]>(() =>
  props.slots
    .filter(slot => Boolean(slot.visual))
    .map(slot => ({
      lane: slot.position,
      biome: slot.planet?.biome || slot.visual?.biome || 'rocky',
      name: `轨道 ${String(slot.position).padStart(2, '0')}`,
      satellites: slot.planet?.satelliteCount ?? 0,
      accent: slot.visual?.accent,
      dimmed: !slot.planet && !slot.neighbor
    }))
)

const selectLane = (lane: number | null) => {
  const slot = lane === null ? null : props.slots.find(item => item.position === lane)
  if (slot) emit('select-planet', slot)
}

const nodeStyle = (index: number, total: number) => {
  if (total === 1) return { left: '50%', top: '48%' }
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2
  const ring = 0.58 + (index % 3) * 0.08
  return {
    left: `${50 + Math.cos(angle) * ring * 50}%`,
    top: `${49 + Math.sin(angle) * ring * 44}%`
  }
}
</script>

<style scoped>
.starmap-canvas {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background:
    radial-gradient(circle at 50% 44%, rgba(86, 131, 194, 0.16), transparent 42%),
    radial-gradient(circle at 74% 24%, rgba(189, 131, 74, 0.1), transparent 36%),
    #05080f;
}

.starmap-grid {
  position: absolute;
  inset: 0;
  opacity: 0.32;
  background-image:
    linear-gradient(rgba(127, 166, 214, 0.08) 1px, transparent 1px),
    linear-gradient(90deg, rgba(127, 166, 214, 0.08) 1px, transparent 1px);
  background-size: 72px 72px;
  mask-image: radial-gradient(circle at 50% 46%, #000 30%, transparent 78%);
}

.starmap-vignette {
  position: absolute;
  inset: 0;
  box-shadow: inset 0 0 180px 60px rgba(0, 0, 0, 0.72);
  pointer-events: none;
}

.starmap-node {
  position: absolute;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 6px 10px 6px 7px;
  border: 1px solid rgba(127, 166, 214, 0.28);
  border-radius: 10px;
  background: rgba(7, 13, 23, 0.78);
  color: var(--bone, #e6edf6);
  text-align: left;
  transform: translate(-50%, -50%);
  transition: border-color 160ms ease, background 160ms ease, transform 160ms ease;
}

.starmap-node:hover,
.starmap-node.is-selected {
  border-color: rgba(216, 169, 94, 0.72);
  background: rgba(28, 23, 16, 0.92);
  transform: translate(-50%, -50%) scale(1.03);
}

.starmap-node-core {
  position: relative;
  display: grid;
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid rgba(127, 166, 214, 0.5);
  border-radius: 50%;
}

.starmap-node-core i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #7f9fc4;
  box-shadow: 0 0 10px rgba(127, 159, 196, 0.8);
}

.starmap-node.is-scanned .starmap-node-core {
  border-color: rgba(104, 211, 168, 0.66);
}

.starmap-node.is-scanned .starmap-node-core i {
  background: #68d3a8;
  box-shadow: 0 0 12px rgba(104, 211, 168, 0.8);
}

.starmap-node-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
}

.starmap-node-copy strong {
  overflow: hidden;
  font-size: 11px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.starmap-node-copy small {
  color: var(--text-3, #8fa0b5);
  font-size: 9px;
  white-space: nowrap;
}

.starmap-empty {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--text-3, #8fa0b5);
  font-size: 12px;
  transform: translate(-50%, -50%);
}

.starmap-empty-mark {
  color: rgba(216, 169, 94, 0.6);
  font-size: 26px;
}

@media (max-width: 720px) {
  .starmap-node-copy small {
    display: none;
  }

  .starmap-node {
    padding-right: 7px;
  }
}
</style>