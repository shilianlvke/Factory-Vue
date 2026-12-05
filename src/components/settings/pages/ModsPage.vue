<template>
  <div class="mods-page">
    <SettingsCard title="内容包" hint="导入数据型模组；启用/禁用后重新载入页面生效。">
      <SettingRow title="当前内容快照" :desc="`${content.packs.length} 个内容包 · hash ${content.hash}`">
        <SettingsButton size="sm" variant="ghost" @click="refresh">刷新</SettingsButton>
      </SettingRow>

      <SettingRow title="导入内容包" desc="支持 .zip 或 .json；只读取数据，不执行脚本。">
        <SettingsButton size="sm" variant="primary" :disabled="installing" @click="pickFile">
          {{ installing ? '导入中…' : '选择文件' }}
        </SettingsButton>
        <input ref="fileInput" class="mods-file" type="file" accept=".zip,.json,application/json,application/zip" @change="onFile" />
      </SettingRow>

      <div v-if="error" class="mods-error">
        <strong>导入失败</strong>
        <p>{{ error }}</p>
      </div>

      <div class="mods-list">
        <div v-for="pack in packs" :key="pack.id" class="mods-item">
          <div class="mods-item-main">
            <div class="mods-item-title">
              {{ pack.manifest.name }}
              <span class="mods-badge">{{ pack.manifest.id }}@{{ pack.manifest.version }}</span>
              <span v-if="!pack.enabled" class="mods-badge is-off">已禁用</span>
            </div>
            <p class="mods-item-desc">
              {{ pack.bundle.items.length }} 物品 · {{ pack.bundle.recipes.length }} 配方 ·
              {{ pack.bundle.buildings.length }} 建筑 · {{ pack.bundle.techs.length }} 科技
            </p>
          </div>
          <div class="mods-item-actions">
            <SettingsButton size="sm" variant="ghost" @click="toggle(pack)">
              {{ pack.enabled ? '禁用' : '启用' }}
            </SettingsButton>
            <SettingsButton size="sm" variant="danger" @click="remove(pack)">删除</SettingsButton>
          </div>
        </div>
        <p v-if="!packs.length" class="mods-empty">还没有导入第三方内容包。core 始终内置。</p>
      </div>
    </SettingsCard>

    <SettingsCard title="行为插件" hint="WASM 行为插件由宿主隔离加载；坏插件只禁用自己，core 仍可启动。">
      <SettingRow title="联合哈希" :desc="`simHash ${pluginSnapshot.simHash || '—'} · uiHash ${pluginSnapshot.uiHash || '—'}`">
        <SettingsButton size="sm" variant="ghost" @click="refresh">刷新</SettingsButton>
      </SettingRow>
      <div class="mods-list">
        <div v-for="plugin in pluginSnapshot.plugins" :key="plugin.pluginId" class="mods-item">
          <div class="mods-item-main">
            <div class="mods-item-title">
              {{ plugin.name }}
              <span class="mods-badge">{{ plugin.pluginId }}@{{ plugin.version }}</span>
              <span class="mods-badge" :class="plugin.status === 'loaded' ? 'is-on' : 'is-off'">{{ statusLabel(plugin.status) }}</span>
            </div>
            <p class="mods-item-desc">
              {{ plugin.side }} · {{ plugin.behaviors.length }} 行为 · {{ plugin.systems.length }} 系统 ·
              {{ plugin.commands.length }} 命令 · {{ plugin.panels.length }} 面板
              <span v-if="plugin.codeHash"> · code {{ plugin.codeHash }}</span>
            </p>
            <p v-if="plugin.error" class="mods-item-desc is-error">{{ plugin.error }}</p>
            <p v-else-if="plugin.lastTickMs !== undefined" class="mods-item-desc">
              最近 tick {{ plugin.lastTickMs.toFixed(2) }}ms · 调用 {{ plugin.calls }} 次
            </p>
            <p v-if="plugin.logs?.length" class="mods-item-desc">日志：{{ plugin.logs.join(' / ') }}</p>
          </div>
          <div class="mods-item-actions">
            <SettingsButton size="sm" variant="ghost" @click="togglePlugin(plugin)">
              {{ plugin.status === 'disabled' ? '启用' : '禁用' }}
            </SettingsButton>
          </div>
        </div>
        <p v-if="!pluginSnapshot.plugins.length" class="mods-empty">当前没有行为插件，只有内容包。</p>
      </div>
      <p v-if="pluginSnapshot.orphaned.length" class="mods-note">
        存档中保留了未安装插件的状态：{{ pluginSnapshot.orphaned.join(', ') }}。重新安装同 codeHash 的插件后可恢复。
      </p>
    </SettingsCard>

    <SettingsCard title="加载顺序" hint="core 固定第一；内容包按 manifest.dependencies 与 loadAfter 拓扑排序，插件再按自身依赖排序。">
      <p class="mods-note">
        阶段二允许插件注册 WASM 建筑行为、全局系统、命令和声明式 UI。原生 Node 插件、WASI 文件/网络、
        直接 DOM 访问和客户端权威模拟均被拒绝。
      </p>
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
  import { onMounted, ref } from 'vue'
  import { toast } from 'vue-sonner'
  import SettingsCard from '../ui/SettingsCard.vue'
  import SettingRow from '../ui/SettingRow.vue'
  import SettingsButton from '../ui/SettingsButton.vue'
  import { useContent } from '@/content/vue'
  import { getActivePlugins } from '@/plugins/active'
  import { setPluginDisabled } from '@/plugins/preferences'
  import type { PluginDiagnostic, PluginRuntimeSnapshot, PluginStatus } from '@/plugins/schema'
  import {
    installPackFromFile,
    listInstalledPacks,
    removePack,
    setPackEnabled,
    type InstalledContentPack
  } from '@/content/loaderBrowser'

  const content = useContent()
  const packs = ref<InstalledContentPack[]>([])
  const pluginSnapshot = ref<PluginRuntimeSnapshot>({ plugins: [], simHash: '', uiHash: '', tick: 0, orphaned: [] })
  const fileInput = ref<HTMLInputElement>()
  const installing = ref(false)
  const error = ref('')

  async function refresh(): Promise<void> {
    try {
      packs.value = await listInstalledPacks()
      pluginSnapshot.value = getActivePlugins()?.runtimeSnapshot() ?? { plugins: [], simHash: '', uiHash: '', tick: 0, orphaned: [] }
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  }

  function statusLabel(status: PluginStatus): string {
    if (status === 'loaded') return '已加载'
    if (status === 'disabled') return '已禁用'
    return '错误'
  }

  function togglePlugin(plugin: PluginDiagnostic): void {
    setPluginDisabled(plugin.pluginId, plugin.status !== 'disabled')
    toast.info(plugin.status === 'disabled' ? '已启用插件，正在重新载入' : '已禁用插件，正在重新载入')
    window.location.reload()
  }

  function pickFile(): void {
    fileInput.value?.click()
  }

  async function onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    installing.value = true
    error.value = ''
    try {
      const installedIds = new Set(packs.value.map(pack => pack.id))
      const builtinIds = content.packs.map(pack => pack.id).filter(id => !installedIds.has(id))
      const result = await installPackFromFile(file, builtinIds)
      if (!result.ok) {
        error.value = result.issues.map(issue => `${issue.code}: ${issue.message}`).join('\n')
        return
      }
      toast.success(`已导入 ${result.pack?.manifest.name ?? file.name}，重新载入后生效`)
      await refresh()
    } finally {
      installing.value = false
    }
  }

  async function toggle(pack: InstalledContentPack): Promise<void> {
    await setPackEnabled(pack.id, !pack.enabled)
    toast.info('已更新启用状态，重新载入页面后生效')
    await refresh()
  }

  async function remove(pack: InstalledContentPack): Promise<void> {
    await removePack(pack.id)
    toast.info('已删除内容包，重新载入页面后生效')
    await refresh()
  }

  onMounted(refresh)
</script>

<style scoped>
  .mods-page {
    display: grid;
    gap: 12px;
  }
  .mods-file {
    display: none;
  }
  .mods-list {
    display: grid;
    gap: 8px;
    margin-top: 10px;
  }
  .mods-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border: 1px solid var(--sw-border, rgba(255, 255, 255, 0.12));
    border-radius: 8px;
    padding: 10px 12px;
  }
  .mods-item-main {
    min-width: 0;
  }
  .mods-item-title {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    font-weight: 600;
  }
  .mods-item-desc,
  .mods-note,
  .mods-empty {
    margin: 4px 0 0;
    color: var(--sw-muted, #8b93a5);
    font-size: 12px;
  }
  .mods-badge {
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.08);
    padding: 1px 5px;
    font-size: 11px;
    font-weight: 400;
  }
  .mods-badge.is-off {
    color: #f0a35e;
  }
  .mods-badge.is-on {
    color: #73d39b;
  }
  .mods-item-desc.is-error {
    color: #ff9d9d;
  }
  .mods-item-actions {
    display: flex;
    flex: none;
    gap: 6px;
  }
  .mods-error {
    margin-top: 10px;
    border: 1px solid rgba(255, 99, 99, 0.4);
    border-radius: 8px;
    background: rgba(255, 99, 99, 0.08);
    padding: 10px 12px;
    color: #ffbcbc;
    font-size: 12px;
    white-space: pre-wrap;
  }
</style>
