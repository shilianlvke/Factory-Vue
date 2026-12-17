<template>
  <svg
    class="app-sb-ic"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <template v-if="name === 'clock'">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.6V12l3 1.9" />
    </template>
    <template v-else-if="name === 'power'">
      <path d="M12 3.5v7.2M7 6.6a7.2 7.2 0 1 0 10 0" />
    </template>
    <template v-else-if="name === 'box'">
      <path d="M12 3l8 4.2v9.6L12 21l-8-4.2V7.2zM4 7.2l8 4.3 8-4.3M12 11.5V21" />
    </template>
    <template v-else-if="name === 'factory'">
      <path d="M4 20V8.8l4.8 2.8V8.8l4.8 2.8V6h5.4v14z" />
      <path d="M8.2 20v-3.2h2.4V20M14.2 16h2.6" />
    </template>
    <template v-else-if="name === 'flask'">
      <path d="M9.5 3.5h5M10.5 3.5v5.2L5.7 18.2A1.6 1.6 0 0 0 7.1 20.5h9.8a1.6 1.6 0 0 0 1.4-2.3L13.5 8.7V3.5" />
      <path d="M8.4 14.4h7.2" />
    </template>
    <template v-else-if="name === 'coin'">
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.4l1.35 2.95 3.25.32-2.43 2.16.7 3.18L12 14.45l-2.87 1.56.7-3.18-2.43-2.16 3.25-.32z" />
    </template>
    <template v-else-if="name === 'wifi'">
      <path d="M3.8 9.2a12 12 0 0 1 16.4 0M6.8 12.8a7.6 7.6 0 0 1 10.4 0M9.7 16.2a3.4 3.4 0 0 1 4.6 0" />
      <circle cx="12" cy="19.4" r=".7" />
    </template>
    <template v-else-if="name === 'wifi-off'">
      <path d="M3.8 9.2a12 12 0 0 1 16.4 0M6.8 12.8a7.6 7.6 0 0 1 10.4 0M9.7 16.2a3.4 3.4 0 0 1 4.6 0" />
      <path d="M4.5 4.5l15 15" />
    </template>
    <template v-else-if="name === 'drive'">
      <path d="M5 4.5h10.8L19 7.7v11.8H5z" />
      <path d="M8 4.5v5.2h7V4.5M8 19.5v-5.6h8v5.6" />
    </template>
    <template v-else-if="name === 'terminal'">
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="M7 9.5l3 2.6-3 2.6M12.4 15h4.2" />
    </template>
  </svg>
</template>

<script setup lang="ts">
  export type StatusIconName = 'clock' | 'power' | 'box' | 'factory' | 'flask' | 'coin' | 'wifi' | 'wifi-off' | 'drive' | 'terminal'

  defineProps<{ name: StatusIconName }>()
</script>

<style scoped>
  .app-sb-ic {
    width: 14px;
    height: 14px;
    flex: none;
  }
</style>
