<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="ms-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mod-sync-title"
      @click.self="cancel"
    >
      <section
        ref="panelRef"
        class="ms-panel"
        :aria-busy="downloading"
        tabindex="-1"
        @keydown.esc.stop.prevent="cancel"
      >
        <span class="ms-corner ms-corner--tl" aria-hidden="true" />
        <span class="ms-corner ms-corner--tr" aria-hidden="true" />
        <span class="ms-corner ms-corner--bl" aria-hidden="true" />
        <span class="ms-corner ms-corner--br" aria-hidden="true" />

        <header class="ms-head">
          <div class="ms-sigil" aria-hidden="true">
            <Download :size="18" :stroke-width="1.7" />
          </div>
          <div class="ms-heading">
            <div class="ms-kicker">FV-CONTENT <span>/</span> SERVER SYNC</div>
            <h2 id="mod-sync-title">服务器模组同步</h2>
          </div>
          <button v-if="!downloading" class="ms-close" type="button" aria-label="关闭" @click="cancel">
            <X :size="16" :stroke-width="1.8" />
          </button>
        </header>

        <div class="ms-rail" aria-hidden="true"><i /></div>

        <div class="ms-body">
          <p class="ms-lede">
            服务器内容或插件与本地不一致。同步只会在你确认后下载，并校验每个包的 SHA-256。
          </p>

          <div class="ms-state" role="status" aria-live="polite">
            <span class="ms-led" :class="stateClass" aria-hidden="true" />
            <b>{{ stateLabel }}</b>
            <span class="ms-state-meta">SHA-256 / MANIFEST</span>
          </div>

          <div v-if="downloading" class="ms-transfer">
            <div class="ms-transfer-head">
              <span>TRANSFER IN PROGRESS</span>
              <b>{{ progress }}</b>
            </div>
            <div class="ms-bar" aria-hidden="true"><i /></div>
          </div>

          <div v-else-if="plan" class="ms-sections">
            <section v-if="plan.need.length" class="ms-block">
              <header class="ms-block-head">
                <span class="ms-index">01</span>
                <h3>需要下载 / 更新</h3>
                <span class="ms-count">{{ plan.need.length }}</span>
              </header>
              <ul class="ms-list">
                <li v-for="pkg in plan.need" :key="pkg.id">
                  <span class="ms-pkg">{{ pkg.id }}<em>@{{ pkg.version }}</em></span>
                  <span class="ms-size">{{ formatSize(pkg.bytes) }}</span>
                </li>
              </ul>
            </section>

            <section v-if="plan.enable.length" class="ms-block ms-block--ok">
              <header class="ms-block-head">
                <span class="ms-index">02</span>
                <h3>将重新启用本地内容包</h3>
                <span class="ms-count">{{ plan.enable.length }}</span>
              </header>
              <p class="ms-copy">{{ packNames(plan.enable) }}</p>
            </section>

            <section v-if="plan.disable.length" class="ms-block ms-block--warn">
              <header class="ms-block-head">
                <span class="ms-index">03</span>
                <h3>将禁用本地多余内容包</h3>
                <span class="ms-count">{{ plan.disable.length }}</span>
              </header>
              <p class="ms-copy">{{ packNames(plan.disable) }}</p>
            </section>

            <section v-if="plan.unavailable.length" class="ms-block ms-block--danger">
              <header class="ms-block-head">
                <span class="ms-index">04</span>
                <h3>服务端缺少可分发包</h3>
                <span class="ms-count">{{ plan.unavailable.length }}</span>
              </header>
              <p class="ms-copy">{{ plan.unavailable.join('、') }} 只能由服务器管理员手动安装，当前无法自动同步。</p>
            </section>
          </div>

          <p v-if="errorMessage" class="ms-error" role="alert">同步失败：{{ errorMessage }}。你可以重试或暂不同步。</p>
          <p v-if="unavailableHint" class="ms-hint">当前存在无法自动下载的内容，下载按钮已停用。请联系服务器管理员处理。</p>
        </div>

        <footer class="ms-foot">
          <div class="ms-signature">
            <span class="ms-signal" aria-hidden="true" />
            <span>SECURE CONTENT LINK</span>
            <b>WSS</b>
          </div>
          <div class="ms-actions">
            <button class="ms-btn" type="button" :disabled="downloading" @click="cancel">暂不同步</button>
            <button
              class="ms-btn ms-btn--primary"
              type="button"
              :disabled="downloading || !plan || plan.unavailable.length > 0"
              @click="netStore.confirmModSync()"
            >
              <Download :size="15" :stroke-width="2" />
              <span>{{ primaryLabel }}</span>
            </button>
          </div>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { Download, X } from 'lucide-vue-next'
  import type { LocalModPack } from '@/content/modSync'
  import { useNetStore } from '@/stores/netStore'

  const netStore = useNetStore()
  const panelRef = ref<HTMLElement | null>(null)

  const plan = computed(() => netStore.modSync?.plan)
  const downloading = computed(() => netStore.modSync?.status === 'downloading')
  const progress = computed(() => (netStore.modSync?.status === 'downloading' ? netStore.modSync.progress : ''))
  const errorMessage = computed(() => (netStore.modSync?.status === 'error' ? netStore.modSync.error : ''))
  const unavailableHint = computed(() => !!plan.value?.unavailable.length)

  // “checking” 只是联机预检的瞬时状态。把它做成整屏弹窗会让正常跃迁闪一下，
  // 因此这里只在真正需要用户决策（needed / downloading / error）时显示。
  const visible = computed(() => !!netStore.modSync && netStore.modSync.status !== 'checking')

  const stateLabel = computed(() => {
    if (!netStore.modSync) return ''
    if (netStore.modSync.status === 'downloading') return '正在同步内容包'
    if (netStore.modSync.status === 'error') return '同步失败'
    if (netStore.modSync.status === 'needed' && plan.value?.unavailable.length) return '需要人工处理'
    return '等待确认'
  })

  const stateClass = computed(() => {
    if (errorMessage.value || unavailableHint.value) return 'is-error'
    if (downloading.value) return 'is-live'
    return 'is-warn'
  })

  const primaryLabel = computed(() => (netStore.modSync?.status === 'error' ? '重试同步' : '下载并同步'))

  function packNames(packs: LocalModPack[]): string {
    return packs.map(pack => `${pack.id}@${pack.version}`).join('、')
  }

  function formatSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '—'
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  }

  function cancel(): void {
    if (downloading.value) return
    netStore.cancelModSync()
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !visible.value) return
    event.preventDefault()
    cancel()
  }

  watch(
    visible,
    async value => {
      if (!value) return
      await nextTick()
      panelRef.value?.focus()
    },
    { immediate: true, flush: 'post' }
  )

  onMounted(() => window.addEventListener('keydown', onKeydown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<style scoped>
  .ms-scrim {
    --ms-amber: #e0a061;
    --ms-amber-2: #ffc98d;
    --ms-amber-soft: rgba(224, 160, 97, 0.12);
    --ms-amber-line: rgba(224, 160, 97, 0.34);
    --ms-cyan: #8adbe6;
    --ms-green: #9ccf8d;
    --ms-red: #e07a70;
    --ms-ink: #eef1f3;
    --ms-ink-2: #a9b4bf;
    --ms-ink-3: #8b97a4;
    --ms-line: rgba(220, 232, 242, 0.12);
    position: fixed;
    inset: 0;
    z-index: 1200;
    display: grid;
    place-items: center;
    padding: 24px;
    background:
      radial-gradient(circle at 50% 44%, rgba(22, 37, 50, 0.42), rgba(3, 6, 10, 0.8) 66%),
      rgba(3, 6, 10, 0.74);
    backdrop-filter: blur(16px) saturate(0.9);
    color: var(--ms-ink);
    font-family: 'Archivo', 'Noto Sans SC', 'Microsoft YaHei UI', 'Microsoft YaHei', sans-serif;
  }

  .ms-panel {
    position: relative;
    display: flex;
    flex-direction: column;
    width: min(620px, calc(100vw - 32px));
    max-height: min(86vh, 760px);
    overflow: hidden;
    border: 1px solid var(--ms-amber-line);
    background:
      linear-gradient(162deg, rgba(15, 21, 30, 0.96) 0%, rgba(8, 12, 18, 0.96) 48%, rgba(6, 9, 14, 0.98) 100%);
    box-shadow:
      0 42px 120px rgba(0, 0, 0, 0.66),
      0 0 0 1px rgba(0, 0, 0, 0.4),
      0 0 48px rgba(224, 160, 97, 0.08),
      inset 0 1px 0 rgba(255, 255, 255, 0.055);
    outline: none;
    isolation: isolate;
  }

  .ms-panel::before {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: repeating-linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.018) 0,
      rgba(255, 255, 255, 0.018) 1px,
      transparent 1px,
      transparent 4px
    );
    opacity: 0.35;
  }

  .ms-panel::after {
    content: '';
    position: absolute;
    top: 0;
    left: 24px;
    right: 24px;
    height: 1px;
    background: linear-gradient(90deg, transparent, var(--ms-amber), transparent);
    opacity: 0.55;
    pointer-events: none;
  }

  .ms-corner {
    position: absolute;
    width: 24px;
    height: 24px;
    z-index: 2;
    pointer-events: none;
  }

  .ms-corner--tl {
    top: -1px;
    left: -1px;
    border-top: 1px solid var(--ms-amber);
    border-left: 1px solid var(--ms-amber);
  }

  .ms-corner--tr {
    top: -1px;
    right: -1px;
    border-top: 1px solid rgba(220, 232, 242, 0.34);
    border-right: 1px solid rgba(220, 232, 242, 0.34);
  }

  .ms-corner--bl {
    bottom: -1px;
    left: -1px;
    border-bottom: 1px solid rgba(220, 232, 242, 0.34);
    border-left: 1px solid rgba(220, 232, 242, 0.34);
  }

  .ms-corner--br {
    right: -1px;
    bottom: -1px;
    border-right: 1px solid var(--ms-amber);
    border-bottom: 1px solid var(--ms-amber);
  }

  .ms-head {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: 76px;
    padding: 0 22px;
    border-bottom: 1px solid var(--ms-line);
    flex: 0 0 auto;
  }

  .ms-sigil {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    flex: 0 0 auto;
    border: 1px solid var(--ms-amber-line);
    background: var(--ms-amber-soft);
    color: var(--ms-amber-2);
  }

  .ms-heading {
    min-width: 0;
  }

  .ms-kicker {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 11.5px;
    line-height: 1.4;
    letter-spacing: 0.16em;
    color: var(--ms-ink-3);
    text-transform: uppercase;
  }

  .ms-kicker span {
    padding: 0 4px;
    color: var(--ms-amber);
  }

  .ms-heading h2 {
    margin: 3px 0 0;
    font-size: 20px;
    font-weight: 600;
    line-height: 1.25;
    letter-spacing: 0.04em;
    color: var(--ms-ink);
  }

  .ms-close {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    margin-left: auto;
    flex: 0 0 auto;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ms-ink-3);
    cursor: pointer;
    transition: color 0.18s ease, border-color 0.18s ease, background 0.18s ease;
  }

  .ms-close:hover {
    border-color: var(--ms-line);
    background: rgba(255, 255, 255, 0.04);
    color: var(--ms-ink);
  }

  .ms-rail {
    height: 2px;
    flex: 0 0 auto;
    overflow: hidden;
    background: rgba(220, 232, 242, 0.06);
  }

  .ms-rail i {
    display: block;
    width: 34%;
    height: 100%;
    background: linear-gradient(90deg, transparent, var(--ms-amber), var(--ms-amber-2), transparent);
    box-shadow: 0 0 14px rgba(224, 160, 97, 0.42);
    animation: ms-rail-scan 3.2s ease-in-out infinite;
  }

  .ms-body {
    min-height: 0;
    overflow: auto;
    padding: 20px 24px 22px;
    scrollbar-gutter: stable;
  }

  .ms-lede {
    max-width: 60ch;
    margin: 0;
    font-size: 14.5px;
    line-height: 1.75;
    color: var(--ms-ink-2);
  }

  .ms-state {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 16px;
    padding: 11px 0;
    border-top: 1px solid var(--ms-line);
    border-bottom: 1px solid var(--ms-line);
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
  }

  .ms-led {
    width: 7px;
    height: 7px;
    flex: 0 0 auto;
    border-radius: 50%;
    background: var(--ms-amber);
    box-shadow: 0 0 10px rgba(224, 160, 97, 0.65);
  }

  .ms-led.is-warn {
    animation: ms-pulse 1.6s ease-in-out infinite;
  }

  .ms-led.is-live {
    background: var(--ms-cyan);
    box-shadow: 0 0 12px rgba(138, 219, 230, 0.7);
    animation: ms-pulse 1s ease-in-out infinite;
  }

  .ms-led.is-error {
    background: var(--ms-red);
    box-shadow: 0 0 10px rgba(224, 122, 112, 0.6);
  }

  .ms-state b {
    color: var(--ms-ink);
    font-size: 12.5px;
    font-weight: 500;
    letter-spacing: 0.08em;
  }

  .ms-state-meta {
    margin-left: auto;
    color: var(--ms-ink-3);
    font-size: 11px;
    letter-spacing: 0.11em;
  }

  .ms-sections {
    display: grid;
    gap: 12px;
    margin-top: 16px;
  }

  .ms-block {
    border: 1px solid var(--ms-line);
    background: rgba(255, 255, 255, 0.018);
    padding: 12px 14px 13px;
  }

  .ms-block--warn {
    border-color: rgba(224, 160, 97, 0.28);
    background: rgba(224, 160, 97, 0.05);
  }

  .ms-block--ok {
    border-color: rgba(156, 207, 141, 0.26);
    background: rgba(156, 207, 141, 0.045);
  }

  .ms-block--danger {
    border-color: rgba(224, 122, 112, 0.3);
    background: rgba(224, 122, 112, 0.055);
  }

  .ms-block-head {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .ms-index {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--ms-amber);
  }

  .ms-block-head h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 500;
    line-height: 1.4;
    color: var(--ms-ink-2);
  }

  .ms-block--warn .ms-index,
  .ms-block--warn .ms-block-head h3 {
    color: var(--ms-amber-2);
  }

  .ms-block--ok .ms-index,
  .ms-block--ok .ms-block-head h3 {
    color: var(--ms-green);
  }

  .ms-block--danger .ms-index,
  .ms-block--danger .ms-block-head h3 {
    color: var(--ms-red);
  }

  .ms-count {
    margin-left: auto;
    min-width: 22px;
    padding: 1px 6px;
    border: 1px solid var(--ms-line);
    color: var(--ms-ink-3);
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 11px;
    line-height: 1.5;
    text-align: center;
  }

  .ms-list {
    display: grid;
    gap: 7px;
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
  }

  .ms-list li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 14px;
    padding-top: 7px;
    border-top: 1px solid rgba(220, 232, 242, 0.07);
  }

  .ms-pkg {
    min-width: 0;
    overflow: hidden;
    color: var(--ms-ink-2);
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 13px;
    line-height: 1.5;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ms-pkg em {
    color: var(--ms-ink-3);
    font-style: normal;
  }

  .ms-size {
    flex: 0 0 auto;
    color: var(--ms-ink-3);
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 12px;
  }

  .ms-copy {
    margin: 9px 0 0;
    color: var(--ms-ink-2);
    font-size: 13.5px;
    line-height: 1.65;
    word-break: break-word;
  }

  .ms-transfer {
    margin-top: 16px;
    border: 1px solid var(--ms-amber-line);
    background: var(--ms-amber-soft);
    padding: 12px 14px;
  }

  .ms-transfer-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 11px;
    letter-spacing: 0.1em;
    color: var(--ms-ink-3);
  }

  .ms-transfer-head b {
    color: var(--ms-amber-2);
    font-size: 11.5px;
    font-weight: 400;
    text-align: right;
  }

  .ms-bar {
    height: 4px;
    margin-top: 10px;
    overflow: hidden;
    background: rgba(0, 0, 0, 0.3);
  }

  .ms-bar i {
    display: block;
    width: 36%;
    height: 100%;
    background: linear-gradient(90deg, transparent, var(--ms-amber), var(--ms-amber-2));
    box-shadow: 0 0 12px rgba(224, 160, 97, 0.4);
    animation: ms-progress 1.25s ease-in-out infinite;
  }

  .ms-error,
  .ms-hint {
    margin: 14px 0 0;
    font-size: 13.5px;
    line-height: 1.65;
  }

  .ms-error {
    color: var(--ms-red);
  }

  .ms-hint {
    color: var(--ms-amber-2);
  }

  .ms-foot {
    display: flex;
    align-items: center;
    gap: 18px;
    min-height: 70px;
    flex: 0 0 auto;
    padding: 12px 22px;
    border-top: 1px solid var(--ms-line);
    background: rgba(0, 0, 0, 0.16);
  }

  .ms-signature {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    color: var(--ms-ink-3);
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 11px;
    letter-spacing: 0.1em;
    white-space: nowrap;
  }

  .ms-signature b {
    color: var(--ms-cyan);
    font-weight: 400;
  }

  .ms-signal {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--ms-green);
    box-shadow: 0 0 8px rgba(156, 207, 141, 0.6);
  }

  .ms-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-left: auto;
  }

  .ms-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 42px;
    min-width: 108px;
    padding: 0 16px;
    border: 1px solid var(--ms-line);
    background: rgba(255, 255, 255, 0.025);
    color: var(--ms-ink-2);
    font-family: inherit;
    font-size: 14px;
    font-weight: 500;
    letter-spacing: 0.06em;
    white-space: nowrap;
    cursor: pointer;
    transition: border-color 0.2s ease, background 0.2s ease, color 0.2s ease, transform 0.16s ease;
  }

  .ms-btn:hover:not(:disabled) {
    border-color: var(--ms-amber-line);
    background: var(--ms-amber-soft);
    color: var(--ms-amber-2);
  }

  .ms-btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .ms-btn:disabled {
    border-color: rgba(220, 232, 242, 0.08);
    background: rgba(255, 255, 255, 0.018);
    color: #66727e;
    cursor: not-allowed;
  }

  .ms-btn--primary {
    border-color: transparent;
    background: linear-gradient(180deg, #eab273, #c98c50);
    color: #17110a;
    font-weight: 650;
    box-shadow: 0 10px 30px rgba(201, 140, 80, 0.18);
  }

  .ms-btn--primary:hover:not(:disabled) {
    border-color: transparent;
    background: linear-gradient(180deg, #ffc98d, #dba064);
    color: #120c06;
    box-shadow: 0 12px 36px rgba(224, 160, 97, 0.26);
  }

  .ms-btn--primary:disabled {
    background: rgba(240, 236, 227, 0.12);
    color: #6d747c;
    box-shadow: none;
  }

  @keyframes ms-rail-scan {
    0%,
    100% {
      transform: translateX(-110%);
      opacity: 0.4;
    }
    50% {
      transform: translateX(290%);
      opacity: 1;
    }
  }

  @keyframes ms-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 1;
    }
  }

  @keyframes ms-progress {
    0% {
      transform: translateX(-120%);
    }
    100% {
      transform: translateX(320%);
    }
  }

  @media (max-width: 620px) {
    .ms-scrim {
      padding: 14px;
    }

    .ms-panel {
      width: calc(100vw - 28px);
      max-height: calc(100svh - 28px);
    }

    .ms-head {
      min-height: 68px;
      padding: 0 16px;
    }

    .ms-heading h2 {
      font-size: 18px;
    }

    .ms-body {
      padding: 18px 16px 20px;
    }

    .ms-lede {
      font-size: 14px;
    }

    .ms-state {
      flex-wrap: wrap;
      row-gap: 6px;
    }

    .ms-state-meta {
      width: 100%;
      margin-left: 17px;
    }

    .ms-foot {
      flex-wrap: wrap;
      gap: 10px;
      padding: 12px 16px 14px;
    }

    .ms-signature {
      width: 100%;
    }

    .ms-actions {
      width: 100%;
      margin-left: 0;
    }

    .ms-btn {
      flex: 1;
      min-width: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ms-rail i,
    .ms-led.is-warn,
    .ms-led.is-live,
    .ms-bar i {
      animation: none;
    }

    .ms-btn {
      transition: none;
    }
  }
</style>
