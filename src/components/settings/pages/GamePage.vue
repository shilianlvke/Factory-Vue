<template>
  <div class="sw-page-body">
    <SettingsCard title="时间与节奏" hint="调节资源产出速度、暂停状态与锈群袭击间隔。">
      <SettingRow title="资源产出速度" :desc="speedDesc">
        <div class="sw-stepper">
          <SettingsButton
            size="icon"
            aria-label="降低速度"
            :disabled="netStore.isOnline || gameStore.gameSpeed <= 0.5"
            @click="decreaseSpeed"
          >
            <Minus />
          </SettingsButton>
          <span class="sw-stepper-value">{{ gameStore.gameSpeed }}x</span>
          <SettingsButton
            size="icon"
            aria-label="提高速度"
            :disabled="netStore.isOnline || gameStore.gameSpeed >= 10"
            @click="increaseSpeed"
          >
            <Plus />
          </SettingsButton>
          <SettingsButton size="sm" variant="ghost" :disabled="netStore.isOnline" @click="resetSpeed">
            {{ t('settings.reset') }}
          </SettingsButton>
        </div>
      </SettingRow>

      <SettingRow title="游戏暂停" :desc="t('settings.gamePauseDesc')">
        <SettingsButton
          size="sm"
          :variant="gameStore.isPaused ? 'primary' : 'default'"
          :disabled="netStore.isOnline"
          @click="togglePause"
        >
          <component :is="gameStore.isPaused ? Play : Pause" />
          {{ gameStore.isPaused ? t('settings.resume') : t('settings.pause') }}
        </SettingsButton>
      </SettingRow>

      <SettingRow title="锈群自动攻击" :desc="t('settings.autoWaveDesc')">
        <SettingNumber
          :model-value="gameStore.autoWaveIntervalMinutes"
          :min="1"
          :max="1440"
          suffix="分钟"
          label="锈群自动攻击间隔"
          @update:model-value="setAutoWaveInterval"
        />
      </SettingRow>
    </SettingsCard>

    <SettingsCard title="供电优先级" hint="电力不足时按此顺序分配；蓄电阵列只在夜间放电，并归入光电。">
      <SettingRow title="电力使用顺序" desc="选择电厂被优先调用的顺序。">
        <SettingSelect
          :model-value="powerPriorityKey"
          :options="powerPriorityOptions"
          label="电力使用顺序"
          :min-width="196"
          @update:model-value="setPowerPriority"
        />
      </SettingRow>
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { Minus, Pause, Play, Plus } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import { useGameStore } from '@/stores/gameStore'
  import { useNetStore } from '@/stores/netStore'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useI18n } from '@/composables/useI18n'
  import type { PowerSourceKey } from '@/types/factory'
  import SettingsCard from '../ui/SettingsCard.vue'
  import SettingRow from '../ui/SettingRow.vue'
  import SettingSelect from '../ui/SettingSelect.vue'
  import SettingNumber from '../ui/SettingNumber.vue'
  import SettingsButton from '../ui/SettingsButton.vue'

  const { t } = useI18n()
  const gameStore = useGameStore()
  const netStore = useNetStore()
  const factoryStore = useFactoryStore()

  const speedDesc = computed(() => (
    netStore.isOnline ? t('settings.onlineControlled') : t('settings.gameSpeedDesc')
  ))

  const powerPriorityOptions: Array<{ value: string; label: string; order: PowerSourceKey[] }> = [
    { value: 'solar,nuclear,thermal', label: '光电 → 核电 → 火电', order: ['solar', 'nuclear', 'thermal'] },
    { value: 'solar,thermal,nuclear', label: '光电 → 火电 → 核电', order: ['solar', 'thermal', 'nuclear'] },
    { value: 'nuclear,solar,thermal', label: '核电 → 光电 → 火电', order: ['nuclear', 'solar', 'thermal'] },
    { value: 'nuclear,thermal,solar', label: '核电 → 火电 → 光电', order: ['nuclear', 'thermal', 'solar'] },
    { value: 'thermal,solar,nuclear', label: '火电 → 光电 → 核电', order: ['thermal', 'solar', 'nuclear'] },
    { value: 'thermal,nuclear,solar', label: '火电 → 核电 → 光电', order: ['thermal', 'nuclear', 'solar'] }
  ]

  const powerPriorityKey = computed(() => (
    factoryStore.factory.powerPriority ?? ['solar', 'nuclear', 'thermal']
  ).join(','))

  function setPowerPriority(value: string): void {
    const option = powerPriorityOptions.find(item => item.value === value)
    if (option) factoryStore.setPowerPriority(option.order)
  }

  function increaseSpeed(): void {
    if (netStore.isOnline || gameStore.gameSpeed >= 10) return
    gameStore.gameSpeed = Math.min(10, gameStore.gameSpeed + 0.5)
    toast.success(t('settings.speedChanged', { speed: gameStore.gameSpeed }))
  }

  function decreaseSpeed(): void {
    if (netStore.isOnline || gameStore.gameSpeed <= 0.5) return
    gameStore.gameSpeed = Math.max(0.5, gameStore.gameSpeed - 0.5)
    toast.success(t('settings.speedChanged', { speed: gameStore.gameSpeed }))
  }

  function resetSpeed(): void {
    if (netStore.isOnline) return
    gameStore.gameSpeed = 1
    toast.success(t('settings.speedReset'))
  }

  function togglePause(): void {
    if (netStore.isOnline) return
    gameStore.isPaused = !gameStore.isPaused
    if (gameStore.isPaused) toast.info(t('settings.gamePaused'))
    else toast.success(t('settings.gameResumed'))
  }

  function setAutoWaveInterval(value: number): void {
    const next = Number.isFinite(value) ? Math.min(1440, Math.max(1, Math.round(value))) : 30
    gameStore.autoWaveIntervalMinutes = next
  }
</script>
