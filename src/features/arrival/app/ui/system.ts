/* ============================================================
   ui · 出生坐标 02 恒星系（3D 星图点选）
   ============================================================ */

import { homeworldRegion } from '../homeworld'
import { escapeHTML } from '../state'
import { icon } from './components'

export function createSystem(ctx: any, opts: any = {}) {
  const region = homeworldRegion(Number(opts.galaxy) || 1)
  const el: any = document.createElement('section')
  el.className = 'view map-view map-system'
  el.innerHTML = `
    <header class="map-head">
      <button class="text-btn map-back" type="button" data-back>${icon('back', 12)} 返回星区</button>
      <div class="map-title">
        <div class="eyebrow">SECTOR ${String(region.region).padStart(2, '0')} · ${escapeHTML(region.name)}</div>
        <h1>选择<em>恒星系</em></h1>
      </div>
    </header>
  `

  let locked = false
  const canvas: any = ctx.world.canvas
  ctx.world.showSystemField(region)

  function back() {
    if (locked) return
    locked = true
    ctx.audio.click()
    ctx.go('sector', opts)
  }

  function onPick(event: PointerEvent) {
    if (locked) return
    const hit = ctx.world.pickMapNode(event.clientX, event.clientY)
    if (!hit || hit.mapKind !== 'system') return
    locked = true
    ctx.audio.open()
    ctx.go('orbit', { ...opts, galaxy: region.region, system: Number(hit.mapId) })
  }

  function onMove(event: PointerEvent) {
    const hit = ctx.world.pickMapNode(event.clientX, event.clientY)
    canvas.style.cursor = hit?.mapKind === 'system' ? 'pointer' : 'default'
    ctx.world.setMapHover(hit?.mapKind === 'system' ? hit : null)
  }

  el.querySelector('[data-back]').addEventListener('click', back)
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
