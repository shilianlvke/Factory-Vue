<template>
  <section
    v-if="planet"
    ref="deckRef"
    class="overview-deck"
    :style="deckStyle"
  >
    <div class="deck-ambient" aria-hidden="true">
      <span class="deck-nebula deck-nebula--accent" />
      <span class="deck-nebula deck-nebula--warm" />
      <span class="deck-nebula deck-nebula--deep" />
      <span class="deck-starfield">
        <i v-for="star in starField" :key="star.id" :style="star.style" />
      </span>
      <span class="deck-grid" />
      <span class="deck-scanlines" />
      <span class="deck-vignette" />
    </div>

    <header class="deck-head">
      <div class="deck-identity">
        <span class="deck-sigil">
          <img :src="planetVisual.image" :alt="`${planet.name}贴图`" draggable="false" />
        </span>
        <div class="deck-copy">
          <div class="deck-kicker">PLANETARY OVERVIEW · 星球总览</div>
          <h1>{{ planet.name }}</h1>
          <div class="deck-sub">
            <span>{{ biome }}</span>
            <span class="sep" aria-hidden="true" />
            <span>第 {{ cycle }} 周目</span>
          </div>
        </div>
      </div>

      <div class="deck-actions">
        <button type="button" class="deck-fullscreen" @click="openFactoryGuide">
          <CircleHelp aria-hidden="true" />
          <span>{{ t(isGuideRunning || hasRunningRecord ? 'guide.sidebarResume' : 'guide.sidebarEntry') }}</span>
        </button>
        <span class="deck-chip deck-chip--accent">
          <ShieldCheck />
          造物主视角
        </span>
        <button
          type="button"
          class="deck-fullscreen"
          :aria-label="isFullscreen ? '退出全屏展示' : '全屏挂机展示'"
          :aria-pressed="isFullscreen"
          :title="isFullscreen ? '退出全屏展示' : '全屏挂机展示'"
          @click="toggleFullscreen"
        >
          <Minimize2 v-if="isFullscreen" />
          <Maximize2 v-else />
          <span>{{ isFullscreen ? '退出全屏' : '全屏' }}</span>
        </button>
      </div>
    </header>

    <div class="deck-stage">
      <span class="stage-axis stage-axis--x" aria-hidden="true" />
      <span class="stage-axis stage-axis--y" aria-hidden="true" />
      <span class="stage-corner stage-corner--tl" aria-hidden="true" />
      <span class="stage-corner stage-corner--tr" aria-hidden="true" />
      <span class="stage-corner stage-corner--bl" aria-hidden="true" />
      <span class="stage-corner stage-corner--br" aria-hidden="true" />

      <span class="comet comet--one" aria-hidden="true" />
      <span class="comet comet--two" aria-hidden="true" />

      <div class="planet-core">
        <span class="planet-aura" aria-hidden="true" />

        <div class="planet-orbits planet-orbits--back" aria-hidden="true">
          <span class="orbit orbit--outer">
            <span class="satellite satellite--dot" />
          </span>
          <span class="orbit orbit--mid">
            <span class="satellite satellite--dot satellite--late" />
          </span>
          <span class="orbit orbit--inner" />
          <span class="orbit orbit--halo" />
        </div>

        <div class="planet-assembly">
          <span class="planet-sweep" aria-hidden="true" />
          <span class="planet-reticle" aria-hidden="true" />
          <PlanetOrb
            :visual="planetVisual"
            size="hero"
            class="planet-hero"
            :style="{ '--orb-size': 'var(--planet-size)' }"
          />
          <span class="planet-tick planet-tick--n" aria-hidden="true" />
          <span class="planet-tick planet-tick--e" aria-hidden="true" />
          <span class="planet-tick planet-tick--s" aria-hidden="true" />
          <span class="planet-tick planet-tick--w" aria-hidden="true" />
        </div>

        <div class="planet-orbits planet-orbits--front" aria-hidden="true">
          <span class="orbit orbit--outer orbit--ghost">
            <span class="satellite satellite--moon">
              <PlanetOrb :visual="moonVisual" size="xs" />
            </span>
          </span>
          <span class="orbit orbit--mid orbit--ghost">
            <span class="satellite satellite--spark" />
          </span>
        </div>

        <div class="planet-caption">
          <span class="caption-kicker">HOME WORLD</span>
          <span class="caption-name">{{ planet.name }}</span>
        </div>

        <span class="orbit-note orbit-note--left mono" aria-hidden="true">ORBIT 01 / HOME</span>
        <span class="orbit-note orbit-note--right mono" aria-hidden="true">LUNAR RELAY · ONLINE</span>
      </div>

      <article class="pod pod--registry">
        <span class="pod-link" aria-hidden="true" />
        <header class="pod-head">
          <span class="pod-kicker"><Globe2 />PLANET REGISTRY</span>
          <span class="pod-index mono">01</span>
        </header>
        <div class="pod-lead">
          <div class="min-w-0">
            <span class="pod-overline">归属状态</span>
            <strong class="pod-title">{{ ownershipLabel }}</strong>
            <span class="pod-sub">{{ territoryLabel }}</span>
          </div>
          <span class="pod-seal"><Crown /></span>
        </div>
        <p class="pod-flavor">{{ planetVisual.description }}</p>
        <dl class="pod-rows">
          <div>
            <dt>星域坐标</dt>
            <dd class="mono">{{ coords }}</dd>
          </div>
          <div>
            <dt>殖民前哨</dt>
            <dd><b class="mono">{{ outpostCount }}</b> 座</dd>
          </div>
          <div>
            <dt>航线运力</dt>
            <dd class="mono">{{ routeCapacityLabel }}</dd>
          </div>
        </dl>
      </article>

      <article class="pod pod--commander">
        <span class="pod-link" aria-hidden="true" />
        <header class="pod-head">
          <span class="pod-kicker"><UserRound />COMMANDER</span>
          <span class="pod-index mono">02</span>
        </header>
        <div class="cmdr">
          <span class="cmdr-avatar">
            <img v-if="avatarUrl" :src="avatarUrl" alt="" />
            <template v-else>{{ commanderInitial }}</template>
            <i class="cmdr-ring" aria-hidden="true" />
          </span>
          <div class="cmdr-copy">
            <strong>{{ commanderName }}</strong>
            <span>远征军指挥官</span>
          </div>
        </div>
        <p class="pod-flavor">指挥链路稳定，母星全域同步。</p>
        <div class="pod-grid">
          <div>
            <span>成就</span>
            <b class="mono">{{ achievementCount }}/{{ achievementTotal }}</b>
          </div>
          <div>
            <span>权限</span>
            <b class="mono">LEVEL ∞</b>
          </div>
        </div>
      </article>

      <article class="pod pod--tech">
        <span class="pod-link" aria-hidden="true" />
        <header class="pod-head">
          <span class="pod-kicker"><Cpu />TECH MATRIX</span>
          <span class="pod-index mono">03</span>
        </header>
        <div class="pod-big pod-big--research">
          <strong class="research-name" :title="researchName">{{ researchName }}</strong>
          <span class="pod-big-total mono">{{ researchPercentLabel }}</span>
          <span class="pod-big-label">当前研究</span>
        </div>
        <div class="pod-track">
          <i :style="{ width: `${researchPercentValue}%` }" />
        </div>
        <dl class="pod-rows pod-rows--tight">
          <div>
            <dt>研究设施</dt>
            <dd><b class="mono">{{ labCount }}</b> 座</dd>
          </div>
          <div>
            <dt>科技层级</dt>
            <dd class="mono">T{{ maxTechLayer }} · 无限 {{ infiniteLevels }} 级</dd>
          </div>
          <div>
            <dt>工程服</dt>
            <dd>{{ suitLabel }}</dd>
          </div>
        </dl>
      </article>

      <article class="pod pod--systems">
        <span class="pod-link" aria-hidden="true" />
        <header class="pod-head">
          <span class="pod-kicker"><Boxes />PLANET SYSTEMS</span>
          <span class="pod-index mono">04</span>
        </header>
        <div class="pod-big">
          <strong class="mono">{{ storageUsedLabel }}</strong>
          <span class="pod-big-total mono">/ {{ storageLabel }}</span>
          <span class="pod-big-label">仓储占用</span>
        </div>
        <div class="pod-track pod-track--storage">
          <i :style="{ width: `${storagePercent}%` }" />
        </div>
        <div class="pod-grid">
          <div>
            <span>星币</span>
            <b class="mono">{{ creditLabel }}</b>
          </div>
          <div>
            <span>暗物质</span>
            <b class="mono">{{ darkMatterLabel }}</b>
          </div>
          <div>
            <span>运行建筑</span>
            <b class="mono">{{ runningCount }}/{{ buildingCount }}</b>
          </div>
          <div>
            <span>供电余量</span>
            <b class="mono">{{ powerHeadroomLabel }}</b>
          </div>
        </div>
        <div class="pod-materials">
          <span v-for="material in topMaterials" :key="material.id" class="material-chip">
            <FactoryIcon :id="material.id" size="xs" />
            <b class="mono">{{ material.value }}</b>
            <span>{{ material.name }}</span>
          </span>
        </div>
      </article>
    </div>

    <footer class="deck-foot" data-tutorial="overview-quest">
      <div v-if="currentQuest" class="directive">
        <div class="directive-head">
          <span class="directive-kicker"><Target />CAMPAIGN DIRECTIVE · 主线任务</span>
          <span class="directive-id mono">{{ currentQuest.id }}</span>
          <span class="state-chip" :class="currentStatus === 'ready' ? 'is-ready' : 'is-active'">
            {{ currentStatus === 'ready' ? '可领取' : '进行中' }}
          </span>
          <button v-if="currentStatus === 'ready'" type="button" class="claim-btn" @click="claimCurrent">
            <Gift />
            领取奖励
          </button>
          <span class="directive-spacer" />
          <span class="directive-percent mono">{{ currentPercent.toFixed(0) }}%</span>
        </div>
        <div class="directive-main">
          <strong>{{ currentQuest.name }}</strong>
          <span class="directive-goal">{{ goalLabel(currentQuest.main) }}</span>
          <span class="directive-progress mono">{{ progressText }}</span>
        </div>
        <div class="directive-track">
          <i :style="{ width: `${currentPercent}%` }" />
        </div>
        <div class="directive-foot">
          <span v-if="currentQuest.sub.length">支线 {{ metSubGoals }}/{{ currentQuest.sub.length }}</span>
          <span class="directive-rewards">奖励 {{ rewardSummary }}</span>
        </div>
      </div>
      <div v-else class="directive directive--done">
        <div class="directive-head">
          <span class="directive-kicker"><CheckCircle2 />CAMPAIGN DIRECTIVE</span>
        </div>
        <div class="directive-main">
          <strong>全部主线任务已完成</strong>
          <span class="directive-goal">殖民地进入自由发展纪元</span>
        </div>
      </div>

      <div class="telemetry" aria-label="星球遥测">
        <div v-for="metric in telemetry" :key="metric.label" class="telemetry-item">
          <span>{{ metric.label }}</span>
          <b class="mono">{{ metric.value }}</b>
        </div>
      </div>
    </footer>
  </section>
</template>

<script setup lang="ts">
  import { computed, onMounted, onUnmounted, ref } from 'vue'
  import {
    Boxes,
    CheckCircle2,
    CircleHelp,
    Cpu,
    Crown,
    Gift,
    Globe2,
    Maximize2,
    Minimize2,
    ShieldCheck,
    Target,
    UserRound
  } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import PlanetOrb from '@/components/galaxy/PlanetOrb.vue'
  import { useGuide } from '@/composables/useGuide'
  import { useI18n } from '@/composables/useI18n'
  import { getVisualById, visualForPlanet } from '@/config/planetVisuals'
  import { BUILDINGS, MATERIALS, TECH_MAP } from '@/config/legacyGameConfig'
  import { activeAchievements, activeCampaignQuests, catalogRevisionTick } from '@/logic/progression/runtime'
  import { goalProgress, isGoalMet, questStatus, type QuestStatus } from '@/logic/factory/campaign'
  import { powerSummary, researchSummary, storageSummary } from '@/logic/factory/dashboardMetrics'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useProfileStore } from '@/stores/profileStore'
  import type { BuildingId, CampaignGoal, CampaignQuest, MaterialId, PayloadId, SuitTier } from '@/types/factory'
  import { formatNumber } from '@/utils/format'

  const gameStore = useGameStore()
  const store = useFactoryStore()
  const profile = useProfileStore()
  const { t } = useI18n()
  const { isGuideRunning, hasRunningRecord, startGuide, resumeGuide } = useGuide()

  function openFactoryGuide(): void {
    if (isGuideRunning.value || hasRunningRecord.value) void resumeGuide()
    else void startGuide('restart')
  }

  const planet = computed(() => gameStore.currentPlanet)
  const homePlanetId = computed(() => gameStore.player.planets[0]?.id ?? null)
  const planetVisual = computed(
    () => visualForPlanet(planet.value, homePlanetId.value) ?? getVisualById('verdant-home')
  )
  const moonVisual = getVisualById('silver-moon')
  const biome = computed(() => planetVisual.value.biome)
  const coords = computed(() => {
    const position = planet.value?.position
    return position ? `[${position.galaxy}:${position.system}:${position.position}]` : '[--:--:--]'
  })

  const cycle = computed(() => store.cycle.cycle)

  const commanderName = computed(() => profile.displayName)
  const commanderInitial = computed(() => Array.from(commanderName.value)[0]?.toUpperCase() ?? '指')
  const avatarUrl = computed(() => profile.avatarUrl)
  const ownershipLabel = computed(() => {
    const owner = planet.value?.ownerId
    if (!owner || owner === gameStore.player.id) return '直属领地'
    return '外部占领'
  })
  const territoryLabel = computed(() => {
    const owner = planet.value?.ownerId
    if (owner && owner !== gameStore.player.id) return '外部占领区'
    return planet.value?.id === homePlanetId.value ? '首都领地' : '殖民领地'
  })

  const power = computed(() => powerSummary(store.factory))
  const powerHeadroomLabel = computed(() => formatPower(power.value.headroom))
  function formatPower(value: number): string {
    if (value >= 1000) {
      const mw = value / 1000
      return `${mw >= 100 ? mw.toFixed(0) : mw.toFixed(1)}MW`
    }
    return `${Math.round(value)}kW`
  }

  const buildingCount = computed(() => store.factory.buildings.length)
  const runningCount = computed(() => store.factory.buildings.filter(building => building.enabled).length)
  const storage = computed(() => storageSummary(store.factory))
  const storageLabel = computed(() => formatNumber(storage.value.cap))
  const storageUsed = computed(() => storage.value.used)
  const storageUsedLabel = computed(() => formatNumber(storageUsed.value))
  const storagePercent = computed(() => storage.value.percent)
  const creditLabel = computed(() => formatNumber(store.market.credit))
  const darkMatterLabel = computed(() => formatNumber(store.darkMatter))

  const research = computed(() => researchSummary(store.factory))
  const maxTechLayer = computed(() => research.value.maxTechLayer)
  const infiniteLevels = computed(() => research.value.infiniteLevels)
  const labCount = computed(() => research.value.labCount)
  const activeResearch = computed(() => research.value.active)
  const researchName = computed(() => activeResearch.value?.name ?? '未立项')
  const researchPercentValue = computed(() => activeResearch.value?.percent ?? 0)
  const researchPercentLabel = computed(() =>
    activeResearch.value ? `${activeResearch.value.percent.toFixed(0)}%` : '待启动'
  )
  const SUIT_NAME: Record<SuitTier, string> = {
    basic: '基础工程服',
    reinforced: '强化工程服',
    modular: '模块化工程服'
  }
  const suitLabel = computed(() => SUIT_NAME[store.factory.suit ?? 'basic'])

  const topMaterials = computed(() =>
    (['ironPlate', 'copperPlate', 'steel'] as MaterialId[]).map(id => ({
      id,
      name: MATERIALS[id].name,
      value: formatNumber(store.factory.stock[id] ?? 0)
    }))
  )

  const shipsTotal = computed(() => Object.values(store.ships).reduce((sum, count) => sum + (count ?? 0), 0))
  const waveClears = computed(() => Object.values(store.wave.clearCounts).reduce((sum, count) => sum + (count ?? 0), 0))
  const achievementCount = computed(() => store.achievements.length)
  const achievementTotal = computed(() => {
    void catalogRevisionTick.value
    return activeAchievements().length
  })
  const outpostCount = computed(() => store.outposts.length)
  const routeCapacityLabel = computed(() => {
    const capacity = store.outposts.reduce((sum, outpost) => sum + (outpost.cargo ?? 0), 0)
    return `${formatNumber(capacity)} 单位`
  })

  const telemetry = computed(() => [
    { label: '舰船池', value: String(shipsTotal.value) },
    { label: '累计清波', value: String(waveClears.value) },
    { label: '火箭发射', value: String(store.cycle.launchCount) },
    { label: '市场费率', value: `${(store.feeRate * 100).toFixed(0)}%` }
  ])

  // 全屏挂机：以总览甲板为全屏元素，自动隐藏外层壳层，适合当作屏保展示。
  const deckRef = ref<HTMLElement | null>(null)
  const isFullscreen = ref(false)
  function syncFullscreen(): void {
    isFullscreen.value = !!deckRef.value && document.fullscreenElement === deckRef.value
  }
  function handleFullscreenKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || document.fullscreenElement !== deckRef.value) return
    event.preventDefault()
    void document.exitFullscreen().catch(() => toast.error('退出全屏失败，请点击右上角按钮'))
  }
  async function toggleFullscreen(): Promise<void> {
    const deck = deckRef.value
    if (!deck) return
    if (document.fullscreenElement === deck) {
      try {
        await document.exitFullscreen()
      } catch {
        toast.error('退出全屏失败，请按 Esc 重试')
      }
      return
    }
    if (!deck.requestFullscreen) {
      toast.error('当前环境不支持全屏展示')
      return
    }
    try {
      await deck.requestFullscreen()
    } catch {
      toast.error('无法进入全屏，请检查浏览器权限')
    }
  }

  // 产能窗口不是响应式对象，用秒级刷新驱动任务进度
  const refresh = ref(0)
  let refreshTimer: ReturnType<typeof setInterval> | null = null
  onMounted(() => {
    refreshTimer = setInterval(() => {
      refresh.value += 1
    }, 1000)
    document.addEventListener('fullscreenchange', syncFullscreen)
    document.addEventListener('keydown', handleFullscreenKey)
    syncFullscreen()
  })
  onUnmounted(() => {
    if (refreshTimer) clearInterval(refreshTimer)
    document.removeEventListener('fullscreenchange', syncFullscreen)
    document.removeEventListener('keydown', handleFullscreenKey)
    if (document.fullscreenElement === deckRef.value) {
      void document.exitFullscreen().catch(() => {})
    }
  })

  const claimed = computed(() => new Set(store.campaignClaimed))
  const currentQuest = computed<CampaignQuest | null>(() => {
    void refresh.value
    void catalogRevisionTick.value
    for (const quest of activeCampaignQuests()) {
      const status = questStatus(quest, store.campaignContext, claimed.value)
      if (status === 'active' || status === 'ready') return quest
    }
    return null
  })
  const currentStatus = computed<QuestStatus>(() => {
    void refresh.value
    if (!currentQuest.value) return 'claimed'
    return questStatus(currentQuest.value, store.campaignContext, claimed.value)
  })
  const currentProgress = computed(() => {
    void refresh.value
    if (!currentQuest.value) return { current: 0, target: 0 }
    return goalProgress(currentQuest.value.main, store.campaignContext)
  })
  const currentPercent = computed(() => {
    if (currentStatus.value === 'ready') return 100
    return currentProgress.value.target > 0
      ? Math.min(100, (currentProgress.value.current / currentProgress.value.target) * 100)
      : 0
  })
  const progressText = computed(() => {
    const { current, target } = currentProgress.value
    if (currentQuest.value?.main.type === 'produce') return `${current.toFixed(2)} / ${target}/s`
    return `${formatNumber(current)} / ${formatNumber(target)}`
  })
  const metSubGoals = computed(() => {
    void refresh.value
    if (!currentQuest.value) return 0
    return currentQuest.value.sub.filter(goal => isGoalMet(goal, store.campaignContext)).length
  })

  function claimCurrent(): void {
    if (!currentQuest.value) return
    if (store.claimReward(currentQuest.value.id)) {
      toast.success('任务奖励已领取')
      refresh.value += 1
    }
  }

  const PAYLOAD_NAME: Record<PayloadId, string> = {
    seedPod: '种子舱',
    dataCore: '数据核心',
    industrialSeed: '工业种子',
    cargoPod: '物资舱',
    starChart: '星图阵列'
  }

  function goalLabel(goal: CampaignGoal): string {
    const target = String(goal.target)
    switch (goal.type) {
      case 'produce':
        return `生产 ${target === 'automationPack' ? '红色科技包（装配机）' : (MATERIALS[target as MaterialId]?.name ?? target)} 产能 ≥ ${goal.amount}/s`
      case 'building':
        return `建造 ${BUILDINGS[target as BuildingId]?.name ?? target} × ${goal.amount}`
      case 'buildingLevel':
        return `${BUILDINGS[target as BuildingId]?.name ?? target} 等级达到 Lv${goal.amount}`
      case 'buildingTotal':
        return `建筑实例总数达到 ${goal.amount}`
      case 'material':
        return `持有 ${MATERIALS[target as MaterialId]?.name ?? target} ≥ ${goal.amount}`
      case 'payload':
        return `装载 ${PAYLOAD_NAME[target as PayloadId] ?? target} × ${goal.amount}`
      case 'ship':
        return `拥有 ${target} × ${goal.amount}`
      case 'research':
        return `完成「${TECH_MAP[target as keyof typeof TECH_MAP]?.name ?? target}」研究`
      case 'wave':
        return `通过防线战第 ${goal.target} 波（${goal.amount} 次）`
      case 'outpost':
        return `建立前哨 × ${goal.amount}`
      case 'powerMachine':
        return `安装 ${target === 'steamTurbine' ? '汽轮机' : '蒸汽机'} × ${goal.amount}`
      case 'routeCapacity':
        return `航线总运力 ≥ ${goal.amount}`
      case 'cycle':
        return `完成第 ${goal.amount} 周目`
      case 'launch':
        return `发射火箭 ≥ ${goal.amount}`
      default:
        return `${target} ≥ ${goal.amount}`
    }
  }

  function rewardLabels(reward: CampaignQuest['reward']): string[] {
    const labels: string[] = []
    if (reward.materials) {
      labels.push(
        ...Object.entries(reward.materials).map(([id, amount]) => `${MATERIALS[id as MaterialId]?.name ?? id} ×${amount}`)
      )
    }
    if (reward.buildings) {
      labels.push(
        ...Object.entries(reward.buildings).map(([id, count]) => `${BUILDINGS[id as BuildingId]?.name ?? id} ×${count}`)
      )
    }
    if (reward.buildingLevels) {
      labels.push(
        ...Object.entries(reward.buildingLevels).map(
          ([id, levels]) => `${BUILDINGS[id as BuildingId]?.name ?? id} +${levels}级`
        )
      )
    }
    if (reward.unlockRecipes) labels.push(`解锁配方 ×${reward.unlockRecipes.length}`)
    if (reward.darkMatter) labels.push(`暗物质 ×${reward.darkMatter}`)
    if (reward.ships) labels.push(...Object.entries(reward.ships).map(([id, count]) => `${id} ×${count}`))
    if (reward.payloads) {
      labels.push(`载荷 ×${Object.values(reward.payloads).reduce((sum, count) => sum + (count ?? 0), 0)}`)
    }
    if (reward.equipment) {
      labels.push(`装备 ×${Object.values(reward.equipment).reduce((sum, count) => sum + (count ?? 0), 0)}`)
    }
    if (reward.recipeBonus) labels.push('配方加成')
    if (reward.moduleSlotBonus) labels.push(`模块槽 +${reward.moduleSlotBonus}`)
    if (reward.suit) labels.push('工程服')
    return labels
  }

  const rewardSummary = computed(() => {
    if (!currentQuest.value) return '—'
    const labels = rewardLabels(currentQuest.value.reward)
    if (!labels.length) return '—'
    const head = labels.slice(0, 2).join(' · ')
    return labels.length > 2 ? `${head} · +${labels.length - 2}` : head
  })

  const deckStyle = computed(
    () =>
      ({
        '--planet-accent': planetVisual.value.accent,
        '--planet-secondary': planetVisual.value.secondary
      }) as Record<string, string>
  )

  // 固定种子星场：避免每次渲染星星跳动
  const starField = (() => {
    let seed = 20261206
    const next = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    return Array.from({ length: 88 }, (_, index) => {
      const size = 0.65 + next() * 1.85
      return {
        id: index,
        style: {
          left: `${(next() * 100).toFixed(3)}%`,
          top: `${(next() * 100).toFixed(3)}%`,
          width: `${size.toFixed(2)}px`,
          height: `${size.toFixed(2)}px`,
          opacity: (0.22 + next() * 0.66).toFixed(2),
          animationDelay: `${(next() * 9).toFixed(2)}s`,
          animationDuration: `${(4 + next() * 7).toFixed(2)}s`
        } as Record<string, string>
      }
    })
  })()
</script>

<style scoped src="./OverviewView.css"></style>
