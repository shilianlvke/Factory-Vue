/* ============================================================
   ui · 出生坐标（真实星图）
   模式确定后选择母星：单机建档 / 联机入驻 / 档案改选
   ============================================================ */

import {
  BIOME_META,
  ECONOMY_CN,
  HAZARD_CN,
  HOMEWORLD_REGIONS,
  RESOURCE_BIAS_CN,
  SIZE_CN,
  STAR_CLASS_CN,
  defaultHomeworld,
  homeworldRegion,
  orbitProfile,
  randomHomeworld,
  toHomeworldSelection
} from '../homeworld'
import { escapeHTML, homeworldInfo, normalizeHomeworld, updateAccount } from '../state'
import { icon, planetSlot, toast } from './components'
import { ORBIT_ROMAN, homeworldCodeOf, homeworldLabelOf } from '@/logic/homeworld'

function projectPoints(points: Array<[number, number]>, width: number, height: number, pad: number) {
  const xs = points.map(point => point[0])
  const ys = points.map(point => point[1])
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const spanX = Math.max(1, maxX - minX)
  const spanY = Math.max(1, maxY - minY)
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY)
  const offsetX = (width - spanX * scale) / 2
  const offsetY = (height - spanY * scale) / 2
  return {
    x: (value: number) => offsetX + (value - minX) * scale,
    y: (value: number) => offsetY + (value - minY) * scale
  }
}

function projectFill(
  points: Array<[number, number]>,
  width: number,
  height: number,
  padX: number,
  padY: number
) {
  const xs = points.map(point => point[0])
  const ys = points.map(point => point[1])
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const scaleX = (width - padX * 2) / Math.max(1, maxX - minX)
  const scaleY = (height - padY * 2) / Math.max(1, maxY - minY)
  return {
    x: (value: number) => padX + (value - minX) * scaleX,
    y: (value: number) => padY + (value - minY) * scaleY
  }
}

function regionMapSvg(regionId: number) {
  const project = projectPoints(
    HOMEWORLD_REGIONS.map(item => [item.center.x, item.center.y] as [number, number]),
    300,
    300,
    34
  )
  return `
    <svg class="hw-svg" viewBox="0 0 300 300" role="group" aria-label="第 1 周目星区分布">
      <line class="hw-grid" x1="0" y1="150" x2="300" y2="150"></line>
      <line class="hw-grid" x1="150" y1="0" x2="150" y2="300"></line>
      ${HOMEWORLD_REGIONS.map(item => {
        const x = project.x(item.center.x)
        const y = project.y(item.center.y)
        const on = item.region === regionId
        const anchor = x > 245 ? 'end' : x < 55 ? 'start' : 'middle'
        const labelX = anchor === 'end' ? -6 : anchor === 'start' ? 6 : 0
        return `
          <g class="hw-node ${on ? 'is-on' : ''}" data-region="${item.region}"
            transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" role="button" tabindex="0"
            aria-label="星区 ${item.region} ${escapeHTML(item.name)}">
            <title>${escapeHTML(item.name)} · ${item.systems.length} 恒星系</title>
            <circle class="hw-node-hit" r="24"></circle>
            <circle class="hw-node-halo" r="${on ? 27 : 17}"></circle>
            <circle class="hw-node-dot" r="${on ? 12 : 7}"></circle>
            <text class="hw-node-num" y="3.5">${String(item.region).padStart(2, '0')}</text>
            ${on ? `<text class="hw-node-label" x="${labelX}" y="34" text-anchor="${anchor}">${escapeHTML(item.name)}</text>` : ''}
          </g>
        `
      }).join('')}
    </svg>
  `
}

function systemMapSvg(regionId: number, selected: number) {
  const region = homeworldRegion(regionId)
  const project = projectFill(
    region.systems.map(item => [item.coords.x, item.coords.y] as [number, number]),
    640,
    420,
    34,
    34
  )
  return `
    <svg class="hw-svg is-system-map" viewBox="0 0 640 420" role="group" aria-label="${escapeHTML(
      region.name
    )} 恒星系分布">
      <line class="hw-grid" x1="0" y1="210" x2="640" y2="210"></line>
      <line class="hw-grid" x1="320" y1="0" x2="320" y2="420"></line>
      ${region.systems
        .map(item => {
          const x = project.x(item.coords.x)
          const y = project.y(item.coords.y)
          const on = item.index === selected
          const anchor = x > 560 ? 'end' : x < 80 ? 'start' : 'middle'
          const labelX = anchor === 'end' ? -8 : anchor === 'start' ? 8 : 0
          return `
            <g class="hw-node is-sys ${on ? 'is-on' : ''} is-d${item.danger}" data-system="${item.index}"
              transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" role="button" tabindex="0"
              aria-label="恒星系 ${item.index} ${escapeHTML(item.name)}">
              <title>${escapeHTML(item.name)} · ${STAR_CLASS_CN[item.starClass] ?? item.starClass} · 危险 ${item.danger}</title>
              <circle class="hw-node-hit" r="16"></circle>
              <circle class="hw-node-halo" r="${on ? 19 : 11}"></circle>
              <circle class="hw-node-dot" r="${on ? 7 : 4}"></circle>
              ${on ? `<text class="hw-node-label" x="${labelX}" y="31" text-anchor="${anchor}">${escapeHTML(item.name)}</text>` : ''}
            </g>
          `
        })
        .join('')}
    </svg>
  `
}

function systemReadout(regionId: number, systemIndex: number) {
  const system = homeworldRegion(regionId).systems.find(item => item.index === systemIndex)!
  return `
    <div class="hw-readout-top">
      <span class="hw-readout-code">S-${String(system.index).padStart(2, '0')}</span>
      <b>${escapeHTML(system.name)}</b>
      <em>${STAR_CLASS_CN[system.starClass] ?? system.starClass}</em>
    </div>
    <dl class="hw-readout-list">
      <div><dt>经济</dt><dd>${ECONOMY_CN[system.economy] ?? system.economy}</dd></div>
      <div><dt>繁荣</dt><dd>${['I', 'II', 'III'][system.wealth - 1] ?? system.wealth}</dd></div>
      <div><dt>危险</dt><dd class="is-d${system.danger}">${system.danger === 1 ? '低' : system.danger === 2 ? '中' : '高'}</dd></div>
      <div><dt>空间站</dt><dd>${system.hasStation ? '有' : '无'}</dd></div>
      <div class="is-wide"><dt>坐标</dt><dd>${system.coords.x.toFixed(0)} / ${system.coords.y.toFixed(0)}</dd></div>
      <div><dt>轨道</dt><dd>10 条</dd></div>
    </dl>
    <p class="hw-readout-note">该恒星系内的行星地貌由星图种子推导，无法在此改写。</p>
  `
}

const MODE_COPY: Record<string, { eyebrow: string; title: string; desc: string; confirm: string }> = {
  solo: {
    eyebrow: 'SOLO BIRTH · 单机出生',
    title: '选择你的<em>母星</em>',
    desc: '这是单机新档的第一颗行星。坐标一经确认即写入本地档案；已有存档会直接载入，不会重新出生。',
    confirm: '确认母星并开始'
  },
  universe: {
    eyebrow: 'UNIVERSE BIRTH · 联机出生',
    title: '为这次跃迁<em>选定坐标</em>',
    desc: '宇宙已经确定，现在选择你在该宇宙的第一颗行星。确认前会实时检查该轨道是否已被占用。',
    confirm: '校验并跃迁'
  },
  edit: {
    eyebrow: 'HOMEWORLD ARCHIVE · 母星档案',
    title: '改选<em>母星坐标</em>',
    desc: '坐标写入当前档案。已建立殖民地的宇宙不会被搬迁，本坐标只影响尚未出生的目的地。',
    confirm: '保存坐标'
  }
}

export function createHomeworld(ctx: any, opts: any = {}) {
  const mode = opts.mode === 'universe' || opts.mode === 'edit' ? opts.mode : 'solo'
  const copy = MODE_COPY[mode]!
  const draft = normalizeHomeworld(opts.initial) || defaultHomeworld()
  let busy = false
  let error = ''

  const el: any = document.createElement('section')
  el.className = 'view hw-view'
  el.innerHTML = `
    <div class="hw-shell">
      <header class="hw-scene-head">
        <button class="text-btn hw-back" type="button" data-back>${icon('back', 12)} 返回</button>
        <div class="hw-scene-title">
          <div class="eyebrow">${copy.eyebrow}</div>
          <h1>${copy.title}</h1>
          <p>${copy.desc}</p>
        </div>
        <div class="hw-scene-meta">
          <div><span>目的地</span><b>${escapeHTML(opts.destination || (mode === 'universe' ? opts.universe?.name || '起源宇宙' : '本地单机'))}</b></div>
          <div><span>周目</span><b>CYCLE 01</b></div>
          <div><span>星图</span><b>16 × 64 × 10</b></div>
        </div>
      </header>
      <div class="hw-scene-body" data-body></div>
      <footer class="hw-scene-foot">
        <div class="hw-foot-note">${icon('info', 12)} <span data-foot-note>选择后立即写入档案；联机模式会先校验轨道占用。</span></div>
        <button class="btn btn-ghost btn-sm" type="button" data-cancel>取消</button>
        <button class="btn btn-amber btn-sm" type="button" data-confirm>${copy.confirm} ${icon('arrow', 12)}</button>
      </footer>
    </div>
  `

  const body = el.querySelector('[data-body]')
  const confirmBtn = el.querySelector('[data-confirm]')
  const footNote = el.querySelector('[data-foot-note]')

  function setHomeworldAt(galaxy: number, system: number, orbit: number) {
    const profile = orbitProfile(galaxy, system, orbit)
    draft.galaxy = galaxy
    draft.system = system
    draft.orbit = orbit
    draft.planet = profile.biome
    draft.label = homeworldLabelOf({ galaxy, system, orbit, planetType: profile.biome })
    ctx.world.setAuthPlanet(profile.biome)
  }

  function content() {
    const info = homeworldInfo(draft)
    const orbits = Array.from({ length: 10 }, (_: any, i: number) => i + 1)
    return `
      <div class="hw-toolbar">
        <div class="hw-copy">当前坐标 <b>${escapeHTML(info.name)}</b> · ${escapeHTML(info.code)}</div>
        <button class="btn-shuffle" type="button" data-random>${icon('shuffle', 12)} 随机生成</button>
      </div>
      ${error ? `<div class="hw-scene-error">${icon('alert', 14)}<div><b>无法使用该坐标</b><span>${escapeHTML(error)}</span></div></div>` : ''}

      <div class="hw-label"><b>星区</b> SECTOR <span>第 1 周目 · 16 区</span></div>
      <div class="hw-region-row">
        <div class="hw-map is-regions">${regionMapSvg(info.galaxy.region)}</div>
        <div class="hw-region-list">
          ${HOMEWORLD_REGIONS.map(
            item => `
            <button class="hw-region ${item.region === info.galaxy.region ? 'is-on' : ''}" type="button" data-region="${item.region}">
              <span>${String(item.region).padStart(2, '0')}</span>
              <b>${escapeHTML(item.name)}</b>
              <em>${item.dangerCounts.low}<i>低危</i></em>
            </button>
          `
          ).join('')}
        </div>
      </div>

      <div class="hw-label"><b>恒星系</b> SYSTEM <span>${escapeHTML(info.galaxy.name)} · 64 系</span></div>
      <div class="hw-system-row">
        <div class="hw-map is-systems">${systemMapSvg(info.galaxy.region, info.system.index)}</div>
        <aside class="hw-readout">${systemReadout(info.galaxy.region, info.system.index)}</aside>
      </div>

      <div class="hw-label"><b>母星轨道</b> ORBIT <span>地貌与规模由轨道种子推导</span></div>
      <div class="hw-orbit-grid">
        ${orbits
          .map(orbit => {
            const profile = orbitProfile(info.galaxy.region, info.system.index, orbit)
            const biome = BIOME_META[profile.biome]
            const on = draft.orbit === orbit
            return `
              <button class="hw-orbit ${on ? 'is-on' : ''}" type="button" data-orbit="${orbit}"
                title="第 ${orbit} 轨道 · ${biome.name} · ${SIZE_CN[profile.sizeClass]} · ${HAZARD_CN[profile.hazard]} · ${RESOURCE_BIAS_CN[profile.resourceBias]}">
                <span class="hw-orbit-idx">${ORBIT_ROMAN[orbit - 1]}</span>
                <span class="hw-orbit-copy">
                  <b>${biome.name}<span>${biome.en}</span></b>
                  <em>${SIZE_CN[profile.sizeClass]}·${HAZARD_CN[profile.hazard]}·${RESOURCE_BIAS_CN[profile.resourceBias]}</em>
                </span>
              </button>
            `
          })
          .join('')}
      </div>

      <div class="planet-detail hw-detail">
        ${planetSlot(info.sceneType, 56)}
        <div class="pd-main">
          <b>${info.planet.name} · ${info.planet.en}</b>
          <p>${info.planet.desc}</p>
          <div class="pd-mods">
            <i>规模 ${SIZE_CN[info.profile.sizeClass]}</i>
            <i class="${info.profile.hazard === 'none' ? 'up' : 'down'}">灾害 ${HAZARD_CN[info.profile.hazard]}</i>
            <i>${RESOURCE_BIAS_CN[info.profile.resourceBias]}倾向</i>
            <i>轨道距离 ${info.profile.orbitDistance}</i>
          </div>
        </div>
        <div class="pd-tags">
          ${info.planet.tags.map((tag: string) => `<span class="chip">${tag}</span>`).join('')}
          <span class="chip is-on">${escapeHTML(info.system.name)}</span>
          <span class="chip is-cool">${escapeHTML(info.galaxy.name)}</span>
        </div>
      </div>
    `
  }

  function bindNode(node: any, action: () => void) {
    node.addEventListener('click', action)
    node.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      action()
    })
  }

  function bind() {
    body.querySelectorAll('[data-region]').forEach((node: any) => {
      bindNode(node, () => {
        const region = homeworldRegion(Number(node.dataset.region))
        const system = region.systems.find(item => item.index === draft.system) ?? region.systems[0]!
        ctx.audio.click()
        setHomeworldAt(region.region, system.index, draft.orbit)
        render()
      })
    })
    body.querySelectorAll('[data-system]').forEach((node: any) => {
      bindNode(node, () => {
        ctx.audio.click()
        setHomeworldAt(draft.galaxy, Number(node.dataset.system), draft.orbit)
        render()
      })
    })
    body.querySelectorAll('[data-orbit]').forEach((node: any) => {
      node.addEventListener('click', () => {
        ctx.audio.click()
        setHomeworldAt(draft.galaxy, draft.system, Number(node.dataset.orbit))
        render()
      })
    })
    body.querySelector('[data-random]')?.addEventListener('click', () => {
      ctx.audio.click()
      const picked = randomHomeworld()
      setHomeworldAt(picked.galaxy, picked.system, picked.orbit)
      error = ''
      render()
    })
  }

  function render() {
    const y = el.scrollTop
    body.innerHTML = content()
    bind()
    el.scrollTop = y
    confirmBtn.disabled = busy
    confirmBtn.innerHTML = busy
      ? `${icon('refresh', 14)} 正在校验`
      : `${copy.confirm} ${icon('arrow', 12)}`
  }

  function cancel() {
    if (busy) return
    ctx.audio.click()
    if (opts.onCancel) {
      opts.onCancel()
      return
    }
    ctx.go(opts.returnTo || (mode === 'universe' ? 'universe' : 'hub'), { force: true, fast: true })
  }

  async function confirm() {
    if (busy) return
    if (!ctx.account?.id) {
      error = '当前没有可写入的指挥档案，请返回重新登录。'
      render()
      return
    }
    busy = true
    error = ''
    render()
    ctx.audio.open()
    try {
      const selection = toHomeworldSelection(draft)
      if (mode === 'universe' && opts.universe && ctx.bridge?.checkHomeworld) {
        const check = await ctx.bridge.checkHomeworld(opts.universe, selection)
        if (!check.ok) {
          const codes: Record<string, string> = {
            network: '无法连接该宇宙，暂不能校验轨道占用。',
            timeout: '轨道校验超时，请稍后重试。'
          }
          throw Object.assign(new Error(codes[check.error] || '轨道校验失败，请稍后重试。'), { code: check.error })
        }
        if (!check.valid) throw Object.assign(new Error('该坐标不在当前周目的星图内。'), { code: 'homeworld_invalid' })
        if (check.occupied) {
          throw Object.assign(new Error('该轨道已被其他指挥官占用，请换一个恒星系或轨道。'), {
            code: 'homeworld_occupied'
          })
        }
      }
      const homeworld = normalizeHomeworld(selection)
      if (!homeworld) throw Object.assign(new Error('母星坐标无效。'), { code: 'homeworld_invalid' })
      const updated = updateAccount(ctx.account.id, { homeworld })
      if (!updated) throw new Error('档案写入失败，请返回重试。')
      ctx.account = updated
      if (opts.onConfirm) {
        const result = await opts.onConfirm(updated)
        if (result === false) throw new Error('未能进入目的地，请重试。')
      } else {
        toast({
          title: '母星坐标已写入',
          kicker: 'HOMEWORLD SAVED',
          desc: `${homeworldInfo(homeworld).name} · ${homeworldCodeOf(homeworld)}`,
          tone: 'cool',
          icon: 'orbit'
        })
        ctx.go(opts.returnTo || 'universe', { force: true, fast: true })
      }
    } catch (err) {
      error = String((err as any)?.message || err || '操作失败，请重试。')
      ctx.audio.error()
      busy = false
      render()
      toast({
        title: '出生坐标未确认',
        kicker: 'COORDINATE REJECTED',
        desc: error,
        tone: 'red',
        icon: 'alert',
        duration: 6400
      })
      return
    }
    busy = false
    render()
  }

  el.querySelector('[data-back]').addEventListener('click', cancel)
  el.querySelector('[data-cancel]').addEventListener('click', cancel)
  confirmBtn.addEventListener('click', confirm)

  footNote.textContent =
    mode === 'universe'
      ? '确认前会向该宇宙查询该轨道的占用状态。'
      : mode === 'solo'
        ? '单机新档会在此坐标建立第一颗行星。'
        : '只改写档案坐标，不搬迁已有殖民地。'

  ctx.world.setAuthPlanet(draft.planet)
  render()

  return {
    el,
    destroy() {}
  }
}
