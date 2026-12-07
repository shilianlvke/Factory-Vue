<template>
  <div class="sw-page-body sw-profile-page">
    <section class="sw-profile-passport">
      <div class="sw-profile-avatar-lg">
        <img v-if="profile.draft.avatarUrl" :src="profile.draft.avatarUrl" alt="" />
        <template v-else>{{ avatarInitial }}</template>
      </div>

      <div class="sw-profile-identity">
        <span class="sw-profile-kicker">
          <span class="sw-profile-kicker-dot" aria-hidden="true" />
          {{ online ? '联机账号' : '本机身份' }}
        </span>
        <h3>{{ passportName }}</h3>
        <p>{{ online ? '昵称、头像与简介由联机账号保存，对所有玩家可见；修改后会立即同步。' : '这台电脑上的本机资料，不上传，也不影响联机账号。' }}</p>

        <div class="sw-profile-id-line">
          <span class="sw-profile-id-label">{{ online ? '账号 ID' : '本机 ID' }}</span>
          <code>{{ online ? (netStore.accountId || netStore.playerId || '—') : profile.saved.userId }}</code>
          <button type="button" class="sw-profile-copy" :disabled="copying" @click="copyId">
            <Check v-if="copied" />
            <Copy v-else />
            {{ copied ? '已复制' : '复制' }}
          </button>
        </div>
        <div v-if="online" class="sw-profile-id-line">
          <span class="sw-profile-id-label">本机 ID</span>
          <code>{{ profile.saved.userId }}</code>
          <span class="sw-profile-local-date">不上传，仅用于本机备份</span>
        </div>
        <button v-if="online" type="button" class="sw-profile-account-link" @click="openAccount">
          <ShieldCheck />
          设备绑定与密码
        </button>
      </div>

      <div class="sw-profile-seal" aria-hidden="true">
        <span>本机</span>
        <b>唯一</b>
      </div>
    </section>

    <div class="sw-profile-local-note">
      <span class="sw-profile-local-ic"><ShieldCheck /></span>
      <div class="sw-profile-local-copy">
        <b>{{ online ? '账号资料随账号保存' : '只在这台电脑上' }}</b>
        <span>{{ online ? '头像与简介会随联机账号下发，换设备登录后仍然保留；本机 ID 由随机值生成，不包含设备指纹。' : '昵称、简介与头像保存在本机；本机 ID 由随机值生成，不包含设备指纹，也不会上传到联机服务器。' }}</span>
      </div>
      <span class="sw-profile-local-date">首次创建 {{ createdText }}</span>
    </div>

    <SettingsCard title="资料" :hint="online ? '头像与简介保存到联机账号；保存后立即对在线玩家生效。' : '昵称、简介与头像保存在本机；账户菜单会显示当前身份。'">
      <div class="sw-profile-form">
        <div class="sw-profile-field sw-profile-avatar-field">
          <div class="sw-profile-avatar-copy">
            <b>头像</b>
            <span>支持 PNG、JPEG 或 WebP，最长边压缩到 512px。</span>
          </div>
          <div class="sw-profile-actions">
            <SettingsButton size="sm" :disabled="avatarBusy" @click="pickAvatar">
              <Loader2 v-if="avatarBusy" class="sw-spin" />
              <ImagePlus v-else />
              {{ avatarBusy ? '处理中…' : '选择图片' }}
            </SettingsButton>
            <SettingsButton size="sm" variant="ghost" :disabled="!profile.draft.avatarUrl || avatarBusy" @click="profile.removeAvatar">
              <Trash2 />
              移除头像
            </SettingsButton>
          </div>
          <input ref="fileInput" class="sw-profile-file" type="file" :accept="AVATAR_ACCEPT" @change="onFileChange" />
        </div>

        <label class="sw-profile-field">
          <span class="sw-profile-field-label">
            <span>昵称</span>
            <em>{{ nicknameCount }}/{{ PROFILE_NICKNAME_MAX }}</em>
          </span>
          <input
            class="sw-field sw-profile-input"
            :value="profile.draft.nickname"
            maxlength="24"
            autocomplete="nickname"
            placeholder="1–24 个字符"
            @input="onNicknameInput"
          />
          <span id="sw-profile-name-hint" class="sw-profile-field-hint">
            {{ online ? '联机昵称保存在账号中，修改后对所有玩家生效（1–24 个字符）。' : '1–24 个字符，保存时同步到单机指挥官名。' }}
          </span>
        </label>

        <label class="sw-profile-field">
          <span class="sw-profile-field-label">
            <span>简介</span>
            <em>{{ bioCount }}/{{ PROFILE_BIO_MAX }}</em>
          </span>
          <input
            class="sw-field sw-profile-input"
            :value="profile.draft.bio"
            maxlength="80"
            placeholder="一句话介绍这台电脑的主人（可选）"
            @input="onBioInput"
          />
          <span class="sw-profile-field-hint">0–80 个字符，留空则不显示。</span>
        </label>

        <p v-if="profile.error" class="sw-profile-error" role="alert">{{ profile.error }}</p>
      </div>
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
  import { computed, onBeforeUnmount, ref, watch } from 'vue'
  import { Check, Copy, ImagePlus, Loader2, ShieldCheck, Trash2 } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { PUBLIC_AVATAR_MAX_CHARS } from '@/core/protocol'
  import { useNetStore } from '@/stores/netStore'
  import { useUiStore } from '@/stores/uiStore'
  import {
    PROFILE_BIO_MAX,
    PROFILE_NICKNAME_MAX,
    useProfileStore
  } from '@/stores/profileStore'
  import {
    AVATAR_ACCEPT,
    AvatarImageError,
    fileToAvatarDataUrl
  } from '@/features/profile/avatar'
  import { copyText } from '@/features/profile/clipboard'
  import SettingsButton from '../ui/SettingsButton.vue'
  import SettingsCard from '../ui/SettingsCard.vue'

  const profile = useProfileStore()
  const netStore = useNetStore()
  const ui = useUiStore()

  const fileInput = ref<HTMLInputElement | null>(null)
  const avatarBusy = ref(false)
  const copying = ref(false)
  const copied = ref(false)
  let copiedTimer: number | undefined

  onBeforeUnmount(() => {
    if (copiedTimer) window.clearTimeout(copiedTimer)
  })

  profile.init()

  const online = computed(() => Boolean(netStore.account))
  const passportName = computed(() => {
    if (online.value) return netStore.account?.name || profile.displayName
    return profile.draft.nickname.trim() || profile.displayName
  })
  const nicknameCount = computed(() => Array.from(profile.draft.nickname).length)
  const bioCount = computed(() => Array.from(profile.draft.bio).length)
  const avatarInitial = computed(() => {
    const name = passportName.value
    return Array.from(name.trim())[0]?.toUpperCase() || 'A'
  })
  const createdText = computed(() => new Date(profile.saved.createdAt).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }))

  // 登录/账号资料变化时，把服务端资料同步到编辑草稿；正在编辑时不覆盖
  watch(
    () => [
      netStore.account?.id,
      netStore.account?.name,
      netStore.account?.profile.bio,
      netStore.account?.profile.avatarUrl,
      netStore.enabled
    ] as const,
    () => {
      if (!netStore.enabled) return
      profile.syncFromAccount()
    },
    { immediate: true }
  )

  function openAccount(): void {
    ui.openSettings('account')
  }

  function onNicknameInput(event: Event): void {
    profile.setDraftField('nickname', (event.target as HTMLInputElement).value)
  }

  function onBioInput(event: Event): void {
    profile.setDraftField('bio', (event.target as HTMLInputElement).value)
  }

  function pickAvatar(): void {
    fileInput.value?.click()
  }

  async function onFileChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return

    avatarBusy.value = true
    profile.error = ''
    try {
      profile.setAvatar(await fileToAvatarDataUrl(file, netStore.enabled ? PUBLIC_AVATAR_MAX_CHARS : undefined))
    } catch (error) {
      if (error instanceof AvatarImageError && error.code === 'type') {
        profile.error = '仅支持 PNG、JPEG 或 WebP 图片'
      } else if (error instanceof AvatarImageError && error.code === 'size') {
        profile.error = '头像文件过大，请换一张更小的图片'
      } else {
        profile.error = '无法读取或压缩这张图片'
      }
    } finally {
      avatarBusy.value = false
    }
  }

  async function copyId(): Promise<void> {
    const id = online.value ? (netStore.accountId || netStore.playerId) : profile.saved.userId
    if (!id || copying.value) return
    copying.value = true
    try {
      if (!await copyText(id)) {
        toast.error('复制失败，请手动选择 ID')
        return
      }
      copied.value = true
      toast.success(online.value ? '已复制账号 ID' : '已复制本机 ID')
      if (copiedTimer) window.clearTimeout(copiedTimer)
      copiedTimer = window.setTimeout(() => { copied.value = false }, 1600)
    } finally {
      copying.value = false
    }
  }
</script>
