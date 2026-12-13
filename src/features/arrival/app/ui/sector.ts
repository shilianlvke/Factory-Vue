/* ============================================================
   ui · 出生坐标 01 星区（3D 星图点选）
   ============================================================ */

import { HOMEWORLD_REGIONS } from '../homeworld'
import { icon } from './components'
import { PICK_COPY, pickMode } from './homeworldPick'

export function createSector(ctx: any, opts: any = {}) {
  const mode = pickMode(opts)
  const copy = PICK_COPY[mode]!
  const el: any = document.createElement('section')
  el.className = 'view map-view map-sector'
  el.innerHTML = `
    <header class="map-head">
      <button class="text-btn map-back" type="button" data-back>${icon('back', 12)} 返回</button>
      <div class="map-title">
        <div class="eyebrow">${copy.eyebrow}</div>
        <h1>选择<em>星区</em></h1>
      </div>
    </header>
  `

  let locked = false
  const canvas: any = ctx.world.canvas
  ctx.world.showSectorField(HOMEWORLD_REGIONS)

  function leave() {
    if (locked) return
    locked = true
    ctx.audio.click()
    if (opts.onCancel) {
      opts.onCancel()
      return
    }
    ctx.go(opts.returnTo || (mode === 'universe' ? 'universe' : 'hub'), { force: true, fast: true })
  }

  function onPick(event: PointerEvent) {
    if (locked) return
    const hit = ctx.world.pickMapNode(event.clientX, event.clientY)
    if (!hit || hit.mapKind !== 'sector') return
    locked = true
    ctx.audio.open()
    ctx.go('system', { ...opts, galaxy: Number(hit.mapId) })
  }

  function onMove(event: PointerEvent) {
    const hit = ctx.world.pickMapNode(event.clientX, event.clientY)
    canvas.style.cursor = hit?.mapKind === 'sector' ? 'pointer' : 'default'
    ctx.world.setMapHover(hit?.mapKind === 'sector' ? hit : null)
  }

  el.querySelector('[data-back]').addEventListener('click', leave)
  canvas?.addEventListener('pointerdown', onPick)
  canvas?.addEventListener('pointermove', onMove)

  return {
    el,
    destroy() {
      canvas?.removeEventListener('pointerdown', onPick)
      canvas?.removeEventListener('pointermove', onMove)
      canvas.style.cursor = ''
      ctx.world.clearMapHover()
    }
  }
}
