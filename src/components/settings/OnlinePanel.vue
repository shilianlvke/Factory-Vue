<template>
  <div class="sw-page-body">
    <SettingsCard
      v-if="!net.enabled"
      :title="t('home.modeOnline')"
      :hint="t('home.modeOnlineDesc')"
    >
      <div class="sw-form-grid">
        <div class="sw-field-group span-2">
          <label class="sw-field-label" for="online-server">{{ t('online.server') }}</label>
          <input
            id="online-server"
            v-model="net.serverUrl"
            class="sw-field"
            :placeholder="defaultUrl"
          />
          <div>
            <SettingsButton size="sm" variant="ghost" @click="useCurrentAddress">
              {{ t('online.useCurrentAddress') }}
            </SettingsButton>
          </div>
        </div>

        <div class="sw-field-group">
          <label class="sw-field-label" for="online-name">{{ t('online.name') }}</label>
          <input
            id="online-name"
            v-model="net.name"
            class="sw-field"
            maxlength="24"
            placeholder="Commander"
          />
        </div>

        <div class="sw-field-group">
          <label class="sw-field-label" for="online-password">{{ t('online.password') }}</label>
          <input
            id="online-password"
            v-model="net.password"
            class="sw-field"
            type="password"
            autocomplete="current-password"
            :placeholder="t('online.passwordHint')"
          />
        </div>

        <p class="sw-field-hint span-2">
          {{
            net.tokenUsable
              ? t('online.passwordKeep')
              : net.accountKnown
                ? t('online.passwordKnown')
                : t('online.passwordNew')
          }}
        </p>

        <p class="sw-note span-2">{{ t('online.backupHint') }}</p>

        <div v-if="net.serverInfo" class="sw-note span-2 sw-online-info">
          <span v-if="net.serverInfo.motd" class="sw-online-motd">“{{ net.serverInfo.motd }}”</span>
          <span class="sw-badge" :class="net.serverInfo.registrationMode === 'open' ? 'ok' : 'warn'">
            {{ net.serverInfo.registrationMode === 'open' ? t('online.registrationOpen') : t('online.registrationClosed') }}
          </span>
          <span class="sw-badge">
            {{ t('online.serverPlayers', { online: net.serverInfo.online, players: net.serverInfo.players }) }}
          </span>
        </div>

        <p v-if="errorText" class="sw-error span-2" role="alert">{{ errorText }}</p>

        <div class="span-2">
          <SettingsButton
            variant="primary"
            class="wide"
            :disabled="net.status === 'connecting'"
            @click="handleConnect"
          >
            <Loader2 v-if="net.status === 'connecting'" class="sw-spin" />
            <Link2 v-else />
            {{ net.status === 'connecting' ? t('online.connecting') : t('online.connect') }}
          </SettingsButton>
        </div>

        <p class="sw-field-hint span-2">{{ t('online.devicePolicy') }}</p>
      </div>
    </SettingsCard>

    <SettingsCard v-else :title="t('home.modeOnline')" :hint="t('home.modeOnlineDesc')">
      <template #action>
        <span class="sw-badge" :class="statusVariant">{{ statusText }}</span>
      </template>

      <div class="sw-info-row">
        <span>{{ t('online.server') }}</span>
        <b>{{ net.serverUrl }}</b>
      </div>
      <div class="sw-info-row">
        <span>{{ t('online.player') }}</span>
        <b>{{ net.account?.name || net.name || net.playerId || '-' }}</b>
      </div>
      <div v-if="net.accountId" class="sw-info-row">
        <span>{{ t('online.account.accountId') }}</span>
        <b class="sw-account-code">{{ net.accountId }}</b>
      </div>
      <div v-if="net.account" class="sw-info-row">
        <span>{{ t('online.account.devices') }}</span>
        <b>{{ net.account.devices.length }} 台</b>
      </div>
      <div class="sw-info-row">
        <span>{{ t('online.players') }}</span>
        <b>{{ net.playerCount }} / {{ net.totalPlayerCount }}</b>
      </div>

      <div v-if="net.deviceReplaced" class="sw-note">
        设备上限已满，旧设备「{{ net.deviceReplaced.label }}」已被自动解绑。
      </div>

      <div class="sw-account-actions">
        <SettingsButton size="sm" variant="ghost" @click="openAccount">
          {{ t('online.moveToAccount') }}
        </SettingsButton>
      </div>

      <div v-if="onlinePlayers.length" class="sw-block">
        <div class="sw-block-label">{{ t('online.players') }}</div>
        <div class="sw-badge-row">
          <span v-for="player in onlinePlayers" :key="player.id" class="sw-badge">
            {{ player.name }} · {{ player.points }}
          </span>
        </div>
      </div>

      <p v-if="errorText" class="sw-error" role="alert">{{ errorText }}</p>
      <p v-if="net.status === 'online'" class="sw-hint">{{ t('online.onlineHint') }}</p>
      <p v-else-if="net.isBusy" class="sw-hint">{{ t('online.reconnectHint') }}</p>

      <SettingRow :title="t('online.restoreLocal')" :desc="t('online.backupHint')">
        <SettingsButton :disabled="net.isBusy" @click="confirmRestore = true">
          <RotateCcw />
          {{ t('online.restoreLocal') }}
        </SettingsButton>
      </SettingRow>

      <div v-if="confirmRestore" class="sw-note danger">
        <span class="sw-note-main">{{ t('online.restoreConfirm') }}</span>
        <SettingsButton size="sm" variant="danger" @click="doRestoreLocal">
          {{ t('online.confirm') }}
        </SettingsButton>
        <SettingsButton size="sm" variant="ghost" @click="confirmRestore = false">
          {{ t('online.cancel') }}
        </SettingsButton>
      </div>
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, ref } from 'vue'
  import { Link2, Loader2, RotateCcw } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { defaultServerUrl, useNetStore } from '@/stores/netStore'
  import { useUiStore } from '@/stores/uiStore'
  import { useI18n } from '@/composables/useI18n'
  import { describeNetError, describeNetStatus } from '@/net/messages'
  import SettingsCard from './ui/SettingsCard.vue'
  import SettingRow from './ui/SettingRow.vue'
  import SettingsButton from './ui/SettingsButton.vue'

  const net = useNetStore()
  const ui = useUiStore()
  const { t } = useI18n()
  const confirmRestore = ref(false)
  const defaultUrl = defaultServerUrl()

  onMounted(() => {
    void net.loadServerInfo()
  })

  const statusText = computed(() => describeNetStatus(net.status, t))
  const errorText = computed(() => describeNetError(net.error, t, net.serverUrl))
  const onlinePlayers = computed(() => net.players.filter(player => player.online))

  const statusVariant = computed(() => {
    if (net.status === 'online') return 'ok'
    if (net.status === 'error') return 'err'
    if (net.isBusy) return 'busy'
    return 'off'
  })

  function useCurrentAddress(): void {
    net.serverUrl = defaultUrl
    void net.loadServerInfo()
  }

  function openAccount(): void {
    ui.openSettings('account')
  }

  function handleConnect(): void {
    if (!net.serverUrl.trim()) {
      toast.error(t('online.error.invalidUrl'))
      return
    }
    if (!net.tokenUsable && net.password.trim().length < 4) {
      toast.error(t('online.error.passwordRequired'))
      return
    }
    net.connect()
  }

  function doRestoreLocal(): void {
    confirmRestore.value = false
    net.disconnect({ restoreLocal: true })
  }
</script>
