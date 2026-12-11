<template>
  <SettingsDialog v-model:open="isOpen" :title="title" :description="description">
    <div class="sw-field-group">
      <span class="sw-field-label">{{ t('online.account.email') }}</span>
      <div class="sw-email-current">
        <b>{{ account?.email || t('online.account.emailNone') }}</b>
        <span v-if="account?.email" class="sw-badge" :class="account.emailVerified ? 'ok' : 'warn'">
          {{ account.emailVerified ? t('online.account.emailVerified') : t('online.account.emailUnverified') }}
        </span>
      </div>
      <p class="sw-field-hint">{{ t('online.account.emailHint') }}</p>
    </div>

    <div class="sw-field-group">
      <label class="sw-field-label" for="account-email-new">{{ t('online.account.emailNewLabel') }}</label>
      <input
        id="account-email-new"
        v-model="email"
        class="sw-field"
        type="email"
        autocomplete="email"
        spellcheck="false"
        :disabled="busy"
        placeholder="you@domain.com"
        @input="onEmailInput"
      />
    </div>

    <div class="sw-field-group">
      <label class="sw-field-label" for="account-email-code">{{ t('online.account.emailCode') }}</label>
      <div class="sw-email-row">
        <input
          id="account-email-code"
          v-model="code"
          class="sw-field"
          type="text"
          inputmode="numeric"
          maxlength="6"
          autocomplete="one-time-code"
          :disabled="busy || !email.trim()"
          :placeholder="t('online.account.emailCodePlaceholder')"
          @input="onCodeInput"
        />
        <SettingsButton size="sm" :disabled="sendDisabled" @click="sendCode">
          <Loader2 v-if="sending" class="sw-spin" />
          {{ sendLabel }}
        </SettingsButton>
      </div>
      <p v-if="sentTo" class="sw-field-hint">{{ t('online.account.emailCodeSentTo', { email: sentTo }) }}</p>
    </div>

    <p v-if="error" class="sw-error" role="alert">{{ error }}</p>

    <template #footer>
      <SettingsButton :disabled="busy" @click="close">取消</SettingsButton>
      <SettingsButton variant="primary" :disabled="submitDisabled" @click="submit">
        <Loader2 v-if="busy" class="sw-spin" />
        {{ account?.email && !account.emailVerified ? t('online.account.bindEmail') : t('online.account.changeEmail') }}
      </SettingsButton>
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
  import { computed, onBeforeUnmount, ref, watch } from 'vue'
  import { Loader2 } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { useI18n } from '@/composables/useI18n'
  import { useNetStore } from '@/stores/netStore'
  import { describeAccountError } from '@/net/messages'
  import SettingsDialog from './ui/SettingsDialog.vue'
  import SettingsButton from './ui/SettingsButton.vue'

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

  const isOpen = defineModel<boolean>('open', { default: false })
  const emit = defineEmits<{ updated: [email: string] }>()

  const { t } = useI18n()
  const netStore = useNetStore()

  const account = computed(() => netStore.account)
  const title = computed(() =>
    account.value?.email && !account.value.emailVerified ? t('online.account.emailVerifyTitle') : t('online.account.emailDialogTitle')
  )
  const description = computed(() =>
    account.value?.email && !account.value.emailVerified ? t('online.account.emailVerifyDesc') : t('online.account.emailDialogDesc')
  )

  const email = ref('')
  const code = ref('')
  const sentTo = ref('')
  const cooldownUntil = ref(0)
  const now = ref(Date.now())
  const sending = ref(false)
  const busy = ref(false)
  const error = ref('')

  let ticker: ReturnType<typeof setInterval> | null = null

  const remaining = computed(() => Math.max(0, Math.ceil((cooldownUntil.value - now.value) / 1000)))
  const sendDisabled = computed(
    () => sending.value || busy.value || remaining.value > 0 || !EMAIL_RE.test(email.value.trim()) || !netStore.account
  )
  const submitDisabled = computed(
    () => busy.value || sending.value || !EMAIL_RE.test(email.value.trim()) || code.value.length !== 6 || !netStore.account
  )
  const sendLabel = computed(() => {
    if (remaining.value > 0) return t('online.account.emailResendIn', { seconds: remaining.value })
    return t('online.account.emailSendCode')
  })

  function startTicker(): void {
    stopTicker()
    ticker = setInterval(() => {
      now.value = Date.now()
    }, 1000)
  }

  function stopTicker(): void {
    if (ticker) clearInterval(ticker)
    ticker = null
  }

  watch(isOpen, open => {
    if (!open) {
      stopTicker()
      return
    }
    const current = netStore.account
    email.value = current?.email && !current.emailVerified ? current.email : ''
    code.value = ''
    sentTo.value = ''
    cooldownUntil.value = 0
    error.value = ''
    busy.value = false
    sending.value = false
    now.value = Date.now()
    startTicker()
  }, { immediate: true })

  onBeforeUnmount(stopTicker)

  function onEmailInput(): void {
    code.value = ''
    sentTo.value = ''
    cooldownUntil.value = 0
    error.value = ''
  }

  function onCodeInput(): void {
    code.value = code.value.replace(/\D/g, '').slice(0, 6)
    error.value = ''
  }

  async function sendCode(): Promise<void> {
    if (sendDisabled.value) return
    error.value = ''
    sending.value = true
    try {
      const delivery = await netStore.requestAccountEmailCode(email.value.trim().toLowerCase())
      if (!delivery) {
        error.value = describeAccountError(netStore.accountError, t)
        return
      }
      sentTo.value = delivery.maskedEmail
      cooldownUntil.value = Date.now() + delivery.cooldownSec * 1000
      now.value = Date.now()
      toast.success(t('online.account.emailCodeSentTo', { email: delivery.maskedEmail }))
    } finally {
      sending.value = false
    }
  }

  async function submit(): Promise<void> {
    if (submitDisabled.value) return
    error.value = ''
    busy.value = true
    try {
      const target = email.value.trim().toLowerCase()
      const verifying = Boolean(account.value?.email && !account.value.emailVerified)
      const ok = await netStore.changeAccountEmail(target, code.value)
      if (!ok) {
        error.value = describeAccountError(netStore.accountError, t)
        return
      }
      // 抵达档案按需同步，避免设置页静态依赖首屏模块
      try {
        const { syncArrivalAccountEmail } = await import('@/features/arrival/bridge')
        await syncArrivalAccountEmail(target)
      } catch {
        // 本地档案同步失败只影响下次本地登录匹配，不影响服务端邮箱
      }
      toast.success(verifying ? t('online.account.emailVerifiedDone') : t('online.account.emailUpdated'))
      emit('updated', target)
      isOpen.value = false
    } finally {
      busy.value = false
    }
  }

  function close(): void {
    if (busy.value) return
    isOpen.value = false
  }
</script>

<style scoped>
  .sw-email-current {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 24px;
    color: var(--ink-1, #dbe6ef);
    font-family: var(--font-m, monospace);
    font-size: 13px;
  }

  .sw-email-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .sw-email-row .sw-field {
    flex: 1 1 auto;
    min-width: 0;
  }
</style>
