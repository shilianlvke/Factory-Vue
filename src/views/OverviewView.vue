<template>
  <div v-if="planet" class="w-full">
    <header class="app-page-head">
      <div class="ph-ic"><Globe /></div>
      <div class="ph-tt">
        <h1>{{ planet.name }}</h1>
        <div class="ph-sub">星球总览 · 第 {{ store.cycle.cycle }} 周目 · {{ runningCount }} / {{ buildingCount }} 座建筑运行中</div>
      </div>
      <div class="ph-badges">
        <span class="app-badge">[{{ planet.position.galaxy }}:{{ planet.position.system }}:{{ planet.position.position }}]</span>
        <span class="app-badge">第 {{ store.cycle.cycle }} 周目</span>
        <span class="app-badge ok"><Zap />{{ formatPower(totalUsed) }} / {{ formatPower(totalInstalled) }}</span>
      </div>
      <div class="ph-acts">
        <button type="button" class="app-btn primary sm" @click="go('factory')"><Factory />进入生产</button>
        <button type="button" class="app-btn sm" @click="go('tech')"><FlaskConical />继续研究</button>
        <button type="button" class="app-btn sm" @click="go('combat')"><Swords />前线</button>
        <button type="button" class="app-btn sm" @click="go('market')"><Store />市场</button>
      </div>
    </header>

    <div class="app-stat-grid">
      <div class="app-stat">
        <div class="lb"><Factory />工厂建筑</div>
        <div class="val">{{ buildingCount }}</div>
        <div class="sub">{{ runningCount }} 座运行中</div>
      </div>
      <div class="app-stat">
        <div class="lb"><FlaskConical />科技</div>
        <div class="val">{{ techCount }} <small>/ 42</small></div>
        <div class="sub">已完成研究</div>
      </div>
      <div class="app-stat">
        <div class="lb"><Globe />前哨</div>
        <div class="val">{{ store.outposts.length }}</div>
        <div class="sub">已建立殖民地</div>
      </div>
      <div class="app-stat">
        <div class="lb"><Ship />舰船池</div>
        <div class="val">{{ shipsTotal }}</div>
        <div class="sub">可用舰船</div>
      </div>
      <div class="app-stat">
        <div class="lb"><Rocket />累计发射</div>
        <div class="val">{{ store.cycle.launchCount }}</div>
        <div class="sub">火箭发射次数</div>
      </div>
      <div class="app-stat">
        <div class="lb"><Trophy />成就</div>
        <div class="val">{{ achievementCount }} <small>/ {{ ACHIEVEMENTS.length }}</small></div>
        <div class="sub">已解锁</div>
      </div>
    </div>

    <section class="app-section">
      <div class="app-sec-tt"><Target />当前目标<span class="sp" /></div>
      <div class="grid gap-3 xl:grid-cols-3">
        <div class="app-panel xl:col-span-2" data-tutorial="overview-quest">
          <div class="app-panel-hd">
            <Target />
            <span>主线任务</span>
            <span class="sp" />
            <span v-if="currentQuest" class="app-badge">{{ currentQuest.id }}</span>
            <span v-if="currentStatus === 'ready'" class="app-badge ok">可领取</span>
            <span v-else-if="currentQuest" class="app-badge busy">进行中</span>
          </div>
          <div class="app-panel-bd space-y-3">
            <template v-if="currentQuest">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="text-sm font-semibold">{{ currentQuest.name }}</div>
                <button v-if="currentStatus === 'ready'" type="button" class="app-btn primary sm" @click="claimCurrent">领取奖励</button>
              </div>
              <div v-if="guidance" class="app-note">
                <Lock />
                <span class="min-w-0 flex-1">{{ guidance.text }}</span>
                <button type="button" class="app-btn sm" @click="go('tech')">去科技</button>
              </div>
              <div v-if="currentQuest.id === '1-4'" class="app-note">
                <FlaskConical />
                <span>红色科技包就是自动化包：用装配机消耗铁齿轮 + 铜板生产，研究电力系统前需要先备好。</span>
              </div>
              <div>
                <div class="mb-1 flex justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>主目标：{{ goalLabel(currentQuest.main) }}</span>
                  <span class="tabular-nums">{{ currentStatus === 'ready' ? '已完成' : progressText }}</span>
                </div>
                <div class="app-progress"><i :style="{ width: `${currentPercent}%` }" /></div>
              </div>
              <div v-if="currentQuest.sub.length" class="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                <span v-for="(goal, index) in currentQuest.sub" :key="index" class="flex items-center gap-1">
                  <CheckCircle2 v-if="currentStatus === 'ready' || isGoalMet(goal, store.campaignContext)" class="h-3.5 w-3.5 text-primary" />
                  <Circle v-else class="h-3.5 w-3.5 text-muted-foreground" />
                  {{ goalLabel(goal) }} <span class="text-muted-foreground">· {{ goalProgressText(goal) }}</span>
                </span>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[11px] text-muted-foreground">奖励</span>
                <span v-for="(reward, index) in rewardLabels(currentQuest.reward)" :key="index" class="app-badge">{{ reward }}</span>
              </div>
            </template>
            <div v-else class="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
              全部主线任务已完成
            </div>
          </div>
        </div>

        <div class="app-panel">
          <div class="app-panel-hd">
            <Boxes />
            <span>资源速览</span>
            <span class="sp" />
            <button type="button" class="app-btn ghost sm" @click="go('market')">市场</button>
          </div>
          <div class="app-ledger">
            <div v-for="id in snapshotMaterials" :key="id" class="app-ledger-row">
              <span class="k"><FactoryIcon :id="id" size="sm" />{{ MATERIALS[id].name }}</span>
              <span class="v muted">市场价 {{ store.priceOf(id).toFixed(2) }}</span>
              <span class="v">{{ formatNumber(store.factory.stock[id] ?? 0) }}</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="app-section">
      <div class="app-sec-tt"><Gauge />生产与战备<span class="sp" /></div>
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <div class="app-panel">
          <div class="app-panel-hd"><Gauge /><span>生产状态</span></div>
          <div class="app-panel-bd space-y-3">
            <div class="app-ledger">
              <div v-for="tag in powerTags" :key="tag.key" class="app-ledger-row">
                <span class="k"><Zap :class="tag.color" />{{ tag.label }}</span>
                <span class="v">{{ formatPower(tag.used) }} / {{ formatPower(tag.installed) }}</span>
              </div>
            </div>
            <div class="app-kv-grid">
              <div class="app-kv">
                <div class="k">运行建筑</div>
                <div class="v">{{ runningCount }} / {{ buildingCount }}</div>
              </div>
              <div class="app-kv">
                <div class="k">仓储上限</div>
                <div class="v">{{ formatNumber(storage) }}</div>
              </div>
              <div class="app-kv">
                <div class="k">前哨运力</div>
                <div class="v">{{ formatNumber(routeCapacity) }}</div>
              </div>
              <div class="app-kv">
                <div class="k">科技完成</div>
                <div class="v">{{ techCount }} / 42</div>
              </div>
            </div>
            <button type="button" class="app-btn sm w-full" @click="go('factory')">进入生产</button>
          </div>
        </div>

        <div class="app-panel">
          <div class="app-panel-hd"><Swords /><span>前线与波次</span></div>
          <div class="app-panel-bd space-y-3">
            <div class="app-kv-grid">
              <div class="app-kv">
                <div class="k">累计清波</div>
                <div class="v">{{ waveClears }}</div>
              </div>
              <div class="app-kv">
                <div class="k">舰船池</div>
                <div class="v">{{ shipsTotal }}</div>
              </div>
            </div>
            <div class="app-ledger">
              <div class="app-ledger-row">
                <span class="k"><Swords />战况</span>
                <span v-if="store.wave.battle" class="v">战斗进行中 · 波次 {{ store.wave.battle.wave }}</span>
                <span v-else-if="store.wave.lastResult" class="v">
                  第 {{ store.wave.lastResult.wave }} 波 {{ store.wave.lastResult.won ? '胜利' : '失败' }}
                </span>
                <span v-else class="v muted">暂无战斗记录</span>
              </div>
            </div>
            <button type="button" class="app-btn sm w-full" @click="go('combat')">前往前线</button>
          </div>
        </div>

        <div class="app-panel">
          <div class="app-panel-hd"><Store /><span>市场与声望</span></div>
          <div class="app-panel-bd space-y-3">
            <div class="app-kv-grid">
              <div class="app-kv">
                <div class="k">星币</div>
                <div class="v">{{ formatNumber(store.market.credit) }}</div>
              </div>
              <div class="app-kv">
                <div class="k">手续费</div>
                <div class="v">{{ (store.feeRate * 100).toFixed(1) }}%</div>
              </div>
              <div class="app-kv">
                <div class="k">矿业公会声望</div>
                <div class="v">{{ Math.floor(store.market.minersGuildRep) }} / 1000</div>
              </div>
              <div class="app-kv">
                <div class="k">暗物质</div>
                <div class="v">{{ formatNumber(store.darkMatter) }}</div>
              </div>
            </div>
            <button type="button" class="app-btn sm w-full" @click="go('market')">进入市场</button>
          </div>
        </div>
      </div>
    </section>

    <section class="app-section">
      <div class="app-sec-tt"><Trophy />进度与入口<span class="sp" /></div>
      <div class="grid gap-3 xl:grid-cols-3">
        <div class="app-panel">
          <div class="app-panel-hd"><Trophy /><span>成就进度</span><span class="sp" /><span class="app-badge">{{ achievementCount }} / {{ ACHIEVEMENTS.length }}</span></div>
          <div class="app-panel-bd space-y-3">
            <div class="app-progress"><i :style="{ width: `${achievementPercent}%` }" /></div>
            <div v-if="nextAchievements.length" class="app-ledger">
              <div v-for="achievement in nextAchievements" :key="achievement.id" class="app-ledger-row">
                <span class="k"><Circle />{{ achievement.name }}</span>
                <span class="v muted truncate">{{ achievement.desc }}</span>
              </div>
            </div>
            <div v-else class="app-muted text-xs">全部成就已解锁</div>
          </div>
        </div>

        <div class="app-panel xl:col-span-2">
          <div class="app-panel-hd"><LayoutGrid /><span>快捷入口</span><span class="sp" /><span class="app-muted">常用功能一键到达</span></div>
          <div class="app-panel-bd">
            <div class="app-quick-grid">
              <button v-for="entry in quickEntries" :key="entry.tab" type="button" class="app-quick-tile" @click="go(entry.tab)">
                <component :is="entry.icon" />
                <span>
                  <span class="t">{{ entry.label }}</span>
                  <span class="d">{{ entry.desc }}</span>
                </span>
                <ChevronRight class="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, onUnmounted, ref, type Component } from 'vue'
  import { useRouter } from 'vue-router'
  import { toast } from 'vue-sonner'
  import {
    Boxes,
    CheckCircle2,
    ChevronRight,
    Circle,
    Factory,
    FlaskConical,
    Gauge,
    Globe,
    LayoutGrid,
    Lock,
    Rocket,
    Ship,
    Store,
    Swords,
    Target,
    Trophy,
    Zap
  } from 'lucide-vue-next'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import { useGameStore } from '@/stores/gameStore'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { ACHIEVEMENTS } from '@/config/factory/achievements'
  import { BUILDINGS } from '@/config/factory/buildings'
  import { CAMPAIGN_QUESTS } from '@/config/factory/campaign'
  import { MATERIALS } from '@/config/factory/materials'
  import { TECH_MAP } from '@/config/factory/techs'
  import { goalProgress, isGoalMet, questGuidance, questStatus, type QuestStatus } from '@/logic/factory/campaign'
  import { storageCap } from '@/logic/factory/engine'
  import { formatNumber } from '@/utils/format'
  import type { CampaignGoal, CampaignQuest, MaterialId, PayloadId } from '@/types/factory'

  const gameStore = useGameStore()
  const store = useFactoryStore()
  const router = useRouter()

  const planet = computed(() => gameStore.currentPlanet)
  const snapshotMaterials: MaterialId[] = ['ironPlate', 'copperPlate', 'steel', 'circuit', 'plastic', 'sulfuricAcid', 'battery', 'rocketPart']

  const powerTags = computed(() => {
    const stats = store.factory.powerStats
    return [
      { key: 'thermal', label: '火电', color: 'text-[var(--chart-orange)]', ...(stats?.thermal ?? { installed: 0, available: 0, used: 0 }) },
      { key: 'solar', label: '光电', color: 'text-[var(--chart-amber)]', ...(stats?.solar ?? { installed: 0, available: 0, used: 0 }) },
      { key: 'nuclear', label: '核电', color: 'text-[var(--success)]', ...(stats?.nuclear ?? { installed: 0, available: 0, used: 0 }) }
    ]
  })
  const totalInstalled = computed(() => powerTags.value.reduce((sum, tag) => sum + tag.installed, 0))
  const totalUsed = computed(() => powerTags.value.reduce((sum, tag) => sum + tag.used, 0))
  function formatPower(value: number): string {
    if (value >= 1000) {
      const mw = value / 1000
      return `${mw >= 100 ? mw.toFixed(0) : mw.toFixed(1)}MW`
    }
    return `${Math.round(value)}kW`
  }
  const buildingCount = computed(() => store.factory.buildings.length)
  const runningCount = computed(() => store.factory.buildings.filter(building => building.enabled).length)
  const techCount = computed(() => store.factory.techs.length)
  const shipsTotal = computed(() => Object.values(store.ships).reduce((sum, count) => sum + (count ?? 0), 0))
  const storage = computed(() => storageCap(store.factory))
  const routeCapacity = computed(() => store.outposts.reduce((sum, outpost) => sum + outpost.cargo, 0))
  const waveClears = computed(() => Object.values(store.wave.clearCounts).reduce((sum, count) => sum + (count ?? 0), 0))
  const achievementCount = computed(() => store.achievements.length)
  const achievementPercent = computed(() => (achievementCount.value / ACHIEVEMENTS.length) * 100)
  const nextAchievements = computed(() => {
    const unlocked = new Set(store.achievements)
    return ACHIEVEMENTS.filter(achievement => !unlocked.has(achievement.id)).slice(0, 3)
  })

  // 产能窗口不是响应式对象，用秒级刷新驱动任务进度
  const refresh = ref(0)
  let refreshTimer: ReturnType<typeof setInterval> | null = null
  onMounted(() => {
    refreshTimer = setInterval(() => {
      refresh.value += 1
    }, 1000)
  })
  onUnmounted(() => {
    if (refreshTimer) clearInterval(refreshTimer)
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
  const guidance = computed(() => {
    void refresh.value
    return currentQuest.value ? questGuidance(currentQuest.value, store.campaignContext) : null
  })
  const currentProgress = computed(() => {
    void refresh.value
    if (!currentQuest.value) return { current: 0, target: 0 }
    return goalProgress(currentQuest.value.main, store.campaignContext)
  })
  const currentPercent = computed(() => {
    if (currentStatus.value === 'ready') return 100
    return currentProgress.value.target > 0 ? Math.min(100, (currentProgress.value.current / currentProgress.value.target) * 100) : 0
  })
  const progressText = computed(() => {
    const { current, target } = currentProgress.value
    if (currentQuest.value?.main.type === 'produce') return `${current.toFixed(2)} / ${target}/s`
    return `${formatNumber(current)} / ${formatNumber(target)}`
  })
  const highestWave = computed(() => {
    void refresh.value
    const counts = store.campaignContext.clearCounts
    return Math.max(0, ...Object.keys(counts).map(Number).filter(n => Number.isFinite(n) && (counts[n] ?? 0) > 0))
  })
  function goalProgressText(goal: CampaignGoal): string {
    void refresh.value
    const { current, target } = goalProgress(goal, store.campaignContext)
    if (goal.type === 'wave') return `第 ${goal.target} 波已通关 ${Math.floor(current)} 次，最高通关第 ${highestWave.value} 波`
    if (goal.type === 'research') return current >= 1 ? '已完成' : '未完成'
    if (goal.type === 'produce') return `当前 ${current.toFixed(2)} / ${target}/s`
    return `当前 ${formatNumber(current)} / ${formatNumber(target)}`
  }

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
        return `建造 ${BUILDINGS[target as keyof typeof BUILDINGS]?.name ?? target} × ${goal.amount}`
      case 'buildingLevel':
        return `${BUILDINGS[target as keyof typeof BUILDINGS]?.name ?? target} 等级达到 Lv${goal.amount}`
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
    if (reward.materials) labels.push(...Object.entries(reward.materials).map(([id, amount]) => `${MATERIALS[id as MaterialId]?.name ?? id} ×${amount}`))
    if (reward.buildings) labels.push(...Object.entries(reward.buildings).map(([id, count]) => `${BUILDINGS[id as keyof typeof BUILDINGS]?.name ?? id} ×${count}`))
    if (reward.buildingLevels) labels.push(...Object.entries(reward.buildingLevels).map(([id, levels]) => `${BUILDINGS[id as keyof typeof BUILDINGS]?.name ?? id} +${levels}级`))
    if (reward.unlockRecipes) labels.push(`解锁配方 ×${reward.unlockRecipes.length}`)
    if (reward.darkMatter) labels.push(`暗物质 ×${reward.darkMatter}`)
    if (reward.ships) labels.push(...Object.entries(reward.ships).map(([id, count]) => `${id} ×${count}`))
    if (reward.payloads) labels.push(`载荷 ×${Object.values(reward.payloads).reduce((sum, count) => sum + (count ?? 0), 0)}`)
    if (reward.equipment) labels.push(`装备 ×${Object.values(reward.equipment).reduce((sum, count) => sum + (count ?? 0), 0)}`)
    if (reward.recipeBonus) labels.push('配方加成')
    if (reward.moduleSlotBonus) labels.push(`模块槽 +${reward.moduleSlotBonus}`)
    if (reward.suit) labels.push('工程服')
    return labels
  }

  function go(tab: 'factory' | 'tech' | 'combat' | 'outpost' | 'market' | 'launch'): void {
    void router.push({ path: '/base', query: { tab } })
  }

  const quickEntries: Array<{ tab: 'factory' | 'tech' | 'combat' | 'outpost' | 'market' | 'launch'; label: string; desc: string; icon: Component }> = [
    { tab: 'factory', label: '生产', desc: '建筑与配方', icon: Factory },
    { tab: 'tech', label: '科技', desc: '研究树', icon: FlaskConical },
    { tab: 'combat', label: '前线', desc: '波次与战斗', icon: Swords },
    { tab: 'outpost', label: '前哨', desc: '殖民地与运力', icon: Globe },
    { tab: 'market', label: '市场', desc: '买卖与挂单', icon: Store },
    { tab: 'launch', label: '发射', desc: '火箭与周目', icon: Rocket }
  ]
</script>

