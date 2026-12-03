import { computed, nextTick, ref } from 'vue'
import { toast } from 'vue-sonner'
import router from '@/router'
import { useGameStore } from '@/stores/gameStore'
import { getLocale } from '@/locales'
import { translate } from '@/core/i18n'
import { GUIDE_STEPS, type GuideStep } from '@/config/guide'
import { guideActive, guideRequest } from '@/composables/guideActivity'
import { markHintsSeen } from '@/composables/useHints'

/**
 * 新手聚焦引导（蒙层高亮）的状态机。
 *
 * 设计要点：
 * - 按账号把进度存在 localStorage（`factorio-guide-v1:<playerId>`），不写存档；
 * - 只有「下一步 / 上一步 / 跳过 / 完成」会改变步骤，点击高亮区不会推进；
 * - 组件挂载、路由监听等生命周期放在 GuideOverlay 里，本模块保持可随处调用。
 */

export type GuideStatus = 'running' | 'completed' | 'skipped'

export interface GuideRecord {
  version: 1
  accountId: string
  status: GuideStatus
  stepId: string | null
  completedStepIds: string[]
  startedAt: number
  updatedAt: number
  finishedAt?: number
}

const STORAGE_PREFIX = 'factorio-guide-v1'
const RECORD_VERSION = 1

const active = ref(false)
const index = ref(0)
const record = ref<GuideRecord | null>(null)

const currentStep = computed<GuideStep | null>(() => GUIDE_STEPS[index.value] ?? null)
const stepNumber = computed(() => index.value + 1)
const runningStepNumber = computed(() => {
  const stepId = record.value?.stepId
  const found = GUIDE_STEPS.findIndex(step => step.id === stepId)
  return found >= 0 ? found + 1 : 1
})

const tr = (key: string, params?: Record<string, string | number>): string => translate(getLocale('zh-CN'), key, params)

const nextFrame = (): Promise<void> =>
  new Promise(resolve => {
    if (typeof requestAnimationFrame === 'undefined') {
      setTimeout(resolve, 16)
      return
    }
    requestAnimationFrame(() => resolve())
  })

function currentAccountId(): string {
  const gameStore = useGameStore()
  return gameStore.player.id || 'local'
}

function storageKey(accountId: string): string {
  return `${STORAGE_PREFIX}:${accountId}`
}

function readRecord(accountId?: string): GuideRecord | null {
  if (typeof localStorage === 'undefined') return null
  const id = accountId ?? currentAccountId()
  try {
    const raw = localStorage.getItem(storageKey(id))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<GuideRecord> | null
    if (!parsed || parsed.version !== RECORD_VERSION) return null
    if (parsed.status !== 'running' && parsed.status !== 'completed' && parsed.status !== 'skipped') return null
    return {
      version: RECORD_VERSION,
      accountId: id,
      status: parsed.status,
      stepId: typeof parsed.stepId === 'string' ? parsed.stepId : null,
      completedStepIds: Array.isArray(parsed.completedStepIds)
        ? parsed.completedStepIds.filter((item): item is string => typeof item === 'string')
        : [],
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : Date.now(),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      finishedAt: typeof parsed.finishedAt === 'number' ? parsed.finishedAt : undefined
    }
  } catch {
    return null
  }
}

function writeRecord(patch: Partial<GuideRecord>): void {
  if (typeof localStorage === 'undefined') return
  const accountId = currentAccountId()
  const previous = readRecord(accountId)
  const now = Date.now()
  const next: GuideRecord = {
    version: RECORD_VERSION,
    accountId,
    status: patch.status ?? previous?.status ?? 'running',
    stepId: patch.stepId !== undefined ? patch.stepId : (previous?.stepId ?? null),
    completedStepIds: patch.completedStepIds ?? previous?.completedStepIds ?? [],
    startedAt: patch.startedAt ?? previous?.startedAt ?? now,
    updatedAt: now,
    finishedAt: patch.finishedAt ?? previous?.finishedAt
  }
  try {
    localStorage.setItem(storageKey(accountId), JSON.stringify(next))
  } catch {
    // 隐私模式等写入失败时，本次会话内的状态仍然有效
  }
  record.value = next
}

function clearRecord(): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(storageKey(currentAccountId()))
    } catch {
      // ignore
    }
  }
  record.value = null
}

async function ensureStepContext(step: GuideStep | null | undefined): Promise<void> {
  if (!step) return
  const current = router.currentRoute.value
  if (step.route && current.path !== step.route) {
    await router.push({ path: step.route, query: step.tab ? { tab: step.tab } : undefined })
  } else if (step.tab && String(current.query.tab ?? '') !== step.tab) {
    await router.replace({ path: current.path, query: { ...current.query, tab: step.tab } })
  }
  await nextTick()
  await nextFrame()
  await nextFrame()
}

function closeGuide(): void {
  active.value = false
  guideActive.value = false
}

/**
 * 开始引导。
 * - auto：仅当该账号没有记录时开始（自动触发用）
 * - restart：清空记录，从第 1 步重播（侧栏/设置入口用）
 * - resume：从 running 记录的断点继续
 */
async function startGuide(mode: 'auto' | 'restart' | 'resume' = 'auto'): Promise<boolean> {
  const gameStore = useGameStore()
  if (!gameStore.player.privacyAgreed) return false
  if (active.value) return false

  if (mode === 'auto' && readRecord()) return false
  if (mode === 'restart') clearRecord()

  const saved = mode === 'restart' ? null : readRecord()
  if (mode === 'resume' && (!saved || saved.status !== 'running')) return false

  if (!saved) {
    index.value = 0
    writeRecord({
      status: 'running',
      stepId: GUIDE_STEPS[0]!.id,
      completedStepIds: [],
      startedAt: Date.now(),
      finishedAt: undefined
    })
  } else if (saved.status === 'running') {
    const found = GUIDE_STEPS.findIndex(step => step.id === saved.stepId)
    index.value = found >= 0 ? found : 0
  } else {
    return false
  }

  const step = GUIDE_STEPS[index.value]
  await ensureStepContext(step)

  active.value = true
  guideActive.value = true
  guideRequest.value += 1
  return true
}

async function nextStep(): Promise<void> {
  if (!active.value) return
  const step = currentStep.value
  if (!step) return

  const completed = [...new Set([...(readRecord()?.completedStepIds ?? []), step.id])]
  const nextIndex = index.value + 1
  if (nextIndex >= GUIDE_STEPS.length) {
    completeGuide()
    return
  }

  index.value = nextIndex
  writeRecord({ status: 'running', stepId: GUIDE_STEPS[nextIndex]!.id, completedStepIds: completed })
  await ensureStepContext(GUIDE_STEPS[nextIndex])
}

async function prevStep(): Promise<void> {
  if (!active.value || index.value <= 0) return
  index.value -= 1
  writeRecord({ status: 'running', stepId: GUIDE_STEPS[index.value]!.id })
  await ensureStepContext(GUIDE_STEPS[index.value])
}

function skipGuide(): void {
  if (!active.value) return
  writeRecord({ status: 'skipped', stepId: null, finishedAt: Date.now() })
  closeGuide()
  toast.info(tr('guide.toast.skipped'))
}

function completeGuide(): void {
  if (!active.value) return
  const step = currentStep.value
  const completed = step
    ? [...new Set([...(readRecord()?.completedStepIds ?? []), step.id])]
    : undefined
  writeRecord({ status: 'completed', stepId: null, completedStepIds: completed, finishedAt: Date.now() })
  closeGuide()
  // 这两条弱提示与引导内容重复，引导后不再弹
  markHintsSeen(['overview_intro', 'base_intro'])
  toast.success(tr('guide.toast.completed'))
}

/** 最后一步的主按钮：先落到生产页，再结束引导 */
async function finishPrimary(): Promise<void> {
  if (!active.value) return
  await router.replace({ path: '/base', query: { tab: 'factory' } })
  completeGuide()
}

/** 从断点/胶囊继续；若正在展示但被路由打断，则先回到步骤路由 */
async function resumeGuide(): Promise<boolean> {
  if (active.value) {
    await ensureStepContext(currentStep.value)
    guideRequest.value += 1
    return true
  }
  return startGuide('resume')
}

/** 账号切换等场景：静默关闭，不写终态 */
function abortGuide(): void {
  closeGuide()
}

function resetGuide(): void {
  clearRecord()
}

function refreshRecord(): void {
  record.value = readRecord()
}

function canAutoStart(): boolean {
  const gameStore = useGameStore()
  if (!gameStore.player.privacyAgreed) return false
  if (active.value) return false
  if (router.currentRoute.value.path !== '/overview') return false
  return readRecord() === null
}

export const useGuide = () => {
  // 每次进入组件时同步一次本地记录，供侧栏与提示条读取
  record.value = readRecord()

  return {
    isGuideRunning: computed(() => active.value),
    currentStep,
    stepIndex: computed(() => index.value),
    stepNumber,
    totalSteps: GUIDE_STEPS.length,
    runningStepNumber,
    hasRunningRecord: computed(() => record.value?.status === 'running'),
    hasGuideRecord: computed(() => record.value !== null),
    readGuideRecord: readRecord,
    refreshRecord,
    canAutoStart,
    startGuide,
    resumeGuide,
    abortGuide,
    resetGuide,
    nextStep,
    prevStep,
    skipGuide,
    completeGuide,
    finishPrimary
  }
}
