<template>
  <div class="sw-page-body sw-account-page">
    <section class="sw-account-hero">
      <div class="sw-account-avatar">
        <img v-if="avatarUrl" :src="avatarUrl" alt="" />
        <span v-else>{{ initial }}</span>
      </div>
      <div class="sw-account-hero-copy">
        <span class="sw-profile-kicker">
          <span class="sw-profile-kicker-dot" aria-hidden="true" />
          {{ online ? '联机账号' : '本机身份' }}
        </span>
        <h3>{{ online ? (account?.name || netStore.accountName || '连接中…') : '未绑定联机账号' }}</h3>
        <p>{{ online ? '账号以邮箱与密码登录；同一账号同时只保留一个在线会话。' : t('online.account.offlineHint') }}</p>
        <div class="sw-account-badges">
          <span v-if="online" class="sw-badge ok">已绑定</span>
          <span v-if="account?.role === 'admin'" class="sw-badge warn">admin</span>
          <span v-if="account?.status === 'disabled'" class="sw-badge err">已禁用</span>
          <span v-if="account?.passwordWeak" class="sw-badge err">{{ t('online.account.weakPasswordBadge') }}</span>
        </div>
      </div>
      <button v-if="online" type="button" class="sw-profile-copy" :disabled="netStore.accountBusy" @click="refresh">
        <RefreshCw :class="{ 'sw-spin': netStore.accountBusy }" />
        刷新
      </button>
    </section>

    <template v-if="!online">
      <SettingsCard title="本机身份" hint="联机账号独立于单机资料；连接服务器后会自动创建或登录账号。">
        <div class="sw-account-block">
          <div class="sw-info-row"><span>本机 ID</span><b class="sw-account-code">{{ profile.saved.userId }}</b></div>
          <div class="sw-info-row"><span>最近关联账号</span><b>{{ profile.saved.accountName || '无' }}</b></div>
        </div>
        <p class="sw-note">连接服务器需要邮箱账号；单机模式同样使用服务器账号登录。</p>
        <div class="sw-account-actions">
          <SettingsButton size="sm" variant="primary" @click="openOnline">打开联机设置</SettingsButton>
        </div>
      </SettingsCard>
    </template>

    <template v-else>
      <SettingsCard title="账号护照" hint="账号资料由服务器保存；本机 ID 不上传。">
        <div v-if="!account" class="sw-account-loading">
          <Loader2 class="sw-spin" />
          {{ t('online.account.loading') }}
        </div>
        <template v-else>
          <div class="sw-info-row"><span>{{ t('online.account.accountId') }}</span><b class="sw-account-code">{{ account.id }}</b></div>
          <div class="sw-info-row">
            <span>{{ t('online.account.email') }}</span>
            <b class="sw-account-email">
              {{ account.email || t('online.account.emailNone') }}
              <span v-if="account.email" class="sw-badge" :class="account.emailVerified ? 'ok' : 'warn'">
                {{ account.emailVerified ? t('online.account.emailVerified') : t('online.account.emailUnverified') }}
              </span>
            </b>
          </div>
          <div class="sw-account-actions">
            <SettingsButton size="sm" variant="ghost" @click="emailDialogOpen = true">
              {{ account.emailVerified ? t('online.account.changeEmail') : t('online.account.bindEmail') }}
            </SettingsButton>
          </div>
          <div class="sw-info-row"><span>{{ t('online.account.role') }}</span><b>{{ account.role === 'admin' ? '管理员' : '玩家' }}</b></div>
          <div class="sw-info-row"><span>{{ t('online.account.createdAt') }}</span><b>{{ formatDate(account.createdAt) }}</b></div>
          <div class="sw-info-row"><span>{{ t('online.account.lastSeen') }}</span><b>{{ formatDate(account.lastSeenAt) }}</b></div>
          <div class="sw-info-row"><span>{{ t('online.account.boundServer') }}</span><b class="sw-account-code">{{ netStore.serverUrl }}</b></div>
        </template>
      </SettingsCard>

      <SettingsCard :title="t('online.account.security')" hint="修改密码后，当前会话保持有效，其它旧令牌立即失效。">
        <p v-if="account?.passwordWeak" class="sw-note danger">{{ t('online.account.weakPasswordHint') }}</p>
        <form class="sw-account-form" @submit.prevent="submitPassword">
          <label class="sw-field-label" for="account-current-password">
            {{ t('online.account.currentPassword') }}
            <span v-if="account && !account.hasPassword" class="sw-field-optional">（旧账号未设置密码，可留空）</span>
          </label>
          <input id="account-current-password" v-model="passwordForm.current" class="sw-field" type="password" autocomplete="current-password" />

          <label class="sw-field-label" for="account-new-password">{{ t('online.account.newPassword') }}</label>
          <input id="account-new-password" v-model="passwordForm.next" class="sw-field" type="password" autocomplete="new-password" :placeholder="t('online.account.newPasswordHint')" />

          <label class="sw-field-label" for="account-confirm-password">{{ t('online.account.confirmPassword') }}</label>
          <input id="account-confirm-password" v-model="passwordForm.confirm" class="sw-field" type="password" autocomplete="new-password" />

          <p v-if="passwordError" class="sw-error" role="alert">{{ passwordError }}</p>
          <div class="sw-account-actions">
            <SettingsButton size="sm" variant="primary" :disabled="passwordBusy" @click="submitPassword">
              <Loader2 v-if="passwordBusy" class="sw-spin" />
              {{ t('online.account.savePassword') }}
            </SettingsButton>
          </div>
        </form>

        <form class="sw-account-form" @submit.prevent="submitLogout">
          <p class="sw-note">{{ t('online.account.logoutHint') }}</p>
          <template v-if="!logoutOpen">
            <div class="sw-account-actions">
              <SettingsButton size="sm" variant="ghost" @click="logoutOpen = true">
                {{ t('online.account.logout') }}
              </SettingsButton>
            </div>
          </template>
          <template v-else>
            <label class="sw-field-label" for="account-logout-password">{{ t('online.account.password') }}</label>
            <input id="account-logout-password" v-model="logoutPassword" class="sw-field" type="password" autocomplete="current-password" />
            <p v-if="logoutError" class="sw-error" role="alert">{{ logoutError }}</p>
            <div class="sw-account-actions">
              <SettingsButton size="sm" variant="ghost" :disabled="logoutBusy" @click="cancelLogout">取消</SettingsButton>
              <SettingsButton size="sm" variant="danger" :disabled="logoutBusy || !logoutPassword" @click="submitLogout">
                <Loader2 v-if="logoutBusy" class="sw-spin" />
                {{ t('online.account.logout') }}
              </SettingsButton>
            </div>
          </template>
        </form>
      </SettingsCard>

      <SettingsCard :title="t('online.account.dangerZone')" :hint="t('online.account.deleteHint')">
        <form class="sw-account-form" @submit.prevent="submitDelete">
          <p class="sw-note danger">注销会永久删除账号与在线存档，无法撤销；如需保留存档，请先联系服务器管理员备份。</p>
          <template v-if="!deleteOpen">
            <div class="sw-account-actions">
              <SettingsButton size="sm" variant="danger" @click="deleteOpen = true">{{ t('online.account.deleteAccount') }}</SettingsButton>
            </div>
          </template>
          <template v-else>
            <label class="sw-field-label" for="account-delete-password">
              {{ t('online.account.password') }}
              <span v-if="account && !account.hasPassword" class="sw-field-optional">（可留空）</span>
            </label>
            <input id="account-delete-password" v-model="deletePassword" class="sw-field" type="password" autocomplete="current-password" />
            <label class="sw-field-label" for="account-delete-confirm">{{ t('online.account.deleteConfirmLabel') }}</label>
            <input
              id="account-delete-confirm"
              v-model="deleteConfirm"
              class="sw-field"
              type="text"
              autocomplete="off"
              :placeholder="t('online.account.deleteConfirmHint', { name: account?.name || '' })"
            />
            <p v-if="deleteError" class="sw-error" role="alert">{{ deleteError }}</p>
            <div class="sw-account-actions">
              <SettingsButton size="sm" variant="ghost" :disabled="deleteBusy" @click="cancelDelete">取消</SettingsButton>
              <SettingsButton size="sm" variant="danger" :disabled="deleteBusy || (Boolean(account?.hasPassword) && !deletePassword) || deleteConfirm !== (account?.name || '')" @click="submitDelete">
                <Loader2 v-if="deleteBusy" class="sw-spin" />
                {{ deleteBusy ? t('online.account.deleting') : t('online.account.deleteNow') }}
              </SettingsButton>
            </div>
          </template>
        </form>
      </SettingsCard>
    </template>

    <EmailBindingDialog v-model:open="emailDialogOpen" @updated="refresh" />
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import { Loader2, RefreshCw } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { useNetStore } from '@/stores/netStore'
  import { useProfileStore } from '@/stores/profileStore'
  import { useUiStore } from '@/stores/uiStore'
  import { useI18n } from '@/composables/useI18n'
  import { describeAccountError } from '@/net/messages'
  import SettingsButton from '../ui/SettingsButton.vue'
  import SettingsCard from '../ui/SettingsCard.vue'
  import EmailBindingDialog from '../EmailBindingDialog.vue'

  const netStore = useNetStore()
  const profile = useProfileStore()
  const ui = useUiStore()
  const { t } = useI18n()

  const online = computed(() => Boolean(netStore.account))
  const account = computed(() => netStore.account)
  const avatarUrl = computed(() => netStore.account?.profile.avatarUrl || profile.saved.avatarUrl)
  const initial = computed(() => Array.from((account.value?.name || profile.displayName || 'A').trim())[0]?.toUpperCase() || 'A')

  const passwordForm = reactive({ current: '', next: '', confirm: '' })
  const passwordError = ref('')
  const passwordBusy = ref(false)

  const logoutOpen = ref(false)
  const logoutPassword = ref('')
  const logoutError = ref('')
  const logoutBusy = ref(false)

  const deleteOpen = ref(false)
  const deletePassword = ref('')
  const deleteConfirm = ref('')
  const deleteError = ref('')
  const deleteBusy = ref(false)
  const emailDialogOpen = ref(false)

  const formatDate = (ts?: number): string => {
    if (!ts) return '—'
    return new Date(ts).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  function refresh(): void {
    if (!online.value) return
    void netStore.refreshAccount()
  }

  onMounted(() => {
    if (online.value && !account.value) refresh()
    if (!netStore.serverInfo) void netStore.loadServerInfo()
  })

  watch(
    () => netStore.enabled,
    enabled => {
      if (enabled && !netStore.account) refresh()
      if (!enabled) {
        deleteOpen.value = false
        logoutOpen.value = false
        logoutPassword.value = ''
        logoutError.value = ''
      }
    }
  )

  function openOnline(): void {
    ui.openSettings('online')
  }

  async function submitPassword(): Promise<void> {
    if (passwordBusy.value) return
    passwordError.value = ''
    if (account.value?.hasPassword && !passwordForm.current) {
      passwordError.value = t('online.account.error.password_required')
      return
    }
    if (passwordForm.next.length < 8) {
      passwordError.value = t('online.account.error.password_too_short')
      return
    }
    if (passwordForm.next !== passwordForm.confirm) {
      passwordError.value = t('online.account.passwordsMismatch')
      return
    }
    passwordBusy.value = true
    try {
      const nextPassword = passwordForm.next
      const ok = await netStore.changeAccountPassword(passwordForm.current, passwordForm.next)
      if (!ok) {
        passwordError.value = describeAccountError(netStore.accountError, t)
        return
      }
      try {
        const { syncArrivalAccountPassword } = await import('@/features/arrival/bridge')
        await syncArrivalAccountPassword(nextPassword)
      } catch {
        // 本地档案不在当前构建中时忽略
      }
      passwordForm.current = ''
      passwordForm.next = ''
      passwordForm.confirm = ''
      toast.success(t('online.account.passwordUpdated'))
    } finally {
      passwordBusy.value = false
    }
  }

  function cancelLogout(): void {
    logoutOpen.value = false
    logoutPassword.value = ''
    logoutError.value = ''
  }

  async function submitLogout(): Promise<void> {
    if (logoutBusy.value) return
    logoutError.value = ''
    if (account.value?.hasPassword && !logoutPassword.value) {
      logoutError.value = t('online.account.logoutNeedPassword')
      return
    }
    logoutBusy.value = true
    try {
      const ok = await netStore.logoutAccount(logoutPassword.value)
      if (!ok) {
        logoutError.value = describeAccountError(netStore.accountError, t)
        return
      }
      toast.success(t('online.account.logoutDone'))
      cancelLogout()
    } finally {
      logoutBusy.value = false
    }
  }

  function cancelDelete(): void {
    deleteOpen.value = false
    deletePassword.value = ''
    deleteConfirm.value = ''
    deleteError.value = ''
  }

  async function submitDelete(): Promise<void> {
    if (deleteBusy.value) return
    deleteError.value = ''
    if (!account.value) return
    if (deleteConfirm.value !== account.value.name) {
      deleteError.value = t('online.account.deleteMismatch')
      return
    }
    if (account.value.hasPassword && !deletePassword.value) {
      deleteError.value = t('online.account.error.password_required')
      return
    }
    deleteBusy.value = true
    try {
      const ok = await netStore.deleteAccount(deletePassword.value)
      if (!ok) {
        deleteError.value = describeAccountError(netStore.accountError, t)
        return
      }
      toast.success('账号已注销')
      cancelDelete()
    } finally {
      deleteBusy.value = false
    }
  }
</script>
