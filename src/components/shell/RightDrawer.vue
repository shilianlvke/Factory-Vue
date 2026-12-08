<template>
  <aside
    class="app-right-card"
    :class="{ 'is-open': ui.rightOpen }"
    :inert="!ui.rightOpen"
    :aria-hidden="ui.rightOpen ? 'false' : 'true'"
    aria-label="事件"
  >
    <div class="app-rc-head">
      <h3>事件</h3>
      <span class="app-badge" :class="feed.unreadCount ? 'busy' : 'off'">
        {{ feed.unreadCount ? `${feed.unreadCount} 未读` : '全部已读' }}
      </span>
      <button type="button" class="app-tb-btn" aria-label="全部标记已读" title="全部标记已读" :disabled="!feed.unreadCount" @click="markAll">
        <CheckCheck />
      </button>
      <button type="button" class="app-tb-btn" aria-label="关闭事件面板" title="关闭事件面板" @click="ui.closeRight()">
        <X />
      </button>
    </div>

    <div class="app-evt-filters">
      <div class="app-evt-seg" role="group" aria-label="阅读状态">
        <button
          v-for="item in statusOptions"
          :key="item.value"
          type="button"
          class="app-evt-chip"
          :aria-pressed="statusFilter === item.value"
          @click="statusFilter = item.value"
        >
          {{ item.label }}<span class="app-evt-n">{{ item.count }}</span>
        </button>
      </div>
      <div class="app-evt-cats" role="group" aria-label="事件分类">
        <button
          v-for="item in categoryOptions"
          :key="item.value"
          type="button"
          class="app-evt-type"
          :aria-pressed="categoryFilter === item.value"
          @click="categoryFilter = item.value"
        >
          {{ item.label }}<span class="app-evt-n">{{ item.count }}</span>
        </button>
      </div>
    </div>

    <div class="app-rc-body">
      <div v-if="!feed.events.length" class="app-evt-empty">
        <Info />
        <b>还没有事件</b>
        <span>生产、研究、战斗和市场动态会出现在这里。</span>
      </div>
      <div v-else-if="!groups.length" class="app-evt-empty">
        <Info />
        <b>当前筛选没有事件</b>
        <button type="button" class="app-btn ghost sm" @click="clearFilters">清除筛选</button>
      </div>
      <template v-else>
        <section v-for="group in groups" :key="group.key" class="app-evt-group-wrap">
          <h4 class="app-evt-group">{{ group.label }}<span class="app-evt-n">{{ group.items.length }}</span></h4>
          <div role="list">
            <article
              v-for="event in group.items"
              :key="event.id"
              class="app-evt"
              :class="[`p-${event.priority}`, event.kind, { unread: event.unread, open: openId === event.id }]"
              role="listitem"
            >
              <button type="button" class="app-evt-head" :aria-expanded="openId === event.id" @click="toggle(event)">
                <span class="app-evt-ic">
                  <CheckCircle2 v-if="event.kind === 'ok'" />
                  <AlertTriangle v-else-if="event.kind === 'warn' || event.kind === 'err'" />
                  <Info v-else />
                </span>
                <span class="app-evt-main">
                  <span class="app-evt-titleline">
                    <span class="app-evt-title">{{ event.title }}</span>
                    <span v-if="event.priority !== 'normal'" class="app-evt-pri" :class="event.priority">
                      {{ event.priority === 'high' ? '需处理' : '关注' }}
                    </span>
                  </span>
                  <span class="app-evt-desc">{{ event.desc }}</span>
                  <span class="app-evt-meta">
                    <span class="app-evt-cat">{{ categoryLabel(event.category) }}</span>
                    <time>{{ timeOf(event.ts) }}</time>
                    <span v-if="event.unread" class="app-evt-unread"><i />未读</span>
                  </span>
                </span>
                <ChevronDown class="app-evt-caret" />
              </button>
              <div v-if="openId === event.id" class="app-evt-detail">
                <p v-if="event.detail">{{ event.detail }}</p>
                <p v-else>{{ event.desc || '无更多详情' }}</p>
                <div class="app-evt-actions">
                  <button v-if="event.target" type="button" class="app-btn sm primary" @click="jump(event)">
                    前往
                  </button>
                  <button type="button" class="app-btn sm ghost" @click="toggleRead(event)">
                    {{ event.unread ? '标记已读' : '标记未读' }}
                  </button>
                </div>
              </div>
            </article>
          </div>
        </section>
      </template>
    </div>
  </aside>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { AlertTriangle, CheckCheck, CheckCircle2, ChevronDown, Info, X } from 'lucide-vue-next'
  import { useUiStore } from '@/stores/uiStore'
  import { useFeedStore, type FeedCategory, type FeedEvent } from '@/stores/feedStore'

  type StatusFilter = 'all' | 'unread' | 'attention'
  type CategoryFilter = 'all' | FeedCategory

  const ui = useUiStore()
  const feed = useFeedStore()
  const router = useRouter()

  const statusFilter = ref<StatusFilter>('all')
  const categoryFilter = ref<CategoryFilter>('all')
  const openId = ref<string | null>(null)

  const categoryLabels: Record<FeedCategory, string> = {
    production: '生产',
    tech: '科技',
    combat: '战斗',
    market: '市场',
    system: '系统'
  }

  const categoryCounts = computed(() => {
    const counts: Record<string, number> = { all: feed.events.length, production: 0, tech: 0, combat: 0, market: 0, system: 0 }
    feed.events.forEach(event => { counts[event.category] = (counts[event.category] || 0) + 1 })
    return counts
  })

  const scopedEvents = computed(() => feed.events.filter(event => (
    categoryFilter.value === 'all' || event.category === categoryFilter.value
  )))

  const statusCounts = computed(() => ({
    all: scopedEvents.value.length,
    unread: scopedEvents.value.filter(event => event.unread).length,
    attention: scopedEvents.value.filter(event => event.priority !== 'normal').length
  }))

  const statusOptions = computed(() => [
    { value: 'all' as const, label: '全部', count: statusCounts.value.all },
    { value: 'unread' as const, label: '未读', count: statusCounts.value.unread },
    { value: 'attention' as const, label: '需关注', count: statusCounts.value.attention }
  ])

  const categoryOptions = computed(() => [
    { value: 'all' as const, label: '全部', count: categoryCounts.value.all || 0 },
    ...(['production', 'tech', 'combat', 'market', 'system'] as FeedCategory[]).map(category => ({
      value: category,
      label: categoryLabels[category],
      count: categoryCounts.value[category] || 0
    }))
  ])

  const filteredEvents = computed(() => scopedEvents.value.filter(event => {
    if (statusFilter.value === 'all') return true
    if (statusFilter.value === 'unread') return event.unread
    return event.priority !== 'normal'
  }).sort((a, b) => b.ts - a.ts))

  const groups = computed(() => {
    const now = new Date()
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const yesterdayStart = todayStart - 24 * 60 * 60 * 1000
    const out = [
      { key: 'today', label: '今天', items: [] as FeedEvent[] },
      { key: 'yesterday', label: '昨天', items: [] as FeedEvent[] },
      { key: 'earlier', label: '更早', items: [] as FeedEvent[] }
    ]
    filteredEvents.value.forEach(event => {
      if (event.ts >= todayStart) out[0]?.items.push(event)
      else if (event.ts >= yesterdayStart) out[1]?.items.push(event)
      else out[2]?.items.push(event)
    })
    return out.filter(group => group.items.length)
  })

  function categoryLabel(category: FeedCategory): string {
    return categoryLabels[category] || '系统'
  }

  function timeOf(ts: number): string {
    const date = new Date(ts)
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }

  function markAll(): void {
    feed.markAllRead()
  }

  function clearFilters(): void {
    statusFilter.value = 'all'
    categoryFilter.value = 'all'
  }

  function toggle(event: FeedEvent): void {
    if (event.unread) feed.markRead(event.id)
    openId.value = openId.value === event.id ? null : event.id
  }

  function toggleRead(event: FeedEvent): void {
    if (event.unread) feed.markRead(event.id)
    else feed.markUnread(event.id)
  }

  function jump(event: FeedEvent): void {
    const target = event.target
    if (!target) return
    if (target.settings) ui.openSettings(target.settings)
    else if (target.path) void router.push({ path: target.path, query: target.query })
    if (ui.mqState.right) ui.closeRight()
  }
</script>

<style scoped>
  .app-rc-head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 12px 11px 8px;
  }

  .app-rc-head h3 {
    flex: 1;
    min-width: 0;
    font-size: var(--fs-13);
    font-weight: 650;
  }

  .app-evt-filters {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 0 10px 9px;
    border-bottom: 1px solid var(--line);
  }

  .app-evt-seg {
    display: flex;
    gap: 3px;
    padding: 2px;
    border: 1px solid var(--line);
    border-radius: calc(var(--r-ctl) + 2px);
    background: var(--surface-3);
  }

  .app-evt-chip {
    flex: 1;
    min-width: 0;
    min-height: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 2px 5px;
    border-radius: var(--r-ctl);
    font-size: var(--fs-11);
    color: var(--text-2);
    cursor: pointer;
  }

  .app-evt-chip[aria-pressed="true"] {
    background: var(--ctl-selected-bg);
    color: var(--text-1);
    font-weight: 600;
  }

  .app-evt-cats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .app-evt-type {
    min-height: 24px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface-2);
    font-size: var(--fs-11);
    color: var(--text-2);
    cursor: pointer;
  }

  .app-evt-type[aria-pressed="true"] {
    border-color: transparent;
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-weight: 600;
  }

  .app-evt-n {
    font-size: 10px;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }

  .app-rc-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 2px 8px 12px;
    scrollbar-gutter: stable;
  }

  .app-evt-group-wrap {
    margin-top: 3px;
  }

  .app-evt-group {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 9px 7px 4px;
    font-size: var(--fs-11);
    font-weight: 650;
    color: var(--text-3);
  }

  .app-evt {
    position: relative;
    margin-bottom: 3px;
    border: 1px solid transparent;
    border-radius: var(--r-nav);
  }

  .app-evt::before {
    content: "";
    position: absolute;
    left: 0;
    top: 7px;
    bottom: 7px;
    width: 3px;
    border-radius: 0 3px 3px 0;
    background: var(--accent);
  }

  .app-evt.p-high::before {
    background: var(--danger);
  }

  .app-evt.p-medium::before {
    background: var(--warn);
  }

  .app-evt.ok::before {
    background: var(--success);
  }

  .app-evt.unread {
    border-color: var(--line);
    background: var(--surface-2);
  }

  .app-evt:hover {
    background: var(--hover);
  }

  .app-evt.open {
    border-color: var(--line-strong);
    background: var(--surface-2);
  }

  .app-evt-head {
    width: 100%;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px 7px 8px 10px;
    border-radius: inherit;
    text-align: left;
    cursor: pointer;
  }

  .app-evt-ic {
    width: 26px;
    height: 26px;
    flex: none;
    margin-top: 1px;
    border-radius: var(--r-ctl);
    display: grid;
    place-items: center;
    background: var(--accent-soft);
    color: var(--accent-ink);
  }

  .app-evt.p-high .app-evt-ic {
    background: var(--danger-soft);
    color: var(--danger);
  }

  .app-evt.p-medium .app-evt-ic {
    background: var(--warn-soft);
    color: var(--warn);
  }

  .app-evt.ok .app-evt-ic {
    background: var(--success-soft);
    color: var(--success);
  }

  .app-evt-ic svg {
    width: 14px;
    height: 14px;
  }

  .app-evt-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .app-evt-titleline {
    display: flex;
    align-items: flex-start;
    gap: 6px;
  }

  .app-evt-title {
    min-width: 0;
    font-size: var(--fs-12);
    font-weight: 550;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .app-evt.unread .app-evt-title {
    font-weight: 650;
  }

  .app-evt-pri {
    flex: none;
    margin-top: 1px;
    padding: 0 5px;
    border-radius: 4px;
    font-size: 10px;
    font-weight: 650;
    line-height: 16px;
  }

  .app-evt-pri.high {
    background: var(--danger-soft);
    color: var(--danger);
  }

  .app-evt-pri.medium {
    background: var(--warn-soft);
    color: var(--warn);
  }

  .app-evt-desc {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    margin-top: 2px;
    font-size: var(--fs-11);
    line-height: 1.45;
    color: var(--text-2);
    overflow-wrap: anywhere;
  }

  .app-evt.open .app-evt-desc {
    display: block;
    overflow: visible;
    -webkit-line-clamp: unset;
  }

  .app-evt-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    margin-top: 4px;
    font-size: 10px;
    color: var(--text-3);
  }

  .app-evt-cat {
    padding: 0 6px;
    border-radius: 999px;
    background: var(--surface-3);
    color: var(--text-2);
    line-height: 16px;
  }

  .app-evt-unread {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--accent-ink);
    font-weight: 600;
  }

  .app-evt-unread i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--accent);
  }

  .app-evt-caret {
    flex: none;
    margin-top: 5px;
    width: 14px;
    height: 14px;
    color: var(--text-3);
    transition: transform var(--dur) var(--ease);
  }

  .app-evt.open .app-evt-caret {
    transform: rotate(180deg);
  }

  .app-evt-detail {
    margin: 0 7px 8px 10px;
    padding: 8px 9px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-3);
    color: var(--text-2);
    font-size: var(--fs-11);
    line-height: 1.5;
  }

  .app-evt-actions {
    display: flex;
    gap: 6px;
    padding-top: 7px;
    margin-top: 6px;
    border-top: 1px dashed var(--line);
  }

  .app-evt-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    padding: 34px 16px;
    text-align: center;
    color: var(--text-3);
    font-size: var(--fs-11);
  }

  .app-evt-empty svg {
    width: 22px;
    height: 22px;
  }

  .app-evt-empty b {
    color: var(--text-1);
    font-size: var(--fs-12);
  }
</style>

