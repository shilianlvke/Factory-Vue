/* ============================================================
   ui · 出生坐标 03 目标轨道（3D 行星点选）
   ============================================================ */

import { homeworldRegion, orbitProfile, systemById } from '../homeworld'
import { escapeHTML } from '../state'
import { icon } from './components'
import { PICK_COPY, confirmHomeworld, pickMode } from './homeworldPick'

const ORBIT_COUNT = 10

export function createOrbit(ctx: any, opts: any = {}) {
  const mode = pickMode(opts)
  const copy = PICK_COPY[mode]!
  const region = homeworldRegion(Number(opts.galaxy) || 1)
  const system = systemById(region.region, Number(opts.system) || 1) || region.systems[0]!
  const profiles = Array.from({ length: ORBIT_COUNT }, (_, i) => orbitProfile(region.region, system.index, i + 1))
  const el: any = document.createElement('section')
  el.className = 'view map-view map-orbit'
  el.innerHTML = `
    <header class="map-head">
      <button class="text-btn map-back" type="button" data-back>${icon('back', 12)} 返回恒星系</button>
      <div class="map-title">
        <div class="eyebrow">${String(region.region).padStart(2, '0')}-${String(system.index).padStart(2, '0')} · ${escapeHTML(system.name)}</div>
        <h1>选择<em>目标轨道</em></h1>
      </div>
    </header>
    <footer class="map-foot">
      <div class="map-hint">直接点选轨道上的行星</div>
      <button class="btn btn-primary map-confirm" type="button" data-confirm disabled>
        <span class="map-confirm-label">${copy.confirm}</span>
      </button>
    </footer>
  `

  let selected = 0
  let busy = false
  const canvas: any = ctx.world.canvas
  const confirmBtn: any = el.querySelector('[data-confirm]')
  const confirmLabel: any = el.querySelector('.map-confirm-label')

  ctx.world.showOrbitField(profiles)

  if (opts.orbit) {
    const initial = Number(opts.orbit)
    if (initial >= 1 && initial <= ORBIT_COUNT) {
      selected = initial
      ctx.world.selectOrbit(selected)
      confirmBtn.disabled = false
    }
  }

  function back() {
    if (busy) return
    ctx.audio.click()
    ctx.go('system', { ...opts, galaxy: region.region })
  }

  function onPick(event: PointerEvent) {
    if (busy) return
    const hit = ctx.world.pickMapNode(event.clientX, event.clientY)
    if (!hit || hit.mapKind !== 'orbit') return
    const index = Number(hit.mapId)
    if (!index || index === selected) return
    selected = index
    ctx.audio.click()
    ctx.world.selectOrbit(selected)
    confirmBtn.disabled = false
  }

  async function confirm() {
    if (busy || !selected) return
    busy = true
    confirmBtn.disabled = true
    confirmBtn.classList.add('is-busy')
    confirmLabel.textContent = '坐标校验中…'
    const error = await confirmHomeworld(ctx, opts, {
      galaxy: region.region,
      system: system.index,
      orbit: selected,
      planet: profiles[selected - 1]?.biome
    })
    if (error) {
      busy = false
      confirmBtn.disabled = false
      confirmBtn.classList.remove('is-busy')
      confirmLabel.textContent = copy.confirm
    }
  }

  function onMove(event: PointerEvent) {
    const hit = ctx.world.pickMapNode(event.clientX, event.clientY)
    canvas.style.cursor = hit?.mapKind === 'orbit' ? 'pointer' : 'default'
  }

  el.querySelector('[data-back]').addEventListener('click', back)
  confirmBtn.addEventListener('click', confirm)
  canvas?.addEventListener('pointerdown', onPick)
  canvas?.addEventListener('pointermove', onMove)

  return {
    el,
    destroy() {
      canvas?.removeEventListener('pointerdown', onPick)
      canvas?.removeEventListener('pointermove', onMove)
      canvas.style.cursor = ''
      ctx.world.clearMapField('orbit')
      ctx.world.clearMapHover()
    }
  }
}
