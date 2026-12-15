/* ============================================================
   ui · 开局候选与落位
   候选只对当前账号、当前宇宙、当前批次有效；确认后服务器写入注册表。
   ============================================================ */

import type {
  CandidateBatchView,
  CandidatePlanetView,
  CandidateSystemView,
  InviteResolveResultMessage,
  TemplateSummaryView
} from '@/core/protocol'
import { createOrbitScene, type OrbitSceneHandle } from '@/components/starmap/systemOrbitScene'
import { updateAccount } from '../state'
import { icon, toast } from './components'

const LABELS: Record<string, string> = {
  lush: '乐土',
  rocky: '岩质',
  ocean: '海洋',
  desert: '荒漠',
  frozen: '冰封',
  toxic: '毒气',
  lava: '熔岩',
  gas: '气态',
  barren: '荒芜',
  superEarth: '超地球',
  crystal: '晶体',
  radioactive: '辐射'
}

const HAZARDS: Record<string, string> = {
  none: '无害',
  low: '低危',
  moderate: '中危',
  high: '高危',
  extreme: '极端'
}

const SIZES: Record<string, string> = {
  tiny: '微型',
  small: '小型',
  medium: '中型',
  large: '大型'
}

const esc = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const percent = (value: number): string => `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`

const spawnHomeworld = (spawn: any): any => {
  const coordinate = spawn?.coordinate || {}
  const text = `${coordinate.universeId || ''}:${coordinate.galaxy || ''}:${coordinate.system || ''}:${coordinate.planet || 0}`
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  const galaxy = (hash >>> 0) % 192 + 1
  const system = ((hash >>> 8) >>> 0) % 64 + 1
  const biome = String(spawn?.biome || 'lush')
  const planet = (['lush', 'ocean', 'desert', 'frozen', 'lava', 'gas', 'toxic', 'rocky', 'barren'].includes(biome)
    ? biome
    : 'lush') as any
  return {
    galaxy,
    system,
    orbit: Math.max(1, Math.min(10, Number(coordinate.planet) + 1 || 1)),
    planet,
    label: spawn?.name || '未命名母星'
  }
}

export function createCandidates(ctx: any, opts: any = {}) {
  const universe = opts.universe
  const account = ctx.account
  const el: any = document.createElement('section')
  el.className = 'view map-view birth-view'
  el.innerHTML = `
    <header class="map-head">
      <button class="text-btn map-back" type="button" data-back>${icon('back', 12)} 返回</button>
      <div class="map-title">
        <div class="eyebrow">${opts.mode === 'solo' ? 'SOLO BIRTH · 单机开局' : 'UNIVERSE BIRTH · 联机开局'}</div>
        <h1>选择<em>候选恒星系</em></h1>
        <p class="birth-sub" data-sub>正在读取当前账号的候选批次…</p>
      </div>
    </header>

    <div class="birth-stage">
      <div class="birth-scene" data-scene></div>
      <div class="birth-veil" aria-hidden="true"></div>

      <section class="birth-float birth-float--queue" data-float="queue">
        <button class="birth-float-head" type="button" data-toggle="queue">
          <span>候选队列</span><em data-queue-count>0 / 10</em>
        </button>
        <div class="birth-list" data-list>
          <div class="birth-empty">${icon('orbit', 22)}<span>正在生成候选</span></div>
        </div>
      </section>

      <aside class="birth-float birth-float--detail" data-float="detail">
        <button class="birth-float-head" type="button" data-toggle="detail">
          <span>星系档案</span><em data-detail-count>—</em>
        </button>
        <div class="birth-detail" data-detail>
          <div class="birth-empty">${icon('planet', 22)}<span>等待候选</span></div>
        </div>
      </aside>

      <button class="birth-arrow birth-arrow--prev" type="button" data-prev aria-label="上一个候选">《</button>
      <button class="birth-arrow birth-arrow--next" type="button" data-next aria-label="下一个候选">》</button>
    </div>

    <footer class="map-foot birth-foot">
      <div class="birth-templates" data-templates></div>
      <div class="birth-actions">
        <button class="btn btn-ghost" type="button" data-advanced>${icon('settings', 14)} 高级参数</button>
        <button class="btn btn-ghost" type="button" data-invite-open>${icon('user', 14)} 邀请码</button>
        <button class="btn btn-amber" type="button" data-claim disabled>${icon('check', 15)} 确认落户</button>
      </div>
    </footer>
    <div class="birth-advanced" data-panel hidden></div>
    <div class="birth-invite" data-invite-panel hidden></div>
    <div class="birth-loading" data-loading hidden><span class="birth-spinner"></span>正在生成星图…</div>
  `

  const listRoot = el.querySelector('[data-list]')
  const detailRoot = el.querySelector('[data-detail]')
  const templateRoot = el.querySelector('[data-templates]')
  const sub = el.querySelector('[data-sub]')
  const sceneHost: any = el.querySelector('[data-scene]')
  const claimBtn: any = el.querySelector('[data-claim]')
  const advancedBtn: any = el.querySelector('[data-advanced]')
  const panel: any = el.querySelector('[data-panel]')
  const loading: any = el.querySelector('[data-loading]')
  const backBtn: any = el.querySelector('[data-back]')
  const inviteOpenBtn: any = el.querySelector('[data-invite-open]')
  const invitePanel: any = el.querySelector('[data-invite-panel]')
  const prevBtn: any = el.querySelector('[data-prev]')
  const nextBtn: any = el.querySelector('[data-next]')
  const queueCount: any = el.querySelector('[data-queue-count]')
  const detailCount: any = el.querySelector('[data-detail-count]')
  const queueFloat: any = el.querySelector('[data-float="queue"]')
  const detailFloat: any = el.querySelector('[data-float="detail"]')

  /** 候选队列上限：向右到底时补一批新的，只保留最近 10 个 */
  const QUEUE_LIMIT = 10

  let batch: CandidateBatchView | null = null
  const queue: CandidateSystemView[] = []
  let cursor = 0
  let scene: OrbitSceneHandle | null = null
  let templates: TemplateSummaryView[] = []
  let templateId = 'temperate'
  let selectedPlanet: CandidatePlanetView | null = null
  let busy = false
  let destroyed = false
  let countdownTimer: any = null
  let advancedOpen = false
  let inviteOpen = false
  let inviteCode = ''
  let inviteLoading = false
  let inviteResult: InviteResolveResultMessage | null = null
  const advanced = {
    planetMin: '',
    planetMax: '',
    satelliteMax: '',
    richness: '',
    habitabilityTarget: '',
    starCount: '',
    starClass: '',
    weights: ''
  }

  const selectedCandidate = (): CandidateSystemView | undefined => queue[cursor]

  const setBusy = (value: boolean, text = '') => {
    busy = value
    claimBtn.disabled = value || !selectedPlanet
    prevBtn.disabled = value || cursor <= 0
    nextBtn.disabled = value
    loading.hidden = !value
    if (text) loading.lastChild.textContent = text
    if (inviteOpen) renderInvite()
  }

  const countdownLeft = (): number =>
    batch ? Math.max(0, batch.refreshAvailableAt - Date.now()) : 0

  /** 队列到底时，向右按钮显示服务器刷新冷却；冷却中点击只提示，不发请求。 */
  const tickCountdown = () => {
    if (destroyed) return
    const atTail = cursor >= queue.length - 1
    const left = atTail ? countdownLeft() : 0
    nextBtn.innerHTML = left > 0 ? `》<em>${Math.ceil(left / 1000)}s</em>` : '》'
    nextBtn.classList.toggle('is-cooling', left > 0)
    nextBtn.disabled = busy
    prevBtn.disabled = busy || cursor <= 0
    countdownTimer = setTimeout(tickCountdown, 250)
  }

  const syncScene = (rebuild: boolean) => {
    const candidate = selectedCandidate()
    if (rebuild) {
      scene?.setSystem({
        starClass: candidate?.starClass || 'yellow',
        planets: (candidate?.planets || []).map(planet => ({
          lane: planet.index,
          biome: planet.biome,
          name: `${LABELS[planet.biome] || planet.biome} ${String(planet.index).padStart(2, '0')}`,
          satellites: planet.satelliteCount,
          dimmed: !planet.homeworldEligible
        }))
      })
    }
    scene?.select(selectedPlanet?.index ?? null)
  }

  const templateName = (id: string): string =>
    templates.find(item => item.id === id)?.name || id

  const renderTemplates = () => {
    const custom = templates.filter(item => item.custom)
    const builtin = templates.filter(item => !item.custom)
    const visible = [...custom.slice(0, 4), ...builtin.slice(0, 8)]
    templateRoot.innerHTML = `
      <span class="birth-label">生成模板</span>
      ${visible
        .map(
          item => `<button class="birth-chip ${item.id === templateId ? 'is-on' : ''}" type="button" data-template="${esc(item.id)}" title="${esc(item.description)}">${esc(item.name)}</button>`
        )
        .join('')}
      ${templates.length > visible.length ? `<span class="birth-more">+${templates.length - visible.length}</span>` : ''}
    `
    templateRoot.querySelectorAll('[data-template]').forEach((button: any) => {
      button.addEventListener('click', () => {
        if (busy || button.dataset.template === templateId) return
        templateId = button.dataset.template
        renderTemplates()
        void load(false)
      })
    })
  }

  const renderQueueCount = () => {
    queueCount.textContent = `${queue.length} / ${QUEUE_LIMIT}`
    detailCount.textContent = queue.length > 0 ? `${cursor + 1} / ${queue.length}` : '—'
  }

  const renderList = () => {
    renderQueueCount()
    if (queue.length === 0) {
      listRoot.innerHTML = `<div class="birth-empty">${icon('orbit', 22)}<span>当前没有可用候选</span></div>`
      return
    }
    listRoot.innerHTML = queue
      .map((candidate, index) => {
        const eligible = candidate.planets.filter(planet => planet.homeworldEligible)
        const best = Math.max(0, ...candidate.planets.map(planet => planet.habitability))
        return `
          <button class="birth-card ${index === cursor ? 'is-on' : ''}" type="button" data-candidate="${index}">
            <div class="birth-card-top">
              <span class="birth-index">${candidate.kind === 'registered' ? '已注册' : batch?.source === 'invite' ? '虚拟补位' : '候选'} ${String(index + 1).padStart(2, '0')}</span>
              <span class="birth-star">${esc(candidate.starClass)} · ${candidate.starCount} 星</span>
            </div>
            <div class="birth-card-main">
              <b>${candidate.planetCount} 颗行星</b>
              <span>${eligible.length} 颗可落户</span>
            </div>
            <div class="birth-card-foot">
              <span>${esc(templateName(candidate.templateId))}${candidate.distanceLy !== undefined ? ` · ${candidate.distanceLy.toFixed(1)} ly` : ''}</span>
              <span>最高宜居 ${percent(best)}</span>
            </div>
          </button>
        `
      })
      .join('')
    listRoot.querySelectorAll('[data-candidate]').forEach((button: any) => {
      button.addEventListener('click', () => selectCandidate(Number(button.dataset.candidate)))
    })
  }

  const renderDetail = () => {
    renderQueueCount()
    const candidate = selectedCandidate()
    if (!candidate) {
      detailRoot.innerHTML = `<div class="birth-empty">${icon('planet', 22)}<span>向右切换候选查看行星</span></div>`
      claimBtn.disabled = true
      return
    }
    detailRoot.innerHTML = `
      <div class="birth-detail-head">
        <div>
          <div class="eyebrow">CANDIDATE ${esc(candidate.candidateId.slice(-6).toUpperCase())}</div>
          <h2>${esc(templateName(candidate.templateId))}</h2>
        </div>
        <span class="birth-badge">${esc(candidate.starClass)} · ${candidate.starCount} 星</span>
      </div>
      <div class="birth-planets">
        ${candidate.planets
          .map(
            planet => `
            <button class="birth-planet ${selectedPlanet?.index === planet.index ? 'is-on' : ''} ${planet.homeworldEligible ? '' : 'is-locked'}"
              type="button" data-planet="${planet.index}" ${planet.homeworldEligible ? '' : 'disabled'}>
              <span class="birth-planet-orbit">${String(planet.index).padStart(2, '0')}</span>
              <span class="birth-planet-main">
                <b>${esc(LABELS[planet.biome] || planet.biome)} · ${esc(SIZES[planet.size] || planet.size)}</b>
                <em>${esc(HAZARDS[planet.hazard] || planet.hazard)} · 资源 ${planet.richness.toFixed(2)} · 卫星 ${planet.satelliteCount}</em>
              </span>
              <span class="birth-planet-hab">${percent(planet.habitability)}</span>
            </button>
          `
          )
          .join('')}
      </div>
      <label class="birth-field">
        <span>母星名称（可选）</span>
        <input data-name maxlength="48" placeholder="留空则使用坐标代号" />
      </label>
      <p class="birth-note">${icon('info', 13)} 每个行星只能落户一名玩家；确认后不可跨宇宙迁移。</p>
    `
    detailRoot.querySelectorAll('[data-planet]').forEach((button: any) => {
      button.addEventListener('click', () => {
        const planet = candidate.planets.find(item => item.index === Number(button.dataset.planet))
        if (!planet || !planet.homeworldEligible) return
        selectedPlanet = planet
        claimBtn.disabled = busy
        renderDetail()
        syncScene(false)
        const nameInput = detailRoot.querySelector('[data-name]')
        if (nameInput) nameInput.value = nameValue
      })
    })
    const nameInput = detailRoot.querySelector('[data-name]')
    if (nameInput) {
      nameInput.value = nameValue
      nameInput.addEventListener('input', () => {
        nameValue = String(nameInput.value || '').slice(0, 48)
      })
    }
    claimBtn.disabled = busy || !selectedPlanet
  }

  let nameValue = ''
  let templateNameValue = ''
  let shareCodeValue = ''
  let templateMessage = ''
  let pendingDeleteId = ''

  const selectCandidate = (index: number) => {
    if (busy || index === cursor || !queue[index]) return
    cursor = index
    const candidate = selectedCandidate()
    selectedPlanet = candidate?.planets.find(planet => planet.homeworldEligible) || null
    nameValue = ''
    renderList()
    renderDetail()
    syncScene(true)
    if (advancedOpen) renderPanel()
  }

  /** 左右箭头：队内移动；队尾再向右才向服务器请求下一批。 */
  const stepCandidate = (delta: number) => {
    if (busy) return
    const target = cursor + delta
    if (target >= 0 && target < queue.length) {
      ctx.audio.click()
      selectCandidate(target)
      return
    }
    if (delta > 0) {
      if (countdownLeft() > 0) {
        toast({ title: '还在冷却', kicker: 'REFRESH COOLDOWN', desc: `${Math.ceil(countdownLeft() / 1000)} 秒后可继续向后切换。`, tone: 'red', icon: 'clock' })
        return
      }
      void load(true)
    }
  }

  /** 链路未给出可读原因时的兜底文案；有 message 时一律优先显示真实原因。 */
  const FAILURE_TEXT: Record<string, string> = {
    network: '与联机服务器的链路中断，请确认服务端已启动后重试。',
    connection_failed: '无法连接联机服务器，请确认服务端已启动或宇宙地址可访问。',
    timeout: '服务器没有在限定时间内返回结果，请稍后重试。',
    account_required: '本次会话没有账号信息，请重新登录。'
  }

  /** 凭据失效（刷新、服务端换实例）时不能停在候选页死循环：送去重新验证通行密钥。 */
  const requireCredential = (result: any) => {
    if (String(result?.error || '') !== 'password_required' || destroyed) return
    setTimeout(() => {
      if (!destroyed) ctx.go('auth', { mode: 'login', identifier: ctx.account?.callsign })
    }, 900)
  }

  /** 开局失败统一出口：优先用链路给出的原因，并保留错误码便于排查。 */
  const showFailure = (title: string, kicker: string, result: any) => {
    const code = String(result?.error || 'network')
    const given = String(result?.message || '').trim()
    const text =
      code === 'CANDIDATE_REFRESH_COOLDOWN'
        ? '刷新太快了，请等待冷却结束。'
        : code === 'RATE_LIMITED'
          ? '请求过于频繁，请稍后再试。'
          : code === 'SPAWN_ALREADY_CLAIMED'
            ? '该账号在当前宇宙已有母星。'
            : given || FAILURE_TEXT[code] || `服务器拒绝了本次请求（${code}）。`
    toast({ title, kicker: `${kicker} · ${code.toUpperCase()}`, desc: text, tone: 'red', icon: 'alert' })
  }

  const load = async (refresh: boolean, regenerateCandidateId?: string) => {
    if (busy || destroyed) return
    setBusy(true, refresh ? '正在刷新候选…' : regenerateCandidateId ? '正在重生成当前候选…' : '正在生成候选…')
    try {
      const config = overrides() ?? undefined
      const result = batch?.source === 'invite'
        ? await ctx.bridge?.resolveInvite?.(universe, inviteCode, {
            ...(refresh ? { refresh: true } : {}),
            ...(regenerateCandidateId ? { candidateId: regenerateCandidateId } : {}),
            ...(config ? { config } : {})
          })
        : await ctx.bridge?.requestCandidates?.(universe, {
            templateId,
            ...(refresh ? { refresh: true } : {}),
            ...(regenerateCandidateId ? { candidateId: regenerateCandidateId } : {}),
            ...(config ? { config } : {})
          })
      if (destroyed) return
      if (!result?.ok || !result.batch) {
        showFailure('未能生成候选', 'CANDIDATE FAILED', result)
        requireCredential(result)
        return
      }
      const nextBatch = result.batch as CandidateBatchView
      batch = nextBatch
      const incoming = nextBatch.candidates as CandidateSystemView[]
      if (regenerateCandidateId) {
        // 只替换当前候选：队列里其他位置的候选保持不动
        const index = queue.findIndex(item => item.candidateId === regenerateCandidateId)
        const regenerated = incoming[0]
        if (regenerated && index >= 0) queue[index] = regenerated
        else if (regenerated) queue.push(regenerated)
        cursor = index >= 0 ? index : queue.length - 1
      } else if (refresh && queue.length > 0) {
        // 向右到底：新一批只补充队列尾部，保留玩家刚看过的候选，队列最多 10 个
        const known = new Set(queue.map(item => item.candidateId))
        const added = incoming.filter(item => !known.has(item.candidateId))
        queue.push(...added)
        while (queue.length > QUEUE_LIMIT) queue.shift()
        const firstNewId = added[0]?.candidateId
        const firstNew = firstNewId ? queue.findIndex(item => item.candidateId === firstNewId) : -1
        cursor = firstNew >= 0 ? firstNew : queue.length - 1
      } else {
        queue.length = 0
        queue.push(...incoming)
        cursor = 0
      }
      sub.textContent = `批次 ${nextBatch.batchId.slice(-6).toUpperCase()} · ${templateName(nextBatch.templateId)} · 队列 ${queue.length}/${QUEUE_LIMIT} · 15 分钟内有效`
      selectedPlanet = selectedCandidate()?.planets.find((planet: CandidatePlanetView) => planet.homeworldEligible) || null
      nameValue = ''
      renderList()
      renderDetail()
      syncScene(true)
      tickCountdown()
    } finally {
      if (!destroyed) setBusy(false)
    }
  }

  const overrides = (): Record<string, unknown> | null => {
    const config: Record<string, unknown> = {}
    const min = Number(advanced.planetMin)
    const max = Number(advanced.planetMax)
    if (Number.isInteger(min) && Number.isInteger(max) && min >= 5 && max <= 15 && min <= max) {
      config.planetCount = [min, max]
    }
    if (advanced.satelliteMax !== '') config.satelliteMax = Number(advanced.satelliteMax)
    if (advanced.richness !== '') config.richness = Number(advanced.richness)
    if (advanced.habitabilityTarget !== '') config.habitabilityTarget = Number(advanced.habitabilityTarget)
    if (advanced.starCount !== '') config.starCount = Number(advanced.starCount)
    if (advanced.starClass) config.starClass = advanced.starClass
    if (advanced.weights.trim()) {
      try {
        const parsed = JSON.parse(advanced.weights)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) Object.assign(config, parsed)
      } catch {
        toast({ title: '权重 JSON 无法解析', kicker: 'INVALID JSON', desc: '请检查格式后再应用。', tone: 'red', icon: 'alert' })
        return null
      }
    }
    return Object.keys(config).length > 0 ? config : null
  }

  const renderMyTemplates = () => {
    const root: any = panel.querySelector('[data-my-templates]')
    if (!root) return
    const customs = templates.filter(item => item.custom)
    if (customs.length === 0) {
      root.innerHTML = `<div class="birth-my-head"><span>我的模板</span><em>0 / 64</em></div><p class="birth-my-empty">还没有自制模板；调整参数后可在上方保存。</p>`
      return
    }
    root.innerHTML = `
      <div class="birth-my-head"><span>我的模板</span><em>${customs.length} / 64</em></div>
      <div class="birth-my-list">
        ${customs.map(item => {
          const expired = Boolean(item.shareExpiresAt && item.shareExpiresAt <= Date.now())
          const shareText = item.shareCode
            ? expired ? `分享码已过期` : `分享码 ${item.shareCode}`
            : '未分享'
          return `<div class="birth-my-item">
            <div class="birth-my-info">
              <strong>${esc(item.name)}</strong>
              <span>v${item.version} · ${item.planetMin}–${item.planetMax} 行星 · 卫星 ≤ ${item.satelliteMax}</span>
              <code class="${item.shareCode && !expired ? 'is-live' : ''}">${esc(shareText)}</code>
            </div>
            <div class="birth-my-actions">
              <button class="text-btn" type="button" data-my-share="${esc(item.id)}">${item.shareCode ? '重签分享' : '分享'}</button>
              <button class="text-btn" type="button" data-my-revoke="${esc(item.id)}" ${item.shareCode && !expired ? '' : 'disabled'}>撤销</button>
              <button class="text-btn is-danger" type="button" data-my-delete="${esc(item.id)}">${pendingDeleteId === item.id ? '确认删除' : '删除'}</button>
            </div>
          </div>`
        }).join('')}
      </div>
    `
    root.querySelectorAll('[data-my-share]').forEach((button: any) => {
      button.addEventListener('click', async () => {
        if (busy) return
        setBusy(true, '正在生成分享码…')
        try {
          const result = await ctx.bridge?.shareTemplate?.(universe, button.dataset.myShare)
          templateMessage = result?.ok && result.code
            ? `分享码 ${result.code}，有效期至 ${new Date(result.expiresAt).toLocaleDateString()}`
            : `分享码生成失败：${result?.error || 'network'}`
          const list = await ctx.bridge?.requestTemplates?.(universe)
          if (list?.ok && Array.isArray(list.templates)) templates = list.templates
          renderTemplates()
          renderPanel()
        } finally {
          if (!destroyed) setBusy(false)
        }
      })
    })
    root.querySelectorAll('[data-my-revoke]').forEach((button: any) => {
      button.addEventListener('click', async () => {
        if (busy) return
        setBusy(true, '正在撤销分享…')
        try {
          const result = await ctx.bridge?.revokeTemplateShare?.(universe, button.dataset.myRevoke)
          templateMessage = result?.ok ? '分享码已撤销。' : `撤销失败：${result?.error || 'network'}`
          const list = await ctx.bridge?.requestTemplates?.(universe)
          if (list?.ok && Array.isArray(list.templates)) templates = list.templates
          renderTemplates()
          renderPanel()
        } finally {
          if (!destroyed) setBusy(false)
        }
      })
    })
    root.querySelectorAll('[data-my-delete]').forEach((button: any) => {
      button.addEventListener('click', async () => {
        if (busy) return
        const id = String(button.dataset.myDelete || '')
        if (pendingDeleteId !== id) {
          pendingDeleteId = id
          renderMyTemplates()
          return
        }
        pendingDeleteId = ''
        setBusy(true, '正在删除模板…')
        try {
          const result = await ctx.bridge?.deleteTemplate?.(universe, id)
          if (!result?.ok) {
            templateMessage = `删除失败：${result?.error || 'network'}`
          } else {
            templateMessage = '模板已删除。'
            if (templateId === id) templateId = 'temperate'
          }
          const list = await ctx.bridge?.requestTemplates?.(universe)
          if (list?.ok && Array.isArray(list.templates)) templates = list.templates
          renderTemplates()
          renderPanel()
        } finally {
          if (!destroyed) setBusy(false)
        }
      })
    })
  }

  const renderPanel = () => {
    panel.hidden = !advancedOpen
    if (!advancedOpen) return
    const readOnly = selectedCandidate()?.kind === 'registered'
    if (readOnly) {
      panel.innerHTML = `
        <div class="birth-panel-head">
          <div><div class="eyebrow">REGISTERED SYSTEM</div><h3>继承原恒星系记录</h3></div>
          <button class="text-btn" type="button" data-close>${icon('close', 14)} 收起</button>
        </div>
        <p class="birth-note">${icon('info', 13)} 已注册候选只读：继承原模板、天体与未占行星，不重新生成。请切换到虚拟候选后调整高级参数。</p>
      `
      panel.querySelector('[data-close]')?.addEventListener('click', () => {
        advancedOpen = false
        renderPanel()
      })
      return
    }
    panel.innerHTML = `
      <div class="birth-panel-head">
        <div><div class="eyebrow">ADVANCED GENERATION</div><h3>高级生成参数</h3></div>
        <button class="text-btn" type="button" data-close>${icon('close', 14)} 收起</button>
      </div>
      <div class="birth-grid">
        <label><span>行星下限</span><input data-key="planetMin" type="number" min="5" max="15" value="${esc(advanced.planetMin)}" placeholder="5" /></label>
        <label><span>行星上限</span><input data-key="planetMax" type="number" min="5" max="15" value="${esc(advanced.planetMax)}" placeholder="15" /></label>
        <label><span>卫星上限</span><input data-key="satelliteMax" type="number" min="0" max="2" value="${esc(advanced.satelliteMax)}" placeholder="0–2" /></label>
        <label><span>资源丰富度</span><input data-key="richness" type="number" min="0" step="0.05" value="${esc(advanced.richness)}" placeholder="模板默认" /></label>
        <label><span>目标宜居度</span><input data-key="habitabilityTarget" type="number" min="0" max="1" step="0.01" value="${esc(advanced.habitabilityTarget)}" placeholder="0–1" /></label>
        <label><span>恒星数量</span><input data-key="starCount" type="number" min="1" max="2" value="${esc(advanced.starCount)}" placeholder="1–2" /></label>
      </div>
      <label class="birth-field"><span>恒星类型</span><input data-key="starClass" value="${esc(advanced.starClass)}" placeholder="yellow / red / blue / green / white，留空随机" /></label>
      <label class="birth-field"><span>权重覆盖（JSON，可选）</span>
        <textarea data-key="weights" rows="5" placeholder='{"biomeWeights":{"lush":3},"resourceWeights":{"ironOre":2}}'>${esc(advanced.weights)}</textarea>
      </label>
      <div class="birth-template-admin">
        <div class="birth-template-row">
          <label class="birth-field"><span>保存为自制模板</span>
            <input data-template-name maxlength="32" placeholder="模板名称" value="${esc(templateNameValue)}" />
          </label>
          <button class="btn btn-ghost" type="button" data-template-save>${icon('archive', 14)} 保存并生成分享码</button>
        </div>
        <div class="birth-template-row">
          <label class="birth-field"><span>导入分享码</span>
            <input data-share-code maxlength="64" placeholder="SHR-XXXXXXXXXXXX" value="${esc(shareCodeValue)}" />
          </label>
          <button class="btn btn-ghost" type="button" data-share-import>${icon('plus', 14)} 导入</button>
        </div>
        ${templateMessage ? `<p class="birth-note">${icon('info', 13)} ${esc(templateMessage)}</p>` : ''}
      </div>
      <div class="birth-my-templates" data-my-templates></div>
      <div class="birth-panel-foot">
        <span>${batch?.source === 'invite' ? '只重生成当前虚拟补位，其他候选不变；资源不设上限。' : '只重生成当前虚拟候选，其他候选不变；资源不设上限。'}</span>
        <button class="btn btn-amber" type="button" data-apply>${icon('check', 14)} 应用到当前候选</button>
      </div>
    `
    panel.querySelector('[data-close]').addEventListener('click', () => {
      advancedOpen = false
      renderPanel()
    })
    panel.querySelectorAll('[data-key]').forEach((input: any) => {
      input.addEventListener('input', () => {
        const key = input.dataset.key as keyof typeof advanced
        if (key in advanced) advanced[key] = String(input.value || '')
      })
    })
    panel.querySelector('[data-apply]').addEventListener('click', () => {
      if (busy) return
      const config = overrides()
      if (advanced.weights.trim() && !config) return
      advancedOpen = false
      renderPanel()
      void load(false, selectedCandidate()?.candidateId)
    })

    const templateNameInput = panel.querySelector('[data-template-name]')
    templateNameInput?.addEventListener('input', () => {
      templateNameValue = String(templateNameInput.value || '').slice(0, 32)
    })
    const shareCodeInput = panel.querySelector('[data-share-code]')
    shareCodeInput?.addEventListener('input', () => {
      shareCodeValue = String(shareCodeInput.value || '').slice(0, 64)
    })
    panel.querySelector('[data-template-save]')?.addEventListener('click', async () => {
      if (busy || !templateNameValue.trim()) {
        toast({ title: '请填写模板名称', kicker: 'TEMPLATE NAME', desc: '名称最多 32 个字符。', tone: 'red', icon: 'alert' })
        return
      }
      const config = overrides()
      if (advanced.weights.trim() && !config) return
      setBusy(true, '正在保存模板…')
      try {
        const summary = templates.find(item => item.id === templateId)
        const saved = await ctx.bridge?.saveTemplate?.(universe, {
          name: templateNameValue.trim(),
          baseTemplateId: summary?.baseTemplateId || templateId,
          ...(config ? { config } : {})
        })
        if (!saved?.ok || !saved.template) {
          templateMessage = `保存失败：${saved?.error || 'network'}`
          renderPanel()
          return
        }
        const share = await ctx.bridge?.shareTemplate?.(universe, saved.template.id)
        templateMessage = share?.ok && share.code
          ? `已保存「${saved.template.name}」，分享码 ${share.code}`
          : `已保存「${saved.template.name}」，分享码生成失败，请稍后重试。`
        const list = await ctx.bridge?.requestTemplates?.(universe)
        if (list?.ok && Array.isArray(list.templates)) templates = list.templates
        renderTemplates()
        renderPanel()
      } finally {
        if (!destroyed) setBusy(false)
      }
    })
    panel.querySelector('[data-share-import]')?.addEventListener('click', async () => {
      const code = shareCodeValue.trim()
      if (busy || !code) return
      setBusy(true, '正在导入分享码…')
      try {
        const result = await ctx.bridge?.importTemplate?.(universe, code)
        templateMessage = result?.ok && result.template
          ? `已导入「${result.template.name}」，可在模板列表中选用。`
          : `导入失败：${result?.error || 'INVALID_CODE'}`
        const list = await ctx.bridge?.requestTemplates?.(universe)
        if (list?.ok && Array.isArray(list.templates)) templates = list.templates
        renderTemplates()
        renderPanel()
      } finally {
        if (!destroyed) setBusy(false)
      }
    })
    renderMyTemplates()
  }

  const finishHomeworld = async (spawn: any) => {
    const homeworld = spawnHomeworld(spawn)
    const updated = updateAccount(account.id, { homeworld })
    ctx.account = updated || account
    toast({
      title: '落户完成',
      kicker: 'HOMEWORLD CLAIMED',
      desc: `${homeworld.label} · ${spawn.coordinate.galaxy.slice(-4)}:${spawn.coordinate.system.slice(-4)}`,
      tone: 'cool',
      icon: 'orbit'
    })
    if (opts.onConfirm) {
      try {
        await opts.onConfirm(ctx.account)
      } catch (error) {
        toast({
          title: '落户已写入，但未能进入宇宙',
          kicker: 'ENTRY FAILED',
          desc: String((error as Error)?.message || '请返回宇宙页重新接入。'),
          tone: 'red',
          icon: 'alert',
          duration: 7600
        })
      }
    } else {
      ctx.go(opts.returnTo || (opts.mode === 'universe' ? 'universe' : 'hub'), { force: true, fast: true })
    }
  }

  const renderInvite = () => {
    invitePanel.hidden = !inviteOpen
    if (!inviteOpen) return
    const result: any = inviteResult
    const anchor = result?.ok ? result.anchor : undefined
    const systemScope = result?.ok && result.scope === 'system'
    const reason =
      result?.reason === 'INVITE_REGION_MISMATCH'
        ? '该邀请码属于其他发行区，只能查看恒星系层级。'
        : result?.reason === 'INVITE_UNIVERSE_MISMATCH'
          ? '该邀请码属于其他宇宙，只能查看恒星系层级。'
          : ''
    invitePanel.innerHTML = `
      <div class="birth-panel-head">
        <div><div class="eyebrow">INVITE LANDING</div><h3>用邀请码落户</h3></div>
        <button class="text-btn" type="button" data-invite-close>${icon('close', 14)} 收起</button>
      </div>
      <div class="birth-template-row">
        <label class="birth-field"><span>邀请码</span>
          <input data-invite-code maxlength="16" placeholder="ABCD-EFGH-JKLM" value="${esc(inviteCode)}" />
        </label>
        <button class="btn btn-ghost" type="button" data-invite-resolve ${inviteLoading ? 'disabled' : ''}>${icon('compass', 14)} 查看</button>
      </div>
      <p class="birth-note">${icon('info', 13)} 邀请码只显示到恒星系层级，不授予邀请人基地权限；卫星不可作为母星。</p>
      ${
        result && !result.ok
          ? `<p class="birth-note">邀请码无效、已过期或已用完。</p>`
          : systemScope
            ? `<p class="birth-note">${esc(reason)}${anchor ? ` ${esc(anchor.regionCode)} · 星系 ${esc(anchor.galaxy)} · 恒星系 ${esc(anchor.system)}` : ''}</p>`
            : result?.batch
              ? `<div class="birth-invite-anchor"><b>已生成 ${result.batch.candidates.length} 个附近候选</b><em>已注册候选继承原记录；虚拟补位可单独调整参数。关闭本面板后在主列表中选择。</em></div>`
              : ''
      }
    `
    invitePanel.querySelector('[data-invite-close]')?.addEventListener('click', () => {
      inviteOpen = false
      renderInvite()
    })
    const codeInput = invitePanel.querySelector('[data-invite-code]')
    codeInput?.addEventListener('input', () => {
      inviteCode = String(codeInput.value || '').slice(0, 16)
    })
    invitePanel.querySelector('[data-invite-resolve]')?.addEventListener('click', async () => {
      const code = inviteCode.trim()
      if (busy || inviteLoading || !code) return
      inviteLoading = true
      renderInvite()
      try {
        const resolved = await ctx.bridge?.resolveInvite?.(universe, code)
        inviteResult = (resolved ?? { ok: false, error: 'network' }) as InviteResolveResultMessage
        if (inviteResult.ok && inviteResult.scope === 'invite' && inviteResult.batch) {
          batch = inviteResult.batch
          queue.length = 0
          queue.push(...(batch.candidates as CandidateSystemView[]).slice(0, QUEUE_LIMIT))
          cursor = 0
          selectedPlanet = selectedCandidate()?.planets.find(planet => planet.homeworldEligible) || null
          nameValue = ''
          sub.textContent = `邀请批次 ${batch.batchId.slice(-6).toUpperCase()} · ${queue.length} 个附近候选 · 15 分钟内有效`
          renderList()
          renderDetail()
          syncScene(true)
          if (advancedOpen) renderPanel()
          tickCountdown()
        }
      } finally {
        inviteLoading = false
        if (!destroyed) renderInvite()
      }
    })
  }

  const claim = async () => {
    const candidate = selectedCandidate()
    if (!candidate || !selectedPlanet || busy) return
    setBusy(true, '正在写入坐标注册表…')
    const claimId = `ui_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    try {
      const result = batch?.source === 'invite'
        ? await ctx.bridge?.claimInvite?.(universe, {
            code: inviteCode.trim(),
            candidateId: candidate.candidateId,
            planetIndex: selectedPlanet.index,
            claimId,
            ...(nameValue.trim() ? { name: nameValue.trim() } : {})
          })
        : await ctx.bridge?.claimHomeworld?.(universe, {
            candidateId: candidate.candidateId,
            planetIndex: selectedPlanet.index,
            claimId,
            ...(nameValue.trim() ? { name: nameValue.trim() } : {})
          })
      if (!result?.ok || !result.spawn) {
        const code = String(result?.error || 'network')
        const text =
          code === 'SPAWN_ALREADY_CLAIMED'
            ? '该账号在当前宇宙已有母星。'
            : code === 'COORDINATE_TAKEN'
              ? '候选坐标已被占用，请刷新候选。'
              : code === 'PLANET_NOT_SETTLEABLE' || code === 'NO_SETTLEABLE_PLANET'
                ? '该行星不可作为母星。'
                : code === 'PLANET_OCCUPIED'
                  ? '该行星已被其他玩家占用，请换一颗。'
                  : code === 'INVITE_INVALID'
                    ? '邀请码已失效或次数已用完。'
                    : code === 'RATE_LIMITED'
                      ? '落位请求过于频繁，请稍后再试。'
                      : String(result?.message || '').trim() ||
                        FAILURE_TEXT[code] ||
                        `落位没有完成（${code}）。`
        toast({ title: '未能落户', kicker: `CLAIM FAILED · ${code.toUpperCase()}`, desc: text, tone: 'red', icon: 'alert' })
        return
      }
      await finishHomeworld(result.spawn)
    } finally {
      if (!destroyed) setBusy(false)
    }
  }

  const leave = () => {
    if (busy) return
    ctx.audio.click()
    if (opts.onCancel) opts.onCancel()
    else ctx.go(opts.returnTo || (opts.mode === 'universe' ? 'universe' : 'hub'), { force: true, fast: true })
  }

  backBtn.addEventListener('click', leave)
  prevBtn.addEventListener('click', () => stepCandidate(-1))
  nextBtn.addEventListener('click', () => stepCandidate(1))
  claimBtn.addEventListener('click', () => void claim())
  queueFloat.querySelector('[data-toggle="queue"]')?.addEventListener('click', () => queueFloat.classList.toggle('is-collapsed'))
  detailFloat.querySelector('[data-toggle="detail"]')?.addEventListener('click', () => detailFloat.classList.toggle('is-collapsed'))
  advancedBtn.addEventListener('click', () => {
    advancedOpen = !advancedOpen
    if (advancedOpen) {
      inviteOpen = false
      renderInvite()
      panel.hidden = false
    }
    renderPanel()
  })
  inviteOpenBtn.addEventListener('click', () => {
    inviteOpen = !inviteOpen
    if (inviteOpen) {
      advancedOpen = false
      renderPanel()
    }
    renderInvite()
  })

  scene = createOrbitScene(sceneHost, {
    onPick: lane => {
      const candidate = selectedCandidate()
      if (!candidate || lane === null) return
      const planet = candidate.planets.find(item => item.index === lane)
      if (!planet || !planet.homeworldEligible || selectedPlanet?.index === planet.index) return
      selectedPlanet = planet
      claimBtn.disabled = busy
      renderDetail()
      syncScene(false)
    }
  })

  for (const key of ['planetMin', 'planetMax', 'satelliteMax', 'richness', 'habitabilityTarget', 'starCount', 'starClass'] as const) {
    advanced[key] = ''
  }
  renderPanel()
  renderInvite()
  tickCountdown()
  ctx.world.setScene?.('sector')
  void (async () => {
    try {
      const list = await ctx.bridge?.requestTemplates?.(universe)
      if (!destroyed && list?.ok && Array.isArray(list.templates)) {
        templates = list.templates
        renderTemplates()
      }
    } catch {
      // 模板目录失败时仍可用默认模板开局
    }
    await load(false)
  })()

  return {
    el,
    destroy() {
      destroyed = true
      if (countdownTimer) clearTimeout(countdownTimer)
      scene?.dispose()
      scene = null
    }
  }
}