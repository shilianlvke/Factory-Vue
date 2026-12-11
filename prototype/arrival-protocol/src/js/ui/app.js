/* ============================================================
   app · scene router, boot, hud, warp
   ============================================================ */

import { World } from '../engine/world.js';
import { audio } from '../audio.js';
import { SCENE_LABELS, UNIVERSES } from '../data.js';
import {
  accountSession,
  applySettings,
  ensureDemoAccount,
  formatClock,
  getSaves,
  getSettings,
  homeworldInfo,
  loadStore,
  resetStore,
  setSettings,
} from '../state.js';
import { createBrand } from './brand.js';
import { createAuth } from './auth.js';
import { createHub } from './hub.js';
import { createUniverse } from './universe.js';
import { createPreview } from './preview.js';
import { openLegal, openSaves, openSettings, openTerms } from './overlays.js';
import { icon, orbitMark, toast, wait, hydrateAvatars, hydratePlanets } from './components.js';

const params = new URLSearchParams(location.search);
if (params.get('reset') === '1') resetStore();
loadStore();
applySettings();

const FACTORIES = {
  brand: createBrand,
  auth: createAuth,
  hub: createHub,
  universe: createUniverse,
  preview: createPreview,
};

const app = document.getElementById('app');
const bootEl = document.getElementById('boot');
const bootFill = bootEl?.querySelector('.boot-fill');
const bootPct = document.getElementById('boot-pct');
const bootStatus = document.getElementById('boot-status');
const hudEl = document.getElementById('hud');
const veil = document.getElementById('veil');
const canvas = document.getElementById('stage');

let world = null;
let current = null;
let currentScene = null;
let navLock = false;
let booted = false;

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

try {
  world = new World(canvas);
  world.start();
} catch (err) {
  console.warn('[arrival] WebGL unavailable, running without 3D stage.', err);
  document.body.classList.add('no-webgl');
  world = nullWorld;
}

const settings0 = getSettings();
if (params.get('quality')) {
  setSettings({ quality: params.get('quality') });
}
if (world !== nullWorld) {
  world.applyQuality(getSettings().quality);
  world.events.setFrequency(getSettings().events);
  world.director.static = params.get('static') === '1' || getSettings().motion === 'static';
  world.director.reduced = getSettings().motion !== 'full';
}

const logo = document.querySelector('.boot-mark img')?.getAttribute('src') || '';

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

/* ---------- ctx ---------- */

const ctx = {
  world,
  audio,
  logo,
  account: accountSession(),
  draft: null,
  voyage: null,
  go,
  startVoyage,
  completeAuth,
  setAccount: (a) => {
    ctx.account = a;
  },
  demoAccount: async () => {
    const account = await ensureDemoAccount();
    ctx.account = account;
    return account;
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
  document.body.dataset.scene = scene;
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
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-on'));
  return el;
}

async function startVoyage(voyage) {
  if (navLock) return;
  navLock = true;
  ctx.voyage = voyage;
  const instant = world === nullWorld || world.director.reduced || world.director.static;
  if (instant) {
    mount('preview', { ...voyage, reveal: true });
    navLock = false;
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
  const swap = wait(2540).then(() => {
    if (currentScene !== 'preview') mount('preview', { ...voyage, reveal: true });
  });
  try {
    await Promise.all([p, swap]);
  } finally {
    hud.classList.add('is-out');
    setTimeout(() => hud.remove(), 500);
    navLock = false;
  }
}

/* ---------- auth ---------- */

function completeAuth(account) {
  ctx.account = account;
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
  document.body.dataset.motion = mode === 'reduced' ? 'reduced' : mode === 'static' ? 'reduced' : 'full';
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

window.addEventListener('pointermove', (e) => {
  const nx = (e.clientX / window.innerWidth - 0.5) * 2;
  const ny = (e.clientY / window.innerHeight - 0.5) * 2;
  if (world !== nullWorld) world.director.setParallax(nx, -ny);
  document.body.classList.add('has-pointer');
  const light = document.getElementById('cursor-light');
  if (light) light.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
}, { passive: true });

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
  setTimeout(() => bootEl?.remove(), 1200);
}

/* ---------- init ---------- */

async function init() {
  buildHud();

  let initial = params.get('scene') || 'brand';
  if (!FACTORIES[initial]) initial = 'brand';

  /* A fresh visitor landing directly on the login screen should still be
     able to try the advertised demo dossier (ARCLIGHT / arrival). Create it
     without opening a session, so the login form remains the actual gate. */
  if (initial === 'auth' && params.get('mode') === 'login') {
    try {
      await ensureDemoAccount({ signIn: false });
    } catch (err) {
      console.warn(err);
    }
  }

  if (['hub', 'universe', 'preview'].includes(initial) && !ctx.account) {
    try {
      ctx.account = await ensureDemoAccount();
    } catch (err) {
      console.warn(err);
    }
  }

  let opts = {};
  if (initial === 'auth') {
    opts = {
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
  if (initial === 'hub' || initial === 'universe') {
    document.body.dataset.motion = getSettings().motion;
  }

  if (world !== nullWorld) {
    world.director.setAnchor(initial, { instant: true });
    if (initial === 'universe') world.setUniverseFocus(0);
    if (initial === 'preview' && ctx.account) world.setHomeworld(ctx.account.homeworld);
  }

  mount(initial, { ...opts, reveal: false });

  const clock = () => {
    const el = hudEl?.querySelector('[data-hud-clock]');
    if (el) el.textContent = formatClock(new Date());
    const f = hudEl?.querySelector('[data-hud-fps]');
    if (f && getSettings().fps) f.textContent = `${world?.fps || 0} FPS`;
  };
  clock();
  setInterval(clock, 1000);

  audio.setEnabled(getSettings().sound);
  window.addEventListener('pointerdown', () => audio.init(), { once: true });

  runBoot();

  const forced = params.get('event');
  if (forced) {
    setTimeout(() => {
      const e = world.spawnEvent(forced);
      if (!e) toast({ title: '未知事件类型', kicker: 'EVENT', desc: forced, tone: 'red', icon: 'alert' });
    }, 2200);
  }
}

init();
