<template>
  <section
    v-if="planet"
    ref="deckRef"
    class="overview-deck"
    :style="deckStyle"
    @pointermove="handlePointerMove"
    @pointerleave="resetParallax"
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
        <span class="deck-sigil"><Orbit /></span>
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

    <div ref="stageRef" class="deck-stage">
      <span class="stage-axis stage-axis--x" aria-hidden="true" />
      <span class="stage-axis stage-axis--y" aria-hidden="true" />
      <span class="stage-corner stage-corner--tl" aria-hidden="true" />
      <span class="stage-corner stage-corner--tr" aria-hidden="true" />
      <span class="stage-corner stage-corner--bl" aria-hidden="true" />
      <span class="stage-corner stage-corner--br" aria-hidden="true" />

      <span class="comet comet--one" aria-hidden="true" />
      <span class="comet comet--two" aria-hidden="true" />

      <div class="planet-core" :style="parallaxStyle">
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
    Cpu,
    Crown,
    Gift,
    Globe2,
    Maximize2,
    Minimize2,
    Orbit,
    ShieldCheck,
    Target,
    UserRound
  } from 'lucide-vue-next'
  import { toast } from 'vue-sonner'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import PlanetOrb from '@/components/galaxy/PlanetOrb.vue'
  import { getVisualById, visualForPlanet } from '@/config/planetVisuals'
  import { ACHIEVEMENTS, BUILDINGS, CAMPAIGN_QUESTS, MATERIALS, TECH_MAP } from '@/content/gameContent'
  import { goalProgress, isGoalMet, questStatus, type QuestStatus } from '@/logic/factory/campaign'
  import { storageCap } from '@/logic/factory/engine'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useGameStore } from '@/stores/gameStore'
  import { useProfileStore } from '@/stores/profileStore'
  import type { BuildingId, CampaignGoal, CampaignQuest, MaterialId, PayloadId, SuitTier } from '@/types/factory'
  import { formatNumber } from '@/utils/format'

  const gameStore = useGameStore()
  const store = useFactoryStore()
  const profile = useProfileStore()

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

  const powerStats = computed(() => store.factory.powerStats)
  const powerInstalled = computed(
    () =>
      (powerStats.value?.thermal?.installed ?? 0) +
      (powerStats.value?.solar?.installed ?? 0) +
      (powerStats.value?.nuclear?.installed ?? 0)
  )
  const powerUsed = computed(
    () =>
      (powerStats.value?.thermal?.used ?? 0) +
      (powerStats.value?.solar?.used ?? 0) +
      (powerStats.value?.nuclear?.used ?? 0)
  )
  const powerHeadroomLabel = computed(() => formatPower(Math.max(0, powerInstalled.value - powerUsed.value)))
  function formatPower(value: number): string {
    if (value >= 1000) {
      const mw = value / 1000
      return `${mw >= 100 ? mw.toFixed(0) : mw.toFixed(1)}MW`
    }
    return `${Math.round(value)}kW`
  }

  const buildingCount = computed(() => store.factory.buildings.length)
  const runningCount = computed(() => store.factory.buildings.filter(building => building.enabled).length)
  const storageLabel = computed(() => formatNumber(storageCap(store.factory)))
  const storageUsed = computed(() =>
    Object.values(store.factory.stock).reduce((sum, amount) => sum + (amount ?? 0), 0)
  )
  const storageUsedLabel = computed(() => formatNumber(storageUsed.value))
  const storagePercent = computed(() => {
    const cap = storageCap(store.factory)
    return cap > 0 ? Math.min(100, (storageUsed.value / cap) * 100) : 0
  })
  const creditLabel = computed(() => formatNumber(store.market.credit))
  const darkMatterLabel = computed(() => formatNumber(store.darkMatter))

  const maxTechLayer = computed(() =>
    store.factory.techs.reduce((max, id) => Math.max(max, TECH_MAP[id]?.layer ?? 0), 0)
  )
  const infiniteLevels = computed(() =>
    Object.values(store.factory.infiniteResearch ?? {}).reduce((sum, level) => sum + (level ?? 0), 0)
  )
  const labCount = computed(() => store.factory.buildings.filter(building => building.type === 'lab').length)
  const activeResearch = computed(() => {
    for (const building of store.factory.buildings) {
      if (building.type !== 'lab') continue
      for (const slot of building.slots) {
        if (!slot.techId) continue
        const tech = TECH_MAP[slot.techId]
        const progress = store.factory.researchProgress[slot.techId] ?? 0
        const percent = tech && tech.cost > 0 ? Math.min(100, (progress / tech.cost) * 100) : 0
        return { name: tech?.name ?? slot.techId, percent }
      }
    }
    return null
  })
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
  const achievementTotal = ACHIEVEMENTS.length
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
    for (const quest of CAMPAIGN_QUESTS) {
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

  // 造物主视角：仅对星体做轻微视差，信息面板保持稳定
  const stageRef = ref<HTMLElement | null>(null)
  const parallax = ref({ x: 0, y: 0 })
  let driftFrame = 0
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  function handlePointerMove(event: PointerEvent): void {
    if (reduceMotion || !stageRef.value) return
    const rect = stageRef.value.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const offsetX = (event.clientX - rect.left) / rect.width - 0.5
    const offsetY = (event.clientY - rect.top) / rect.height - 0.5
    cancelAnimationFrame(driftFrame)
    driftFrame = requestAnimationFrame(() => {
      parallax.value = { x: offsetX * 12, y: offsetY * 8 }
    })
  }

  function resetParallax(): void {
    cancelAnimationFrame(driftFrame)
    parallax.value = { x: 0, y: 0 }
  }

  onUnmounted(() => cancelAnimationFrame(driftFrame))

  const parallaxStyle = computed(() => ({
    '--drift-x': `${parallax.value.x.toFixed(2)}px`,
    '--drift-y': `${parallax.value.y.toFixed(2)}px`
  }))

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

<style scoped>
  .overview-deck {
    --panel-border: color-mix(in srgb, var(--planet-accent) 24%, var(--line));
    --star-ink: #d3e3ff;
    position: relative;
    isolation: isolate;
    display: grid;
    height: 100%;
    min-height: 0;
    grid-template-rows: auto minmax(0, 1fr) auto;
    gap: clamp(9px, 1.5vh, 15px);
    overflow: hidden;
    padding: clamp(12px, 1.9vh, 20px) clamp(15px, 2.1vw, 28px);
    color: var(--text-1);
  }

  /* 全屏挂机时填满屏幕，作为屏保展示；按 Esc 或右上角按钮退出。 */
  .overview-deck:fullscreen {
    width: 100vw;
    height: 100vh;
    padding: clamp(16px, 2.2vh, 30px) clamp(20px, 2.8vw, 52px);
    background: transparent;
  }

  .overview-deck:fullscreen .planet-core {
    --planet-size: clamp(220px, 48vmin, 560px);
  }

  /* 全屏时页面脱离壳层，必须由甲板自己提供氛围底；普通模式交给壳层统一铺满窗口。 */
  .overview-deck:fullscreen .deck-ambient {
    display: block;
  }

  .overview-deck:fullscreen .pod {
    width: clamp(220px, 20vw, 340px);
  }

  .overview-deck:fullscreen .deck-copy h1 {
    font-size: clamp(26px, 2.4vw, 42px);
  }

  /* 与星系页一致的透明底：只保留低强度色调与暗角，让全局壁纸/纯色背景透出来。 */
  .deck-ambient {
    position: absolute;
    inset: 0;
    z-index: 0;
    display: none;
    overflow: hidden;
    background:
      radial-gradient(1200px 820px at 50% 42%, color-mix(in srgb, var(--planet-accent) 10%, transparent), transparent 62%),
      radial-gradient(900px 700px at 8% 4%, color-mix(in oklab, var(--accent) 13%, transparent), transparent 60%),
      radial-gradient(760px 620px at 92% 92%, color-mix(in srgb, var(--planet-secondary) 11%, transparent), transparent 62%),
      linear-gradient(
        180deg,
        color-mix(in srgb, var(--window-solid) 68%, transparent),
        color-mix(in srgb, var(--window-solid) 42%, transparent) 48%,
        color-mix(in srgb, var(--window-solid) 78%, transparent)
      );
  }

  html[data-material='on'][data-plugin-bg='image'] .deck-ambient,
  html[data-material='on'][data-plugin-bg='slideshow'] .deck-ambient {
    -webkit-backdrop-filter: blur(18px) saturate(1.08);
    backdrop-filter: blur(18px) saturate(1.08);
  }

  /* 纯色背景给氛围层带一点底色，避免界面与用户选色完全脱节。 */
  html[data-plugin-bg='solid'] .deck-ambient::before {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--plugin-bg-color, var(--window-solid)) 14%, transparent),
      transparent 58%
    );
    content: '';
    pointer-events: none;
  }

  html[data-theme='light'] .deck-ambient {
    background:
      radial-gradient(1200px 820px at 50% 42%, color-mix(in srgb, var(--planet-accent) 16%, transparent), transparent 62%),
      radial-gradient(900px 700px at 8% 4%, color-mix(in oklab, var(--accent) 18%, transparent), transparent 60%),
      radial-gradient(760px 620px at 92% 92%, color-mix(in srgb, var(--planet-secondary) 16%, transparent), transparent 62%),
      linear-gradient(
        180deg,
        color-mix(in srgb, #e8f1fc 72%, transparent),
        color-mix(in srgb, #f3f7fc 46%, transparent) 48%,
        color-mix(in srgb, #e7eef8 78%, transparent)
      );
  }

  html[data-theme='light'] .overview-deck {
    --star-ink: #3f5878;
    --panel-border: color-mix(in srgb, var(--planet-accent) 26%, rgba(35, 63, 92, 0.3));
  }

  html[data-theme='light'] .deck-kicker,
  html[data-theme='light'] .deck-sub {
    color: #566a82;
  }

  html[data-theme='light'] .deck-chip,
  html[data-theme='light'] .deck-fullscreen {
    border-color: rgba(35, 63, 92, 0.18);
    background: rgba(255, 255, 255, 0.68);
    color: #3f536b;
  }

  .deck-nebula {
    position: absolute;
    border-radius: 9999px;
    opacity: 0.7;
    filter: blur(6px);
    pointer-events: none;
    will-change: transform;
  }

  .deck-nebula--accent {
    top: -16%;
    left: 18%;
    width: 34rem;
    height: 30rem;
    background: radial-gradient(circle, color-mix(in srgb, var(--planet-accent) 16%, transparent), transparent 70%);
    animation: deck-drift 24s ease-in-out infinite alternate;
  }

  .deck-nebula--warm {
    right: -10%;
    bottom: -6%;
    width: 30rem;
    height: 28rem;
    background: radial-gradient(circle, color-mix(in srgb, var(--planet-secondary) 13%, transparent), transparent 70%);
    animation: deck-drift 30s ease-in-out -8s infinite alternate-reverse;
  }

  .deck-nebula--deep {
    left: -14%;
    bottom: 16%;
    width: 26rem;
    height: 24rem;
    background: radial-gradient(circle, color-mix(in oklab, var(--accent) 10%, transparent), transparent 72%);
    animation: deck-drift 34s ease-in-out -14s infinite alternate;
  }

  .deck-starfield {
    position: absolute;
    inset: 0;
  }

  .deck-starfield i {
    position: absolute;
    border-radius: 50%;
    background: var(--star-ink);
    box-shadow: 0 0 6px color-mix(in srgb, var(--star-ink) 55%, transparent);
    animation: star-twinkle 6s ease-in-out infinite;
    will-change: opacity;
  }

  .deck-grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(to right, color-mix(in srgb, var(--text-1) 6%, transparent) 1px, transparent 1px),
      linear-gradient(to bottom, color-mix(in srgb, var(--text-1) 6%, transparent) 1px, transparent 1px);
    background-size: 56px 56px;
    -webkit-mask-image: radial-gradient(ellipse 66% 62% at 50% 46%, #000 14%, transparent 78%);
    mask-image: radial-gradient(ellipse 66% 62% at 50% 46%, #000 14%, transparent 78%);
    opacity: 0.45;
  }

  html[data-theme='light'] .deck-grid {
    opacity: 0.32;
  }

  .deck-scanlines {
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(
      0deg,
      color-mix(in srgb, var(--text-1) 4%, transparent) 0,
      color-mix(in srgb, var(--text-1) 4%, transparent) 1px,
      transparent 1px,
      transparent 5px
    );
    opacity: 0.4;
    -webkit-mask-image: linear-gradient(180deg, transparent, #000 20%, #000 80%, transparent);
    mask-image: linear-gradient(180deg, transparent, #000 20%, #000 80%, transparent);
    animation: deck-scan-drift 18s linear infinite;
    pointer-events: none;
  }

  .deck-vignette {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      ellipse at 50% 46%,
      transparent 38%,
      color-mix(in srgb, var(--window-solid) 46%, transparent) 100%
    );
  }

  html[data-theme='light'] .deck-vignette {
    background: radial-gradient(ellipse at 50% 46%, transparent 42%, rgba(207, 222, 240, 0.55) 100%);
  }

  /* ===== 顶部 ===== */
  .deck-head {
    position: relative;
    z-index: 6;
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }

  .deck-identity {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 12px;
  }

  .deck-sigil {
    display: grid;
    width: 40px;
    height: 40px;
    flex: none;
    place-items: center;
    border: 1px solid var(--panel-border);
    border-radius: 12px;
    background:
      radial-gradient(circle at 32% 28%, color-mix(in srgb, var(--planet-accent) 26%, transparent), transparent 62%),
      color-mix(in srgb, var(--surface-solid) 58%, transparent);
    box-shadow:
      inset 0 0 18px color-mix(in srgb, var(--planet-accent) 16%, transparent),
      0 0 26px -12px color-mix(in srgb, var(--planet-accent) 60%, transparent);
    color: color-mix(in oklab, var(--planet-accent) 78%, var(--text-1));
    -webkit-backdrop-filter: blur(14px);
    backdrop-filter: blur(14px);
  }

  .deck-sigil svg {
    width: 19px;
    height: 19px;
  }

  .deck-copy {
    min-width: 0;
  }

  .deck-kicker {
    color: var(--text-3);
    font-family: var(--font-ui);
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.22em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .deck-copy h1 {
    margin-top: 2px;
    overflow: hidden;
    color: var(--text-1);
    font-size: clamp(23px, 2.4vw, 34px);
    font-weight: 680;
    letter-spacing: -0.02em;
    line-height: 1.08;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .deck-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
    margin-top: 3px;
    color: var(--text-3);
    font-size: 11px;
    letter-spacing: 0.02em;
  }

  .deck-sub .sep {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--planet-accent) 70%, var(--text-3));
    opacity: 0.8;
  }

  .deck-actions {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }

  .deck-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 1px solid color-mix(in srgb, var(--line) 88%, transparent);
    border-radius: 999px;
    padding: 6px 11px;
    background: color-mix(in srgb, var(--surface-solid) 46%, transparent);
    box-shadow: 0 10px 26px -22px rgba(0, 0, 0, 0.7);
    color: var(--text-2);
    font-size: 10.5px;
    line-height: 1.2;
    white-space: nowrap;
    -webkit-backdrop-filter: blur(14px) saturate(1.08);
    backdrop-filter: blur(14px) saturate(1.08);
  }

  .deck-chip svg {
    width: 12px;
    height: 12px;
    color: var(--text-3);
  }

  .deck-chip--accent {
    border-color: color-mix(in srgb, var(--planet-accent) 38%, var(--line));
    color: color-mix(in oklab, var(--planet-accent) 64%, var(--text-1));
  }

  .deck-chip--accent svg {
    color: color-mix(in oklab, var(--planet-accent) 70%, var(--text-2));
  }

  .deck-fullscreen {
    display: inline-flex;
    min-height: 30px;
    align-items: center;
    gap: 6px;
    border: 1px solid color-mix(in srgb, var(--planet-accent) 34%, var(--line));
    border-radius: 999px;
    padding: 0 10px;
    background: color-mix(in srgb, var(--surface-solid) 54%, transparent);
    box-shadow: 0 10px 26px -22px rgba(0, 0, 0, 0.7);
    color: var(--text-2);
    font: inherit;
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    -webkit-backdrop-filter: blur(14px) saturate(1.08);
    backdrop-filter: blur(14px) saturate(1.08);
    transition:
      border-color 160ms ease,
      background 160ms ease,
      color 160ms ease;
  }

  .deck-fullscreen:hover {
    border-color: color-mix(in srgb, var(--planet-accent) 58%, var(--line));
    background: color-mix(in srgb, var(--planet-accent) 14%, var(--surface-solid));
    color: var(--text-1);
  }

  .deck-fullscreen:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--planet-accent) 72%, transparent);
    outline-offset: 2px;
  }

  .deck-fullscreen svg {
    width: 14px;
    height: 14px;
    color: color-mix(in oklab, var(--planet-accent) 78%, var(--text-2));
  }

  /* ===== 中央舞台 ===== */
  .deck-stage {
    position: relative;
    z-index: 2;
    min-width: 0;
    min-height: 0;
  }

  .stage-axis {
    position: absolute;
    pointer-events: none;
    opacity: 0.55;
  }

  .stage-axis--x {
    top: 50%;
    right: 1%;
    left: 1%;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in srgb, var(--planet-accent) 16%, transparent) 18%,
      color-mix(in srgb, var(--planet-accent) 16%, transparent) 82%,
      transparent
    );
  }

  .stage-axis--y {
    top: 1%;
    bottom: 1%;
    left: 50%;
    width: 1px;
    background: linear-gradient(
      180deg,
      transparent,
      color-mix(in srgb, var(--planet-accent) 13%, transparent) 18%,
      color-mix(in srgb, var(--planet-accent) 13%, transparent) 82%,
      transparent
    );
  }

  .stage-corner {
    position: absolute;
    width: 16px;
    height: 16px;
    border: 0 solid color-mix(in srgb, var(--planet-accent) 42%, transparent);
    opacity: 0.7;
    pointer-events: none;
  }

  .stage-corner--tl {
    top: 0;
    left: 0;
    border-top-width: 1px;
    border-left-width: 1px;
    border-top-left-radius: 4px;
  }

  .stage-corner--tr {
    top: 0;
    right: 0;
    border-top-width: 1px;
    border-right-width: 1px;
    border-top-right-radius: 4px;
  }

  .stage-corner--bl {
    bottom: 0;
    left: 0;
    border-bottom-width: 1px;
    border-left-width: 1px;
    border-bottom-left-radius: 4px;
  }

  .stage-corner--br {
    right: 0;
    bottom: 0;
    border-right-width: 1px;
    border-bottom-width: 1px;
    border-bottom-right-radius: 4px;
  }

  /* 彗星 */
  .comet {
    position: absolute;
    z-index: 1;
    width: clamp(90px, 12vw, 170px);
    height: 1px;
    background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--planet-accent) 72%, transparent));
    opacity: 0;
    pointer-events: none;
    transform-origin: right center;
  }

  .comet::after {
    position: absolute;
    top: -1.5px;
    right: 0;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 0 10px 2px color-mix(in srgb, var(--planet-accent) 70%, transparent);
    content: '';
  }

  .comet--one {
    top: 38%;
    left: -14%;
    z-index: 4;
    animation: comet-cross 13s linear -2s infinite;
  }

  .comet--two {
    right: -12%;
    bottom: 22%;
    z-index: 1;
    width: clamp(60px, 8vw, 110px);
    transform: rotate(196deg);
    animation: comet-cross-reverse 17s linear -9s infinite;
  }

  /* 星球本体 */
  .planet-core {
    --planet-size: clamp(200px, 46vmin, 420px);
    --core-size: calc(var(--planet-size) * 1.62);
    position: absolute;
    top: 50%;
    left: 50%;
    z-index: 2;
    display: grid;
    width: var(--core-size);
    height: var(--core-size);
    place-items: center;
    transform: translate(-50%, -50%) translate3d(var(--drift-x, 0), var(--drift-y, 0), 0);
    pointer-events: none;
    will-change: transform;
  }

  .planet-aura {
    position: absolute;
    width: calc(var(--planet-size) * 1.6);
    height: calc(var(--planet-size) * 1.6);
    border-radius: 50%;
    background: radial-gradient(
      circle,
      color-mix(in srgb, var(--planet-accent) 28%, transparent) 0%,
      color-mix(in srgb, var(--planet-secondary) 14%, transparent) 42%,
      transparent 70%
    );
    filter: blur(18px);
    animation: aura-breathe 8s ease-in-out infinite alternate;
  }

  .planet-orbits {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .planet-orbits--back {
    z-index: 1;
  }

  .planet-orbits--front {
    z-index: 4;
  }

  .orbit {
    position: absolute;
    top: 50%;
    left: 50%;
    border-radius: 50%;
    pointer-events: none;
  }

  .orbit--outer {
    width: 100%;
    height: 100%;
    border: 1px solid color-mix(in srgb, var(--planet-accent) 20%, transparent);
    transform: translate(-50%, -50%) rotate(-16deg) scaleY(0.44);
  }

  .orbit--mid {
    width: 79%;
    height: 79%;
    border: 1px dashed color-mix(in srgb, var(--planet-secondary) 30%, transparent);
    transform: translate(-50%, -50%) rotate(15deg) scaleY(0.5);
  }

  .orbit--inner {
    width: 59%;
    height: 59%;
    border: 1px solid color-mix(in srgb, var(--planet-accent) 14%, transparent);
    transform: translate(-50%, -50%) rotate(-38deg) scaleY(0.58);
  }

  .orbit--halo {
    width: 118%;
    height: 118%;
    border: 1px solid color-mix(in srgb, var(--planet-accent) 9%, transparent);
    box-shadow: 0 0 40px color-mix(in srgb, var(--planet-accent) 8%, transparent);
    transform: translate(-50%, -50%) rotate(-16deg) scaleY(0.36);
  }

  .orbit--ghost {
    border-color: transparent;
    box-shadow: none;
  }

  .satellite {
    position: absolute;
    top: 0;
    left: 0;
    offset-path: ellipse(50% 50% at 50% 50%);
    offset-rotate: 0deg;
    animation: satellite-run 18s linear infinite;
    pointer-events: none;
  }

  .satellite--dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--planet-accent);
    box-shadow: 0 0 10px var(--planet-accent);
    transform: scaleY(2.27);
  }

  .satellite--late {
    animation-delay: -7s;
    background: var(--planet-secondary);
    box-shadow: 0 0 10px var(--planet-secondary);
  }

  .satellite--spark {
    width: 4px;
    height: 4px;
    border-radius: 1px;
    background: color-mix(in srgb, #fff 80%, var(--planet-accent));
    box-shadow: 0 0 8px var(--planet-accent);
    transform: rotate(45deg) scaleY(1.72) scaleX(0.9);
    animation-duration: 11s;
    animation-direction: reverse;
  }

  .satellite--moon {
    animation-duration: 26s;
    animation-delay: -4s;
    transform: scaleY(2.27);
  }

  .satellite--moon :deep(.planet-orb) {
    width: 22px;
    height: 22px;
  }

  .planet-assembly {
    position: relative;
    z-index: 3;
    display: grid;
    width: var(--planet-size);
    height: var(--planet-size);
    place-items: center;
    filter: drop-shadow(0 34px 56px rgba(0, 0, 0, 0.45));
    animation: planet-float 10s ease-in-out infinite alternate;
  }

  .planet-assembly :deep(.planet-orb) {
    --orb-size: var(--planet-size);
  }

  .planet-sweep {
    position: absolute;
    z-index: 4;
    inset: -8%;
    border-radius: 50%;
    background: conic-gradient(
      from 110deg,
      transparent 0 66%,
      color-mix(in srgb, var(--planet-secondary) 58%, transparent) 79%,
      transparent 92%
    );
    -webkit-mask-image: radial-gradient(circle, transparent 62%, #000 64% 66%, transparent 68%);
    mask-image: radial-gradient(circle, transparent 62%, #000 64% 66%, transparent 68%);
    opacity: 0.55;
    animation: planet-sweep 9s linear infinite;
    pointer-events: none;
  }

  .planet-reticle {
    position: absolute;
    z-index: 1;
    inset: -16%;
    border: 1px dashed color-mix(in srgb, var(--planet-accent) 30%, transparent);
    border-radius: 50%;
    animation: reticle-spin 64s linear infinite;
    pointer-events: none;
  }

  .planet-reticle::before,
  .planet-reticle::after {
    position: absolute;
    background: color-mix(in srgb, var(--planet-accent) 45%, transparent);
    content: '';
  }

  .planet-reticle::before {
    top: 50%;
    right: -3px;
    left: -3px;
    height: 1px;
  }

  .planet-reticle::after {
    top: -3px;
    bottom: -3px;
    left: 50%;
    width: 1px;
  }

  .planet-tick {
    position: absolute;
    z-index: 5;
    width: 9px;
    height: 1px;
    background: color-mix(in srgb, var(--planet-accent) 58%, transparent);
    pointer-events: none;
  }

  .planet-tick--n {
    top: -9%;
    left: 50%;
    transform: rotate(90deg);
  }

  .planet-tick--e {
    top: 50%;
    right: -9%;
  }

  .planet-tick--s {
    bottom: -9%;
    left: 50%;
    transform: rotate(90deg);
  }

  .planet-tick--w {
    top: 50%;
    left: -9%;
  }

  .planet-caption {
    position: absolute;
    top: calc(50% + var(--planet-size) / 2 + 10px);
    bottom: auto;
    left: 50%;
    z-index: 5;
    display: flex;
    min-width: 140px;
    flex-direction: column;
    align-items: center;
    gap: 1px;
    padding: 4px 12px 5px;
    border: 1px solid color-mix(in srgb, var(--planet-accent) 22%, var(--line));
    border-radius: 10px;
    background: color-mix(in srgb, var(--surface-solid) 52%, transparent);
    box-shadow: 0 16px 38px -30px rgba(0, 0, 0, 0.8);
    text-align: center;
    transform: translateX(-50%);
    -webkit-backdrop-filter: blur(14px) saturate(1.1);
    backdrop-filter: blur(14px) saturate(1.1);
  }

  .caption-kicker {
    color: color-mix(in oklab, var(--planet-accent) 68%, var(--text-3));
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 8px;
    letter-spacing: 0.16em;
    line-height: 1.2;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .caption-name {
    color: var(--text-1);
    font-size: 17px;
    font-weight: 680;
    letter-spacing: 0.01em;
    line-height: 1.2;
  }

  .orbit-note {
    position: absolute;
    z-index: 4;
    color: color-mix(in srgb, var(--planet-accent) 52%, var(--text-3));
    font-size: 8px;
    letter-spacing: 0.18em;
    opacity: 0.72;
    pointer-events: none;
    white-space: nowrap;
  }

  .orbit-note--left {
    top: 63%;
    left: -7%;
    transform: rotate(-90deg);
    transform-origin: left center;
  }

  .orbit-note--right {
    top: 37%;
    right: -7%;
    transform: rotate(90deg);
    transform-origin: right center;
  }

  /* ===== 信息舱 ===== */
  .pod {
    position: absolute;
    z-index: 6;
    display: flex;
    width: clamp(202px, 21.5vw, 300px);
    flex-direction: column;
    gap: clamp(7px, 1vh, 10px);
    padding: clamp(11px, 1.5vh, 16px) clamp(12px, 1.2vw, 17px);
    border: 1px solid var(--panel-border);
    border-radius: 14px;
    background:
      linear-gradient(
        165deg,
        color-mix(in srgb, var(--surface-solid) 72%, transparent),
        color-mix(in srgb, var(--surface-solid) 46%, transparent)
      );
    box-shadow:
      0 26px 64px -40px rgba(0, 0, 0, 0.85),
      inset 0 1px 0 color-mix(in srgb, var(--planet-accent) 16%, transparent);
    -webkit-backdrop-filter: blur(18px) saturate(1.1);
    backdrop-filter: blur(18px) saturate(1.1);
    isolation: isolate;
    animation: pod-breathe 10s ease-in-out infinite alternate;
    transition: border-color 200ms var(--ease), box-shadow 200ms var(--ease), transform 200ms var(--ease);
  }

  .pod--registry {
    animation-delay: -1.4s;
  }

  .pod--commander {
    animation-delay: -4.2s;
  }

  .pod--tech {
    animation-delay: -7s;
  }

  .pod--systems {
    animation-delay: -8.6s;
  }

  .pod::after {
    position: absolute;
    inset: -12px;
    z-index: -1;
    border-radius: 22px;
    background: radial-gradient(
      64% 82% at 50% 50%,
      color-mix(in srgb, var(--planet-accent) 18%, transparent),
      transparent 74%
    );
    content: '';
    filter: blur(12px);
    opacity: 0.3;
    pointer-events: none;
    animation: pod-glow 10s ease-in-out infinite alternate;
  }

  .pod::before {
    position: absolute;
    top: 0;
    right: 16%;
    left: 16%;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in srgb, var(--planet-accent) 58%, transparent),
      transparent
    );
    content: '';
    pointer-events: none;
  }

  .pod:hover {
    border-color: color-mix(in srgb, var(--planet-accent) 40%, var(--line));
    box-shadow:
      0 30px 70px -40px rgba(0, 0, 0, 0.9),
      inset 0 1px 0 color-mix(in srgb, var(--planet-accent) 24%, transparent),
      0 0 28px -16px color-mix(in srgb, var(--planet-accent) 55%, transparent);
  }

  .pod--registry {
    top: 0.5%;
    left: 0;
  }

  .pod--commander {
    top: 0.5%;
    right: 0;
  }

  .pod--tech {
    bottom: 0.5%;
    left: 0;
  }

  .pod--systems {
    right: 0;
    bottom: 0.5%;
  }

  .pod-link {
    position: absolute;
    top: 50%;
    width: clamp(14px, 2.6vw, 42px);
    height: 1px;
    background: linear-gradient(90deg, color-mix(in srgb, var(--planet-accent) 55%, transparent), transparent);
    pointer-events: none;
  }

  .pod-link::after {
    position: absolute;
    top: -2px;
    right: -2px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--planet-accent);
    box-shadow: 0 0 9px var(--planet-accent);
    content: '';
  }

  .pod--registry .pod-link,
  .pod--tech .pod-link {
    left: 100%;
  }

  .pod--commander .pod-link,
  .pod--systems .pod-link {
    right: 100%;
    transform: scaleX(-1);
  }

  .pod-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    color: var(--text-3);
  }

  .pod-kicker {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.17em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .pod-kicker svg {
    width: 13px;
    height: 13px;
    color: color-mix(in oklab, var(--planet-accent) 74%, var(--text-2));
  }

  .pod-index {
    color: color-mix(in srgb, var(--planet-accent) 62%, var(--text-3));
    font-size: 9px;
    letter-spacing: 0.08em;
  }

  .pod-lead {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 8px;
  }

  .pod-overline {
    display: block;
    color: var(--text-3);
    font-size: 9.5px;
    letter-spacing: 0.14em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .pod-title {
    display: block;
    margin-top: 1px;
    overflow: hidden;
    color: var(--text-1);
    font-size: clamp(19px, 1.65vw, 24px);
    font-weight: 680;
    letter-spacing: -0.01em;
    line-height: 1.16;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pod-sub {
    display: block;
    margin-top: 2px;
    overflow: hidden;
    color: var(--text-3);
    font-size: 10.5px;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pod-seal {
    display: grid;
    width: 27px;
    height: 27px;
    flex: none;
    place-items: center;
    border: 1px solid color-mix(in srgb, var(--planet-accent) 36%, var(--line));
    border-radius: 50%;
    background: color-mix(in srgb, var(--planet-accent) 10%, transparent);
    color: color-mix(in oklab, var(--planet-accent) 78%, var(--text-1));
  }

  .pod-seal svg {
    width: 13px;
    height: 13px;
  }

  .pod-flavor {
    display: -webkit-box;
    overflow: hidden;
    color: var(--text-3);
    font-size: 10.5px;
    line-height: 1.5;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .pod-rows {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .pod-rows > div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    border-top: 1px dashed color-mix(in srgb, var(--line) 76%, transparent);
    padding-top: 4px;
  }

  .pod-rows > div:first-child {
    border-top: 0;
    padding-top: 0;
  }

  .pod-rows dt {
    flex: none;
    color: var(--text-3);
    font-size: 10px;
    line-height: 1.3;
    white-space: nowrap;
  }

  .pod-rows dd {
    min-width: 0;
    overflow: hidden;
    color: var(--text-1);
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.3;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pod-rows dd b {
    font-weight: 680;
  }

  .pod-rows--tight {
    gap: 3px;
  }

  .pod-rows--tight > div {
    padding-top: 3px;
  }

  /* 指挥官 */
  .cmdr {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .cmdr-avatar {
    position: relative;
    display: grid;
    width: 48px;
    height: 48px;
    flex: none;
    place-items: center;
    overflow: hidden;
    border-radius: 50%;
    background:
      radial-gradient(circle at 30% 24%, color-mix(in srgb, var(--planet-accent) 68%, #0b1220), transparent 68%),
      linear-gradient(150deg, color-mix(in srgb, var(--planet-secondary) 44%, #0b1220), #0d1522);
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--planet-accent) 46%, transparent),
      0 0 22px -4px color-mix(in srgb, var(--planet-accent) 62%, transparent);
    color: #fff;
    font-size: 18px;
    font-weight: 700;
  }

  .cmdr-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .cmdr-ring {
    position: absolute;
    inset: -4px;
    border: 1px dashed color-mix(in srgb, var(--planet-accent) 44%, transparent);
    border-radius: 50%;
    animation: reticle-spin 26s linear infinite;
    pointer-events: none;
  }

  .cmdr-copy {
    min-width: 0;
  }

  .cmdr-copy strong {
    display: block;
    overflow: hidden;
    color: var(--text-1);
    font-size: 15px;
    font-weight: 650;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cmdr-copy span {
    display: block;
    margin-top: 1px;
    overflow: hidden;
    color: var(--text-3);
    font-size: 10px;
    letter-spacing: 0.08em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pod-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px 7px;
  }

  .pod-grid > div {
    display: flex;
    min-width: 0;
    align-items: baseline;
    justify-content: space-between;
    gap: 5px;
    border-radius: 6px;
    padding: 4px 6px;
    background: color-mix(in srgb, var(--surface-2) 62%, transparent);
  }

  .pod-grid span {
    overflow: hidden;
    color: var(--text-3);
    font-size: 9.5px;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pod-grid b {
    flex: none;
    color: var(--text-1);
    font-size: 11px;
    font-weight: 650;
    line-height: 1.3;
  }

  /* 大数值 */
  .pod-big {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px;
  }

  .pod-big strong {
    color: var(--text-1);
    font-size: clamp(25px, 2.25vw, 32px);
    font-weight: 680;
    letter-spacing: -0.02em;
    line-height: 1;
  }

  .pod-big .research-name {
    max-width: 68%;
    overflow: hidden;
    font-size: clamp(18px, 1.55vw, 22px);
    letter-spacing: -0.01em;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pod-big-total {
    color: var(--text-3);
    font-size: 11px;
    line-height: 1.2;
  }

  .pod-big-label {
    margin-left: auto;
    color: var(--text-3);
    font-size: 9px;
    letter-spacing: 0.08em;
    white-space: nowrap;
  }

  .pod-track {
    height: 4px;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-3) 16%, transparent);
  }

  .pod-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--planet-accent) 62%, var(--planet-secondary)),
      var(--planet-accent)
    );
    box-shadow: 0 0 10px color-mix(in srgb, var(--planet-accent) 55%, transparent);
    transition: width 420ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .pod-track--storage i {
    background: linear-gradient(90deg, color-mix(in srgb, var(--planet-secondary) 70%, var(--planet-accent)), var(--planet-secondary));
    box-shadow: 0 0 10px color-mix(in srgb, var(--planet-secondary) 55%, transparent);
  }

  .pod-materials {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    border-top: 1px dashed color-mix(in srgb, var(--line) 76%, transparent);
    padding-top: 6px;
  }

  .material-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    border-radius: 5px;
    padding: 3px 6px;
    background: color-mix(in srgb, var(--surface-2) 58%, transparent);
    color: var(--text-3);
    font-size: 9px;
    line-height: 1.2;
    white-space: nowrap;
  }

  .material-chip b {
    color: var(--text-1);
    font-size: 10.5px;
    font-weight: 650;
  }

  /* ===== 底部指令 ===== */
  .deck-foot {
    position: relative;
    z-index: 6;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: clamp(10px, 1.6vw, 22px);
    padding: clamp(8px, 1.2vh, 12px) clamp(12px, 1.4vw, 18px);
    border: 1px solid var(--panel-border);
    border-radius: 14px;
    background:
      linear-gradient(
        180deg,
        color-mix(in srgb, var(--surface-solid) 58%, transparent),
        color-mix(in srgb, var(--surface-solid) 36%, transparent)
      );
    box-shadow:
      0 24px 56px -40px rgba(0, 0, 0, 0.85),
      inset 0 1px 0 color-mix(in srgb, var(--planet-accent) 15%, transparent);
    -webkit-backdrop-filter: blur(18px) saturate(1.1);
    backdrop-filter: blur(18px) saturate(1.1);
  }

  .directive {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 5px;
  }

  .directive-head {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 7px;
  }

  .directive-kicker {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 5px;
    overflow: hidden;
    color: var(--text-3);
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.16em;
    line-height: 1.2;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .directive-kicker svg {
    width: 12px;
    height: 12px;
    flex: none;
    color: color-mix(in oklab, var(--planet-accent) 74%, var(--text-2));
  }

  .directive-id {
    flex: none;
    border: 1px solid var(--line);
    border-radius: 4px;
    padding: 0 5px;
    color: var(--text-3);
    font-size: 8.5px;
    line-height: 1.5;
  }

  .state-chip {
    flex: none;
    border-radius: 999px;
    padding: 2px 7px;
    font-size: 9px;
    font-weight: 600;
    line-height: 1.4;
  }

  .state-chip.is-active {
    background: var(--accent-soft);
    color: var(--accent-ink);
  }

  .state-chip.is-ready {
    background: var(--success-soft);
    color: var(--success);
  }

  .claim-btn {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    border: 1px solid color-mix(in srgb, var(--planet-accent) 48%, var(--line));
    border-radius: 999px;
    padding: 2px 9px;
    background: color-mix(in srgb, var(--planet-accent) 13%, transparent);
    color: color-mix(in oklab, var(--planet-accent) 74%, var(--text-1));
    font-size: 9px;
    font-weight: 650;
    line-height: 1.4;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background 160ms var(--ease),
      border-color 160ms var(--ease),
      transform 120ms var(--ease);
  }

  .claim-btn svg {
    width: 11px;
    height: 11px;
  }

  .claim-btn:hover {
    border-color: color-mix(in srgb, var(--planet-accent) 72%, var(--line));
    background: color-mix(in srgb, var(--planet-accent) 22%, transparent);
  }

  .claim-btn:active {
    transform: translateY(1px);
  }

  .claim-btn:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--planet-accent) 65%, transparent);
    outline-offset: 2px;
  }

  .directive-spacer {
    flex: 1;
  }

  .directive-percent {
    flex: none;
    color: color-mix(in oklab, var(--planet-accent) 76%, var(--text-2));
    font-size: 11px;
    font-weight: 650;
  }

  .directive-main {
    display: flex;
    min-width: 0;
    align-items: baseline;
    gap: 10px;
  }

  .directive-main strong {
    flex: none;
    color: var(--text-1);
    font-size: 14px;
    font-weight: 650;
    line-height: 1.25;
    white-space: nowrap;
  }

  .directive-goal {
    min-width: 0;
    overflow: hidden;
    color: var(--text-3);
    font-size: 11px;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .directive-progress {
    margin-left: auto;
    flex: none;
    color: var(--text-2);
    font-size: 10px;
    line-height: 1.3;
    white-space: nowrap;
  }

  .directive-track {
    height: 3px;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-3) 16%, transparent);
  }

  .directive-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--planet-accent), color-mix(in srgb, var(--planet-secondary) 82%, #fff));
    box-shadow: 0 0 10px color-mix(in srgb, var(--planet-accent) 55%, transparent);
    transition: width 420ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .directive-foot {
    display: flex;
    min-width: 0;
    gap: 14px;
    color: var(--text-3);
    font-size: 9px;
    line-height: 1.3;
  }

  .directive-rewards {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .directive--done .directive-main {
    align-items: center;
  }

  .telemetry {
    display: flex;
    align-items: center;
    gap: clamp(8px, 1.1vw, 15px);
  }

  .telemetry-item {
    display: flex;
    min-width: 42px;
    flex-direction: column;
    gap: 1px;
    border-left: 1px solid color-mix(in srgb, var(--line) 82%, transparent);
    padding-left: clamp(8px, 1.1vw, 15px);
  }

  .telemetry-item:first-child {
    border-left: 0;
    padding-left: 0;
  }

  .telemetry-item span {
    color: var(--text-3);
    font-size: 8.5px;
    letter-spacing: 0.12em;
    line-height: 1.2;
    white-space: nowrap;
  }

  .telemetry-item b {
    color: var(--text-1);
    font-size: 13px;
    font-weight: 650;
    line-height: 1.2;
  }

  /* ===== 浅色材质 ===== */
  html[data-theme='light'] .pod,
  html[data-theme='light'] .deck-foot,
  html[data-theme='light'] .planet-caption {
    background:
      linear-gradient(165deg, rgba(255, 255, 255, 0.95), rgba(247, 251, 255, 0.87));
    box-shadow:
      0 20px 48px -34px rgba(30, 50, 80, 0.5),
      inset 0 1px 0 rgba(255, 255, 255, 0.96);
  }

  html[data-theme='light'] .pod-kicker,
  html[data-theme='light'] .pod-index,
  html[data-theme='light'] .pod-overline,
  html[data-theme='light'] .pod-sub,
  html[data-theme='light'] .pod-flavor,
  html[data-theme='light'] .pod-rows dt,
  html[data-theme='light'] .cmdr-copy span,
  html[data-theme='light'] .pod-grid span,
  html[data-theme='light'] .pod-big-total,
  html[data-theme='light'] .pod-big-label,
  html[data-theme='light'] .material-chip,
  html[data-theme='light'] .directive-kicker,
  html[data-theme='light'] .directive-goal,
  html[data-theme='light'] .directive-foot,
  html[data-theme='light'] .telemetry-item span {
    color: #52657d;
  }

  html[data-theme='light'] .pod-grid > div,
  html[data-theme='light'] .material-chip {
    background: rgba(31, 41, 55, 0.055);
  }

  html[data-theme='light'] .cmdr-avatar {
    color: #fff;
  }

  html[data-theme='light'] .orbit--outer {
    border-color: color-mix(in srgb, var(--planet-accent) 42%, var(--text-3));
  }

  html[data-theme='light'] .orbit--mid {
    border-color: color-mix(in srgb, var(--planet-secondary) 46%, var(--text-3));
  }

  html[data-theme='light'] .orbit--inner {
    border-color: color-mix(in srgb, var(--planet-accent) 34%, var(--text-3));
  }

  html[data-theme='light'] .orbit--halo {
    border-color: color-mix(in srgb, var(--planet-accent) 22%, transparent);
  }

  html[data-theme='light'] .orbit-note {
    color: color-mix(in srgb, var(--planet-accent) 38%, var(--text-2));
    opacity: 0.9;
  }

  html[data-theme='light'] .planet-reticle {
    border-color: color-mix(in srgb, var(--planet-accent) 30%, var(--text-3));
  }

  html[data-theme='light'] .stage-axis {
    opacity: 0.4;
  }

  /* ===== 动画 ===== */
  @keyframes deck-drift {
    from {
      transform: translate3d(-2%, -1%, 0) scale(1);
    }

    to {
      transform: translate3d(3%, 2%, 0) scale(1.06);
    }
  }

  @keyframes deck-scan-drift {
    from {
      background-position-y: 0;
    }

    to {
      background-position-y: 60px;
    }
  }

  @keyframes star-twinkle {
    0%,
    100% {
      opacity: 0.2;
    }

    50% {
      opacity: 1;
    }
  }

  @keyframes aura-breathe {
    from {
      opacity: 0.72;
      transform: scale(0.96);
    }

    to {
      opacity: 1;
      transform: scale(1.05);
    }
  }

  @keyframes planet-float {
    from {
      transform: translate3d(0, -4px, 0);
    }

    to {
      transform: translate3d(0, 5px, 0);
    }
  }

  /* 信息舱与星球同频呼吸：幅度更克制，避免干扰读数。 */
  @keyframes pod-breathe {
    from {
      transform: translate3d(0, -1.5px, 0);
    }

    to {
      transform: translate3d(0, 2px, 0);
    }
  }

  @keyframes pod-glow {
    from {
      opacity: 0.22;
      transform: scale(0.992);
    }

    to {
      opacity: 0.42;
      transform: scale(1.008);
    }
  }

  @keyframes planet-sweep {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes reticle-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes satellite-run {
    from {
      offset-distance: 0%;
    }

    to {
      offset-distance: 100%;
    }
  }

  @keyframes comet-cross {
    0% {
      opacity: 0;
      transform: translate3d(0, 0, 0) rotate(18deg);
    }

    4% {
      opacity: 0.9;
    }

    16% {
      opacity: 0;
      transform: translate3d(86vw, 36vh, 0) rotate(18deg);
    }

    100% {
      opacity: 0;
      transform: translate3d(86vw, 36vh, 0) rotate(18deg);
    }
  }

  @keyframes comet-cross-reverse {
    0% {
      opacity: 0;
      transform: translate3d(0, 0, 0) rotate(196deg);
    }

    5% {
      opacity: 0.7;
    }

    15% {
      opacity: 0;
      transform: translate3d(-74vw, -22vh, 0) rotate(196deg);
    }

    100% {
      opacity: 0;
      transform: translate3d(-74vw, -22vh, 0) rotate(196deg);
    }
  }

  /* ===== 响应式 ===== */
  @media (max-width: 1180px) {
    .pod {
      width: clamp(168px, 19vw, 218px);
    }

    .pod-flavor {
      -webkit-line-clamp: 1;
    }

    .telemetry-item:nth-child(n + 5) {
      display: none;
    }
  }

  @media (max-width: 1180px) {
    .telemetry-item:nth-child(n + 4) {
      display: none;
    }
  }

  @media (max-width: 980px) {
    .overview-deck {
      padding: 12px 16px;
    }

    .pod {
      width: clamp(178px, 20vw, 224px);
      padding: 11px 12px;
    }

    .pod-flavor,
    .orbit-note {
      display: none;
    }

    .telemetry-item:nth-child(n + 4) {
      display: none;
    }

    .planet-core {
      --planet-size: clamp(190px, 40vmin, 320px);
    }
  }

  @media (max-width: 820px) {
    .deck-kicker {
      display: none;
    }

    .deck-copy h1 {
      font-size: 21px;
    }

    .deck-sub {
      font-size: 9.5px;
    }

    .deck-chip {
      padding: 5px 9px;
      font-size: 9.5px;
    }

    .deck-chip--accent {
      display: none;
    }

    .pod {
      width: clamp(150px, 21vw, 186px);
    }

    .cmdr {
      gap: 8px;
    }

    .cmdr-avatar {
      width: 40px;
      height: 40px;
      font-size: 16px;
    }

    .cmdr-copy span {
      font-size: 9.5px;
      letter-spacing: 0.02em;
    }

    .pod-big-label,
    .pod-sub {
      display: none;
    }

    .pod-materials {
      display: none;
    }

    .telemetry {
      display: none;
    }

    .deck-foot {
      grid-template-columns: minmax(0, 1fr);
    }

    .planet-core {
      --planet-size: clamp(160px, 34vmin, 270px);
    }
  }

  @media (max-width: 640px) {
    .overview-deck {
      padding: 10px 12px;
      gap: 8px;
    }

    .deck-sigil {
      width: 34px;
      height: 34px;
      border-radius: 10px;
    }

    .deck-sub .sep,
    .deck-sub span:last-child {
      display: none;
    }

    .deck-fullscreen {
      width: 30px;
      justify-content: center;
      padding: 0;
    }

    .deck-fullscreen span {
      display: none;
    }

    .pod {
      width: clamp(126px, 22vw, 152px);
      gap: 6px;
      padding: 9px 10px;
      border-radius: 11px;
    }

    .pod-kicker {
      font-size: 8.5px;
      letter-spacing: 0.08em;
    }

    .pod-kicker svg {
      width: 10px;
      height: 10px;
    }

    .pod-index {
      font-size: 8px;
    }

    .pod-grid {
      gap: 4px;
    }

    .pod-grid > div {
      gap: 3px;
      padding: 3px 5px;
    }

    .pod-grid span {
      font-size: 8.5px;
    }

    .pod-grid b {
      font-size: 10px;
    }

    .pod-rows > div:nth-child(n + 3) {
      display: none;
    }

    /* 窄屏优先保留可操作的“前哨 / 运力”，坐标让位给桌面端。 */
    .pod--registry .pod-rows > div:first-child {
      display: none;
    }

    .pod--registry .pod-rows > div:nth-child(2),
    .pod--registry .pod-rows > div:nth-child(3) {
      display: flex;
    }

    .pod-rows--tight > div:nth-child(n + 3) {
      display: none;
    }

    .directive-foot {
      display: none;
    }

    .planet-core {
      --planet-size: clamp(150px, 38vmin, 250px);
    }

    .caption-name {
      font-size: 14px;
    }

    .orbit-note {
      display: none;
    }
  }

  @media (max-width: 480px) {
    .deck-copy h1 {
      font-size: 18px;
    }

    .deck-sub {
      display: none;
    }

    .deck-chip {
      display: none;
    }

    .pod {
      width: clamp(112px, 25vw, 136px);
      gap: 5px;
      padding: 8px 9px;
    }

    .pod-seal {
      display: none;
    }

    .pod-kicker {
      font-size: 8px;
      letter-spacing: 0.08em;
    }

    .pod-kicker svg,
    .pod-index {
      display: none;
    }

    .pod-grid {
      gap: 4px;
    }

    .pod--systems .pod-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .pod--commander .pod-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .pod--commander .pod-grid > div:nth-child(n + 2) {
      display: none;
    }

    .pod--systems .pod-grid > div {
      padding: 4px 6px;
    }

    .pod--systems .pod-grid > div:nth-child(n + 3) {
      display: none;
    }

    .pod--registry .pod-rows > div:nth-child(3) {
      display: none;
    }

    .pod-title {
      font-size: 15px;
    }

    .pod-big strong {
      font-size: 20px;
    }

    .cmdr-avatar {
      width: 30px;
      height: 30px;
      font-size: 12px;
    }

    .cmdr {
      gap: 6px;
    }

    .cmdr-copy strong {
      font-size: 12.5px;
    }

    .cmdr-copy span {
      overflow: hidden;
      font-size: 8.5px;
      letter-spacing: 0;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .planet-caption {
      min-width: 108px;
      padding: 4px 9px 5px;
    }

    .caption-kicker {
      font-size: 7px;
      letter-spacing: 0.1em;
    }

    .caption-name {
      font-size: 13px;
    }

    .pod-rows > div:nth-child(n + 2) {
      display: none;
    }

    .planet-core {
      --planet-size: clamp(168px, 44vmin, 230px);
    }

    .directive-main {
      gap: 6px;
    }

    .directive-goal {
      display: none;
    }
  }

  @media (max-height: 820px) {
    .overview-deck {
      gap: 8px;
      padding-top: 10px;
      padding-bottom: 10px;
    }

    .pod {
      gap: 6px;
      padding-top: 9px;
      padding-bottom: 9px;
    }

    .pod-flavor {
      display: none;
    }

    .planet-core {
      --planet-size: clamp(170px, 44vmin, 370px);
    }

    .deck-foot {
      padding-top: 7px;
      padding-bottom: 7px;
    }

    .directive {
      gap: 3px;
    }
  }

  @media (max-height: 660px) {
    .deck-sigil {
      width: 34px;
      height: 34px;
    }

    .deck-copy h1 {
      font-size: 20px;
    }

    .pod {
      width: clamp(158px, 19vw, 206px);
      gap: 5px;
      padding: 8px 10px;
    }

    .pod-rows > div:nth-child(n + 3) {
      display: none;
    }

    .pod-rows--tight > div:nth-child(n + 3) {
      display: flex;
    }

    .pod-materials {
      display: none;
    }

    .directive-foot {
      display: none;
    }

    .planet-core {
      --planet-size: clamp(146px, 33vmin, 260px);
    }

    .planet-caption {
      padding: 4px 10px 5px;
    }

    .caption-name {
      font-size: 13px;
    }
  }

  @media (max-height: 560px) {
    .deck-sub {
      display: none;
    }

    .pod {
      width: clamp(144px, 18vw, 186px);
      gap: 4px;
      padding: 7px 9px;
    }

    .pod-title {
      font-size: 15px;
    }

    .pod-big strong {
      font-size: 19px;
    }

    .pod-grid > div:nth-child(n + 3) {
      display: none;
    }

    .pod-rows > div:nth-child(n + 2) {
      display: none;
    }

    .pod-rows--tight > div:nth-child(n + 2) {
      display: flex;
    }

    .cmdr {
      gap: 7px;
    }

    .cmdr-avatar {
      width: 32px;
      height: 32px;
      font-size: 12px;
    }

    .planet-core {
      --planet-size: clamp(128px, 26vmin, 210px);
    }

    .planet-caption {
      display: none;
    }

    .telemetry {
      display: none;
    }

    .deck-foot {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  /* 材质关闭时回到不透明面板，避免半透明层叠在纯色底上发灰。 */
  html[data-material='off'] .pod,
  html[data-material='off'] .deck-foot,
  html[data-material='off'] .planet-caption {
    background: var(--surface-solid);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .deck-nebula,
    .deck-starfield i,
    .deck-scanlines,
    .planet-aura,
    .planet-assembly,
    .planet-sweep,
    .planet-reticle,
    .satellite,
    .cmdr-ring,
    .comet,
    .pod,
    .pod::after {
      animation: none;
    }
  }

  html[data-reduced='true'] .deck-nebula,
  html[data-reduced='true'] .deck-starfield i,
  html[data-reduced='true'] .deck-scanlines,
  html[data-reduced='true'] .planet-aura,
  html[data-reduced='true'] .planet-assembly,
  html[data-reduced='true'] .planet-sweep,
  html[data-reduced='true'] .planet-reticle,
  html[data-reduced='true'] .satellite,
  html[data-reduced='true'] .cmdr-ring,
  html[data-reduced='true'] .comet,
  html[data-reduced='true'] .pod,
  html[data-reduced='true'] .pod::after {
    animation: none;
  }

  .min-w-0 {
    min-width: 0;
  }
</style>
