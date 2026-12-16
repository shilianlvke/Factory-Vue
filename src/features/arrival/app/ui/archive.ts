/* ============================================================
   ui · 04 archive array
   ============================================================ */

import { escapeHTML, getSaves, relativeTime } from '../state'
import { UNIVERSES } from '../data'
import { createLocalSaveId, deleteLocalSave } from '@/services/gamePersistence'
import { confirmTypedModal, icon, drawOrb, toast } from './components'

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
  let selectedId = saves.find((save: any) => !save.locked)?.id || 'new'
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
        <div class="addr-value" data-addr>${saves.length ? `SLOT ${padSlot(0)} · READY` : 'NO LOCAL SAVE'}</div>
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
        <button class="btn btn-ghost btn-danger-quiet" type="button" data-delete-save hidden>
          ${icon('alert', 14)} 删除该存档
        </button>
        <button class="btn btn-amber btn-lg btn-connect" type="button" data-load>${icon('play', 16)} 载入该存档</button>
      </div>
      <div class="universe-hint">CLICK TO SELECT · DOUBLE CLICK TO LOAD</div>
    </div>
  `

  const cardsRoot = el.querySelector('[data-cards]')
  const dock = el.querySelector('[data-dock]')
  const loadBtn = el.querySelector('[data-load]')
  const deleteBtn = el.querySelector('[data-delete-save]')
  const addrValue = el.querySelector('[data-addr]')

  function cardMarkup(save: any, index: number) {
    const planetId = String(save.planetId || 'verdant')
    const selected = save.id === selectedId
    const locked = save.locked === true
    return `
      <button class="universe-card archive-card ${selected ? 'is-selected' : ''} ${locked ? 'is-locked' : ''}" type="button"
        data-save="${escapeHTML(save.id)}" aria-pressed="${selected}" aria-disabled="${locked}"
        style="--uglow:${ORB_COLOR[planetId] ? `${ORB_COLOR[planetId]}24` : 'rgba(224,160,97,.14)'}">
        <div class="u-top">
          <span class="u-code">SLOT-${padSlot(index)}</span>
          <span class="pill ${locked ? 'is-warn' : 'is-on'}"><i></i>${locked ? '已锁定' : '本地'}</span>
        </div>
        <div class="u-orb"><canvas data-orb="${escapeHTML(save.id)}"></canvas></div>
        <div class="u-body">
          <div class="u-name"><h3>${escapeHTML(save.name)}</h3><span>LOCAL SAVE</span></div>
          <p class="u-desc">第 ${Number(save.day) || 1} 天 · 周期 ${Number(save.cycle) || 1}${locked ? ` · 归属 ${escapeHTML(save.ownerName || '未知账号')}` : ''}</p>
          <div class="u-server">${icon(locked ? 'lock' : 'archive', 12)}<span>${escapeHTML(save.planet || '未知坐标')}</span></div>
          <div class="u-stats">
            <div class="u-stat"><span>周期</span><b>C${Number(save.cycle) || 1}</b></div>
            <div class="u-stat"><span>游玩</span><b>${escapeHTML(save.playtime || '—')}</b></div>
            <div class="u-stat"><span>更新</span><b>${relativeTime(save.updated)}</b></div>
          </div>
        </div>
      </button>
    `
  }

  function addMarkup() {
    const selected = selectedId === 'new'
    return `
      <button class="universe-card archive-card archive-add-card ${selected ? 'is-selected' : ''}" type="button"
        data-new aria-label="新建单机存档" title="新建单机存档" aria-pressed="${selected}">
        <span class="archive-add-plus">${icon('plus', 42)}</span>
      </button>
    `
  }

  function renderCards() {
    cardsRoot.innerHTML = saves.map(cardMarkup).join('') + addMarkup()
    if (addrValue) addrValue.textContent = saves.length ? `SLOT ${padSlot(0)} · READY` : 'NO LOCAL SAVE'

    cardsRoot.querySelectorAll('canvas[data-orb]').forEach((c: any) => {
      const save = saves.find((s: any) => s.id === c.dataset.orb)
      const planetId = String(save?.planetId || 'verdant')
      drawOrb(c, ORB_COLOR[planetId] || '#e0a061', save?.id || 'local', 96)
    })

    cardsRoot.querySelectorAll('[data-save]').forEach((b: any) => {
      b.addEventListener('click', () => select(b.dataset.save))
      b.addEventListener('dblclick', () => {
        select(b.dataset.save)
        const save = saves.find((s: any) => s.id === b.dataset.save)
        if (save?.locked) return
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
    // 删除只针对已选中的具体存档；新建卡没有存档可删。锁定档（其它账号建档）也允许删除，
    // 因为数据只存在本机，仍需输入存档名二次确认。
    if (deleteBtn) deleteBtn.hidden = !save || launching
    if (save) {
      const locked = save.locked === true
      dock.innerHTML = locked
        ? `
        <span>LOCKED</span><b>SLOT-${padSlot(saves.indexOf(save))} · ${escapeHTML(save.name)}</b><span class="sep"></span>
        <span>归属 ${escapeHTML(save.ownerName || '未知账号')}</span>
      `
        : `
        <span>SELECTED</span><b>SLOT-${padSlot(saves.indexOf(save))} · ${escapeHTML(save.name)}</b><span class="sep"></span>
        <span>LOCAL SAVE</span>
      `
      loadBtn.disabled = launching || locked
      loadBtn.innerHTML = `${icon(locked ? 'lock' : 'play', 16)} ${
        locked ? '仅建档账号可进入' : launching ? '正在载入存档' : '载入该存档'
      }`
      return
    }
    dock.innerHTML = `
      <span>NEW EXPEDITION</span><b>新建存档</b><span class="sep"></span>
      <span>LOCAL · NEW SLOT</span>
    `
    loadBtn.disabled = launching
    loadBtn.innerHTML = `${icon('plus', 16)} 新建存档`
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

  /**
   * 取当前账号已落户的母星：本机档案优先，缺少时向服务器核对一次。
   *
   * 返回 null 表示还没有母星，需要走候选页；网络失败也返回 null，
   * 让候选页给出可读的失败原因，而不是在这里静默吞掉。
   */
  async function resolveHomeworld(universe: any): Promise<any | null> {
    if (ctx.account?.homeworld) return ctx.account.homeworld
    const result = await ctx.bridge?.universeArrivalState?.(universe, ctx.account)
    if (result?.ok && result.homeworld) return result.homeworld
    return null
  }

  async function launch() {
    if (launching) return
    const save = saves.find((s: any) => s.id === selectedId) || null
    if (save?.locked) return
    if (!save) {
      ctx.audio.open()
      launching = true
      renderDock()
      const saveId = createLocalSaveId()
      const base = UNIVERSES.find((item: any) => item.id === 'origin') || UNIVERSES[0]
      if (!base) throw new Error('没有可用于开局的宇宙。')
      // 单机只用账号服务器出候选，地址跟随当前部署（开发机即本机 25122），
      // 不指向内置公网宇宙，否则本地开局会打到线上服。
      const universe = { ...base, address: '—' }
      // 单机与联机共用同一个服务器账号的母星：账号已落户就沿用同一坐标，
      // 不再开候选批次（服务端对已有 spawn 的账号会拒绝再选母星）。
      const homeworld = await resolveHomeworld(universe)
      if (homeworld) {
        const started = await ctx.startVoyage({ mode: 'single', save: null, saveId })
        if (!started) {
          launching = false
          renderDock()
        }
        return
      }
      launching = false
      renderDock()
      ctx.go('candidates', {
        mode: 'solo',
        universe,
        destination: '本地单机',
        returnTo: 'archive',
        onConfirm: async () => ctx.startVoyage({ mode: 'single', save: null, saveId })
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

  deleteBtn.addEventListener('click', async () => {
    const save = saves.find((s: any) => s.id === selectedId) || null
    if (!save || launching) return
    ctx.audio.click()
    const ok = await confirmTypedModal({
      title: '删除这份单机存档？',
      sub: 'DELETE LOCAL SAVE · IRREVERSIBLE',
      desc: `将永久删除本机存档 <b>${escapeHTML(save.name)}</b>（第 ${Number(save.day) || 1} 天 · 周期 ${Number(save.cycle) || 1}${
        save.locked ? ` · 归属 ${escapeHTML(save.ownerName || '未知账号')}` : ''
      }）。删除后无法恢复，账号与在线宇宙角色不受影响。`,
      expect: String(save.name || ''),
      label: '输入存档名以确认',
      confirmText: '永久删除存档'
    })
    if (!ok) return
    deleteBtn.disabled = true
    const removed = await deleteLocalSave(save.id)
    deleteBtn.disabled = false
    if (!removed) {
      toast({
        title: '没有找到该存档',
        kicker: 'ARCHIVE',
        desc: '可能已在其它标签页删除，列表已刷新。',
        tone: 'red',
        icon: 'alert',
        duration: 4600
      })
    }
    const index = saves.findIndex((s: any) => s.id === save.id)
    if (index >= 0) saves.splice(index, 1)
    selectedId = saves.find((s: any) => !s.locked)?.id || 'new'
    renderCards()
    renderDock()
    if (removed) {
      toast({
        title: '存档已删除',
        kicker: 'ARCHIVE',
        desc: `${save.name} 已从本机存档阵列移除。`,
        tone: 'green',
        icon: 'check',
        duration: 4600
      })
    }
  })

  renderCards()
  renderDock()
  ctx.world.setUniverseFocus(0)

  return {
    el,
    destroy() {}
  }
}
