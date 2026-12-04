<template>
  <section class="bgx-card">
    <header class="bgx-head">
      <span class="bgx-ic" aria-hidden="true">
        <ImageIcon class="h-5 w-5" />
      </span>
      <div class="bgx-title">
        <h3>背景图片设置</h3>
        <p>为整个应用窗口设置图片、纯色或幻灯片背景。</p>
      </div>
      <label class="bgx-enable">
        <input
          type="checkbox"
          :checked="prefs.enabled"
          @change="set('background.enabled', ($event.target as HTMLInputElement).checked)"
        />
        <span>启用背景</span>
      </label>
    </header>

    <div class="bgx-preview" aria-hidden="true">
      <div
        class="bgx-preview-layer"
        :class="{ 'is-empty': !previewStyle.backgroundImage && !previewStyle.backgroundColor }"
        :style="previewStyle"
      />
      <div class="bgx-preview-label">
        {{ previewLabel }}
      </div>
    </div>

    <div class="bgx-row">
      <span>背景方式</span>
      <select :value="prefs.mode" @change="setMode(($event.target as HTMLSelectElement).value as BackgroundMode)">
        <option value="image">图片</option>
        <option value="solid">纯色</option>
        <option value="slideshow">幻灯片放映</option>
      </select>
    </div>

    <template v-if="prefs.mode === 'image'">
      <div class="bgx-section">
        <div class="bgx-label">最近使用的图像</div>
        <div v-if="prefs.recent.length" class="bgx-recents">
          <button
            v-for="item in prefs.recent"
            :key="item.id"
            type="button"
            class="bgx-thumb"
            :class="{ selected: prefs.image === item.id }"
            :title="item.name"
            @click="chooseRecent(item.id)"
          >
            <img v-if="item.thumb" :src="item.thumb" :alt="item.name" loading="lazy" />
          </button>
        </div>
        <div v-else class="bgx-empty">还没有最近使用的图像</div>
        <div class="bgx-inline-actions">
          <button type="button" class="bgx-btn" @click="openImagePicker">浏览照片</button>
          <button type="button" class="bgx-btn ghost" :disabled="!prefs.recent.length" @click="clearRecent">
            清空最近
          </button>
        </div>
      </div>
      <div class="bgx-row">
        <span>为桌面图像选择适应模式</span>
        <select :value="prefs.fit" @change="set('background.fit', ($event.target as HTMLSelectElement).value as BackgroundFit)">
          <option v-for="option in fitOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </div>
    </template>

    <template v-else-if="prefs.mode === 'solid'">
      <div class="bgx-section">
        <div class="bgx-label">选择你的背景色</div>
        <div class="bgx-colors" role="radiogroup" aria-label="选择你的背景色">
          <button
            v-for="color in colors"
            :key="color"
            type="button"
            role="radio"
            class="bgx-color"
            :class="{ selected: sameColor(color) }"
            :aria-checked="sameColor(color)"
            :aria-label="color"
            :style="{ background: color }"
            @click="applyColor(color)"
          />
        </div>
        <div class="bgx-inline-actions">
          <label class="bgx-btn">
            自定义颜色
            <input type="color" class="sr-only" :value="prefs.solid" @input="applyColor(($event.target as HTMLInputElement).value)" />
          </label>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="bgx-row">
        <span>为幻灯片选择相册</span>
        <button type="button" class="bgx-btn" @click="openAlbumPicker">浏览</button>
      </div>
      <div class="bgx-album">
        <span v-if="prefs.slideshow.images.length">{{ prefs.slideshow.name || '图片' }} · {{ prefs.slideshow.images.length }} 张</span>
        <span v-else class="bgx-empty">尚未选择相册</span>
        <button
          type="button"
          class="bgx-btn ghost"
          :disabled="!prefs.slideshow.images.length"
          @click="clearAlbum"
        >
          清空相册
        </button>
      </div>
      <div class="bgx-row">
        <span>图片切换频率</span>
        <select
          :value="prefs.slideshow.interval"
          @change="setSlideshow({ interval: ($event.target as HTMLSelectElement).value })"
        >
          <option v-for="option in intervalOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </div>
      <div class="bgx-row">
        <span>随机播放图片</span>
        <label class="bgx-switch">
          <input
            type="checkbox"
            :checked="prefs.slideshow.shuffle"
            @change="setSlideshow({ shuffle: ($event.target as HTMLInputElement).checked })"
          />
          <span>{{ prefs.slideshow.shuffle ? '开' : '关' }}</span>
        </label>
      </div>
      <div class="bgx-row">
        <span>电池供电时仍允许幻灯片</span>
        <label class="bgx-switch">
          <input
            type="checkbox"
            :checked="prefs.slideshow.battery"
            @change="setSlideshow({ battery: ($event.target as HTMLInputElement).checked })"
          />
          <span>{{ prefs.slideshow.battery ? '开' : '关' }}</span>
        </label>
      </div>
      <div class="bgx-row">
        <span>为桌面图像选择适应模式</span>
        <select :value="prefs.fit" @change="set('background.fit', ($event.target as HTMLSelectElement).value as BackgroundFit)">
          <option v-for="option in fitOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </div>
    </template>

    <div class="bgx-row">
      <span>背景模糊</span>
      <div class="bgx-range">
        <input
          type="range"
          min="0"
          max="40"
          step="1"
          :value="prefs.blur"
          @input="set('background.blur', Number(($event.target as HTMLInputElement).value))"
        />
        <b>{{ prefs.blur }}px</b>
      </div>
    </div>

    <p v-if="prefs.enabled && !material" class="bgx-hint">
      当前材质已关闭：图片/幻灯片壁纸不会显示，只保留纯色窗口底。可在“外观”中开启材质。
    </p>

    <p v-if="error" class="bgx-error" role="alert">{{ error }}</p>

    <input ref="imageInput" class="sr-only" type="file" accept="image/*" @change="onImagePicked" />
    <input ref="albumInput" class="sr-only" type="file" accept="image/*" multiple @change="onAlbumPicked" />
  </section>
</template>

<script setup lang="ts">
  import { computed, ref, type CSSProperties } from 'vue'
  import { Image as ImageIcon } from 'lucide-vue-next'
  import { usePrefsStore } from '@/stores/prefsStore'
  import { wallpaperState } from '@/features/background/runtime'
  import {
    FALLBACK_COLORS,
    normalizeBackgroundPrefs,
    type BackgroundFit,
    type BackgroundMode
  } from '@/features/background/schema'
  import { deleteImage, garbageCollectImages, storeImageFile } from '@/features/background/imageStore'

  const prefsStore = usePrefsStore()
  const imageInput = ref<HTMLInputElement | null>(null)
  const albumInput = ref<HTMLInputElement | null>(null)
  const error = ref('')

  const prefs = computed(() => normalizeBackgroundPrefs(prefsStore.draft as unknown as Record<string, unknown>))
  const colors = FALLBACK_COLORS
  const material = computed(() => prefsStore.draft.material)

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

<style scoped>
  .bgx-card {
    border: 1px solid var(--line);
    border-radius: var(--r-card);
    background: var(--surface-solid);
    color: var(--text-1);
    overflow: hidden;
  }

  .bgx-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--line);
  }

  .bgx-ic {
    width: 34px;
    height: 34px;
    flex: none;
    border-radius: 7px;
    display: grid;
    place-items: center;
    background: var(--surface-3);
    color: var(--text-2);
  }

  .bgx-title {
    flex: 1;
    min-width: 0;
  }

  .bgx-title h3 {
    font-size: var(--fs-13);
    font-weight: 650;
  }

  .bgx-title p {
    margin-top: 2px;
    color: var(--text-3);
    font-size: var(--fs-11);
    line-height: 1.45;
  }

  .bgx-enable {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    flex: none;
    font-size: var(--fs-12);
    color: var(--text-2);
  }

  .bgx-preview {
    position: relative;
    margin: 12px 14px;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface-3);
  }

  .bgx-preview-layer {
    position: absolute;
    inset: 0;
    background-color: var(--window-solid);
  }

  .bgx-preview-layer.is-empty {
    background-image: linear-gradient(45deg, var(--surface-3) 25%, transparent 25%, transparent 75%, var(--surface-3) 75%),
      linear-gradient(45deg, var(--surface-3) 25%, transparent 25%, transparent 75%, var(--surface-3) 75%);
    background-size: 16px 16px;
    background-position: 0 0, 8px 8px;
  }

  .bgx-preview-label {
    position: absolute;
    left: 8px;
    bottom: 8px;
    padding: 2px 7px;
    border-radius: 4px;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    font-size: 10px;
  }

  .bgx-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 14px;
    border-top: 1px solid var(--line);
    font-size: var(--fs-12);
    color: var(--text-2);
  }

  .bgx-row select {
    min-width: 132px;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-solid);
    color: var(--text-1);
  }

  .bgx-section {
    padding: 10px 14px 12px;
    border-top: 1px solid var(--line);
  }

  .bgx-label {
    font-size: var(--fs-12);
    color: var(--text-2);
    margin-bottom: 8px;
  }

  .bgx-recents {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 6px;
    max-width: 560px;
  }

  .bgx-thumb {
    aspect-ratio: 16 / 9;
    min-width: 0;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 4px;
    overflow: hidden;
    background: var(--surface-3);
  }

  .bgx-thumb img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .bgx-thumb.selected {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--accent-softer);
  }

  .bgx-empty {
    color: var(--text-3);
    font-size: var(--fs-11);
  }

  .bgx-inline-actions {
    display: flex;
    gap: 8px;
    margin-top: 10px;
  }

  .bgx-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 28px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-3);
    color: var(--text-1);
    font-size: var(--fs-11);
    cursor: pointer;
  }

  .bgx-btn:hover {
    border-color: var(--line-strong);
  }

  .bgx-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .bgx-btn.ghost {
    background: transparent;
  }

  .bgx-colors {
    display: grid;
    grid-template-columns: repeat(8, 36px);
    gap: 6px;
  }

  .bgx-color {
    width: 36px;
    height: 34px;
    border: 1px solid rgba(0, 0, 0, 0.24);
    border-radius: 4px;
    cursor: pointer;
  }

  .bgx-color.selected {
    box-shadow: inset 0 0 0 2px #fff, 0 0 0 2px var(--accent);
  }

  .bgx-album {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 14px 10px;
    font-size: var(--fs-12);
    color: var(--text-2);
  }

  .bgx-switch {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    color: var(--text-2);
    font-size: var(--fs-11);
  }

  .bgx-range {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .bgx-range input {
    width: 140px;
  }

  .bgx-range b {
    min-width: 38px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    font-weight: 550;
  }

  .bgx-hint {
    margin: 0 14px 12px;
    padding: 7px 9px;
    border-radius: 5px;
    background: var(--warn-soft);
    color: var(--warn);
    font-size: var(--fs-11);
  }

  .bgx-error {
    margin: 0 14px 12px;
    color: var(--danger);
    font-size: var(--fs-11);
  }

  @media (max-width: 680px) {
    .bgx-head {
      align-items: flex-start;
      flex-wrap: wrap;
    }

    .bgx-enable {
      margin-left: auto;
    }

    .bgx-colors {
      grid-template-columns: repeat(6, 1fr);
    }

    .bgx-color {
      width: auto;
      height: auto;
      aspect-ratio: 1.05;
    }

    .bgx-row {
      align-items: flex-start;
      flex-wrap: wrap;
    }
  }
</style>
