/* ============================================================
   ui · 02 auth (register 4 steps / login)
   ============================================================ */

import { FACTIONS } from '../data'
import {
  accountsList,
  createAccount,
  escapeHTML,
  factionById,
  homeworldInfo,
  loginAccount,
  normalizeHomeworld,
  randomAvatar,
  updateAccount
} from '../state'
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
import { ORBIT_ROMAN, homeworldCodeOf, homeworldLabelOf } from '@/logic/homeworld'
import { avatarSlot, hydrateAvatars, hydratePlanets, icon, orbitMark, planetSlot, toast } from './components'

const STEPS = [
  { cn: '身份凭证', en: 'IDENTITY', hint: '呼号、邮箱与通行密钥' },
  { cn: '指挥官档案', en: 'PROFILE', hint: '显示名、阵营与徽记' },
  { cn: '母星坐标', en: 'HOMEWORLD', hint: '真实星区、恒星系与轨道' },
  { cn: '核对与建立', en: 'CONFIRM', hint: '确认档案并接入光链路' }
]

const CALLSIGN_RE = /^[A-Za-z][A-Za-z0-9_-]{2,15}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function makeDraft() {
  return {
    callsign: '',
    email: '',
    emailCode: '',
    emailTicket: '',
    emailTicketFor: '',
    emailSentTo: '',
    emailMasked: '',
    emailCooldownUntil: 0,
    password: '',
    confirm: '',
    terms: false,
    displayName: '',
    faction: 'frontier',
    bio: '',
    avatar: 'sigil-2',
    homeworld: defaultHomeworld()
  }
}

/** 邮件接口错误码 → 入口页可读文案 */
function emailErrorText(code: string): string {
  switch (code) {
    case 'mail_disabled':
      return '服务器尚未配置官方发件邮箱，暂时无法发送验证码。请联系管理员。'
    case 'rate_limited':
      return '发送过于频繁，请稍后再试。'
    case 'daily_limit':
      return '今日发信额度已用完，请稍后再试。'
    case 'email_taken':
      return '该邮箱已绑定其他账号。'
    case 'email_invalid':
      return '邮箱格式不正确。'
    case 'code_invalid':
    case 'email_code_invalid':
      return '验证码不正确。'
    case 'code_expired':
    case 'email_code_expired':
      return '验证码已过期，请重新获取。'
    case 'code_attempts_exceeded':
    case 'email_code_attempts_exceeded':
      return '验证码错误次数过多，请重新获取。'
    case 'ticket_invalid':
      return '验证票据无效，请重新获取验证码。'
    case 'ticket_expired':
      return '验证票据已过期，请重新获取验证码。'
    case 'email_not_verified':
      return '该邮箱尚未验证，无法用于找回密码。'
    case 'password_too_short':
      return '新密钥至少 8 位。'
    case 'password_too_long':
      return '新密钥最多 64 位。'
    case 'network':
      return '无法连接服务器，请检查网络后重试。'
    case 'timeout':
      return '请求超时，请稍后重试。'
    default:
      return '操作失败，请稍后重试。'
  }
}

function field({
  name,
  label,
  badge = '',
  prefix = '',
  type = 'text',
  value = '',
  placeholder = '',
  maxlength = '',
  autocomplete = 'off',
  span = false
}: any) {
  return `
    <label class="field ${span ? 'span-2' : ''}" data-field="${name}">
      <span class="field-label">${label}${badge ? `<b>${badge}</b>` : ''}</span>
      <span class="input-shell">
        ${prefix ? `<span class="input-prefix">${prefix}</span>` : ''}
        <input type="${type}" name="${name}" value="${escapeHTML(value)}" placeholder="${escapeHTML(placeholder)}"
          ${maxlength ? `maxlength="${maxlength}"` : ''} autocomplete="${autocomplete}" spellcheck="false" />
        ${type === 'password' ? `<button class="reveal-btn" type="button" data-pw-reveal="${name}" aria-label="显示密钥">${icon('eye', 14)}</button>` : ''}
      </span>
      <span class="field-msg"></span>
    </label>
  `
}

function passwordScore(value: any) {
  let score = 0
  if (!value) return 0
  if (value.length >= 8) score++
  if (value.length >= 12) score++
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++
  if (/\d/.test(value) || /[^\w\s]/.test(value)) score++
  return Math.min(4, score)
}

export function createAuth(ctx: any, opts: any = {}) {
  const editHomeworld = opts.mode === 'homeworld' && !!ctx.account
  const draft = ctx.draft || (ctx.draft = makeDraft())
  if (opts.identifier && opts.mode !== 'login') draft.callsign = String(opts.identifier)
  let mode = editHomeworld ? 'register' : opts.mode || (accountsList().length ? 'login' : 'register')
  let step = editHomeworld ? 2 : Math.max(0, Math.min(3, Number(opts.step) || 0))
  if (editHomeworld) draft.homeworld = normalizeHomeworld(ctx.account.homeworld || defaultHomeworld())
  let busy = false
  let resetMode = false
  let resetBusy = false
  let resetSentTo = ''
  let resetCooldownUntil = 0
  let cooldownTimer: any = 0

  const el: any = document.createElement('section')
  el.className = 'view auth-view'
  el.innerHTML = `
    <aside class="auth-rail" data-rail></aside>
    <div></div>
    <div class="auth-console">
      <header class="auth-console-head" data-console-head></header>
      <div class="auth-progress"><span data-progress></span></div>
      <div class="auth-console-body" data-body></div>
      <footer class="auth-console-foot" data-foot></footer>
      <input type="file" accept="image/png,image/jpeg,image/webp,image/avif" data-avatar-file hidden />
    </div>
  `

  const rail = el.querySelector('[data-rail]')
  const head = el.querySelector('[data-console-head]')
  const consoleEl = el.querySelector('.auth-console')
  const body = el.querySelector('[data-body]')
  const foot = el.querySelector('[data-foot]')
  const progress = el.querySelector('[data-progress]')
  const fileInput = el.querySelector('[data-avatar-file]')

  /* ---------- email verification helpers ---------- */

  function currentEmail(): string {
    return String(draft.email || '')
      .trim()
      .toLowerCase()
  }

  function tickCooldown() {
    const btn: any = body.querySelector('[data-send-code]')
    if (!btn) return
    const left = Math.max(0, Math.ceil((Number(draft.emailCooldownUntil || 0) - Date.now()) / 1000))
    if (draft.emailTicket) {
      btn.disabled = true
      btn.textContent = '已验证'
    } else if (left > 0) {
      btn.disabled = true
      btn.textContent = `重新发送 ${left}s`
    } else {
      btn.disabled = false
      btn.textContent = draft.emailSentTo ? '重新发送' : '获取验证码'
    }
  }

  function resetEmailVerification() {
    draft.emailTicket = ''
    draft.emailTicketFor = ''
    draft.emailSentTo = ''
    draft.emailMasked = ''
    draft.emailCooldownUntil = 0
    draft.emailCode = ''
  }

  if (typeof window !== 'undefined') {
    cooldownTimer = window.setInterval(() => {
      if (!el.isConnected) return
      tickCooldown()
      const btn: any = body.querySelector('[data-reset-send]')
      if (btn) {
        const left = Math.max(0, Math.ceil((resetCooldownUntil - Date.now()) / 1000))
        btn.disabled = left > 0 || resetBusy
        btn.textContent = left > 0 ? `重新发送 ${left}s` : resetSentTo ? '重新发送' : '获取验证码'
      }
    }, 1000)
  }

  /* ---------- 3D console alignment ---------- */

  let panelObserver: ResizeObserver | null = null

  function syncPanelRect() {
    if (!el.isConnected) return
    const r = consoleEl.getBoundingClientRect()
    if (!r.width || !r.height) return
    // 3D 载体比 DOM 面板略大，玻璃边缘与灯带从 DOM 后面露出来。
    // 窄屏收紧外扩，避免全息边框被视口裁掉。
    const compact = window.innerWidth < 820
    const mx = compact ? 6 : 17
    const my = compact ? 8 : 15
    ctx.world?.setAuthPanelRect?.({
      x: r.x - mx,
      y: r.y - my,
      w: r.width + mx * 2,
      h: r.height + my * 2
    })
  }

  if (typeof ResizeObserver !== 'undefined') {
    panelObserver = new ResizeObserver(syncPanelRect)
    panelObserver.observe(consoleEl)
  }
  window.addEventListener('resize', syncPanelRect)
  window.addEventListener('scroll', syncPanelRect, { passive: true })

  /* ---------- rail ---------- */

  function renderRail() {
    if (editHomeworld) {
      const info = homeworldInfo(draft.homeworld)
      rail.innerHTML = `
        <button class="text-btn auth-back" type="button" data-brand>${icon('back', 12)} 返回宇宙阵列</button>
        <div class="eyebrow">HOMEWORLD / EDIT</div>
        <h1>改选<em>母星坐标</em></h1>
        <p class="auth-rail-desc">母星坐标同时用于单机建档与联机首次入驻。改选只影响尚未建立母星的宇宙。</p>
        <div class="auth-rail-meta">
          <div><span>当前坐标</span><b>${escapeHTML(info.code)}</b></div>
          <div><span>当前母星</span><b>${escapeHTML(info.name)}</b></div>
          <div><span>档案来源</span><b>LOCAL ARCHIVE</b></div>
          <div><span>周目</span><b>CYCLE 01</b></div>
        </div>
      `
      rail.querySelector('[data-brand]').addEventListener('click', () => {
        ctx.audio.click()
        ctx.go('universe', { force: true, fast: true })
      })
      return
    }
    if (mode === 'login') {
      rail.innerHTML = `
        <button class="text-btn auth-back" type="button" data-brand>${icon('back', 12)} 返回首屏</button>
        <div class="eyebrow">SECURE LINK · 身份校验</div>
        <h1>欢迎回来，<em>指挥官</em></h1>
        <p class="auth-rail-desc">优先读取本地档案；新设备可凭已注册账号从服务器恢复。</p>
        <div class="auth-rail-meta">
          <div><span>链路状态</span><b class="ok">READY</b></div>
          <div><span>档案来源</span><b>LOCAL ARCHIVE</b></div>
          <div><span>密钥算法</span><b>PBKDF2</b></div>
          <div><span>会话范围</span><b>THIS DEVICE</b></div>
        </div>
      `
    } else {
      rail.innerHTML = `
        <button class="text-btn auth-back" type="button" data-brand>${icon('back', 12)} 返回首屏</button>
        <div class="eyebrow">ARRIVAL / 04</div>
        <h1>建立你的<em>抵达档案</em></h1>
        <p class="auth-rail-desc">一次完整的抵达需要身份、档案与坐标。所有信息仅写入本地档案，用于生成你的第一颗母星。</p>
        <div class="step-rail">
          ${STEPS.map(
            (s: any, i: any) => `
            <div class="step-rail-item ${i === step ? 'is-active' : ''} ${i < step ? 'is-done' : ''}">
              <span class="step-rail-num">${String(i + 1).padStart(2, '0')}</span>
              <span class="step-rail-text"><b>${s.cn}</b><span>${s.en}</span></span>
            </div>
          `
          ).join('')}
        </div>
        <div class="auth-rail-meta">
          <div><span>链路状态</span><b class="ok">READY</b></div>
          <div><span>档案来源</span><b>LOCAL ARCHIVE</b></div>
          <div><span>密钥算法</span><b>PBKDF2</b></div>
        </div>
      `
    }
    rail.querySelector('[data-brand]').addEventListener('click', () => {
      ctx.audio.click()
      ctx.go('brand')
    })
  }

  /* ---------- head ---------- */

  function renderHead() {
    head.innerHTML = `
      <div class="console-id">
        ${orbitMark(20)}
        <div>
          <b>FV-ACCESS</b>
          <span>NODE 07 · ${editHomeworld ? '母星改选' : mode === 'login' ? '本地终端' : '新指挥官'}</span>
        </div>
      </div>
      ${
        editHomeworld
          ? `<div class="auth-tabs is-locked"><span class="pill">${icon('globe', 10)} HOMEWORLD EDIT</span></div>`
          : `<div class="auth-tabs">
        <button type="button" data-mode="register" class="${mode === 'register' ? 'is-on' : ''}">建立档案</button>
        <button type="button" data-mode="login" class="${mode === 'login' ? 'is-on' : ''}">登录</button>
      </div>`
      }
      <button class="icon-btn is-quiet" type="button" data-brand aria-label="关闭">${icon('close', 15)}</button>
    `
    head.querySelectorAll('[data-mode]').forEach((b: any) => {
      b.addEventListener('click', () => {
        if (b.dataset.mode === mode) return
        collect()
        mode = b.dataset.mode
        step = 0
        ctx.audio.click()
        render()
        if (mode === 'login') setTimeout(() => body.querySelector('input')?.focus(), 80)
      })
    })
    head.querySelector('[data-brand]').addEventListener('click', () => {
      ctx.audio.click()
      if (editHomeworld) ctx.go('universe', { force: true, fast: true })
      else ctx.go('brand')
    })
  }

  /* ---------- step 0 · identity ---------- */

  function stepIdentity() {
    return `
      <div class="auth-step is-identity">
        <div class="step-head">
          <div>
            <span class="idx">STEP 01 / IDENTITY</span>
            <h2>建立身份凭证</h2>
            <p>呼号将成为你在所有宇宙中的唯一标识。它不可更改，也不区分大小写。</p>
          </div>
          <span class="pill">${icon('shield', 10)} MAIL VERIFIED</span>
        </div>
        <div class="form-grid">
          ${field({ name: 'callsign', label: '指挥官呼号', badge: 'REQUIRED', prefix: 'CMD /', value: draft.callsign, placeholder: '输入 3–16 位呼号', maxlength: 16, autocomplete: 'username' })}
          <label class="field span-2" data-field="email">
            <span class="field-label">联络邮箱 <b>REQUIRED · ${draft.emailTicket ? 'VERIFIED' : 'VERIFY'}</b></span>
            <span class="input-shell">
              <input type="email" name="email" value="${escapeHTML(draft.email)}" placeholder="you@domain.com"
                autocomplete="email" spellcheck="false" ${draft.emailTicket ? 'readonly' : ''} />
              <button class="code-send" type="button" data-send-code ${draft.emailTicket ? 'disabled' : ''}>${draft.emailTicket ? '已验证' : '获取验证码'}</button>
            </span>
            <span class="field-msg">${draft.emailTicket ? '该邮箱已完成验证，注册后可用于找回密码。' : '注册前会向该邮箱发送 6 位验证码。'}</span>
          </label>
          <label class="field span-2" data-field="emailCode">
            <span class="field-label">邮箱验证码 <b>6 DIGITS</b></span>
            <span class="input-shell">
              <input type="text" name="emailCode" value="${escapeHTML(draft.emailCode)}" inputmode="numeric" maxlength="6"
                placeholder="输入邮件中的 6 位数字" autocomplete="one-time-code" spellcheck="false" ${draft.emailTicket ? 'disabled' : ''} />
              <span class="code-state" data-code-state>${draft.emailTicket ? '已验证' : draft.emailSentTo ? `已发送至 ${escapeHTML(draft.emailMasked)}` : '尚未发送'}</span>
            </span>
            <span class="field-msg"></span>
          </label>
          ${field({ name: 'password', label: '通行密钥', badge: 'MIN 8', type: 'password', value: draft.password, placeholder: '至少 8 位，包含字母与数字', autocomplete: 'new-password' })}
          ${field({ name: 'confirm', label: '确认密钥', badge: 'MATCH', type: 'password', value: draft.confirm, placeholder: '再次输入通行密钥', autocomplete: 'new-password' })}
          <div class="span-2">
            <div class="strength" data-strength="0">
              <span class="strength-name">密钥强度</span>
              <div class="strength-bars"><i></i><i></i><i></i><i></i></div>
              <span class="strength-label">未设置</span>
            </div>
          </div>
          <label class="check span-2" data-check="terms" style="margin-top:6px">
            <input type="checkbox" name="terms" ${draft.terms ? 'checked' : ''} />
            <span class="check-box"></span>
            <span class="check-text">我已阅读并同意 <a href="#" data-open-terms>《抵达协议与本地数据条款》</a>。档案默认保存在本机，首次联机时才会与所选宇宙服务器同步。</span>
          </label>
          <div class="form-note span-2">
            ${icon('info', 14)}
            <span>呼号规则：3–16 位，以字母开头，可包含字母、数字、下划线与连字符。示例呼号：<b>ARCLIGHT</b>。</span>
          </div>
        </div>

        <div class="identity-strip">
          <div><span>MAIL</span><b>邮箱验证后建立档案</b></div>
          <div><span>RECOVERY</span><b>邮箱可用于找回密钥</b></div>
          <div><span>SYNC</span><b>首次联机时同步档案</b></div>
        </div>
      </div>
    `
  }

  /* ---------- step 1 · profile ---------- */

  function stepProfile() {
    const faction = factionById(draft.faction)
    return `
      <div class="auth-step is-profile">
        <div class="step-head">
          <div>
            <span class="idx">STEP 02 / PROFILE</span>
            <h2>写下你的名字</h2>
            <p>档案会出现在指挥甲板、联机名册与每一次跃迁记录中。徽记可以随时更换。</p>
          </div>
          <span class="pill">${icon('user', 10)} ${escapeHTML(faction.en)}</span>
        </div>

        <div class="avatar-setup">
          <div class="avatar-current" data-upload-trigger role="button" tabindex="0" aria-label="上传头像">
            ${avatarSlot({ avatar: draft.avatar }, 104)}
            <span class="avatar-edit">${icon('upload', 14)}</span>
          </div>
          <div class="avatar-hint">
            <b>身份徽记</b>
            <p>上传一张方形图片，或从六枚程序化徽记中选择。图片会被裁剪并压缩到 192×192，只保存在本地。</p>
            <div class="preset-row">
              ${Array.from({ length: 6 }, (_: any, i: any) => {
                const id = `sigil-${i + 1}`
                return `<button class="preset-avatar ${draft.avatar === id ? 'is-on' : ''}" type="button" data-preset="${id}" aria-label="徽记 ${i + 1}"><span data-avatar="${id}" data-size="34"></span></button>`
              }).join('')}
            </div>
            <div class="avatar-actions">
              <button class="btn btn-sm" type="button" data-upload>${icon('upload', 12)} 上传图片</button>
              <button class="btn btn-sm btn-ghost" type="button" data-avatar-random>${icon('shuffle', 12)} 随机徽记</button>
              ${String(draft.avatar).startsWith('data:') ? `<button class="btn btn-sm btn-ghost" type="button" data-avatar-clear>${icon('close', 12)} 移除</button>` : ''}
            </div>
          </div>
        </div>

        <div class="form-grid">
          ${field({ name: 'displayName', label: '显示名称', badge: 'PUBLIC', value: draft.displayName, placeholder: '例如：弧光', maxlength: 16 })}
          <div class="field">
            <span class="field-label">档案编号 <b>AUTO</b></span>
            <span class="input-shell"><span class="input-prefix">FV-</span><input value="${escapeHTML((draft.callsign || 'UNASSIGNED').toUpperCase())}" disabled /></span>
            <span class="field-msg">建立档案时自动分配</span>
          </div>
          <label class="field span-2">
            <span class="field-label">个人简介 <b>OPTIONAL · 120</b></span>
            <span class="input-shell" style="height:auto">
              <textarea class="input-area" name="bio" maxlength="120" placeholder="一句话描述你的抵达理由。">${escapeHTML(draft.bio)}</textarea>
            </span>
            <span class="field-msg"><span data-bio-count>${draft.bio.length}</span> / 120</span>
          </label>
        </div>

        <div class="hw-label"><b>所属阵营</b> FACTION</div>
        <div class="faction-grid">
          ${FACTIONS.map(
            (f: any) => `
            <button class="faction-card ${draft.faction === f.id ? 'is-on' : ''}" type="button" data-faction="${f.id}">
              <span class="f-ico">${icon(f.icon, 18)}</span>
              <b>${f.name}</b>
              <span>${f.desc}</span>
              <em>${f.mods}</em>
            </button>
          `
          ).join('')}
        </div>
      </div>
    `
  }

  /* ---------- step 2 · homeworld ---------- */

  /** 把一组星图坐标等比投影到 SVG 画布 */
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

  /** 宽高独立铺满画布：用于恒星系分布图，让 64 个点真正占满面板 */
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

  function stepHomeworld() {
    const hw = draft.homeworld
    const info = homeworldInfo(hw)
    const region = homeworldRegion(info.galaxy.region)
    const orbits = Array.from({ length: 10 }, (_: any, i: number) => i + 1)

    return `
      <div class="auth-step is-dense is-hwmap">
        <div class="step-head">
          <div>
            <span class="idx">STEP 03 / HOMEWORLD</span>
            <h2>在真实星图上选择母星</h2>
            <p>第 1 周目：16 星区 × 64 恒星系 × 10 轨道。选中的坐标就是单机与联机的出生点，地貌由该轨道推导。</p>
          </div>
          <span class="pill">${icon('globe', 10)} ${escapeHTML(info.name)}</span>
        </div>

        <div class="hw-toolbar">
          <div class="hw-copy">当前坐标 <b>${escapeHTML(info.name)}</b> · ${escapeHTML(info.code)}</div>
          <button class="btn-shuffle" type="button" data-random>${icon('shuffle', 12)} 随机生成</button>
        </div>

        <div class="hw-label"><b>星区</b> SECTOR <span style="margin-left:auto;color:var(--ink-4)">第 1 周目 · 16 区</span></div>
        <div class="hw-region-row">
          <div class="hw-map is-regions">${regionMapSvg(info.galaxy.region)}</div>
          <div class="hw-region-list">
            ${HOMEWORLD_REGIONS.map(
              (item: any) => `
              <button class="hw-region ${item.region === info.galaxy.region ? 'is-on' : ''}" type="button" data-region="${item.region}">
                <span>${String(item.region).padStart(2, '0')}</span>
                <b>${escapeHTML(item.name)}</b>
                <em>${item.dangerCounts.low}<i>低危</i></em>
              </button>
            `
            ).join('')}
          </div>
        </div>

        <div class="hw-label"><b>恒星系</b> SYSTEM <span style="margin-left:auto;color:var(--ink-4)">${escapeHTML(
          region.name
        )} · 64 系</span></div>
        <div class="hw-system-row">
          <div class="hw-map is-systems">${systemMapSvg(info.galaxy.region, info.system.index)}</div>
          <aside class="hw-readout">${systemReadout(info.galaxy.region, info.system.index)}</aside>
        </div>

        <div class="hw-label"><b>母星轨道</b> ORBIT <span style="margin-left:auto;color:var(--ink-4)">地貌与规模由轨道种子推导</span></div>
        <div class="hw-orbit-grid">
          ${orbits
            .map((orbit: number) => {
              const profile = orbitProfile(info.galaxy.region, info.system.index, orbit)
              const biome = BIOME_META[profile.biome]
              const on = hw.orbit === orbit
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
            ${info.planet.tags.map((t: string) => `<span class="chip">${t}</span>`).join('')}
            <span class="chip is-on">${escapeHTML(info.system.name)}</span>
            <span class="chip is-cool">${escapeHTML(info.galaxy.name)}</span>
          </div>
        </div>
      </div>
    `
  }

  /** 把“星区 / 恒星系 / 轨道”写回草稿，并立刻推导真实地貌 */
  function setHomeworldAt(galaxy: number, system: number, orbit: number) {
    const profile = orbitProfile(galaxy, system, orbit)
    draft.homeworld = {
      galaxy,
      system,
      orbit,
      planet: profile.biome,
      label: homeworldLabelOf({ galaxy, system, orbit, planetType: profile.biome })
    }
    ctx.world.setAuthPlanet(profile.biome)
  }

  /* ---------- step 3 · confirm ---------- */

  function stepReview() {
    const info = homeworldInfo(draft.homeworld)
    const faction = factionById(draft.faction)
    const callsign = (draft.callsign || 'UNASSIGNED').toUpperCase()
    return `
      <div class="auth-step">
        <div class="step-head">
          <div>
            <span class="idx">STEP 04 / CONFIRM</span>
            <h2>核对抵达档案</h2>
            <p>确认无误后，档案会写入本地存储，并建立第一条光链路进入指挥甲板。</p>
          </div>
          <span class="pill is-on">${icon('check', 10)} READY</span>
        </div>

        <div class="review-grid">
          <div class="passport">
            <div class="passport-top"><span>FV / ARRIVAL PASSPORT</span><span>NO. ${escapeHTML(callsign)}</span></div>
            <div class="passport-planet">${planetSlot(info.planet.id, 142)}</div>
            <div class="passport-name">
              <b>${escapeHTML(draft.displayName || callsign)}</b>
              <span>${escapeHTML(info.name)}</span>
            </div>
            <div class="passport-coords">
              ${info.coords.map((c: any) => `<span class="chip">${escapeHTML(c)}</span>`).join('')}
            </div>
          </div>

          <div>
            <div class="review-user">
              ${avatarSlot({ avatar: draft.avatar }, 46)}
              <div>
                <b>${escapeHTML(draft.displayName || callsign)}</b>
                <span>${escapeHTML(callsign)} · ${escapeHTML(draft.email || 'NO RECOVERY MAIL')}</span>
              </div>
            </div>
            <dl class="review-list">
              <div class="review-row"><dt>阵营</dt><dd>${faction.name} / ${faction.en}</dd></div>
              <div class="review-row"><dt>母星系</dt><dd>${info.galaxy.name} · ${info.system.name}</dd></div>
              <div class="review-row"><dt>初始轨道</dt><dd>${info.orbit.name} · ${info.orbit.dist}</dd></div>
              <div class="review-row"><dt>星球类型</dt><dd>${info.planet.name} / ${info.planet.code}</dd></div>
              <div class="review-row"><dt>身份核验</dt><dd>PBKDF2 · LOCAL</dd></div>
            </dl>
            <div class="review-note">
              ${icon('info', 13)}
              <span>注册阶段不上传档案；清理浏览器站点数据会移除本机账号与存档。</span>
            </div>
          </div>
        </div>

        <div class="review-ready">
          <div><span>01</span><b>本地档案写入</b><em>PBKDF2</em></div>
          <div><span>02</span><b>母星坐标锁定</b><em>${escapeHTML(info.code)}</em></div>
          <div><span>03</span><b>甲板权限授予</b><em>GRANTED</em></div>
        </div>
      </div>
    `
  }

  /* ---------- login ---------- */

  function loginTemplate() {
    const saved = [...accountsList()].sort((a: any, b: any) => (b.lastLogin || 0) - (a.lastLogin || 0))[0]
    return `
      <div class="login-wrap">
        <div class="login-head">
          <h2>接回你的指挥链路</h2>
          <p>使用呼号或邮箱验证身份。本地没有档案时，会向游戏服务器校验并恢复已注册账号。</p>
        </div>
        <div class="auth-alert" data-login-error hidden>${icon('alert', 14)}<span></span></div>
        <form class="login-form" data-login-form novalidate>
          ${
            saved
              ? `
            <div class="saved-account">
              ${avatarSlot(saved.profile, 34)}
              <div class="saved-account-copy">
                <b>${escapeHTML(saved.profile.displayName)}</b>
                <span>${escapeHTML(saved.callsign)} · ${saved.lastLogin ? '上次接入已记录' : '本地档案'}</span>
              </div>
              <button class="text-btn" type="button" data-use-saved="${escapeHTML(saved.callsign)}">使用 ${icon('arrow', 11)}</button>
            </div>
          `
              : ''
          }
          ${field({ name: 'identifier', label: '呼号或邮箱', badge: 'IDENTIFIER', prefix: 'ID /', value: opts.identifier || '', placeholder: 'ARCLIGHT', autocomplete: 'username' })}
          ${field({ name: 'loginPassword', label: '通行密钥', badge: 'PASSPHRASE', type: 'password', value: '', placeholder: '输入你的通行密钥', autocomplete: 'current-password' })}
          <div class="login-options">
            <label class="check">
              <input type="checkbox" checked />
              <span class="check-box"></span>
              <span class="check-text">保持本地会话</span>
            </label>
            <button class="text-btn" type="button" data-forgot>忘记密钥？</button>
          </div>
          <button class="btn btn-primary btn-lg btn-block login-submit" type="submit" data-login-submit>
            ${icon('power', 15)} 接入指挥甲板
          </button>
        </form>
      </div>
    `
  }

  /* ---------- password reset ---------- */

  function resetTemplate() {
    return `
      <div class="auth-step is-login is-reset">
        <div class="step-head">
          <div>
            <span class="idx">RECOVERY / MAIL</span>
            <h2>重置通行密钥</h2>
            <p>向账号已验证的邮箱发送 6 位验证码。验证通过后可直接设置新密钥，所有已登录设备会立即下线。</p>
          </div>
          <span class="pill">${icon('shield', 10)} EMAIL RESET</span>
        </div>
        <div class="auth-alert" data-reset-error hidden>${icon('alert', 14)}<span></span></div>
        <form class="login-form" data-reset-form novalidate>
          <label class="field span-2" data-field="resetEmail">
            <span class="field-label">账号邮箱 <b>VERIFIED ONLY</b></span>
            <span class="input-shell">
              <input type="email" name="resetEmail" value="${escapeHTML(opts.identifier || '')}" placeholder="you@domain.com"
                autocomplete="email" spellcheck="false" />
              <button class="code-send" type="button" data-reset-send>获取验证码</button>
            </span>
            <span class="field-msg"></span>
          </label>
          <label class="field span-2" data-field="resetCode">
            <span class="field-label">邮箱验证码 <b>6 DIGITS</b></span>
            <span class="input-shell">
              <input type="text" name="resetCode" inputmode="numeric" maxlength="6" placeholder="输入邮件中的 6 位数字"
                autocomplete="one-time-code" spellcheck="false" />
              <span class="code-state" data-reset-state>尚未发送</span>
            </span>
            <span class="field-msg"></span>
          </label>
          ${field({ name: 'resetPassword', label: '新通行密钥', badge: 'MIN 8', type: 'password', value: '', placeholder: '至少 8 位，包含字母与数字', autocomplete: 'new-password' })}
          ${field({ name: 'resetConfirm', label: '确认新密钥', badge: 'MATCH', type: 'password', value: '', placeholder: '再次输入新密钥', autocomplete: 'new-password' })}
          <button class="btn btn-primary btn-lg btn-block login-submit" type="submit" data-reset-submit>
            ${icon('shield', 15)} 重置通行密钥
          </button>
        </form>
        <div class="login-options" style="margin-top:14px">
          <span class="foot-note">只有已验证邮箱的账号可以自助找回。</span>
          <button class="text-btn" type="button" data-reset-back>${icon('back', 11)} 返回登录</button>
        </div>
      </div>
    `
  }

  /* ---------- foot ---------- */

  function renderFoot() {
    if (editHomeworld) {
      foot.innerHTML = `
        <button class="btn btn-ghost btn-sm" type="button" data-cancel>${icon('back', 12)} 取消</button>
        <span class="foot-step">HOMEWORLD <b>RE-SELECT</b></span>
        <span class="foot-spacer"></span>
        <span class="foot-kbd">ENTER 保存 <span class="kbd">↵</span></span>
        <button class="btn btn-primary btn-sm" type="button" data-save>${icon('check', 12)} 保存并返回</button>
      `
      foot.querySelector('[data-cancel]').addEventListener('click', () => {
        if (busy) return
        ctx.audio.click()
        ctx.go('universe', { force: true, fast: true })
      })
      foot.querySelector('[data-save]').addEventListener('click', () => {
        if (busy) return
        void submitHomeworldEdit()
      })
      return
    }
    if (mode === 'login') {
      foot.innerHTML = `
        <button class="btn btn-ghost btn-sm" type="button" data-brand>${icon('back', 12)} 返回首屏</button>
        <span class="foot-note">LOCAL-FIRST ARCHIVE</span>
        <span class="foot-spacer"></span>
        <span class="foot-step">SECURE LINK · <b>PBKDF2</b></span>
      `
      foot.querySelector('[data-brand]').addEventListener('click', () => {
        ctx.audio.click()
        ctx.go('brand')
      })
      return
    }
    const nextLabel = ['下一步', '选择母星', '核对档案', '建立档案'][step]
    foot.innerHTML = `
      <button class="btn btn-ghost btn-sm" type="button" data-back>${icon('back', 12)} ${step === 0 ? '返回首屏' : '上一步'}</button>
      <span class="foot-step">STEP <b>${String(step + 1).padStart(2, '0')}</b> / 04</span>
      <span class="foot-spacer"></span>
      <span class="foot-kbd">${step === 3 ? 'ENTER 建立' : 'ENTER 继续'} <span class="kbd">↵</span></span>
      <button class="btn ${step === 3 ? 'btn-primary' : 'btn-amber'} btn-sm" type="button" data-next>${nextLabel} ${icon('arrow', 12)}</button>
    `
    foot.querySelector('[data-back]').addEventListener('click', () => {
      if (busy) return
      collect()
      if (step === 0) {
        ctx.audio.click()
        ctx.go('brand')
      } else {
        step--
        render()
      }
    })
    foot.querySelector('[data-next]').addEventListener('click', async () => {
      if (busy) return
      if (step === 0 && !(await verifyEmailForRegister())) return
      if (!validate(step)) return
      collect()
      if (step === 3) return submit()
      step++
      ctx.audio.click()
      render()
    })
  }

  /* ---------- render ---------- */

  function render() {
    el.classList.toggle('is-login', mode === 'login' && !editHomeworld)
    el.querySelector('.auth-console').classList.toggle('is-tall', editHomeworld || (mode === 'register' && step === 2))
    renderRail()
    renderHead()
    progress.style.width = editHomeworld ? '100%' : mode === 'login' ? '100%' : `${((step + 1) / 4) * 100}%`
    body.innerHTML = editHomeworld
      ? stepHomeworld()
      : mode === 'login'
        ? resetMode
          ? resetTemplate()
          : loginTemplate()
        : [stepIdentity, stepProfile, stepHomeworld, stepReview][step]!()
    body.scrollTop = 0
    renderFoot()
    hydrateAvatars(body)
    hydratePlanets(body)
    bindBody()
    if (mode === 'login' && !editHomeworld) {
      if (resetMode) bindReset()
      else bindLogin()
    }
    tickCooldown()
    if ((editHomeworld || (mode === 'register' && step >= 2)) && draft.homeworld) {
      ctx.world.setAuthPlanet(draft.homeworld.planet)
    }
    syncPanelRect()
    requestAnimationFrame(syncPanelRect)
    window.setTimeout(syncPanelRect, 120)
  }

  /* ---------- binding ---------- */

  function bindBody() {
    body.querySelectorAll('[data-pw-reveal]').forEach((b: any) => {
      b.addEventListener('click', (e: any) => {
        e.preventDefault()
        const input = body.querySelector(`input[name="${b.dataset.pwReveal}"]`)
        if (!input) return
        input.type = input.type === 'password' ? 'text' : 'password'
        b.innerHTML = icon(input.type === 'password' ? 'eye' : 'eyeOff', 14)
      })
    })

    const password = body.querySelector('input[name="password"]')
    const strength = body.querySelector('[data-strength]')
    if (password && strength) {
      const update = () => {
        const s = passwordScore(password.value)
        strength.dataset.score = String(s)
        strength.querySelector('.strength-label').textContent = ['未设置', '较弱', '一般', '良好', '很强'][s]
      }
      password.addEventListener('input', update)
      update()
    }

    body.querySelectorAll('input[type="checkbox"]').forEach((c: any) => {
      c.addEventListener('change', () => {
        if (c.name === 'terms') draft.terms = c.checked
      })
    })

    /* Keep the draft in sync while typing. Several pickers (avatar, faction,
       homeworld) re-render the step; without this, typed text would be lost. */
    body.querySelectorAll('input[name], textarea[name]').forEach((inp: any) => {
      if (inp.type === 'checkbox') return
      inp.addEventListener('input', () => {
        draft[inp.name] = inp.value
      })
    })

    body.querySelectorAll('[data-open-terms]').forEach((a: any) => {
      a.addEventListener('click', (e: any) => {
        e.preventDefault()
        ctx.openTerms()
      })
    })

    /* profile */
    const uploadTriggers = body.querySelectorAll('[data-upload-trigger], [data-upload]')
    uploadTriggers.forEach((t: any) => {
      t.addEventListener('click', () => fileInput.click())
      if (t.hasAttribute('role')) {
        t.addEventListener('keydown', (e: any) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            fileInput.click()
          }
        })
      }
    })
    body.querySelectorAll('[data-preset]').forEach((b: any) => {
      b.addEventListener('click', () => {
        draft.avatar = b.dataset.preset
        ctx.audio.click()
        render()
      })
    })
    body.querySelector('[data-avatar-random]')?.addEventListener('click', () => {
      draft.avatar = randomAvatar()
      ctx.audio.click()
      render()
    })
    body.querySelector('[data-avatar-clear]')?.addEventListener('click', () => {
      draft.avatar = randomAvatar()
      ctx.audio.click()
      render()
    })
    body.querySelectorAll('[data-faction]').forEach((b: any) => {
      b.addEventListener('click', () => {
        draft.faction = b.dataset.faction
        ctx.audio.click()
        render()
      })
    })
    const bio = body.querySelector('textarea[name="bio"]')
    if (bio) {
      bio.addEventListener('input', () => {
        body.querySelector('[data-bio-count]').textContent = String(bio.value.length)
      })
    }

    /* homeworld · real star map */
    const bindMapNode = (node: any, pick: () => void) => {
      node.addEventListener('click', () => {
        ctx.audio.click()
        pick()
        rerenderStep()
      })
      node.addEventListener('keydown', (event: any) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        ctx.audio.click()
        pick()
        rerenderStep()
      })
    }

    body.querySelectorAll('[data-region]').forEach((node: any) => {
      bindMapNode(node, () => {
        const region = Number(node.dataset.region)
        const systems = homeworldRegion(region).systems
        const preferred = systems.find((item: any) => item.index === draft.homeworld.system) ?? systems[0]!
        const orbit = Math.min(10, Math.max(1, Number(draft.homeworld.orbit) || 3))
        setHomeworldAt(region, preferred.index, orbit)
      })
    })
    body.querySelectorAll('[data-system]').forEach((node: any) => {
      bindMapNode(node, () => {
        const orbit = Math.min(10, Math.max(1, Number(draft.homeworld.orbit) || 3))
        setHomeworldAt(Number(draft.homeworld.galaxy), Number(node.dataset.system), orbit)
      })
    })
    body.querySelectorAll('[data-orbit]').forEach((node: any) => {
      bindMapNode(node, () => {
        setHomeworldAt(
          Number(draft.homeworld.galaxy),
          Number(draft.homeworld.system),
          Number(node.dataset.orbit)
        )
      })
    })
    body.querySelector('[data-random]')?.addEventListener('click', () => {
      draft.homeworld = randomHomeworld()
      ctx.world.setAuthPlanet(draft.homeworld.planet)
      ctx.audio.click()
      toast({
        title: '已生成随机母星坐标',
        kicker: 'RANDOM HOMEWORLD',
        desc: `${homeworldInfo(draft.homeworld).name} · ${homeworldCodeOf(draft.homeworld)}`,
        tone: 'cool',
        icon: 'orbit',
        duration: 4200
      })
      rerenderStep()
    })

    /* email verification */
    const emailInput: any = body.querySelector('input[name="email"]')
    const codeInput: any = body.querySelector('input[name="emailCode"]')
    const sendBtn: any = body.querySelector('[data-send-code]')

    emailInput?.addEventListener('input', () => {
      if (!draft.emailTicket && !draft.emailSentTo) return
      resetEmailVerification()
      if (codeInput) {
        codeInput.value = ''
        codeInput.disabled = false
      }
      const state = body.querySelector('[data-code-state]')
      if (state) state.textContent = '尚未发送'
      const hint = body.querySelector('[data-field="email"] .field-msg')
      if (hint) hint.textContent = '注册前会向该邮箱发送 6 位验证码。'
      tickCooldown()
    })

    codeInput?.addEventListener('input', () => {
      codeInput.value = String(codeInput.value || '')
        .replace(/\D/g, '')
        .slice(0, 6)
      draft.emailCode = codeInput.value
      setError('emailCode', '')
    })

    sendBtn?.addEventListener('click', async () => {
      if (sendBtn.disabled || busy) return
      draft.email = String(emailInput?.value || '').trim()
      const email = currentEmail()
      if (!EMAIL_RE.test(email)) {
        setError('email', '邮箱格式不正确。')
        emailInput?.focus()
        return
      }
      if (!ctx.bridge?.requestEmailCode) {
        setError('email', '邮件服务未接入，请更新客户端后重试。')
        return
      }
      setError('email', '')
      sendBtn.disabled = true
      sendBtn.textContent = '发送中…'
      ctx.audio.click()
      const result = await ctx.bridge.requestEmailCode({ email, purpose: 'register' })
      if (!result.ok) {
        sendBtn.disabled = false
        sendBtn.textContent = '获取验证码'
        setError('email', emailErrorText(result.error))
        ctx.audio.error()
        return
      }
      draft.emailSentTo = email
      draft.emailMasked = result.maskedEmail
      draft.emailCooldownUntil = Date.now() + result.cooldownSec * 1000
      const state = body.querySelector('[data-code-state]')
      if (state) state.textContent = `已发送至 ${result.maskedEmail}`
      const hint = body.querySelector('[data-field="email"] .field-msg')
      if (hint) hint.textContent = `验证码 ${Math.max(1, Math.round(result.expiresInSec / 60))} 分钟内有效。`
      tickCooldown()
      codeInput?.focus()
      ctx.audio.success()
      toast({
        title: '验证码已发送',
        kicker: 'MAIL DISPATCHED',
        desc: `请查收 ${result.maskedEmail} 的收件箱（含垃圾邮件）。`,
        tone: 'cool',
        icon: 'info',
        duration: 4200
      })
    })
  }

  function bindLogin() {
    const form = body.querySelector('[data-login-form]')
    const errorBox = body.querySelector('[data-login-error]')
    const submitBtn = body.querySelector('[data-login-submit]')
    if (!form || !errorBox || !submitBtn) return

    const showError = (msg: any) => {
      errorBox.hidden = false
      errorBox.querySelector('span').textContent = msg
      errorBox.classList.remove('is-shaking')
      void errorBox.offsetWidth
      errorBox.classList.add('is-shaking')
    }

    body.querySelector('[data-use-saved]')?.addEventListener('click', (e: any) => {
      const input = body.querySelector('input[name="identifier"]')
      input.value = e.currentTarget.dataset.useSaved
      input.focus()
      body.querySelector('input[name="loginPassword"]').focus()
      ctx.audio.click()
    })

    body.querySelector('[data-forgot]')?.addEventListener('click', () => {
      ctx.audio.click()
      resetMode = true
      resetSentTo = ''
      resetCooldownUntil = 0
      opts.identifier = body.querySelector('input[name="identifier"]')?.value.trim() || ''
      render()
    })

    form.addEventListener('submit', async (e: any) => {
      e.preventDefault()
      if (busy) return
      const identifier = form.querySelector('input[name="identifier"]').value.trim()
      const password = form.querySelector('input[name="loginPassword"]').value
      if (!identifier) {
        showError('请输入指挥官呼号或邮箱。')
        form.querySelector('input[name="identifier"]').focus()
        return
      }
      if (!password) {
        showError('请输入通行密钥。')
        form.querySelector('input[name="loginPassword"]').focus()
        return
      }
      busy = true
      submitBtn.disabled = true
      submitBtn.innerHTML = `${icon('refresh', 14)} 正在校验`
      ctx.audio.click()
      const result = await loginAccount(identifier, password)
      if (!result.ok) {
        busy = false
        submitBtn.disabled = false
        submitBtn.innerHTML = `${icon('power', 15)} 接入指挥甲板`
        ctx.audio.error()
        showError(result.message)
        form.querySelector('input[name="loginPassword"]').select()
        return
      }
      ctx.audio.success()
      runLoading(result.account, false)
    })
  }

  function bindReset() {
    const form: any = body.querySelector('[data-reset-form]')
    const errorBox: any = body.querySelector('[data-reset-error]')
    const submitBtn: any = body.querySelector('[data-reset-submit]')
    const emailInput: any = body.querySelector('input[name="resetEmail"]')
    const codeInput: any = body.querySelector('input[name="resetCode"]')
    const sendBtn: any = body.querySelector('[data-reset-send]')
    const stateEl: any = body.querySelector('[data-reset-state]')
    if (!form || !errorBox || !submitBtn) return

    const showError = (msg: string) => {
      errorBox.hidden = false
      errorBox.querySelector('span').textContent = msg
      errorBox.classList.remove('is-shaking')
      void errorBox.offsetWidth
      errorBox.classList.add('is-shaking')
    }
    const clearError = () => {
      errorBox.hidden = true
    }
    const resetLocalSendState = () => {
      resetSentTo = ''
      resetCooldownUntil = 0
      if (codeInput) codeInput.value = ''
      if (stateEl) stateEl.textContent = '尚未发送'
      if (sendBtn) {
        sendBtn.disabled = false
        sendBtn.textContent = '获取验证码'
      }
    }

    body.querySelector('[data-reset-back]')?.addEventListener('click', () => {
      ctx.audio.click()
      resetMode = false
      render()
    })

    emailInput?.addEventListener('input', () => {
      if (!resetSentTo) return
      resetLocalSendState()
    })

    codeInput?.addEventListener('input', () => {
      codeInput.value = String(codeInput.value || '')
        .replace(/\D/g, '')
        .slice(0, 6)
      setError('resetCode', '')
    })

    sendBtn?.addEventListener('click', async () => {
      if (sendBtn.disabled || resetBusy) return
      const email = String(emailInput?.value || '')
        .trim()
        .toLowerCase()
      if (!EMAIL_RE.test(email)) {
        setError('resetEmail', '邮箱格式不正确。')
        emailInput?.focus()
        return
      }
      if (!ctx.bridge?.requestEmailCode) {
        showError('邮件服务未接入，请更新客户端后重试。')
        return
      }
      setError('resetEmail', '')
      clearError()
      resetBusy = true
      sendBtn.disabled = true
      sendBtn.textContent = '发送中…'
      const result = await ctx.bridge.requestEmailCode({ email, purpose: 'reset' })
      resetBusy = false
      if (!result.ok) {
        sendBtn.disabled = false
        sendBtn.textContent = '获取验证码'
        setError('resetEmail', emailErrorText(result.error))
        return
      }
      resetSentTo = email
      resetCooldownUntil = Date.now() + result.cooldownSec * 1000
      if (stateEl) stateEl.textContent = `已发送至 ${result.maskedEmail}`
      sendBtn.textContent = `重新发送 ${result.cooldownSec}s`
      sendBtn.disabled = true
      codeInput?.focus()
      toast({
        title: '验证码已发送',
        kicker: 'RECOVERY MAIL',
        desc: `如果 ${result.maskedEmail} 是已验证的账号邮箱，几分钟内会收到邮件。`,
        tone: 'cool',
        icon: 'info',
        duration: 4600
      })
    })

    form.addEventListener('submit', async (e: any) => {
      e.preventDefault()
      if (resetBusy) return
      const email = String(emailInput?.value || '')
        .trim()
        .toLowerCase()
      const code = String(codeInput?.value || '').replace(/\D/g, '')
      const password = String(body.querySelector('input[name="resetPassword"]')?.value || '')
      const confirm = String(body.querySelector('input[name="resetConfirm"]')?.value || '')
      if (!EMAIL_RE.test(email)) {
        setError('resetEmail', '邮箱格式不正确。')
        return
      }
      if (!resetSentTo || resetSentTo !== email) {
        setError('resetCode', '请先获取验证码。')
        return
      }
      if (code.length !== 6) {
        setError('resetCode', '请输入 6 位验证码。')
        codeInput?.focus()
        return
      }
      if (password.length < 8) {
        setError('resetPassword', '新密钥至少 8 位。')
        return
      }
      if (password !== confirm) {
        setError('resetConfirm', '两次输入的密钥不一致。')
        return
      }
      if (!ctx.bridge?.verifyEmailCode || !ctx.bridge?.resetPassword) {
        showError('邮件服务未接入，请更新客户端后重试。')
        return
      }
      clearError()
      resetBusy = true
      submitBtn.disabled = true
      submitBtn.innerHTML = `${icon('refresh', 14)} 正在验证`
      const issued = await ctx.bridge.verifyEmailCode({ email, purpose: 'reset', code })
      if (!issued.ok) {
        resetBusy = false
        submitBtn.disabled = false
        submitBtn.innerHTML = `${icon('shield', 15)} 重置通行密钥`
        setError('resetCode', emailErrorText(issued.error))
        return
      }
      const result = await ctx.bridge.resetPassword({ email, ticket: issued.ticket, password })
      resetBusy = false
      submitBtn.disabled = false
      submitBtn.innerHTML = `${icon('shield', 15)} 重置通行密钥`
      if (!result.ok) {
        showError(emailErrorText(result.error))
        return
      }
      ctx.audio.success()
      resetMode = false
      mode = 'login'
      opts.identifier = email
      render()
      toast({
        title: '通行密钥已重置',
        kicker: 'CREDENTIALS ROTATED',
        desc: '其它设备的登录令牌已失效，请用新密钥重新登录。',
        tone: 'green',
        icon: 'check',
        duration: 6200
      })
    })
  }

  /* ---------- validation ---------- */

  /** 离开身份步骤前必须拿到注册票据（票据绑定设备，60 分钟内有效） */
  async function verifyEmailForRegister(): Promise<boolean> {
    const email = currentEmail()
    if (draft.emailTicket && draft.emailTicketFor === email) return true
    if (!draft.emailSentTo || draft.emailSentTo !== email) {
      setError('emailCode', '请先获取邮箱验证码。')
      ctx.audio.error()
      return false
    }
    const codeInput: any = body.querySelector('input[name="emailCode"]')
    const code = String(codeInput?.value || '')
      .replace(/\D/g, '')
      .slice(0, 6)
    if (code.length !== 6) {
      setError('emailCode', '请输入 6 位验证码。')
      codeInput?.focus()
      ctx.audio.error()
      return false
    }
    if (!ctx.bridge?.verifyEmailCode) {
      setError('emailCode', '邮件服务未接入，请更新客户端后重试。')
      return false
    }
    const btn: any = foot.querySelector('[data-next]')
    btn.disabled = true
    btn.innerHTML = `${icon('refresh', 12)} 校验邮箱`
    const result = await ctx.bridge.verifyEmailCode({ email, purpose: 'register', code })
    btn.disabled = false
    btn.innerHTML = `下一步 ${icon('arrow', 12)}`
    if (!result.ok) {
      setError('emailCode', emailErrorText(result.error))
      ctx.audio.error()
      return false
    }
    draft.emailTicket = result.ticket
    draft.emailTicketFor = email
    draft.emailCode = code
    setError('emailCode', '')
    const hint = body.querySelector('[data-field="email"] .field-msg')
    if (hint) hint.textContent = '该邮箱已完成验证，注册后可用于找回密码。'
    const state = body.querySelector('[data-code-state]')
    if (state) state.textContent = '已验证'
    ctx.audio.success()
    return true
  }

  function setError(name: any, msg: any) {
    const fieldEl = body.querySelector(`[data-field="${name}"]`)
    if (!fieldEl) return
    fieldEl.classList.toggle('has-error', Boolean(msg))
    fieldEl.classList.toggle('has-ok', !msg && Boolean(fieldEl.querySelector('input')?.value))
    const m = fieldEl.querySelector('.field-msg')
    if (m) m.textContent = msg || ''
  }

  function validate(which: any) {
    if (which === 0) {
      const callsign = body.querySelector('input[name="callsign"]').value.trim()
      const email = body.querySelector('input[name="email"]').value.trim()
      const password = body.querySelector('input[name="password"]').value
      const confirm = body.querySelector('input[name="confirm"]').value
      const terms = body.querySelector('input[name="terms"]').checked
      let ok = true
      if (!callsign) {
        setError('callsign', '请输入指挥官呼号。')
        ok = false
      } else if (!CALLSIGN_RE.test(callsign)) {
        setError('callsign', '3–16 位，以字母开头，仅限字母、数字、下划线与连字符。')
        ok = false
      } else setError('callsign', '')

      if (!email) {
        setError('email', '请输入联络邮箱，用于识别账号与联机登录。')
        ok = false
      } else if (!EMAIL_RE.test(email)) {
        setError('email', '邮箱格式不正确。')
        ok = false
      } else setError('email', '')

      if (!draft.emailTicket || draft.emailTicketFor !== email) {
        setError('emailCode', '请完成邮箱验证码校验。')
        ok = false
      } else setError('emailCode', '')

      if (password.length < 8) {
        setError('password', '通行密钥至少 8 位。')
        ok = false
      } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError('password', '至少包含一个字母与一个数字。')
        ok = false
      } else setError('password', '')

      if (confirm !== password) {
        setError('confirm', '两次输入的密钥不一致。')
        ok = false
      } else setError('confirm', '')

      const check = body.querySelector('[data-check="terms"]')
      check.classList.toggle('has-error', !terms)
      if (!terms) {
        toast({
          title: '需要同意本地数据条款',
          kicker: 'TERMS REQUIRED',
          desc: '同意条款后才能建立指挥档案。',
          tone: 'red',
          icon: 'alert',
          duration: 4200
        })
        ok = false
      }
      if (!ok) {
        ctx.audio.error()
        const bad = body.querySelector('.field.has-error input, .check.has-error input')
        bad?.focus()
      }
      return ok
    }

    if (which === 1) {
      const displayName = body.querySelector('input[name="displayName"]').value.trim()
      const bio = body.querySelector('textarea[name="bio"]').value
      let ok = true
      if (displayName.length < 2) {
        setError('displayName', '显示名称至少 2 个字符。')
        ok = false
      } else if (displayName.length > 16) {
        setError('displayName', '显示名称最多 16 个字符。')
        ok = false
      } else setError('displayName', '')
      if (bio.length > 120) {
        ok = false
      }
      if (!ok) ctx.audio.error()
      return ok
    }

    if (which === 2) {
      const hw = toHomeworldSelection(draft.homeworld)
      const inRange =
        Number.isInteger(hw.galaxy) &&
        hw.galaxy >= 1 &&
        hw.galaxy <= 16 &&
        Number.isInteger(hw.system) &&
        hw.system >= 1 &&
        hw.system <= 64 &&
        Number.isInteger(hw.orbit) &&
        hw.orbit >= 1 &&
        hw.orbit <= 10
      if (!inRange) {
        toast({
          title: '母星坐标无效',
          kicker: 'HOMEWORLD REQUIRED',
          desc: '请在第 1 周目的星区、恒星系与轨道中各选一项。',
          tone: 'red',
          icon: 'alert'
        })
        ctx.audio.error()
        return false
      }
      return true
    }
    return true
  }

  function collect() {
    if (mode === 'login') return
    if (step === 0) {
      draft.callsign = body.querySelector('input[name="callsign"]')?.value.trim() || draft.callsign
      draft.email = body.querySelector('input[name="email"]')?.value.trim() || draft.email
      draft.emailCode = body.querySelector('input[name="emailCode"]')?.value || draft.emailCode
      draft.password = body.querySelector('input[name="password"]')?.value || draft.password
      draft.confirm = body.querySelector('input[name="confirm"]')?.value || draft.confirm
      draft.terms = body.querySelector('input[name="terms"]')?.checked ?? draft.terms
    } else if (step === 1) {
      draft.displayName = body.querySelector('input[name="displayName"]')?.value.trim() || draft.displayName
      draft.bio = body.querySelector('textarea[name="bio"]')?.value || draft.bio
    }
  }

  function rerenderStep() {
    const y = body.scrollTop
    body.innerHTML = [stepIdentity, stepProfile, stepHomeworld, stepReview][step]!()
    renderRail()
    hydrateAvatars(body)
    hydratePlanets(body)
    bindBody()
    body.scrollTop = y
  }

  /* ---------- loading / submit ---------- */

  function runLoading(account: any, demo: any) {
    const line = document.createElement('div')
    line.className = 'console-loading'
    const steps = demo
      ? ['载入演示档案', '恢复 3 份本地存档', '建立光链路']
      : ['校验身份签名', '写入本地档案', '同步母星坐标', '建立光链路']
    line.innerHTML = `
      <div class="console-loading-inner">
        <h3>${demo ? '正在恢复演示档案' : mode === 'login' ? '正在恢复指挥链路' : '正在建立抵达档案'}</h3>
        <p>FV-ACCESS / ${escapeHTML((account?.callsign || draft.callsign || 'NEW').toUpperCase())}</p>
        <div class="loading-line"><i></i></div>
        <div class="loading-steps">
          ${steps.map((s: any, i: any) => `<div class="loading-step ${i === 0 ? 'is-on' : ''}"><span>${s}</span><span class="dot"></span></div>`).join('')}
        </div>
      </div>
    `
    el.querySelector('.auth-console').appendChild(line)
    const nodes = [...line.querySelectorAll('.loading-step')]
    let i = 0
    const advance = () => {
      nodes.forEach((n: any, k: any) => {
        n.classList.toggle('is-on', k === i)
        n.classList.toggle('is-done', k < i)
      })
      i++
      if (i < nodes.length) setTimeout(advance, 420)
    }
    setTimeout(advance, 380)
    setTimeout(
      () => {
        if (!el.isConnected) return
        ctx.audio.success()
        ctx.completeAuth(account)
      },
      1900 + nodes.length * 120
    )
  }

  function validateDraft() {
    if (!CALLSIGN_RE.test(draft.callsign)) return 0
    if (!EMAIL_RE.test(draft.email)) return 0
    if (!draft.emailTicket || draft.emailTicketFor !== currentEmail()) return 0
    if (draft.password.length < 8 || !/[A-Za-z]/.test(draft.password) || !/\d/.test(draft.password)) return 0
    if (draft.confirm !== draft.password) return 0
    if (!draft.terms) return 0
    if ((draft.displayName || '').trim().length < 2) return 1
    if (!draft.homeworld?.galaxy || !draft.homeworld?.system || !draft.homeworld?.orbit || !draft.homeworld?.planet)
      return 2
    return -1
  }

  async function submitHomeworldEdit() {
    if (!ctx.account) {
      ctx.go('universe', { force: true, fast: true })
      return
    }
    busy = true
    const homeworld = normalizeHomeworld(draft.homeworld)
    const updated = updateAccount(ctx.account.id, { homeworld })
    draft.homeworld = homeworld
    if (updated) ctx.account = updated
    const info = homeworldInfo(homeworld)
    busy = false
    toast({
      title: '母星坐标已更新',
      kicker: 'HOMEWORLD SAVED',
      desc: `${info.name} · ${info.code}`,
      tone: 'cool',
      icon: 'orbit',
      duration: 4600
    })
    ctx.audio.success()
    ctx.go('universe', { force: true, fast: true })
  }

  async function submit() {
    const bad = validateDraft()
    if (bad >= 0) {
      step = bad
      render()
      ctx.audio.error()
      toast({
        title: '档案仍有未完成项',
        kicker: 'INCOMPLETE',
        desc: '已返回需要修改的步骤。',
        tone: 'red',
        icon: 'alert'
      })
      return
    }
    busy = true
    foot.querySelector('[data-next]').disabled = true
    ctx.audio.open()
    try {
      const account = await createAccount({
        callsign: draft.callsign,
        email: draft.email,
        emailTicket: draft.emailTicket,
        password: draft.password,
        displayName: draft.displayName || draft.callsign,
        faction: draft.faction,
        bio: draft.bio,
        avatar: draft.avatar,
        homeworld: { ...draft.homeworld }
      })
      runLoading(account, false)
      ctx.draft = null
    } catch (err) {
      busy = false
      foot.querySelector('[data-next]').disabled = false
      ctx.audio.error()
      const code = String((err as { code?: string } | null)?.code || '')
      const message = err instanceof Error && err.message ? err.message : '本地存储可能已满，请清理站点数据后重试。'
      toast({
        title: '档案建立失败',
        kicker: 'ARCHIVE ERROR',
        desc: message,
        tone: 'red',
        icon: 'alert'
      })
      if (
        code === 'name_taken' ||
        code === 'email_taken' ||
        code === 'email_invalid' ||
        code.startsWith('email_ticket') ||
        code.startsWith('email_verification')
      ) {
        if (
          code === 'email_taken' ||
          code === 'email_invalid' ||
          code.startsWith('email_ticket') ||
          code.startsWith('email_verification')
        ) {
          resetEmailVerification()
        }
        step = 0
        render()
        if (code === 'name_taken') setError('callsign', message)
        else if (code === 'email_taken' || code === 'email_invalid') setError('email', message)
        else setError('emailCode', message)
      }
    }
  }

  /* ---------- file ---------- */

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (!file) return
    if (!/^image\//.test(file.type)) {
      toast({
        title: '文件格式不支持',
        kicker: 'AVATAR',
        desc: '请选择 PNG、JPEG 或 WebP 图片。',
        tone: 'red',
        icon: 'alert'
      })
      return
    }
    if (file.size > 6 * 1024 * 1024) {
      toast({ title: '图片过大', kicker: 'AVATAR', desc: '请选择小于 6 MB 的图片。', tone: 'red', icon: 'alert' })
      return
    }
    ctx.audio.click()
    try {
      draft.avatar = await cropImage(file, 192)
      render()
      toast({ title: '徽记已更新', kicker: 'AVATAR UPLOADED', tone: 'green', icon: 'check', duration: 3200 })
    } catch {
      toast({ title: '无法读取图片', kicker: 'AVATAR', desc: '图片可能已损坏，请换一张。', tone: 'red', icon: 'alert' })
    }
  })

  /* ---------- keyboard ---------- */

  const onKey = (e: any) => {
    if (e.key === 'Enter' && !e.isComposing) {
      const tag = e.target.tagName
      if (tag === 'TEXTAREA') return
      if (e.target.closest?.('[data-region], [data-system], [data-orbit]')) return
      if (editHomeworld) {
        e.preventDefault()
        if (!busy) foot.querySelector('[data-save]')?.click()
        return
      }
      if (mode !== 'register') return
      e.preventDefault()
      if (!busy) foot.querySelector('[data-next]')?.click()
    }
  }
  el.addEventListener('keydown', onKey)

  render()

  return {
    el,
    destroy() {
      el.removeEventListener('keydown', onKey)
      window.clearInterval(cooldownTimer)
      window.removeEventListener('resize', syncPanelRect)
      window.removeEventListener('scroll', syncPanelRect)
      panelObserver?.disconnect()
      panelObserver = null
    }
  }
}

function cropImage(file: any, size: any) {
  return new Promise((resolve: any, reject: any) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')!
      const s = Math.max(size / img.width, size / img.height)
      const w = img.width * s
      const h = img.height * s
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.86))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('image decode failed'))
    }
    img.src = url
  })
}
