<template>
  <Teleport to="body">
    <div
      v-if="netStore.modSync"
      class="fixed inset-0 z-[1200] flex items-center justify-center bg-[var(--scrim)] p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mod-sync-title"
    >
      <div class="w-full max-w-lg rounded-2xl border border-border bg-card p-5 text-foreground shadow-2xl">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 id="mod-sync-title" class="text-base font-semibold">服务器模组同步</h2>
            <p class="mt-1 text-2xs leading-relaxed text-muted-foreground">
              服务器内容或插件与本地不一致。同步只会在你确认后下载，并校验每个包的 SHA-256。
            </p>
          </div>
          <button
            v-if="netStore.modSync.status !== 'downloading'"
            class="rounded-md p-1 text-muted-foreground hover:bg-muted/40 hover:text-foreground"
            aria-label="关闭"
            @click="netStore.cancelModSync()"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <div v-if="netStore.modSync.status === 'checking'" class="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 class="h-4 w-4 animate-spin" />
          <span>正在检查服务器模组清单…</span>
        </div>

        <div v-else-if="plan" class="mt-4 space-y-3 text-xs leading-relaxed">
          <section v-if="plan.need.length" class="rounded-lg border border-border/60 bg-muted/20 p-3">
            <p class="font-medium text-foreground">需要下载 / 更新（{{ plan.need.length }}）</p>
            <ul class="mt-1.5 space-y-1 text-muted-foreground">
              <li v-for="pkg in plan.need" :key="pkg.id" class="flex items-center justify-between gap-3">
                <span class="truncate font-mono">{{ pkg.id }}@{{ pkg.version }}</span>
                <span class="shrink-0 opacity-70">{{ formatSize(pkg.bytes) }}</span>
              </li>
            </ul>
          </section>

          <section v-if="plan.disable.length" class="rounded-lg border border-[var(--warn)]/40 bg-[var(--warn)]/10 p-3">
            <p class="font-medium text-[var(--warn)]">将禁用本地多余内容包（{{ plan.disable.length }}）</p>
            <p class="mt-1 text-muted-foreground">
              {{ plan.disable.map(pack => `${pack.id}@${pack.version}`).join('、') }}
            </p>
          </section>

          <section v-if="plan.unavailable.length" class="rounded-lg border border-destructive/30 bg-destructive/10 p-3">
            <p class="font-medium text-destructive">服务端缺少可分发包</p>
            <p class="mt-1 text-muted-foreground">
              {{ plan.unavailable.join('、') }} 只能由服务器管理员手动安装，当前无法自动同步。
            </p>
          </section>

          <p v-if="netStore.modSync.status === 'downloading'" class="flex items-center gap-2 text-muted-foreground">
            <Loader2 class="h-3.5 w-3.5 animate-spin" />
            <span>{{ netStore.modSync.progress }}</span>
          </p>
          <p v-if="netStore.modSync.status === 'error'" class="text-destructive">
            同步失败：{{ netStore.modSync.error }}。你可以重试或取消后手动安装。
          </p>
        </div>

        <div class="mt-5 flex items-center justify-end gap-2">
          <button
            class="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:bg-muted/40 disabled:opacity-50"
            :disabled="netStore.modSync.status === 'downloading'"
            @click="netStore.cancelModSync()"
          >
            取消
          </button>
          <button
            class="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            :disabled="netStore.modSync.status === 'downloading' || !plan || plan.unavailable.length > 0"
            @click="netStore.confirmModSync()"
          >
            <Download class="h-3.5 w-3.5" />
            <span>{{ netStore.modSync.status === 'error' ? '重试同步' : '下载并同步' }}</span>
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { Download, Loader2, X } from 'lucide-vue-next'
  import { useNetStore } from '@/stores/netStore'

  const netStore = useNetStore()
  const plan = computed(() => netStore.modSync?.plan)

  function formatSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '—'
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  }
</script>
