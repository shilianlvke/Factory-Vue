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
      <div class="starmap-star" aria-hidden="true">
        <span class="starmap-star-core" />
        <span class="starmap-star-ring starmap-star-ring--one" />
        <span class="starmap-star-ring starmap-star-ring--two" />
        <span class="starmap-star-label">{{ starLabel }}</span>
      </div>

      <button
        v-for="(slot, index) in slots"
        :key="slot.position"
        type="button"
        class="starmap-orbit-node"
        :class="{
          'is-selected': selectedPosition === slot.position,
          'is-owned': slot.own,
          'is-neighbor': !!slot.neighbor,
          'is-empty': !slot.planet && !slot.neighbor
        }"
        :style="planetStyle(index, slots.length)"
        :aria-label="`${slot.name} ${slot.meta}`"
        @click="$emit('select-planet', slot)"
      >
        <PlanetOrb v-if="slot.visual" :visual="slot.visual" size="sm" :selected="selectedPosition === slot.position" />
        <span v-else class="starmap-empty-orb" aria-hidden="true" />
        <span class="starmap-orbit-copy">
          <strong>{{ slot.name }}</strong>
          <small>{{ slot.meta }}</small>
        </span>
      </button>
    </template>

    <div v-if="nodes.length === 0 && level !== 'system'" class="starmap-empty">
      <span class="starmap-empty-mark" aria-hidden="true">◇</span>
      <span>当前层级没有已注册对象</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import PlanetOrb from '@/components/galaxy/PlanetOrb.vue'
import type { GalaxyMapView } from '@/components/galaxy/types'
import type { StarMapNode, StarMapPlanetSlot } from '@/composables/useGalaxyView'

const props = defineProps<{
  level: GalaxyMapView
  nodes: StarMapNode[]
  slots: StarMapPlanetSlot[]
  selectedNodeId?: string
  selectedPosition?: number | null
  starClass?: string
}>()

defineEmits<{
  (event: 'select-node', node: StarMapNode): void
  (event: 'select-planet', slot: StarMapPlanetSlot): void
}>()

const starLabel = computed(() => {
  const star = props.starClass || 'yellow'
  return `${star.toUpperCase()} STAR`
})

const nodeStyle = (index: number, total: number) => {
  if (total === 1) return { left: '50%', top: '48%' }
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2
  const ring = 0.58 + (index % 3) * 0.08
  return {
    left: `${50 + Math.cos(angle) * ring * 50}%`,
    top: `${49 + Math.sin(angle) * ring * 44}%`
  }
}

const planetStyle = (index: number, total: number) => {
  if (total <= 1) return { left: '50%', top: '44%' }
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2
  const ring = index % 2 === 0 ? 0.36 : 0.25
  return {
    left: `${50 + Math.cos(angle) * ring * 100}%`,
    top: `${47 + Math.sin(angle) * ring * 92}%`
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

.starmap-star {
  position: absolute;
  z-index: 1;
  top: 47%;
  left: 50%;
  display: grid;
  width: 120px;
  height: 120px;
  place-items: center;
  transform: translate(-50%, -50%);
}

.starmap-star-core {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 32%, #fff3c9, #e8ad56 48%, #8c4f21 100%);
  box-shadow: 0 0 34px 8px rgba(232, 173, 86, 0.42), 0 0 96px 22px rgba(232, 173, 86, 0.14);
}

.starmap-star-ring {
  position: absolute;
  border: 1px solid rgba(216, 169, 94, 0.18);
  border-radius: 50%;
}

.starmap-star-ring--one {
  width: 78px;
  height: 78px;
}

.starmap-star-ring--two {
  width: 118px;
  height: 118px;
}

.starmap-star-label {
  position: absolute;
  top: calc(50% + 42px);
  color: rgba(216, 169, 94, 0.72);
  font-size: 8px;
  letter-spacing: 0.18em;
  white-space: nowrap;
}

.starmap-orbit-node {
  position: absolute;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 8px 5px 5px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: rgba(6, 11, 19, 0.72);
  color: var(--bone, #e6edf6);
  text-align: left;
  transform: translate(-50%, -50%);
  transition: border-color 160ms ease, background 160ms ease;
}

.starmap-orbit-node:hover,
.starmap-orbit-node.is-selected {
  border-color: rgba(216, 169, 94, 0.65);
  background: rgba(25, 21, 14, 0.9);
}

.starmap-orbit-node.is-owned {
  border-color: rgba(104, 211, 168, 0.36);
}

.starmap-orbit-node.is-neighbor {
  border-color: rgba(196, 132, 252, 0.34);
}

.starmap-empty-orb {
  width: 24px;
  height: 24px;
  border: 1px dashed rgba(143, 160, 181, 0.45);
  border-radius: 50%;
}

.starmap-orbit-copy {
  display: flex;
  max-width: 108px;
  flex-direction: column;
}

.starmap-orbit-copy strong {
  overflow: hidden;
  font-size: 10px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.starmap-orbit-copy small {
  color: var(--text-3, #8fa0b5);
  font-size: 8px;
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
  .starmap-node-copy small,
  .starmap-orbit-copy small {
    display: none;
  }

  .starmap-node {
    padding-right: 7px;
  }
}
</style>