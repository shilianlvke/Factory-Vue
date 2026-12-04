<template>
  <div class="sw-page-body">
    <SettingsCard title="背景" hint="为整个应用窗口设置图片、纯色或幻灯片背景。">
      <SettingRow title="启用背景" desc="关闭后使用主题默认底色。">
        <SettingSwitch
          :model-value="prefs.enabled"
          label="启用背景"
          @update:model-value="set('background.enabled', $event)"
        />
      </SettingRow>

      <div class="sw-preview" aria-hidden="true">
        <div
          class="sw-preview-layer"
          :class="{ 'is-empty': !previewStyle.backgroundImage && !previewStyle.backgroundColor }"
          :style="previewStyle"
        />
        <div class="sw-preview-label">{{ previewLabel }}</div>
      </div>

      <SettingRow title="背景方式" desc="图片、纯色或按间隔切换的幻灯片。">
        <SettingSeg
          :model-value="prefs.mode"
          :options="modeOptions"
          label="背景方式"
          @update:model-value="setModeFromEvent"
        />
      </SettingRow>
    </SettingsCard>

    <SettingsCard v-if="prefs.mode === 'image'" title="图片" hint="从本地选择图片，或使用最近使用过的图像。">
      <SettingRow title="最近使用的图像" desc="最多保留 5 张，点击缩略图立即应用。">
        <template #below>
          <div v-if="prefs.recent.length" class="sw-thumbs">
            <button
              v-for="item in prefs.recent"
              :key="item.id"
              type="button"
              class="sw-thumb"
              :class="{ selected: prefs.image === item.id }"
              :title="item.name"
              :aria-label="item.name"
              @click="chooseRecent(item.id)"
            >
              <img v-if="item.thumb" :src="item.thumb" :alt="item.name" loading="lazy" />
            </button>
          </div>
          <p v-else class="sw-empty">还没有最近使用的图像</p>
        </template>
        <SettingsButton size="sm" @click="openImagePicker">浏览照片</SettingsButton>
        <SettingsButton size="sm" variant="ghost" :disabled="!prefs.recent.length" @click="clearRecent">
          清空最近
        </SettingsButton>
      </SettingRow>

      <SettingRow title="适应模式" desc="图像铺满、适应、拉伸、平铺或居中。">
        <SettingSelect
          :model-value="prefs.fit"
          :options="fitOptions"
          label="桌面图像适应模式"
          :min-width="132"
          @update:model-value="setFit"
        />
      </SettingRow>
    </SettingsCard>

    <SettingsCard v-else-if="prefs.mode === 'solid'" title="纯色" hint="选择背景色，或使用取色器自定义。">
      <div class="sw-block">
        <div class="sw-block-label">选择你的背景色</div>
        <div class="sw-colors" role="radiogroup" aria-label="选择你的背景色">
          <button
            v-for="color in colors"
            :key="color"
            type="button"
            role="radio"
            class="sw-color"
            :class="{ selected: sameColor(color) }"
            :aria-checked="sameColor(color)"
            :aria-label="color"
            :style="{ background: color }"
            @click="applyColor(color)"
          />
        </div>
        <div class="sw-inline-actions">
          <label class="sw-btn sm">
            自定义颜色
            <input
              type="color"
              class="sr-only"
              :value="prefs.solid"
              @input="applyColor(($event.target as HTMLInputElement).value)"
            />
          </label>
        </div>
      </div>
    </SettingsCard>

    <SettingsCard v-else title="幻灯片" hint="选择相册并按间隔轮换壁纸。">
      <SettingRow title="相册" :desc="albumDescription">
        <SettingsButton size="sm" @click="openAlbumPicker">浏览</SettingsButton>
        <SettingsButton
          size="sm"
          variant="ghost"
          :disabled="!prefs.slideshow.images.length"
          @click="clearAlbum"
        >
          清空相册
        </SettingsButton>
      </SettingRow>

      <SettingRow title="图片切换频率" desc="每张图片停留的时间。">
        <SettingSelect
          :model-value="prefs.slideshow.interval"
          :options="intervalOptions"
          label="图片切换频率"
          :min-width="132"
          @update:model-value="setInterval"
        />
      </SettingRow>

      <SettingRow title="随机播放图片" desc="按随机顺序轮换相册中的图片。">
        <SettingSwitch
          :model-value="prefs.slideshow.shuffle"
          label="随机播放图片"
          @update:model-value="setSlideshow({ shuffle: $event })"
        />
      </SettingRow>

      <SettingRow title="电池供电时仍允许幻灯片" desc="关闭后仅在接通电源时轮换壁纸。">
        <SettingSwitch
          :model-value="prefs.slideshow.battery"
          label="电池供电时仍允许幻灯片"
          @update:model-value="setSlideshow({ battery: $event })"
        />
      </SettingRow>

      <SettingRow title="适应模式" desc="图像铺满、适应、拉伸、平铺或居中。">
        <SettingSelect
          :model-value="prefs.fit"
          :options="fitOptions"
          label="桌面图像适应模式"
          :min-width="132"
          @update:model-value="setFit"
        />
      </SettingRow>
    </SettingsCard>

    <SettingsCard title="效果" hint="背景模糊与材质提示。">
      <SettingRow title="背景模糊" desc="对图片或幻灯片壁纸进行柔化，纯色背景不受影响。" :dirty="blurDirty">
        <SettingRange
          :model-value="prefs.blur"
          :min="0"
          :max="40"
          suffix="px"
          label="背景模糊"
          @update:model-value="set('background.blur', $event)"
        />
      </SettingRow>
      <p v-if="prefs.enabled && !material" class="sw-hint">
        当前材质已关闭：图片/幻灯片壁纸不会显示，只保留纯色窗口底。可在“外观”中开启材质。
      </p>
      <p v-if="error" class="sw-error" role="alert">{{ error }}</p>
    </SettingsCard>

    <input ref="imageInput" class="sr-only" type="file" accept="image/*" @change="onImagePicked" />
    <input ref="albumInput" class="sr-only" type="file" accept="image/*" multiple @change="onAlbumPicked" />
  </div>
</template>

<script setup lang="ts">
  import { computed, ref, type CSSProperties } from 'vue'
  import { usePrefsStore } from '@/stores/prefsStore'
  import { wallpaperState } from '@/features/background/runtime'
  import {
    FALLBACK_COLORS,
    normalizeBackgroundPrefs,
    type BackgroundFit,
    type BackgroundMode
  } from '@/features/background/schema'
  import { deleteImage, garbageCollectImages, storeImageFile } from '@/features/background/imageStore'
  import SettingsCard from '@/components/settings/ui/SettingsCard.vue'
  import SettingRow from '@/components/settings/ui/SettingRow.vue'
  import SettingSwitch from '@/components/settings/ui/SettingSwitch.vue'
  import SettingSeg from '@/components/settings/ui/SettingSeg.vue'
  import SettingSelect from '@/components/settings/ui/SettingSelect.vue'
  import SettingRange from '@/components/settings/ui/SettingRange.vue'
  import SettingsButton from '@/components/settings/ui/SettingsButton.vue'

  const prefsStore = usePrefsStore()
  const imageInput = ref<HTMLInputElement | null>(null)
  const albumInput = ref<HTMLInputElement | null>(null)
  const error = ref('')

  const prefs = computed(() => normalizeBackgroundPrefs(prefsStore.draft as unknown as Record<string, unknown>))
  const colors = FALLBACK_COLORS
  const material = computed(() => prefsStore.draft.material)

  const modeOptions = [
    { value: 'image', label: '图片' },
    { value: 'solid', label: '纯色' },
    { value: 'slideshow', label: '幻灯片' }
  ]

  const fitOptions = [
    { value: 'fill', label: '填充' },
    { value: 'fit', label: '适应' },
    { value: 'stretch', label: '拉伸' },
    { value: 'tile', label: '平铺' },
    { value: 'center', label: '居中' },
    { value: 'span', label: '跨区' }
  ]

  const intervalOptions = [
    { value: '1', label: '1 分钟' },
    { value: '5', label: '5 分钟' },
    { value: '10', label: '10 分钟' },
    { value: '30', label: '30 分钟' },
    { value: '60', label: '1 小时' },
    { value: '360', label: '6 小时' },
    { value: '1440', label: '1 天' }
  ]

  const blurDirty = computed(() => prefsStore.draft['background.blur'] !== prefsStore.saved['background.blur'])

  const albumDescription = computed(() => {
    if (!prefs.value.slideshow.images.length) return '尚未选择相册。'
    return `${prefs.value.slideshow.name || '图片'} · ${prefs.value.slideshow.images.length} 张`
  })

  const previewStyle = computed<CSSProperties>(() => {
    const state = wallpaperState
    if (state.mode === 'solid') return { backgroundColor: state.color }
    if (!state.url) return {}
    const fit = prefs.value.fit
    const map: Record<string, [string, string, string]> = {
      fill: ['cover', 'center', 'no-repeat'],
      fit: ['contain', 'center', 'no-repeat'],
      stretch: ['100% 100%', 'center', 'no-repeat'],
      tile: ['auto', 'left top', 'repeat'],
      center: ['auto', 'center', 'no-repeat'],
      span: ['100% 100%', 'center', 'no-repeat']
    }
    const entry = map[fit] || ['cover', 'center', 'no-repeat']
    const [size, position, repeat] = entry
    return {
      backgroundImage: `url("${state.url}")`,
      backgroundSize: size,
      backgroundPosition: position,
      backgroundRepeat: repeat,
      filter: prefs.value.blur > 0 ? `blur(${prefs.value.blur}px)` : 'none',
      transform: prefs.value.blur > 0 ? 'scale(1.04)' : 'none'
    }
  })

  const previewLabel = computed(() => {
    if (!prefs.value.enabled) return '背景已关闭'
    if (prefs.value.mode === 'solid') return `纯色 · ${prefs.value.solid}`
    if (prefs.value.mode === 'image') return prefs.value.image ? '图片背景' : '尚未选择图片'
    return prefs.value.slideshow.images.length
      ? `幻灯片 · 第 ${wallpaperState.index + 1} / ${wallpaperState.total} 张`
      : '尚未选择相册'
  })

  function set<K extends keyof typeof prefsStore.draft>(key: K, value: (typeof prefsStore.draft)[K]): void {
    prefsStore.setDraft(key, value)
    prefsStore.applyAppearance(prefsStore.draft)
  }

  function setMode(mode: BackgroundMode): void {
    set('background.mode', mode)
  }

  function setModeFromEvent(value: string): void {
    setMode(value as BackgroundMode)
  }

  function setFit(value: string): void {
    set('background.fit', value as BackgroundFit)
  }

  function setInterval(value: string): void {
    setSlideshow({ interval: value })
  }

  function setSlideshow(patch: Partial<{ interval: string; shuffle: boolean; battery: boolean }>): void {
    set('background.slideshow', { ...prefs.value.slideshow, ...patch })
  }

  function applyColor(color: string): void {
    set('background.solid', color)
    set('background.mode', 'solid')
  }

  function chooseRecent(id: string): void {
    set('background.image', id)
    set('background.mode', 'image')
  }

  function sameColor(color: string): boolean {
    return prefs.value.solid.toLowerCase() === color.toLowerCase()
  }

  function openImagePicker(): void {
    imageInput.value?.click()
  }

  async function onImagePicked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    error.value = ''
    try {
      const item = await storeImageFile(file)
      const recent = [item, ...prefs.value.recent.filter(x => x.id !== item.id)].slice(0, 5)
      set('background.recent', recent)
      set('background.image', item.id)
      set('background.mode', 'image')
    } catch {
      error.value = '无法读取这张图片'
    }
  }

  function openAlbumPicker(): void {
    const el = albumInput.value
    if (!el) return
    el.setAttribute('webkitdirectory', '')
    el.setAttribute('multiple', '')
    el.click()
  }

  async function onAlbumPicked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const files = Array.from(input.files || []).filter(file => /^image\//i.test(file.type || ''))
    input.value = ''
    if (!files.length) return
    error.value = ''
    const items: Array<{ id: string }> = []
    for (const file of files.slice(0, 50)) {
      try {
        items.push(await storeImageFile(file))
      } catch {
        /* 单张失败不影响其他图片 */
      }
    }
    if (!items.length) {
      error.value = '无法读取这张图片'
      return
    }
    const first = files[0] as File & { webkitRelativePath?: string }
    const name = first.webkitRelativePath?.split('/')[0] || ''
    set('background.slideshow', {
      name,
      images: items.map(item => item.id),
      interval: prefs.value.slideshow.interval,
      shuffle: prefs.value.slideshow.shuffle,
      battery: prefs.value.slideshow.battery
    })
    set('background.mode', 'slideshow')
  }

  async function clearRecent(): Promise<void> {
    const keep = new Set<string>(prefs.value.slideshow.images)
    if (prefs.value.image) keep.add(prefs.value.image)
    const ids = prefs.value.recent.map(item => item.id).filter(id => !keep.has(id))
    await Promise.all(ids.map(id => deleteImage(id)))
    set('background.recent', [])
    await garbageCollectImages([...keep])
  }

  async function clearAlbum(): Promise<void> {
    const keep = new Set<string>(prefs.value.recent.map(item => item.id))
    if (prefs.value.image) keep.add(prefs.value.image)
    const ids = prefs.value.slideshow.images.filter(id => !keep.has(id))
    await Promise.all(ids.map(id => deleteImage(id)))
    set('background.slideshow', { ...prefs.value.slideshow, name: '', images: [] })
    await garbageCollectImages([...keep])
  }
</script>
