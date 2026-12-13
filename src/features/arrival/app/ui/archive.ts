/* ============================================================
   ui · 04 archive array
   ============================================================ */

import { escapeHTML, getSaves, relativeTime } from '../state'
import { icon, drawOrb } from './components'

const ORB_COLOR: Record<string, string> = {
  verdant: '#6fbf8a',
  pelagic: '#6fa6d8',
  arid: '#e0a061',
  cryo: '#8adbe6',
  volcanic: '#d86a6a',
  gas: '#a99ad6',
  crystal: '#8adbe6',
  relic: '#c8a96e'
}

const padSlot = (index: number) => String(index + 1).padStart(2, '0')

export function createArchive(ctx: any) {
  const saves = ctx.account ? getSaves(ctx.account.id) : []
  let selectedId = saves[0]?.id || 'new'
  let launching = false

  const el: any = document.createElement('section')
  el.className = 'view universe-view archive-view'
  el.innerHTML = `
    <header class="universe-head" data-reveal style="--d:0">
      <div class="universe-head-left">
        <button class="text-btn" type="button" data-back style="margin-bottom:16px">${icon('back', 12)} 返回指挥甲板</button>
        <div class="eyebrow is-cool">LOCAL ARCHIVE · 单机存档</div>
        <h1>选择你的<span>单机存档</span></h1>
        <p>单机世界只保存在当前浏览器。选择一份存档继续你的殖民地，或从母星坐标建立第一颗行星。</p>
      </div>
      <div class="u-address">
        <div class="addr-head"><span>LOCAL ARCHIVE</span><span class="pill is-on"><i></i>本机</span></div>
        <div class="addr-value">${saves.length ? `SLOT ${padSlot(0)} · READY` : 'NO LOCAL SAVE'}</div>
        <div class="addr-meta">
          <span>STORAGE <b>LOCAL</b></span>
          <span>SYNC <b>OFF</b></span>
          <span>DEVICE <b>THIS BROWSER</b></span>
        </div>
      </div>
    </header>

    <div class="universe-stage">
      <div class="universe-cards" data-cards></div>
      <div class="universe-dock">
        <div class="dock-info" data-dock></div>
        <button class="btn btn-amber btn-lg btn-connect" type="button" data-load>${icon('play', 16)} 载入该存档</button>
      </div>
      <div class="universe-hint">CLICK TO SELECT · DOUBLE CLICK TO LOAD</div>
    </div>
  `

  const cardsRoot = el.querySelector('[data-cards]')
  const dock = el.querySelector('[data-dock]')
  const loadBtn = el.querySelector('[data-load]')

  function cardMarkup(save: any, index: number) {
    const planetId = String(save.planetId || 'verdant')
    const selected = save.id === selectedId
    return `
      <button class="universe-card archive-card ${selected ? 'is-selected' : ''}" type="button"
        data-save="${escapeHTML(save.id)}" aria-pressed="${selected}"
        style="--uglow:${ORB_COLOR[planetId] ? `${ORB_COLOR[planetId]}24` : 'rgba(224,160,97,.14)'}">
        <div class="u-top">
          <span class="u-code">SLOT-${padSlot(index)}</span>
          <span class="pill is-on"><i></i>本地</span>
        </div>
        <div class="u-orb"><canvas data-orb="${escapeHTML(save.id)}"></canvas></div>
        <div class="u-body">
          <div class="u-name"><h3>${escapeHTML(save.name)}</h3><span>LOCAL SAVE</span></div>
          <p class="u-desc">第 ${Number(save.day) || 1} 天 · 周期 ${Number(save.cycle) || 1}</p>
          <div class="u-server">${icon('archive', 12)}<span>${escapeHTML(save.planet || '未知坐标')}</span></div>
          <div class="u-stats">
            <div class="u-stat"><span>周期</span><b>C${Number(save.cycle) || 1}</b></div>
            <div class="u-stat"><span>游玩</span><b>${escapeHTML(save.playtime || '—')}</b></div>
            <div class="u-stat"><span>更新</span><b>${relativeTime(save.updated)}</b></div>
          </div>
        </div>
      </button>
    `
  }

  function emptyMarkup() {
    return `
      <button class="universe-card archive-card is-empty ${selectedId === 'new' ? 'is-selected' : ''}" type="button"
        data-new aria-pressed="${selectedId === 'new'}" style="--uglow:rgba(224,160,97,.12)">
        <div class="u-top">
          <span class="u-code">SLOT-01</span>
          <span class="pill is-warn"><i></i>空白</span>
        </div>
        <div class="u-orb"><span class="archive-empty-orb">${icon('plus', 30)}</span></div>
        <div class="u-body">
          <div class="u-name"><h3>尚无远征</h3><span>EMPTY SLOT</span></div>
          <p class="u-desc">本机还没有单机存档。从母星坐标开始，建立你的第一颗行星。</p>
          <div class="u-server">${icon('archive', 12)}<span>本机浏览器 · LOCAL</span></div>
          <div class="u-stats">
            <div class="u-stat"><span>槽位</span><b>0 / 1</b></div>
            <div class="u-stat"><span>状态</span><b>待建立</b></div>
            <div class="u-stat"><span>位置</span><b>本机</b></div>
          </div>
        </div>
      </button>
    `
  }

  function renderCards() {
    cardsRoot.innerHTML = saves.length ? saves.map(cardMarkup).join('') : emptyMarkup()

    cardsRoot.querySelectorAll('canvas[data-orb]').forEach((c: any) => {
      const save = saves.find((s: any) => s.id === c.dataset.orb)
      const planetId = String(save?.planetId || 'verdant')
      drawOrb(c, ORB_COLOR[planetId] || '#e0a061', save?.id || 'local', 96)
    })

    cardsRoot.querySelectorAll('[data-save]').forEach((b: any) => {
      b.addEventListener('click', () => select(b.dataset.save))
      b.addEventListener('dblclick', () => {
        select(b.dataset.save)
        void launch()
      })
    })
    cardsRoot.querySelector('[data-new]')?.addEventListener('click', () => select('new'))
    cardsRoot.querySelector('[data-new]')?.addEventListener('dblclick', () => {
      select('new')
      void launch()
    })
  }

  function renderDock() {
    const save = saves.find((s: any) => s.id === selectedId) || null
    if (save) {
      dock.innerHTML = `
        <span>SELECTED</span><b>SLOT-${padSlot(saves.indexOf(save))} · ${escapeHTML(save.name)}</b><span class="sep"></span>
        <span>LOCAL SAVE</span>
      `
      loadBtn.disabled = launching
      loadBtn.innerHTML = `${icon('play', 16)} ${launching ? '正在载入存档' : '载入该存档'}`
      return
    }
    dock.innerHTML = `
      <span>NEW EXPEDITION</span><b>空白存档</b><span class="sep"></span>
      <span>LOCAL · SLOT 01</span>
    `
    loadBtn.disabled = launching
    loadBtn.innerHTML = `${icon('plus', 16)} 建立第一颗行星`
  }

  function paintSelection() {
    cardsRoot.querySelectorAll('.universe-card').forEach((card: any) => {
      const id = card.dataset.save || 'new'
      const selected = id === selectedId
      card.classList.toggle('is-selected', selected)
      card.setAttribute('aria-pressed', String(selected))
    })
    ctx.world.setUniverseFocus(0)
  }

  function select(id: string) {
    if (!id || id === selectedId) return
    selectedId = id
    ctx.audio.click()
    paintSelection()
    renderDock()
  }

  async function launch() {
    if (launching) return
    const save = saves.find((s: any) => s.id === selectedId) || null
    if (!save) {
      ctx.audio.open()
      ctx.go('homeworld', {
        mode: 'solo',
        destination: '本地单机',
        initial: ctx.account?.homeworld,
        returnTo: 'archive',
        onConfirm: async () => ctx.startVoyage({ mode: 'single', save: null })
      })
      return
    }
    launching = true
    renderDock()
    const ok = await ctx.startVoyage({ mode: 'single', save })
    if (!ok) {
      launching = false
      renderDock()
    }
  }

  el.querySelector('[data-back]').addEventListener('click', () => {
    ctx.audio.click()
    ctx.go('hub')
  })
  loadBtn.addEventListener('click', () => void launch())

  renderCards()
  renderDock()
  ctx.world.setUniverseFocus(0)

  return {
    el,
    destroy() {}
  }
}
