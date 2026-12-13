/* ============================================================
   ui · 04 universe array
   ============================================================ */

import { UNIVERSES } from '../data'
import { homeworldInfo } from '../state'
import { icon, statusPill, toast, drawOrb } from './components'

export function createUniverse(ctx: any) {
  const universes = ctx.bridge?.listUniverses?.() || UNIVERSES
  let selected = universes.find((u: any) => u.status === 'online')?.id || universes[0]?.id
  const current = () => universes.find((u: any) => u.id === selected) || universes[0]

  const el: any = document.createElement('section')
  el.className = 'view universe-view'
  el.innerHTML = `
    <header class="universe-head" data-reveal style="--d:0">
      <div class="universe-head-left">
        <button class="text-btn" type="button" data-back style="margin-bottom:16px">${icon('back', 12)} 返回指挥甲板</button>
        <div class="eyebrow is-cool">UNIVERSE ARRAY · 宇宙阵列</div>
        <h1>选择你的<span>宇宙</span></h1>
        <p>每个宇宙是一台独立运行的服务器世界，拥有自己的星图、市场与时间。跃迁后，你将以当前档案进入该宇宙的共享星区。</p>
      </div>
      <div class="u-address" data-address></div>
    </header>

    <div class="universe-stage">
      <div class="universe-cards" data-cards></div>
      <div class="universe-dock">
        <div class="dock-info" data-dock></div>
        <div class="homeworld-slot" data-homeworld>
          <div class="homeworld-slot-copy">
            <span>母星坐标 · FIRST SPAWN</span>
            <b data-hw-name></b>
            <em data-hw-code></em>
          </div>
          <button class="text-btn" type="button" data-reselect>改选 ${icon('arrow', 11)}</button>
        </div>
        <button class="btn btn-amber btn-lg btn-connect" type="button" data-connect>${icon('ship', 16)} 跃迁至该宇宙</button>
      </div>
      <div class="universe-hint">CLICK TO SELECT · DOUBLE CLICK TO JUMP</div>
    </div>
  `

  const cardsRoot = el.querySelector('[data-cards]')
  const address = el.querySelector('[data-address]')
  const dock = el.querySelector('[data-dock]')
  const connect = el.querySelector('[data-connect]')
  const hwSlot = el.querySelector('[data-homeworld]')
  const hwName = el.querySelector('[data-hw-name]')
  const hwCode = el.querySelector('[data-hw-code]')
  const reselect = el.querySelector('[data-reselect]')

  function openPicker(universe: any, onConfirm?: (account: any) => Promise<boolean | void>) {
    if (!ctx.account) return
    ctx.audio.click()
    ctx.go('homeworld', {
      mode: 'universe',
      universe,
      destination: `${universe.code} · ${universe.name}`,
      initial: ctx.account.homeworld,
      returnTo: 'universe',
      onConfirm:
        onConfirm ||
        (async () => {
          ctx.go('universe', { force: true, fast: true })
        })
    })
  }

  reselect.addEventListener('click', () => {
    if (!ctx.account || ctx.bridge?.hasJoinedUniverse(current(), ctx.account)) return
    openPicker(current())
  })

  function renderHomeworld() {
    const joined = ctx.bridge?.hasJoinedUniverse(current(), ctx.account) === true
    if (!ctx.account?.homeworld) {
      hwSlot.classList.add('is-empty')
      hwName.textContent = '尚未选择母星坐标'
      hwCode.textContent = joined ? '本宇宙已入驻，坐标已固定' : '跃迁前选择，先校验占用'
      reselect.textContent = joined ? '坐标已固定' : '选择母星'
      reselect.disabled = joined
      return
    }
    const info = homeworldInfo(ctx.account.homeworld)
    hwSlot.classList.remove('is-empty', 'is-error')
    hwName.textContent = info.name
    hwCode.textContent = joined ? `${info.code} · 本宇宙已入驻` : info.code
    reselect.innerHTML = joined ? '坐标已固定' : `改选 ${icon('arrow', 11)}`
    reselect.disabled = joined
  }

  function renderCards() {
    cardsRoot.innerHTML = universes
      .map((u: any) => {
        const locked = u.status !== 'online'
        return `
        <button class="universe-card ${selected === u.id ? 'is-selected' : ''} ${locked ? 'is-locked' : ''}"
          type="button" data-universe="${u.id}" style="--uglow:${u.id === 'origin' ? 'rgba(224,160,97,.14)' : u.id === 'nexus' ? 'rgba(138,219,230,.12)' : 'rgba(169,154,214,.12)'}"
          aria-pressed="${selected === u.id}">
          <div class="u-top">
            <span class="u-code">${u.code}</span>
            ${statusPill(u.status)}
          </div>
          <div class="u-orb">
            <canvas data-orb="${u.id}"></canvas>
          </div>
          <div class="u-body">
            <div class="u-name"><h3>${u.name}</h3><span>${u.en}</span></div>
            <p class="u-desc">${u.desc}</p>
            <div class="u-server">${icon('signal', 12)}<span>${u.address}</span></div>
            <div class="u-stats">
              <div class="u-stat"><span>人口</span><b>${u.status === 'online' ? `${u.pop}/${u.cap}` : '--'}</b></div>
              <div class="u-stat"><span>延迟</span><b>${u.latency}</b></div>
              <div class="u-stat"><span>周期</span><b>${u.cycle}</b></div>
            </div>
          </div>
          ${locked ? `<span class="u-lock">${icon(u.status === 'locked' ? 'lock' : 'clock', 11)} ${u.lock}</span>` : ''}
        </button>
      `
      })
      .join('')

    cardsRoot.querySelectorAll('canvas[data-orb]').forEach((c: any) => {
      const u = universes.find((x: any) => x.id === c.dataset.orb) || universes[0]
      drawOrb(c, u.id === 'origin' ? '#e0a061' : u.id === 'nexus' ? '#8adbe6' : '#a99ad6', u.id, 96)
    })

    cardsRoot.querySelectorAll('[data-universe]').forEach((b: any) => {
      b.addEventListener('click', () => select(b.dataset.universe))
      b.addEventListener('dblclick', () => {
        select(b.dataset.universe)
        if (current().status === 'online') jump()
      })
    })
  }

  function renderMeta() {
    const u = current()
    dock.classList.remove('is-error')
    address.innerHTML = `
      <div class="addr-head"><span>UNIVERSE ADDRESS</span>${statusPill(u.status)}</div>
      <div class="addr-value">${u.address}</div>
      <div class="addr-meta">
        <span>PROTOCOL <b>WSS</b></span>
        <span>POP <b>${u.status === 'online' ? `${u.pop}/${u.cap}` : '--'}</b></span>
        <span>REGION <b>LOCAL</b></span>
      </div>
    `
    dock.innerHTML = `
      <span>SELECTED</span><b>${u.code} · ${u.name}</b><span class="sep"></span>
      <span>${u.status === 'online' ? 'READY TO JUMP' : u.status === 'locked' ? 'ACCESS DENIED' : 'MAINTENANCE'}</span>
    `
    const hasJoined = ctx.bridge?.hasJoinedUniverse(u, ctx.account) === true
    renderHomeworld()
    connect.disabled = u.status !== 'online'
    connect.innerHTML = `${icon('ship', 16)} ${u.status === 'online' ? (hasJoined ? '继续联机' : '跃迁至该宇宙') : u.status === 'locked' ? '需要邀请函' : '宇宙维护中'}`
  }

  /**
   * 宇宙页为了不遮住卡片会隐藏全局 toast；跃迁失败必须落在按钮旁，
   * 否则用户只能看到按钮从“正在建立光链路”变回来，误以为没有反应。
   */
  function showJumpError(message: string) {
    dock.classList.add('is-error')
    dock.innerHTML = '<span>LINK FAILED</span><span class="sep"></span><b></b>'
    const target = dock.querySelector('b')
    if (target) target.textContent = message
  }

  function select(id: any) {
    const u = universes.find((x: any) => x.id === id)
    if (!u) return
    if (u.status !== 'online') {
      ctx.audio.error()
      const card = cardsRoot.querySelector(`[data-universe="${id}"]`)
      card?.classList.add('is-shaking')
      setTimeout(() => card?.classList.remove('is-shaking'), 500)
      toast({
        title: u.status === 'locked' ? '该宇宙尚未开放' : '该宇宙正在维护',
        kicker: u.code,
        desc: u.lock || '请选择可用的宇宙。',
        tone: 'red',
        icon: u.status === 'locked' ? 'lock' : 'clock'
      })
      return
    }
    if (selected === id) return
    selected = id
    ctx.audio.click()
    ctx.world.setUniverseFocus(universes.findIndex((x: any) => x.id === id))
    renderCards()
    renderMeta()
  }

  async function runConnect(u: any, account: any) {
    ctx.audio.open()
    connect.disabled = true
    connect.innerHTML = `${icon('refresh', 15)} 正在建立光链路`
    try {
      if (ctx.bridge?.connectUniverse) {
        await ctx.bridge.connectUniverse(u, account)
      }
      // 宇宙页会比相机转场更早可交互；必须等场景时间轴释放 navLock，
      // 否则 startVoyage 会静默拒绝，按钮会永远停在“正在建立光链路”。
      if (ctx.waitForNavReady) {
        const ready = await ctx.waitForNavReady()
        if (!ready) throw new Error('场景切换尚未完成，请稍后重试。')
      }
      const started = await ctx.startVoyage({ mode: 'multi', universe: u })
      if (!started) throw new Error('跃迁未能启动，请重试。')
    } catch (err) {
      connect.disabled = false
      connect.innerHTML = `${icon('ship', 16)} 跃迁至该宇宙`
      throw err
    }
  }

  async function jump() {
    const u = current()
    const hasJoined = ctx.bridge?.hasJoinedUniverse(u, ctx.account) === true
    if (u.status !== 'online' || connect.disabled) return
    if (!hasJoined) {
      openPicker(u, async (account: any) => {
        await runConnect(u, account)
      })
      return
    }
    try {
      await runConnect(u, ctx.account)
    } catch (err) {
      console.error('[arrival] universe connect failed', err)
      ctx.audio.error()
      const message = String((err as any)?.message || err || '服务器不可达，请稍后重试。')
      renderMeta()
      showJumpError(message)
      toast({
        title: '无法接入该宇宙',
        kicker: u.code,
        desc: message,
        tone: 'red',
        icon: 'alert',
        duration: 7600
      })
    }
  }

  el.querySelector('[data-back]').addEventListener('click', () => {
    ctx.audio.click()
    ctx.go('hub')
  })
  connect.addEventListener('click', jump)

  renderCards()
  renderMeta()
  ctx.world.setUniverseFocus(universes.findIndex((x: any) => x.id === selected))

  return { el, destroy() {} }
}
