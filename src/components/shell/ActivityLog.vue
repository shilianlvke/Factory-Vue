<template>
  <section id="appActivityLog" class="app-log" :hidden="!ui.bottomOpen" :inert="!ui.bottomOpen" aria-label="活动日志">
    <div class="app-hd-head">
      <Terminal :size="14" />
      活动
      <span class="sp" />
      <button type="button" class="app-sb-btn" :disabled="!logStore.logs.length" @click="logStore.clear()">清空</button>
      <button type="button" class="app-tb-btn" aria-label="收起活动日志" @click="ui.toggleBottom()">
        <X :size="14" />
      </button>
    </div>
    <div class="app-log-body">
      <template v-if="logStore.logs.length">
        <div v-for="(entry, index) in logStore.logs" :key="index" class="app-log-row">
          <time>{{ entry.t }}</time>
          <span class="app-lv" :class="entry.lv">{{ levelName(entry.lv) }}</span>
          <span class="msg">{{ entry.msg }}</span>
        </div>
      </template>
      <p v-else class="app-muted" style="padding: 12px; font-size: 11px">暂无活动</p>
    </div>
  </section>
</template>

<script setup lang="ts">
  import { Terminal, X } from 'lucide-vue-next'
  import { useUiStore } from '@/stores/uiStore'
  import { useLogStore, type LogLevel } from '@/stores/logStore'

  const ui = useUiStore()
  const logStore = useLogStore()

  const levelName = (level: LogLevel): string => ({ info: '信息', ok: '完成', warn: '警告', err: '错误' })[level]
</script>
