/* ============================================================
   app · scene router, boot, hud, warp
   ============================================================ */

import { World } from '../engine/world'
import { audio } from '../audio'
import { SCENE_LABELS, UNIVERSES } from '../data'
import {
  ARRIVAL_RELOGIN_KEY,
  accountSession,
  formatClock,
  getSaves,
  getSettings,
  loadStore,
  logout,
  resetStore,
  setSettings
} from '../state'
import { setRuntime } from '../runtime'
import { setDomRoot } from '../dom'
import { createBrand } from './brand'
import { createAuth } from './auth'
import { createCandidates } from './candidates'
import { createHub } from './hub'
import { createUniverse } from './universe'
import { createArchive } from './archive'
import { createPreview } from './preview'
import { openLegal, openSaves, openSettings, openTerms } from './overlays'
import { icon, orbitMark, toast, wait, hydrateAvatars, hydratePlanets } from './components'

const FACTORIES: Record<string, any> = {
  brand: createBrand,
  auth: createAuth,
  candidates: createCandidates,
  hub: createHub,
  universe: createUniverse,
  archive: createArchive,
  preview: createPreview
}

let root: any = null
let bodyEl: any = null
let app: any = null
let bootEl: any = null
let bootFill: any = null
let bootPct: any = null
let bootStatus: any = null
let hudEl: any = null
let canvas: any = null

let world: any = null
let current: any = null
let currentScene: any = null
let navLock = false
let bootTimer: any = null
let clockTimer: any = null
let bridge: any = null
const disposers: Array<() => void> = []
let params = new URLSearchParams()

const nullWorld = {
  director: {
    static: true,
    reduced: true,
    moveTo: async () => {},
    playWarp: async () => {},
    setParallax: () => {},
    setAnchor: () => {}
  },
  events: { setFrequency: () => {} },
  labelPoints: {},
  fps: 0,
  setAuthPlanet: () => {},
  setHomeworld: () => {},
  setScene: () => {},
  setAuthPanelRect: () => {},
  setUniverseFocus: () => {},
  addFrameHook: () => () => {},
  project: () => ({ x: 0, y: 0, visible: false }),
  spawnEvent: () => null,
  applyQuality: () => {},
  start: () => {}
}

let logo = ''

function bootWorld() {
  try {
    world = new World(canvas)
    world.start()
  } catch (err) {
    console.warn('[arrival] WebGL unavailable, running without 3D stage.', err)
    bodyEl?.classList.add('no-webgl')
    world = nullWorld
  }
  if (world !== nullWorld) {
    world.onEvent = (ev: any) => {
      emitEvent(ev)
      toast({
        title: ev.title,
        kicker: `DEEP SPACE EVENT · ${String(ev.type).toUpperCase()}`,
        desc: ev.desc,
        tone: ev.tone || '',
        icon: ev.icon || 'spark',
        duration: 8600
      })
    }
  }
  if (params.get('quality')) {
    setSettings({ quality: params.get('quality') })
  }
  if (world !== nullWorld) {
    world.applyQuality(getSettings().quality)
    world.events.setFrequency(getSettings().events)
    world.director.static = params.get('static') === '1' || getSettings().motion === 'static'
    world.director.reduced = getSettings().motion !== 'full'
  }
}

/* ---------- event bus ---------- */

const eventSubs = new Set<(ev: any) => void>()

function emitEvent(ev: any) {
  for (const fn of [...eventSubs]) {
    try {
      fn(ev)
    } catch (err) {
      console.warn(err)
    }
  }
}

function subscribeEvents(fn: any) {
  eventSubs.add(fn)
  return () => eventSubs.delete(fn)
}

/* ---------- ctx ---------- */

const ctx: any = {
  world,
  audio,
  logo,
  account: accountSession(),
  draft: null,
  voyage: null,
  bridge: null,
  go,
  startVoyage,
  waitForNavReady,
  completeAuth,
  setAccount: (a: any) => {
    ctx.account = a
  },
  openSettings: () => openSettings(ctx),
  openSaves: (account: any) => openSaves(ctx, account || ctx.account),
  openTerms,
  openLegal,
  subscribeEvents,
  applyMotion,
  refreshHud
}

/* ---------- mount ---------- */

function mount(scene: any, opts: any = {}) {
  const factory = FACTORIES[scene] || createBrand
  const previous = current
  if (current) current.destroy?.()
  let inst: any
  try {
    inst = factory(ctx, opts)
  } catch (err) {
    console.error('[arrival] failed to mount scene', scene, err)
    inst = {
      el: Object.assign(document.createElement('section'), {
        className: 'view',
        innerHTML: `<div style="position:absolute;inset:0;display:grid;place-items:center;color:var(--ink-2);font:12px/1.8 var(--font-m);text-align:center">场景加载失败<br><span style="color:var(--ink-4)">${String((err as any).message || err)}</span></div>`
      })
    }
  }
  current = inst
  currentScene = scene
  inst.el.removeAttribute('aria-hidden')
  inst.el.inert = false
  if (previous && opts.transition) {
    // 旧场景保留一小段退场 ghost，新场景叠在上方，避免 replaceChildren 硬切。
    app.appendChild(inst.el)
  } else {
    app.replaceChildren(inst.el)
  }
  if (bodyEl) bodyEl.dataset.scene = scene
  if (world !== nullWorld) {
    world.setScene(scene)
  }
  hydrateAvatars(inst.el)
  hydratePlanets(inst.el)
  void inst.el.offsetWidth
  if (opts.reveal !== false) requestAnimationFrame(() => inst.el.classList.add('is-live'))
  refreshHud()
}

/* ---------- router ---------- */

/**
 * 界面场景 → 相机机位。
 *
 * 星图类页面没有独立机位，直接复用引擎已经建好的星区/系统/轨道机位；
 * 两侧各自维护一套坐标只会让“新增页面”再次漏配机位。
 */
const CAMERA_ANCHOR: Record<string, string> = {
  candidates: 'sector'
}

/** 相机转场失败（含机位缺失的同步抛错）不能拦住页面切换。 */
function cameraMove(scene: string, opts: any): Promise<void> {
  if (world === nullWorld) return Promise.resolve()
  const anchor = CAMERA_ANCHOR[scene] || scene
  try {
    return Promise.resolve(world.director.moveTo(anchor, { duration: opts.fast ? 1.15 : undefined })).catch(
      (err: any) => {
        console.warn('[arrival] camera move interrupted', scene, err)
      }
    )
  } catch (err) {
    console.warn('[arrival] camera anchor missing', scene, anchor, err)
    return Promise.resolve()
  }
}

async function go(scene: any, opts: any = {}) {
  if (!FACTORIES[scene]) return false
  if (currentScene === scene && !opts.force) return true
  // 新场景在相机移动结束前就已经可交互；此时点击入口不能静默丢弃。
  // 等到当前转场释放 navLock 后再进入，避免“点了没反应”。
  if (navLock && !opts.force) {
    const ready = await waitForNavReady()
    // 转场超时说明上一次导航没有收尾。这里强行接管，否则整个入口页会永久失去响应。
    if (!ready) console.warn('[arrival] navigation lock timed out, taking over', scene)
  }
  navLock = true
  try {
    if (opts.delay) await wait(opts.delay)
    const previous = current
    if (previous) {
      previous.el.classList.add('is-leaving')
      previous.el.style.pointerEvents = 'none'
      previous.el.setAttribute('aria-hidden', 'true')
      previous.el.inert = true
    }
    const move = cameraMove(scene, opts)
    mount(scene, { ...opts, reveal: false, transition: true })
    const next = current
    if (next) {
      next.el.classList.add('is-entering')
      void next.el.offsetWidth
      await wait(opts.fast ? 40 : 90)
      next.el.classList.add('is-live')
      window.setTimeout(() => next.el?.classList.remove('is-entering'), 1400)
    }
    await Promise.all([move, wait(opts.fast ? 760 : 1100)])
    if (next) {
      next.el.classList.add('is-live')
      next.el.classList.remove('is-entering')
    }
    if (previous?.el?.isConnected) previous.el.remove()
    return true
  } finally {
    // 任何异常都必须释放导航锁，否则后续所有入口都会静默失效。
    navLock = false
  }
}

/**
 * 等待场景相机/入场时间轴结束。宇宙页在相机移动完成前就会展示，
 * 用户此时点击跃迁时 startVoyage 不能静默返回，否则按钮会一直停在
 * “正在建立光链路”，没有任何跃迁或错误反馈。
 */
async function waitForNavReady(timeoutMs = 6000): Promise<boolean> {
  const started = Date.now()
  while (navLock && Date.now() - started < timeoutMs) {
    await wait(60)
  }
  return !navLock
}

/* ---------- warp ---------- */

function warpLabel(voyage: any) {
  if (voyage.mode === 'multi') {
    return `跃迁至 ${voyage.universe?.name || '起源'} · ${voyage.universe?.code || 'ORIGIN-01'}`
  }
  if (voyage.save === null) return '新建本地存档'
  return `载入 ${voyage.save?.name || '本地存档'}`
}

function showWarpHud(voyage: any) {
  const el: any = document.createElement('div')
  el.className = 'warp-hud'
  el.innerHTML = `
    <div class="warp-hud-inner">
      <div class="warp-kicker">FTL-09 / JUMP SEQUENCE</div>
      <h2>正在穿越光链路</h2>
      <p>${voyage.mode === 'multi' ? '共享宇宙 · 服务器世界' : '单人远征 · 本地存档'} · ${warpLabel(voyage)}</p>
      <div class="warp-bar"><i></i></div>
      <div class="warp-meta"><span>CHARGING</span><span>520 AU/S</span><span>ALIGNING</span></div>
    </div>
  `
  if (!bodyEl) return el
  bodyEl.appendChild(el)
  requestAnimationFrame(() => el.classList.add('is-on'))
  return el
}

/** 跃迁动画只是表现层：机位缺失或动画抛错都不能拦住进入游戏。 */
function warpAnimation(): Promise<void> {
  if (world === nullWorld) return Promise.resolve()
  try {
    return Promise.resolve(world.director.playWarp('preview', { duration: 3.2 })).catch((err: any) => {
      console.warn('[arrival] warp animation failed', err)
    })
  } catch (err) {
    console.warn('[arrival] warp anchor missing', err)
    return Promise.resolve()
  }
}

async function enterHost(voyage: any) {
  if (!ctx.bridge?.enterGame) {
    mount('preview', { ...voyage, reveal: true })
    return
  }
  const diagnostics = window.factoryDiagnostics
  diagnostics?.record(voyage.mode === 'single' ? '开始载入单机存档' : '开始进入联机游戏')
  try {
    await ctx.bridge.enterGame(voyage, ctx.account)
    diagnostics?.record('已进入游戏')
  } catch (error) {
    const name = error instanceof Error ? error.name : ''
    const errorKind = /^(TypeError|ReferenceError|RangeError|SyntaxError|SecurityError|QuotaExceededError|InvalidStateError)$/.test(name) ? name : 'Error'
    diagnostics?.record('进入游戏失败', errorKind)
    diagnostics?.show()
    throw error
  }
}

async function startVoyage(voyage: any): Promise<boolean> {  // 甲板/宇宙页可能在相机转场完成前就接受点击。先等转场结束，
  // 而不是直接 return，否则按钮会停在“正在建立光链路”且没有任何反馈。
  if (navLock) {
    const ready = await waitForNavReady()
    // 超时说明上一次转场没有收尾；强行接管，避免跃迁入口永久失效。
    if (!ready) console.warn('[arrival] navigation lock timed out, taking over voyage')
  }
  navLock = true
  ctx.voyage = voyage
  const instant = world === nullWorld || world.director.reduced || world.director.static
  if (instant) {
    try {
      await enterHost(voyage)
      return true
    } catch (err) {
      console.error('[arrival] failed to enter game', err)
      toast({
        title: '无法载入游戏',
        kicker: 'HOST LINK FAILED',
        desc: String((err as any)?.message || err || '未知错误'),
        tone: 'red',
        icon: 'alert',
        duration: 6200
      })
      return false
    } finally {
      navLock = false
    }
  }

  audio.warp()
  const hud = showWarpHud(voyage)
  const previous = current
  if (previous) {
    previous.el.style.pointerEvents = 'none'
    previous.el.style.transition = 'opacity 1.4s ease'
    previous.el.style.opacity = '0'
  }
  let warpTimer: ReturnType<typeof setTimeout> | undefined
  try {
    const deadline = new Promise<void>(resolve => {
      warpTimer = setTimeout(() => {
        window.factoryDiagnostics?.record('跃迁动画超时，继续载入游戏')
        resolve()
      }, 8000)
    })
    await Promise.race([warpAnimation(), deadline])
    clearTimeout(warpTimer)
    await enterHost(voyage)
    return true
  } catch (err) {
    console.error('[arrival] warp failed', err)
    toast({
      title: '跃迁失败',
      kicker: 'FTL LINK FAILED',
      desc: String((err as any)?.message || err || '未知错误'),
      tone: 'red',
      icon: 'alert',
      duration: 6200
    })
    if (previous) {
      previous.el.style.pointerEvents = ''
      previous.el.style.opacity = ''
    }
    return false
  } finally {
    clearTimeout(warpTimer)
    hud.classList.add('is-out')
    setTimeout(() => hud.remove(), 500)
    navLock = false
  }
}

/* ---------- auth ---------- */

function completeAuth(account: any) {
  ctx.account = account
  ctx.bridge?.accountAuthenticated?.(account)
  go('hub', { fast: true }).then(() => {
    toast({
      title: `欢迎抵达，${account.profile?.displayName || account.callsign}`,
      kicker: 'ARRIVAL CONFIRMED',
      desc: '指挥档案已建立。选择单机或宇宙后，再确定你的出生坐标。',
      tone: 'green',
      icon: 'check',
      duration: 6800
    })
  })
}

/* ---------- motion / hud ---------- */

function applyMotion(mode: any) {
  if (world !== nullWorld) {
    world.director.reduced = mode !== 'full'
    world.director.static = mode === 'static'
  }
  if (bodyEl) bodyEl.dataset.motion = mode === 'reduced' ? 'reduced' : mode === 'static' ? 'reduced' : 'full'
}

function buildHud() {
  if (!hudEl) return
  hudEl.removeAttribute('aria-hidden')
  hudEl.innerHTML = `
    <div class="hud-left">
      <div class="hud-id">${orbitMark(18)}<b>FACTORIO VUE TS</b></div>
      <div class="hud-scene"><i></i><span data-scene-label>FIRST CONTACT</span></div>
    </div>
    <div class="hud-right">
      <span class="hud-clock" data-hud-clock>--:--:--</span>
      <span class="hud-fps" data-hud-fps>60 FPS</span>
      <button class="hud-btn" type="button" data-hud-sound aria-label="音效">${icon('volume', 14)}</button>
      <button class="hud-btn" type="button" data-hud-settings aria-label="设置">${icon('settings', 14)}</button>
      <button class="hud-btn" type="button" data-hud-full aria-label="全屏">${icon('monitor', 14)}</button>
    </div>
  `
  hudEl.querySelector('[data-hud-settings]').addEventListener('click', () => openSettings(ctx))
  hudEl.querySelector('[data-hud-full]').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      toast({ title: '当前浏览器不支持全屏', kicker: 'DISPLAY', tone: 'red', icon: 'alert', duration: 3200 })
    }
  })
  hudEl.querySelector('[data-hud-sound]').addEventListener('click', () => {
    const on = !getSettings().sound
    setSettings({ sound: on })
    audio.setEnabled(on)
    refreshHud()
    if (on) audio.click()
  })
  refreshHud()
}

function refreshHud() {
  if (!hudEl) return
  const label = hudEl.querySelector('[data-scene-label]')
  if (label) label.textContent = (SCENE_LABELS as Record<string, string>)[currentScene] || 'ARRIVAL PROTOCOL'
  const sound = getSettings().sound
  const btn = hudEl.querySelector('[data-hud-sound]')
  if (btn) {
    btn.innerHTML = icon(sound ? 'volume' : 'mute', 14)
    btn.classList.toggle('is-off', !sound)
  }
  const fpsEl = hudEl.querySelector('[data-hud-fps]')
  if (fpsEl) {
    fpsEl.textContent = getSettings().fps ? `${world?.fps || 0} FPS` : ''
    fpsEl.style.display = getSettings().fps ? '' : 'none'
  }
}

/* ---------- pointer ---------- */

function onPointerMove(e: any) {
  const nx = (e.clientX / window.innerWidth - 0.5) * 2
  const ny = (e.clientY / window.innerHeight - 0.5) * 2
  if (world !== nullWorld) world.director.setParallax(nx, -ny)
  bodyEl?.classList.add('has-pointer')
  const light = root?.querySelector('#cursor-light')
  if (light) light.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`
}

/* ---------- boot ---------- */

async function runBoot() {
  const steps = [
    [12, '校准深空阵列'],
    [31, '载入程序化星图'],
    [54, '编译行星着色器'],
    [74, '建立本地档案'],
    [91, '同步抵达协议']
  ]
  for (const [pct, text] of steps) {
    if (bootFill) bootFill.style.width = `${pct}%`
    if (bootPct) bootPct.textContent = String(pct).padStart(2, '0')
    if (bootStatus) bootStatus.textContent = text
    await wait(220)
  }
  await new Promise((r: any) => requestAnimationFrame(() => requestAnimationFrame(r)))
  if (bootFill) bootFill.style.width = '100%'
  if (bootPct) bootPct.textContent = '100'
  if (bootStatus) bootStatus.textContent = '光链路已建立'
  await wait(260)
  bootEl?.classList.add('is-done')
  current?.el.classList.add('is-live')
  bootTimer = setTimeout(() => bootEl?.remove(), 1200)
  window.factoryDiagnostics?.record('抵达界面已就绪')
  window.factoryDiagnostics?.done()
}

/* ---------- init ---------- */

async function init(hostRoot: any, hostBridge: any) {
  root = hostRoot
  bridge = hostBridge || null
  setRuntime(bridge)
  setDomRoot(root)
  bodyEl = root.querySelector('.arrival-body')
  app = root.querySelector('#app')
  bootEl = root.querySelector('#boot')
  bootFill = bootEl?.querySelector('.boot-fill')
  bootPct = root.querySelector('#boot-pct')
  bootStatus = root.querySelector('#boot-status')
  hudEl = root.querySelector('#hud')
  canvas = root.querySelector('#stage')

  const search = new URLSearchParams(location.search)
  params = import.meta.env?.DEV ? search : new URLSearchParams()
  if (params.get('reset') === '1' && import.meta.env?.DEV) resetStore()
  loadStore()
  ctx.account = accountSession()

  let relogin: any = null
  try {
    const raw = sessionStorage.getItem(ARRIVAL_RELOGIN_KEY)
    if (raw) {
      relogin = JSON.parse(raw)
      sessionStorage.removeItem(ARRIVAL_RELOGIN_KEY)
    }
  } catch {
    relogin = null
  }
  if (relogin) {
    logout()
    ctx.account = null
  }

  bootWorld()
  ctx.world = world
  ctx.bridge = bridge
  ctx.logo = root.querySelector('.boot-mark img')?.getAttribute('src') || ''
  if (ctx.account) bridge?.accountAuthenticated?.(ctx.account)

  bridge?.applySettings?.(getSettings())
  if (bodyEl) {
    bodyEl.dataset.motion = getSettings().motion
    bodyEl.dataset.events = getSettings().events
    bodyEl.dataset.fps = getSettings().fps ? 'on' : 'off'
    bodyEl.dataset.quality = getSettings().quality
  }

  buildHud()
  applyMotion(getSettings().motion)

  let initial = relogin ? 'auth' : params.get('scene') || (ctx.account ? 'hub' : 'brand')
  if (!FACTORIES[initial]) initial = 'brand'
  if (['hub', 'universe', 'preview'].includes(initial) && !ctx.account) initial = 'brand'

  let opts: any = {}
  if (initial === 'auth') {
    opts = relogin
      ? { mode: 'login', identifier: relogin.identifier || '', relogin: true }
      : {
          mode: params.get('mode') === 'login' ? 'login' : params.get('mode') === 'register' ? 'register' : undefined,
          step: Number(params.get('step')) || 0
        }
  }
  if (initial === 'preview') {
    const saves = ctx.account ? getSaves(ctx.account.id) : []
    opts = {
      mode: params.get('mode') === 'multi' ? 'multi' : 'single',
      save: saves.find((save: any) => save.locked !== true),
      universe: UNIVERSES[0]
    }
    ctx.voyage = { mode: opts.mode, save: opts.save, universe: opts.universe }
  }

  if (world !== nullWorld) {
    world.director.setAnchor(initial, { instant: true })
    if (initial === 'universe') world.setUniverseFocus(0)
    if (initial === 'preview' && ctx.account) world.setHomeworld(ctx.account.homeworld)
  }

  mount(initial, { ...opts, reveal: false })

  if (relogin) {
    setTimeout(() => {
      toast({
        title: '模组已同步',
        kicker: 'CONTENT REGISTRY UPDATED',
        desc: '页面已重新装配。请重新验证通行密钥，然后再次选择宇宙。',
        tone: 'green',
        icon: 'check',
        duration: 7600
      })
    }, 700)
  }

  const clock = () => {
    const el = hudEl?.querySelector('[data-hud-clock]')
    if (el) el.textContent = formatClock(new Date())
    const f = hudEl?.querySelector('[data-hud-fps]')
    if (f && getSettings().fps) f.textContent = `${world?.fps || 0} FPS`
  }
  clock()
  clockTimer = setInterval(clock, 1000)

  audio.setEnabled(getSettings().sound)
  const unlockAudio = () => audio.init()
  window.addEventListener('pointerdown', unlockAudio, { once: true })
  disposers.push(() => window.removeEventListener('pointerdown', unlockAudio))

  window.addEventListener('pointermove', onPointerMove, { passive: true })
  disposers.push(() => window.removeEventListener('pointermove', onPointerMove))

  void runBoot()

  const forced = params.get('event')
  if (forced) {
    bootTimer = setTimeout(() => {
      const e = world.spawnEvent(forced)
      if (!e) toast({ title: '未知事件类型', kicker: 'EVENT', desc: forced, tone: 'red', icon: 'alert' })
    }, 2200)
  }
}

export function startArrival(hostRoot: any, hostBridge: any) {
  return init(hostRoot, hostBridge)
}

export function stopArrival() {
  for (const dispose of disposers.splice(0)) {
    try {
      dispose()
    } catch {}
  }
  clearInterval(clockTimer)
  clearTimeout(bootTimer)
  if (current) current.destroy?.()
  current = null
  if (world && world !== nullWorld) world.dispose()
  world = null
  setRuntime(null)
  setDomRoot(null)
}
