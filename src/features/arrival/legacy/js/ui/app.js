/* ============================================================
   app · scene router, boot, hud, warp
   ============================================================ */

import { World } from '../engine/world.js';
import { audio } from '../audio.js';
import { SCENE_LABELS, UNIVERSES } from '../data.js';
import {
  accountSession,
  applySettings,
  formatClock,
  getSaves,
  getSettings,
  homeworldInfo,
  loadStore,
  logout,
  resetStore,
  setSettings,
} from '../state.js';
import { setRuntime } from '../runtime.js';
import { setDomRoot } from '../dom.js';
import { createBrand } from './brand.js';
import { createAuth } from './auth.js';
import { createHub } from './hub.js';
import { createUniverse } from './universe.js';
import { createPreview } from './preview.js';
import { openLegal, openSaves, openSettings, openTerms } from './overlays.js';
import { icon, orbitMark, toast, wait, hydrateAvatars, hydratePlanets } from './components.js';

const FACTORIES = {
  brand: createBrand,
  auth: createAuth,
  hub: createHub,
  universe: createUniverse,
  preview: createPreview,
};

let root = null;
let bodyEl = null;
let app = null;
let bootEl = null;
let bootFill = null;
let bootPct = null;
let bootStatus = null;
let hudEl = null;
let veil = null;
let canvas = null;

let world = null;
let current = null;
let currentScene = null;
let navLock = false;
let booted = false;
let bootTimer = null;
let clockTimer = null;
let bridge = null;
const disposers = [];
let params = new URLSearchParams();

const nullWorld = {
  director: {
    static: true,
    reduced: true,
    moveTo: async () => {},
    playWarp: async () => {},
    setParallax: () => {},
    setAnchor: () => {},
  },
  events: { setFrequency: () => {} },
  labelPoints: {},
  fps: 0,
  setAuthPlanet: () => {},
  setHomeworld: () => {},
  setScene: () => {},
  setUniverseFocus: () => {},
  addFrameHook: () => () => {},
  project: () => ({ x: 0, y: 0, visible: false }),
  spawnEvent: () => null,
  applyQuality: () => {},
  start: () => {},
};

let logo = '';

function bootWorld() {
  try {
    world = new World(canvas);
    world.start();
  } catch (err) {
    console.warn('[arrival] WebGL unavailable, running without 3D stage.', err);
    bodyEl?.classList.add('no-webgl');
    world = nullWorld;
  }
  if (world !== nullWorld) {
    world.onEvent = (ev) => {
      emitEvent(ev);
      toast({
        title: ev.title,
        kicker: `DEEP SPACE EVENT · ${String(ev.type).toUpperCase()}`,
        desc: ev.desc,
        tone: ev.tone || '',
        icon: ev.icon || 'spark',
        duration: 8600,
      });
    };
  }
  if (params.get('quality')) {
    setSettings({ quality: params.get('quality') });
  }
  if (world !== nullWorld) {
    world.applyQuality(getSettings().quality);
    world.events.setFrequency(getSettings().events);
    world.director.static = params.get('static') === '1' || getSettings().motion === 'static';
    world.director.reduced = getSettings().motion !== 'full';
  }
}

/* ---------- event bus ---------- */

const eventSubs = new Set();

function emitEvent(ev) {
  for (const fn of [...eventSubs]) {
    try {
      fn(ev);
    } catch (err) {
      console.warn(err);
    }
  }
}

function subscribeEvents(fn) {
  eventSubs.add(fn);
  return () => eventSubs.delete(fn);
}

/* ---------- ctx ---------- */

const ctx = {
  world,
  audio,
  logo,
  account: accountSession(),
  draft: null,
  voyage: null,
  bridge: null,
  go,
  startVoyage,
  completeAuth,
  setAccount: (a) => {
    ctx.account = a;
  },
  openSettings: () => openSettings(ctx),
  openSaves: (account) => openSaves(ctx, account || ctx.account),
  openTerms,
  openLegal,
  subscribeEvents,
  applyMotion,
  refreshHud,
};

/* ---------- mount ---------- */

function mount(scene, opts = {}) {
  const factory = FACTORIES[scene] || createBrand;
  if (current) current.destroy?.();
  let inst;
  try {
    inst = factory(ctx, opts);
  } catch (err) {
    console.error('[arrival] failed to mount scene', scene, err);
    inst = {
      el: Object.assign(document.createElement('section'), {
        className: 'view',
        innerHTML: `<div style="position:absolute;inset:0;display:grid;place-items:center;color:var(--ink-2);font:12px/1.8 var(--font-m);text-align:center">场景加载失败<br><span style="color:var(--ink-4)">${String(err.message || err)}</span></div>`,
      }),
    };
  }
  current = inst;
  currentScene = scene;
  app.replaceChildren(inst.el);
  if (bodyEl) bodyEl.dataset.scene = scene;
  if (world !== nullWorld) world.setScene(scene);
  hydrateAvatars(inst.el);
  hydratePlanets(inst.el);
  void inst.el.offsetWidth;
  if (opts.reveal !== false) requestAnimationFrame(() => inst.el.classList.add('is-live'));
  refreshHud();
}

/* ---------- router ---------- */

async function go(scene, opts = {}) {
  if (!FACTORIES[scene]) return;
  if (navLock && !opts.force) return;
  navLock = true;
  if (opts.delay) await wait(opts.delay);
  const previous = current;
  if (previous) {
    previous.el.style.pointerEvents = 'none';
    previous.el.style.transition = 'opacity .5s ease, transform .65s cubic-bezier(.16,1,.3,1)';
    previous.el.style.opacity = '0';
    previous.el.style.transform = 'translateY(10px)';
  }
  if (world !== nullWorld) world.director.moveTo(scene);
  await wait(opts.fast ? 180 : 400);
  mount(scene, opts);
  navLock = false;
}

/* ---------- warp ---------- */

function warpLabel(voyage) {
  if (voyage.mode === 'multi') {
    return `跃迁至 ${voyage.universe?.name || '起源'} · ${voyage.universe?.code || 'ORIGIN-01'}`;
  }
  return `载入 ${voyage.save?.name || '本地存档'}`;
}

function showWarpHud(voyage) {
  const el = document.createElement('div');
  el.className = 'warp-hud';
  el.innerHTML = `
    <div class="warp-hud-inner">
      <div class="warp-kicker">FTL-09 / JUMP SEQUENCE</div>
      <h2>正在穿越光链路</h2>
      <p>${voyage.mode === 'multi' ? '共享宇宙 · 服务器世界' : '单人远征 · 本地存档'} · ${warpLabel(voyage)}</p>
      <div class="warp-bar"><i></i></div>
      <div class="warp-meta"><span>CHARGING</span><span>520 AU/S</span><span>ALIGNING</span></div>
    </div>
  `;
  if (!bodyEl) return el;
  bodyEl.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-on'));
  return el;
}

async function enterHost(voyage) {
  if (!ctx.bridge?.enterGame) {
    mount('preview', { ...voyage, reveal: true });
    return;
  }
  await ctx.bridge.enterGame(voyage, ctx.account);
}

async function startVoyage(voyage) {
  if (navLock) return;
  navLock = true;
  ctx.voyage = voyage;
  const instant = world === nullWorld || world.director.reduced || world.director.static;
  if (instant) {
    try {
      await enterHost(voyage);
    } catch (err) {
      console.error('[arrival] failed to enter game', err);
      toast({
        title: '无法载入游戏',
        kicker: 'HOST LINK FAILED',
        desc: String(err?.message || err || '未知错误'),
        tone: 'red',
        icon: 'alert',
        duration: 6200,
      });
    } finally {
      navLock = false;
    }
    return;
  }

  audio.warp();
  const hud = showWarpHud(voyage);
  const previous = current;
  if (previous) {
    previous.el.style.pointerEvents = 'none';
    previous.el.style.transition = 'opacity 1.4s ease';
    previous.el.style.opacity = '0';
  }
  const p = world.director.playWarp('preview', { duration: 3.2 });
  try {
    await p;
    await enterHost(voyage);
  } catch (err) {
    console.error('[arrival] warp failed', err);
    toast({
      title: '跃迁失败',
      kicker: 'FTL LINK FAILED',
      desc: String(err?.message || err || '未知错误'),
      tone: 'red',
      icon: 'alert',
      duration: 6200,
    });
    if (previous) {
      previous.el.style.pointerEvents = '';
      previous.el.style.opacity = '';
    }
  } finally {
    hud.classList.add('is-out');
    setTimeout(() => hud.remove(), 500);
    navLock = false;
  }
}

/* ---------- auth ---------- */

function completeAuth(account) {
  ctx.account = account;
  ctx.bridge?.accountAuthenticated?.(account);
  const info = homeworldInfo(account.homeworld);
  go('hub', { fast: true }).then(() => {
    toast({
      title: `欢迎抵达，${account.profile?.displayName || account.callsign}`,
      kicker: 'ARRIVAL CONFIRMED',
      desc: `母星 ${info.name} · 光链路已建立`,
      tone: 'green',
      icon: 'check',
      duration: 6800,
    });
  });
}

/* ---------- motion / hud ---------- */

function applyMotion(mode) {
  if (world !== nullWorld) {
    world.director.reduced = mode !== 'full';
    world.director.static = mode === 'static';
  }
  if (bodyEl) bodyEl.dataset.motion = mode === 'reduced' ? 'reduced' : mode === 'static' ? 'reduced' : 'full';
}

function buildHud() {
  if (!hudEl) return;
  hudEl.removeAttribute('aria-hidden');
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
  `;
  hudEl.querySelector('[data-hud-settings]').addEventListener('click', () => openSettings(ctx));
  hudEl.querySelector('[data-hud-full]').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast({ title: '当前浏览器不支持全屏', kicker: 'DISPLAY', tone: 'red', icon: 'alert', duration: 3200 });
    }
  });
  hudEl.querySelector('[data-hud-sound]').addEventListener('click', () => {
    const on = !getSettings().sound;
    setSettings({ sound: on });
    audio.setEnabled(on);
    refreshHud();
    if (on) audio.click();
  });
  refreshHud();
}

function refreshHud() {
  if (!hudEl) return;
  const label = hudEl.querySelector('[data-scene-label]');
  if (label) label.textContent = SCENE_LABELS[currentScene] || 'ARRIVAL PROTOCOL';
  const sound = getSettings().sound;
  const btn = hudEl.querySelector('[data-hud-sound]');
  if (btn) {
    btn.innerHTML = icon(sound ? 'volume' : 'mute', 14);
    btn.classList.toggle('is-off', !sound);
  }
  const fpsEl = hudEl.querySelector('[data-hud-fps]');
  if (fpsEl) {
    fpsEl.textContent = getSettings().fps ? `${world?.fps || 0} FPS` : '';
    fpsEl.style.display = getSettings().fps ? '' : 'none';
  }
}

/* ---------- pointer ---------- */

function onPointerMove(e) {
  const nx = (e.clientX / window.innerWidth - 0.5) * 2;
  const ny = (e.clientY / window.innerHeight - 0.5) * 2;
  if (world !== nullWorld) world.director.setParallax(nx, -ny);
  bodyEl?.classList.add('has-pointer');
  const light = root?.querySelector('#cursor-light');
  if (light) light.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
}

/* ---------- boot ---------- */

async function runBoot() {
  const steps = [
    [12, '校准深空阵列'],
    [31, '载入程序化星图'],
    [54, '编译行星着色器'],
    [74, '建立本地档案'],
    [91, '同步抵达协议'],
  ];
  for (const [pct, text] of steps) {
    if (bootFill) bootFill.style.width = `${pct}%`;
    if (bootPct) bootPct.textContent = String(pct).padStart(2, '0');
    if (bootStatus) bootStatus.textContent = text;
    await wait(220);
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  if (bootFill) bootFill.style.width = '100%';
  if (bootPct) bootPct.textContent = '100';
  if (bootStatus) bootStatus.textContent = '光链路已建立';
  await wait(260);
  bootEl?.classList.add('is-done');
  booted = true;
  current?.el.classList.add('is-live');
  bootTimer = setTimeout(() => bootEl?.remove(), 1200);
}

/* ---------- init ---------- */

async function init(hostRoot, hostBridge) {
  root = hostRoot;
  bridge = hostBridge || null;
  setRuntime(bridge);
  setDomRoot(root);
  bodyEl = root.querySelector('.arrival-body');
  app = root.querySelector('#app');
  bootEl = root.querySelector('#boot');
  bootFill = bootEl?.querySelector('.boot-fill');
  bootPct = root.querySelector('#boot-pct');
  bootStatus = root.querySelector('#boot-status');
  hudEl = root.querySelector('#hud');
  veil = root.querySelector('#veil');
  canvas = root.querySelector('#stage');

  const search = new URLSearchParams(location.search);
  params = import.meta.env?.DEV ? search : new URLSearchParams();
  if (params.get('reset') === '1' && import.meta.env?.DEV) resetStore();
  loadStore();
  ctx.account = accountSession();

  let relogin = null;
  try {
    const raw = sessionStorage.getItem('factory-vue.arrival.relogin');
    if (raw) {
      relogin = JSON.parse(raw);
      sessionStorage.removeItem('factory-vue.arrival.relogin');
    }
  } catch {
    relogin = null;
  }
  if (relogin) {
    logout();
    ctx.account = null;
  }

  bootWorld();
  ctx.world = world;
  ctx.bridge = bridge;
  ctx.logo = root.querySelector('.boot-mark img')?.getAttribute('src') || '';
  if (ctx.account) bridge?.accountAuthenticated?.(ctx.account);

  bridge?.applySettings?.(getSettings());
  if (bodyEl) {
    bodyEl.dataset.motion = getSettings().motion;
    bodyEl.dataset.events = getSettings().events;
    bodyEl.dataset.fps = getSettings().fps ? 'on' : 'off';
    bodyEl.dataset.quality = getSettings().quality;
  }

  buildHud();
  applyMotion(getSettings().motion);

  let initial = relogin ? 'auth' : params.get('scene') || (ctx.account ? 'hub' : 'brand');
  if (!FACTORIES[initial]) initial = 'brand';
  if (['hub', 'universe', 'preview'].includes(initial) && !ctx.account) initial = 'brand';

  let opts = {};
  if (initial === 'auth') {
    opts = relogin
      ? { mode: 'login', identifier: relogin.identifier || '', relogin: true }
      : {
          mode: params.get('mode') === 'login' ? 'login' : params.get('mode') === 'register' ? 'register' : undefined,
          step: Number(params.get('step')) || 0,
        };
  }
  if (initial === 'preview') {
    const saves = ctx.account ? getSaves(ctx.account.id) : [];
    opts = {
      mode: params.get('mode') === 'multi' ? 'multi' : 'single',
      save: saves[0],
      universe: UNIVERSES[0],
    };
    ctx.voyage = { mode: opts.mode, save: opts.save, universe: opts.universe };
  }

  if (world !== nullWorld) {
    world.director.setAnchor(initial, { instant: true });
    if (initial === 'universe') world.setUniverseFocus(0);
    if (initial === 'preview' && ctx.account) world.setHomeworld(ctx.account.homeworld);
  }

  mount(initial, { ...opts, reveal: false });

  if (relogin) {
    setTimeout(() => {
      toast({
        title: '模组已同步',
        kicker: 'CONTENT REGISTRY UPDATED',
        desc: '页面已重新装配。请重新验证通行密钥，然后再次选择宇宙。',
        tone: 'green',
        icon: 'check',
        duration: 7600,
      });
    }, 700);
  }

  const clock = () => {
    const el = hudEl?.querySelector('[data-hud-clock]');
    if (el) el.textContent = formatClock(new Date());
    const f = hudEl?.querySelector('[data-hud-fps]');
    if (f && getSettings().fps) f.textContent = `${world?.fps || 0} FPS`;
  };
  clock();
  clockTimer = setInterval(clock, 1000);

  audio.setEnabled(getSettings().sound);
  const unlockAudio = () => audio.init();
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  disposers.push(() => window.removeEventListener('pointerdown', unlockAudio));

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  disposers.push(() => window.removeEventListener('pointermove', onPointerMove));

  void runBoot();

  const forced = params.get('event');
  if (forced) {
    bootTimer = setTimeout(() => {
      const e = world.spawnEvent(forced);
      if (!e) toast({ title: '未知事件类型', kicker: 'EVENT', desc: forced, tone: 'red', icon: 'alert' });
    }, 2200);
  }
}

export function startArrival(hostRoot, hostBridge) {
  return init(hostRoot, hostBridge);
}

export function stopArrival() {
  for (const dispose of disposers.splice(0)) {
    try {
      dispose();
    } catch {}
  }
  clearInterval(clockTimer);
  clearTimeout(bootTimer);
  if (current) current.destroy?.();
  current = null;
  if (world && world !== nullWorld) world.dispose();
  world = null;
  setRuntime(null);
  setDomRoot(null);
}
