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

    <SettingsCard title="加载顺序" hint="core 固定第一；其它包按 manifest.dependencies 与 loadAfter 拓扑排序。">
      <p class="mods-note">
        阶段一允许新增物品、配方、建筑参数、科技、分类、图标和本地化。新增建筑只能复用
        core:crafter、core:miner、core:extractor、core:power、core:lab、core:logistics、core:defense、core:silo、core:vent
        这些行为原型。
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
  import {
    installPackFromFile,
    listInstalledPacks,
    removePack,
    setPackEnabled,
    type InstalledContentPack
  } from '@/content/loaderBrowser'

  const content = useContent()
  const packs = ref<InstalledContentPack[]>([])
  const fileInput = ref<HTMLInputElement>()
  const installing = ref(false)
  const error = ref('')

  async function refresh(): Promise<void> {
    try {
      packs.value = await listInstalledPacks()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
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
      const result = await installPackFromFile(file)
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
