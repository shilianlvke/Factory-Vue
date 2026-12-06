<template>
  <div class="sw-page-body">
    <SettingsCard title="应用信息" :hint="APP_TITLE">
      <div class="sw-info-row">
        <span>版本</span>
        <b>v{{ pkg.version }}</b>
      </div>
      <div class="sw-info-row">
        <span>技术栈</span>
        <b>Vue 3 · Vite · TypeScript</b>
      </div>
      <div class="sw-info-row">
        <span>数据存储</span>
        <b>本地优先</b>
      </div>
    </SettingsCard>

    <SettingsCard title="社区与支持" hint="遇到问题或有建议，可以通过以下渠道反馈。">
      <SettingRow title="隐私协议" desc="了解本地数据的存储方式与使用范围。">
        <SettingsButton size="sm" @click="showPrivacyDialog = true">
          <ShieldCheck />
          查看
        </SettingsButton>
      </SettingRow>

      <SettingRow title="GitHub 仓库" desc="查看源码、提交 Issue 或参与贡献。">
        <SettingsButton size="sm" @click="openGitHub">
          <ExternalLink />
          打开
        </SettingsButton>
      </SettingRow>

      <SettingRow title="QQ 交流群" desc="与其他玩家交流玩法、反馈问题。">
        <span class="sw-kbd">{{ pkg.qq }}</span>
        <SettingsButton size="sm" variant="ghost" @click="copyQQ">
          <Copy />
          复制
        </SettingsButton>
      </SettingRow>
    </SettingsCard>

    <p class="sw-footnote">{{ APP_TITLE }} · 本地存档不会上传到任何服务器，除非主动使用云同步。</p>

    <PrivacyDialog v-model:open="showPrivacyDialog" />
  </div>
</template>

<script setup lang="ts">
  import { ref } from 'vue'
  import { Copy, ExternalLink, ShieldCheck } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { APP_TITLE, REPO_URL } from '@/config/brand'
  import PrivacyDialog from '@/components/dialogs/PrivacyDialog.vue'
  import pkg from '../../../../package.json'
  import SettingsCard from '../ui/SettingsCard.vue'
  import SettingRow from '../ui/SettingRow.vue'
  import SettingsButton from '../ui/SettingsButton.vue'

  const showPrivacyDialog = ref(false)

  function openGitHub(): void {
    window.open(REPO_URL, '_blank')
  }

  async function copyQQ(): Promise<void> {
    try {
      await navigator.clipboard.writeText(pkg.qq)
      toast.success(`QQ 群号已复制：${pkg.qq}`)
    } catch {
      toast.info(`QQ 交流群：${pkg.qq}`)
    }
  }
</script>
