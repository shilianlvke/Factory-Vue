/* ============================================================
   state · local archive, accounts, settings
   ============================================================ */

import {
  PLANET_TYPES,
  GALAXIES,
  ORBITS,
  FACTIONS,
  DEMO_ACCOUNT,
  SAVE_SEED,
} from './data.js';
import { runtime } from './runtime.js';

const KEY = 'factory-vue.arrival.v2';

export const DEFAULT_SETTINGS = {
  quality: 'high',
  events: 'standard',
  motion: 'full',
  sound: true,
  fps: false,
};

const now = () => Date.now();

const uid = () => {
  try {
    if (crypto?.randomUUID) return crypto.randomUUID().slice(0, 8);
  } catch {}
  return Math.random().toString(36).slice(2, 10);
};

const safeParse = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

let memoryOnly = false;
let store = null;

const blankStore = () => ({
  version: 2,
  accounts: [],
  session: null,
  saves: {},
  settings: { ...DEFAULT_SETTINGS },
  stats: { firstSeen: now(), visits: 0 },
});

export function loadStore() {
  if (store) return store;
  let base = null;
  try {
    base = safeParse(localStorage.getItem(KEY));
  } catch {
    memoryOnly = true;
  }
  if (!base || typeof base !== 'object') base = blankStore();
  base.accounts = Array.isArray(base.accounts) ? base.accounts : [];
  base.saves = base.saves && typeof base.saves === 'object' ? base.saves : {};
  base.settings = { ...DEFAULT_SETTINGS, ...(base.settings || {}) };
  base.stats = { firstSeen: now(), visits: 0, ...(base.stats || {}) };
  base.stats.visits += 1;
  store = base;
  persist();
  return store;
}

export function persist() {
  if (!store || memoryOnly) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    memoryOnly = true;
  }
}

export function isMemoryOnly() {
  return memoryOnly;
}

export function resetStore() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
  store = blankStore();
  persist();
  return store;
}

/* ---------- hashing ---------- */

const PASSWORD_ITERATIONS = 210_000;

function fallbackHash(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0xc2b2ae35;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

const toHex = (buffer) =>
  Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

export async function hashPassword(password, salt, iterations = PASSWORD_ITERATIONS) {
  const text = String(password ?? '');
  try {
    if (crypto?.subtle) {
      const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(text),
        'PBKDF2',
        false,
        ['deriveBits']
      );
      const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations, hash: 'SHA-256' },
        key,
        256
      );
      return toHex(bits);
    }
  } catch {}
  let out = fallbackHash(`fv.arrival::${salt}::${text}`);
  for (let i = 0; i < Math.min(iterations, 8000); i++) out = fallbackHash(`${out}:${i}`);
  return out;
}

const makeSalt = () => {
  try {
    if (crypto?.getRandomValues) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      return toHex(bytes);
    }
  } catch {}
  return `${Math.random().toString(36).slice(2, 10)}${now().toString(36)}`;
};

export async function verifyPassword(account, password) {
  if (!account?.pass?.hash) return false;
  const hash = await hashPassword(password, account.pass.salt, account.pass.iterations || PASSWORD_ITERATIONS);
  return hash === account.pass.hash;
}

/* ---------- lookups ---------- */

export const planetById = (id) => PLANET_TYPES.find((p) => p.id === id) || PLANET_TYPES[0];
export const galaxyById = (id) => GALAXIES.find((g) => g.id === id) || GALAXIES[0];
export const factionById = (id) => FACTIONS.find((f) => f.id === id) || FACTIONS[0];
export const orbitById = (id) => ORBITS.find((o) => o.id === id) || ORBITS[1];

export function systemOf(galaxyId, systemId) {
  const g = galaxyById(galaxyId);
  return g.systems.find((s) => s.id === systemId) || g.systems[0];
}

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

export function homeworldInfo(hw) {
  const h = hw || {};
  const g = galaxyById(h.galaxy);
  const s = systemOf(g.id, h.system);
  const o = orbitById(h.orbit);
  const p = planetById(h.planet);
  const orbitIndex = Math.max(0, ORBITS.findIndex((x) => x.id === o.id));
  return {
    galaxy: g,
    system: s,
    orbit: o,
    planet: p,
    planetName: `${p.name}·${s.name}`,
    name: `${p.name}·${s.name} ${ROMAN[orbitIndex]}`,
    code: `${g.code} / ${s.code} / ${o.code}`,
    coords: [g.code, s.code, o.code, p.code],
    orbitIndex,
  };
}

export function randomHomeworld() {
  const g = GALAXIES[Math.floor(Math.random() * GALAXIES.length)];
  const s = g.systems[Math.floor(Math.random() * g.systems.length)];
  const o = ORBITS[Math.floor(Math.random() * ORBITS.length)];
  const p = PLANET_TYPES[Math.floor(Math.random() * PLANET_TYPES.length)];
  return { galaxy: g.id, system: s.id, orbit: o.id, planet: p.id };
}

export function randomAvatar() {
  return `sigil-${1 + Math.floor(Math.random() * 6)}`;
}

/* ---------- accounts ---------- */

export function accountsList() {
  return loadStore().accounts;
}

export function accountByCallsign(callsign) {
  const q = String(callsign || '').trim().toLowerCase();
  return loadStore().accounts.find((a) => a.callsign.toLowerCase() === q);
}

export function accountSession() {
  const s = loadStore().session;
  if (!s) return null;
  return loadStore().accounts.find((a) => a.id === s.accountId) || null;
}

export function isCallsignTaken(callsign, exceptId) {
  const q = String(callsign || '').trim().toLowerCase();
  return loadStore().accounts.some((a) => a.id !== exceptId && a.callsign.toLowerCase() === q);
}

export function isEmailTaken(email, exceptId) {
  const q = String(email || '').trim().toLowerCase();
  return loadStore().accounts.some((a) => a.id !== exceptId && (a.email || '').toLowerCase() === q);
}

export async function createAccount(input) {
  const s = loadStore();
  const salt = makeSalt();
  const passwordHash = await hashPassword(input.password, salt);
  const account = {
    id: uid(),
    callsign: String(input.callsign || '').trim().toUpperCase(),
    email: String(input.email || '').trim().toLowerCase(),
    pass: { salt, hash: passwordHash, iterations: PASSWORD_ITERATIONS },
    profile: {
      displayName: input.displayName || input.callsign,
      faction: input.faction || 'frontier',
      bio: input.bio || '',
      avatar: input.avatar || randomAvatar(),
    },
    homeworld: input.homeworld || randomHomeworld(),
    createdAt: now(),
    lastLogin: now(),
  };
  account.homeworld = {
    ...account.homeworld,
    label: account.homeworld.label || homeworldInfo(account.homeworld).name,
  };
  s.accounts.push(account);
  s.session = { accountId: account.id, at: now() };
  s.saves[account.id] = [];
  persist();
  const rt = runtime();
  if (rt?.accountCreated) {
    try {
      await rt.accountCreated(account, input.password);
    } catch (err) {
      console.warn('[arrival] account bridge failed', err);
    }
  }
  return account;
}

export async function loginAccount(identifier, password) {
  const q = String(identifier || '').trim().toLowerCase();
  const s = loadStore();
  const account = s.accounts.find(
    (a) => a.callsign.toLowerCase() === q || (a.email || '').toLowerCase() === q
  );
  if (!account) return { ok: false, code: 'not-found', message: '未找到匹配的指挥官档案。' };
  const valid = await verifyPassword(account, password);
  if (!valid) return { ok: false, code: 'bad-pass', message: '通行密钥不正确，请重新输入。' };
  account.lastLogin = now();
  s.session = { accountId: account.id, at: now() };
  persist();
  const rt = runtime();
  if (rt?.accountLoggedIn) rt.accountLoggedIn(account, password);
  return { ok: true, account };
}

export function logout() {
  const s = loadStore();
  s.session = null;
  persist();
  runtime()?.loggedOut?.();
}

export function updateAccount(id, patch) {
  const s = loadStore();
  const account = s.accounts.find((a) => a.id === id);
  if (!account) return null;
  if (patch.profile) account.profile = { ...account.profile, ...patch.profile };
  if (patch.homeworld) account.homeworld = { ...account.homeworld, ...patch.homeworld };
  persist();
  runtime()?.accountUpdated?.(account);
  return account;
}

export async function ensureDemoAccount({ signIn = true } = {}) {
  const s = loadStore();
  let account = s.accounts.find((a) => a.callsign === DEMO_ACCOUNT.callsign);
  if (!account) {
    const salt = makeSalt();
    account = {
      id: uid(),
      callsign: DEMO_ACCOUNT.callsign,
      email: DEMO_ACCOUNT.email,
      pass: { salt, hash: await hashPassword(DEMO_ACCOUNT.password, salt) },
      profile: {
        displayName: DEMO_ACCOUNT.displayName,
        faction: DEMO_ACCOUNT.faction,
        bio: DEMO_ACCOUNT.bio,
        avatar: DEMO_ACCOUNT.avatar,
      },
      homeworld: { ...DEMO_ACCOUNT.homeworld },
      createdAt: now() - 1000 * 60 * 60 * 24 * 97,
      lastLogin: now(),
      demo: true,
    };
    s.accounts.push(account);
  }
  if (!s.saves[account.id] || s.saves[account.id].length === 0) {
    s.saves[account.id] = SAVE_SEED.map((row, i) => ({
      id: uid(),
      ...row,
      updated: now() - 1000 * 60 * 60 * (i * 19 + 2),
    }));
  }
  if (signIn) s.session = { accountId: account.id, at: now() };
  persist();
  return account;
}

export function getSaves(accountId) {
  const rt = runtime();
  if (rt?.getSaves) return rt.getSaves(accountId);
  const s = loadStore();
  if (!s.saves[accountId]) s.saves[accountId] = [];
  return s.saves[accountId];
}

export function addSave(accountId, save) {
  const rt = runtime();
  if (rt?.addSave) return rt.addSave(accountId, save);
  return null;
}

export function removeSave(accountId, saveId) {
  runtime()?.removeSave?.(accountId, saveId);
}

export function touchSave(accountId, saveId) {
  const rt = runtime();
  if (rt?.touchSave) return rt.touchSave(accountId, saveId);
  return null;
}

/* ---------- settings ---------- */

export function getSettings() {
  return loadStore().settings;
}

export function setSettings(patch) {
  const s = loadStore();
  s.settings = { ...s.settings, ...patch };
  persist();
  applySettings();
  return s.settings;
}

export function applySettings() {
  const st = getSettings();
  runtime()?.applySettings?.(st);
}

/* ---------- formatting ---------- */

export function formatClock(date = new Date()) {
  return date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatDay(date = new Date()) {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}.${m}.${d}`;
}

export function relativeTime(ts) {
  if (!ts) return '刚刚';
  const diff = Math.max(0, now() - ts);
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day === 1) return '昨天';
  if (day < 30) return `${day} 天前`;
  return `${Math.floor(day / 30)} 个月前`;
}

export function playtimeTotal(saves) {
  return (saves || []).reduce((sum, s) => {
    const m = /(\d+)/.exec(s.playtime || '0');
    return sum + (m ? Number(m[1]) : 0);
  }, 0);
}

export function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function roman(n) {
  return ROMAN[n] || `${n + 1}`;
}

export function stKey() {
  return KEY;
}
