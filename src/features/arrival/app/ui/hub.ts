/* ============================================================
   ui · 03 command deck / hub
   ============================================================ */

import {
  deleteOnlineCharacter,
  escapeHTML,
  factionById,
  formatDay,
  getSaves,
  homeworldInfo,
  logout,
  playtimeTotal,
  rebindAccountRegion,
  relativeTime
} from '../state'
import { UNIVERSES } from '../data'
import { avatarSlot, confirmModal, confirmTypedModal, icon, planetSlot, toast } from './components'

const RANKS: any[] = [
  { name: '见习协调员', en: 'JUNIOR COORDINATOR', at: 0 },
  { name: '三级指挥官', en: 'COMMANDER III', at: 5 },
  { name: '二级指挥官', en: 'COMMANDER II', at: 20 },
  { name: '一级指挥官', en: 'COMMANDER I', at: 50 },
  { name: '资深指挥官', en: 'SENIOR COMMANDER', at: 100 },
  { name: '抵达者', en: 'THE ARRIVED', at: 200 }
]

const REGION_ERRORS: Record<string, string> = {
  region_not_pending_review: '该账号的发行区不在待复核状态，无需校准。',
  region_review_used: '这次复核纠偏的机会已经用过了。',
  region_review_locked: '账号已落户，发行区已写进母星坐标，不能再改。',
  account_disabled: '该账号已被禁用。',
  unauthorized: '登录状态已失效，请重新登录。',
  RATE_LIMITED: '操作过于频繁，请稍后再试。',
  network: '无法连接服务器，请检查网络后重试。',
  timeout: '服务器响应超时，请重试。',
  request_failed: '服务器拒绝了本次校准，请稍后重试。'
}

const CHARACTER_ERRORS: Record<string, string> = {
  confirm_mismatch: '呼号不一致，未执行删除。',
  character_not_found: '该宇宙没有可删除的角色。',
  universe_mismatch: '服务器宇宙与当前部署不一致，请刷新后重试。',
  account_disabled: '该账号已被禁用。',
  unauthorized: '登录状态已失效，请重新登录。',
  RATE_LIMITED: '操作过于频繁，请稍后再试。',
  network: '无法连接服务器，请检查网络后重试。',
  timeout: '服务器响应超时，请重试。',
  request_failed: '服务器拒绝了本次删除，请稍后重试。'
}

/** 指挥甲板的发行区行：只在服务端返回过绑定时渲染；`2e00` 待复核时给出一次性纠偏入口。 */
function regionMarkup(region: any): string {
  if (!region || typeof region.code !== 'string' || !region.code) return ''
  const pending = region.needsReview === true
  const used = region.reviewUsed === true
  const status = pending ? (used ? '待人工复核' : '待复核') : ''
  return `
    <div class="hub-region ${pending ? 'is-review' : ''}" data-region>
      <div class="hub-region-row">
        <span class="hub-region-kicker">发行区 / REGION</span>
        <b class="mono">${escapeHTML(region.code)}</b>
        <span class="hub-region-name">${escapeHTML(region.name || '')}</span>
        ${status ? `<em>${status}</em>` : ''}
      </div>
      ${
        pending && !used
          ? `<button type="button" class="hub-region-fix" data-region-fix>
        重新校准发行区${icon('arrow', 12)}
      </button>
      <span class="hub-region-note">按当前出口 IP 重解析，每账号仅一次，落户后不可校准</span>`
          : ''
      }
    </div>
  `
}

export function createHub(ctx: any) {
  const account = ctx.account
  const profile = account.profile || {}
  const faction = factionById(profile.faction)
  const hw = account.homeworld ? homeworldInfo(account.homeworld) : null
  const saves = getSaves(account.id).filter((save: any) => save.locked !== true)
  const totalHours = Math.round(playtimeTotal(saves) / 60)
  const days = Math.max(1, Math.floor((Date.now() - (account.createdAt || Date.now())) / 86400000))
  let rank = RANKS[0]
  for (const r of RANKS) if (totalHours >= r.at) rank = r
  const next = RANKS[Math.min(RANKS.length - 1, RANKS.indexOf(rank) + 1)]
  const span = Math.max(1, next.at - rank.at)
  const xp = next === rank ? 100 : Math.min(100, Math.round(((totalHours - rank.at) / span) * 100))
  const online = UNIVERSES[0]!

  const el: any = document.createElement('section')
  el.className = 'view hub-view'
  el.innerHTML = `
    <header class="hub-head" data-reveal style="--d:0">
      <div class="hub-head-left">
        <div class="eyebrow">COMMAND DECK · 指挥甲板</div>
        <h1>FV / ${escapeHTML(account.callsign)}</h1>
      </div>
      <div class="hub-head-right">
        <span class="live"><i></i>LINK STABLE</span>
        <span>${formatDay(new Date())}</span>
        <span class="mono">BUILD 0.9.4</span>
      </div>
    </header>

    <aside class="hub-profile panel">
      <div class="hub-profile-top">
        ${avatarSlot(profile, 66)}
        <div class="hub-profile-id">
          <b>${escapeHTML(profile.displayName || account.callsign)}</b>
          <span>${escapeHTML(account.callsign)}</span>
          <div class="hub-faction"><i></i>${escapeHTML(faction.name)}</div>
        </div>
      </div>

      <div class="hub-rank">
        <div class="hub-rank-row"><span>军衔 / RANK</span><b>${rank.name}</b></div>
        <div class="hub-xp"><span style="width:${xp}%"></span></div>
        <div class="hub-rank-row" style="margin-top:6px;font-size:12px">
          <span>${rank.en.split(' ')[0]}</span><b>${xp}% → ${next.en}</b>
        </div>
      </div>

      <div class="hub-stats">
        <div class="hub-stat"><span>本地存档</span><b>${saves.length}<i>SLOTS</i></b></div>
        <div class="hub-stat"><span>累计游玩</span><b>${totalHours}<i>HRS</i></b></div>
        <div class="hub-stat"><span>在役天数</span><b>${days}<i>DAY</i></b></div>
        <div class="hub-stat"><span>联机宇宙</span><b>1<i>ONLINE</i></b></div>
      </div>

      <div class="hub-homeworld ${hw ? '' : 'is-empty'}">
        ${
          hw
            ? `${planetSlot(hw.planet.id, 36)}
        <div class="hub-homeworld-copy">
          <b>${escapeHTML(hw.name)}</b>
          <span>${escapeHTML(hw.code)}</span>
        </div>
        ${icon('orbit', 14)}`
            : `${icon('orbit', 20)}
        <div class="hub-homeworld-copy">
          <b>尚未选择母星</b>
          <span>首次抵达时确定</span>
        </div>`
        }
      </div>

      <div data-region-slot>${regionMarkup(account.region)}</div>
    </aside>

    <section class="hub-main">
      <div class="hub-title">
        <div>
          <div class="eyebrow">NEXT ARRIVAL · 下一次抵达</div>
          <h2>选择你的<span>下一次抵达</span></h2>
        </div>
        <span class="seq">SEQ / ${String(saves.length + 1).padStart(2, '0')} · LOCAL</span>
      </div>

      <div class="mission-grid">
        <button class="mission-card" type="button" data-single data-index="01" style="--mglow:rgba(224,160,97,.14)">
          <span class="mission-top">
            <span class="mission-ico">${icon('play', 16)}</span>
            <span class="mission-tag">SOLO · LOCAL ARCHIVE</span>
          </span>
          <h3>单人游戏</h3>
          <div class="m-en">CONTINUE YOUR COLONY</div>
          <p>进入本地存档阵列继续远征；没有存档时，从母星坐标建立第一颗行星。</p>
          <div class="mission-foot">
            <span class="mission-meta">${saves.length} 份存档 <i></i> 最近 ${saves[0] ? relativeTime(saves[0].updated) : '无记录'}</span>
            <span class="mission-go">${icon('arrow', 14)}</span>
          </div>
        </button>

        <div class="mission-slot">
          <button class="mission-card is-multi" type="button" data-multi data-index="02">
            <span class="mission-top">
              <span class="mission-ico">${icon('globe', 16)}</span>
              <span class="mission-tag">MULTIPLAYER · UNIVERSE</span>
            </span>
            <h3>联机游戏</h3>
            <div class="m-en">JOIN A SHARED UNIVERSE</div>
            <p>选择一个宇宙，与其它指挥官共享星图、市场与产线。当前内置宇宙「起源」可用。</p>
            <div class="mission-foot">
              <span class="mission-meta">${online.code} <i></i> ${online.pop}/${online.cap} 在线 <i></i> ${online.latency}</span>
              <span class="mission-go">${icon('arrow', 14)}</span>
            </div>
          </button>
          <button class="mission-danger" type="button" data-delete-character title="删除该宇宙的角色">
            ${icon('alert', 11)} 删除角色
          </button>
        </div>
      </div>

      <div class="utility-grid">
        <button class="utility-tile" type="button" data-saves>
          <span class="u-ico">${icon('archive', 15)}</span>
          <span><b>单机存档管理</b><span>${saves.length} SLOTS · LOCAL</span></span>
        </button>
        <button class="utility-tile" type="button" data-settings>
          <span class="u-ico">${icon('settings', 15)}</span>
          <span><b>设置</b><span>DISPLAY · AUDIO · EVENTS</span></span>
        </button>
        <button class="utility-tile is-danger" type="button" data-logout>
          <span class="u-ico">${icon('logout', 15)}</span>
          <span><b>退出登录</b><span>END SESSION · KEEP LOCAL DATA</span></span>
        </button>
      </div>
    </section>

    <div class="hub-feed" data-feed data-reveal style="--d:3">
      <div class="feed-head"><span>DEEP SPACE FEED</span></div>
      <div data-feed-list></div>
    </div>

    <div class="hub-telemetry" data-reveal style="--d:4">
      <div><i>SECTOR</i><b>${escapeHTML(hw?.code || 'UNASSIGNED')}</b></div>
      <div><i>ORBIT</i><b>${hw ? `${escapeHTML(hw.orbit.name)} · ${escapeHTML(hw.orbit.dist)}` : 'ON ARRIVAL'}</b></div>
      <div><i>ARRAY</i><b>94.2% NOMINAL</b></div>
      <div><i>UPLINK</i><b>18 MS</b></div>
    </div>
  `

  const feedList = el.querySelector('[data-feed-list]')
  const feed = [
    { text: '起源宇宙心跳正常，光链路 18 ms。', t: 'LIVE' },
    { text: `轨道船坞完成第 ${days + 41} 次自动补给。`, t: 'DOCK' },
    { text: '深空阵列捕获 3 条未识别脉冲信号。', t: 'ARRAY' }
  ]

  function renderFeed() {
    feedList.innerHTML = feed
      .slice(0, 4)
      .map(
        (f: any) => `
      <div class="feed-item"><span class="dot"></span><p>${escapeHTML(f.text)}</p><span>${f.t}</span></div>
    `
      )
      .join('')
  }
  renderFeed()

  const ambient = [
    '母星大气环流稳定，太阳能阵列 +4%。',
    '一位未署名指挥官在起源宇宙建立了前哨。',
    '航运队列已清空，下一次补给窗口 00:42。',
    '长周期彗星进入外环，观测阵列已转向。',
    '本地档案完成一次静默快照。'
  ]
  let amb = 0
  const timer = setInterval(() => {
    feed.unshift({ text: ambient[amb++ % ambient.length]!, t: formatClock(new Date()) })
    renderFeed()
  }, 11000)

  function formatClock(d: any) {
    return d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
  }

  /* events */
  const unsubEvents = ctx.subscribeEvents((ev: any) => {
    if (!ev) return
    feed.unshift({ text: `${ev.title} · ${ev.desc}`, t: 'NOW' })
    renderFeed()
  })

  /* 3d labels removed in favor of a cleaner deck composition */

  /* actions */
  el.querySelector('[data-single]').addEventListener('click', () => {
    ctx.audio.click()
    ctx.go('archive')
  })
  el.querySelector('[data-multi]').addEventListener('click', () => {
    ctx.audio.click()
    ctx.go('universe')
  })
  el.querySelector('[data-saves]').addEventListener('click', () => {
    ctx.audio.click()
    ctx.openSaves(account)
  })
  el.querySelector('[data-settings]').addEventListener('click', () => {
    ctx.audio.click()
    ctx.openSettings()
  })
  el.querySelector('[data-logout]').addEventListener('click', async () => {
    ctx.audio.click()
    const ok = await confirmModal({
      title: '结束本次指挥会话？',
      sub: 'END SESSION',
      desc: '本地档案与存档不会被删除。下次可以使用呼号与通行密钥重新接入。',
      confirmText: '退出登录',
      danger: true
    })
    if (!ok) return
    logout()
    ctx.setAccount(null)
    ctx.go('brand')
  })

  el.querySelector('[data-delete-character]')?.addEventListener('click', async () => {
    ctx.audio.click()
    const callsign = String(account.callsign || '')
    const ok = await confirmTypedModal({
      title: '删除该宇宙的角色？',
      sub: 'DELETE CHARACTER · IRREVERSIBLE',
      desc: `将永久删除 <b>${escapeHTML(callsign)}</b> 在「${escapeHTML(online.name)}」宇宙的全部角色痕迹：母星归属、工厂与科技进度、市场挂单、未用完的邀请码、来访授权票据。母星坐标会释放，可被其他指挥官重新落户。账号与本机单机存档不受影响。`,
      expect: callsign,
      label: '输入呼号以确认',
      confirmText: '永久删除角色'
    })
    if (!ok) return
    const button = el.querySelector('[data-delete-character]')
    if (button) {
      button.disabled = true
      button.textContent = '正在删除…'
    }
    const result = await deleteOnlineCharacter(callsign)
    if (!result || result.ok !== true) {
      const code = String(result?.error || 'request_failed')
      toast({
        title: '删除角色失败',
        kicker: 'CHARACTER',
        desc: CHARACTER_ERRORS[code] || CHARACTER_ERRORS.request_failed,
        tone: 'red',
        icon: 'alert',
        duration: 5400
      })
      if (button) {
        button.disabled = false
        button.innerHTML = `${icon('alert', 11)} 删除角色`
      }
      return
    }
    ctx.setAccount({ ...ctx.account, homeworld: null })
    toast({
      title: '角色已删除',
      kicker: 'CHARACTER',
      desc: result.releasedPlanets.length
        ? `母星 ${result.releasedPlanets.join('、')} 已释放，可重新落户。下次进入会重新选择开局。`
        : '该宇宙的角色痕迹已清空，下次进入会重新选择开局。',
      tone: 'green',
      icon: 'check',
      duration: 6000
    })
    ctx.go('hub', { force: true })
  })

  function bindRegionFix() {
    const button = el.querySelector('[data-region-fix]')
    if (!button) return
    button.addEventListener('click', async () => {
      ctx.audio.click()
      const ok = await confirmModal({
        title: '重新校准发行区？',
        sub: 'REGION REVIEW · ONCE',
        desc: '按当前出口 IP 重新解析国家/地区。每个账号只有一次机会，且落户后发行区已写进母星坐标，不能再改。',
        confirmText: '开始校准'
      })
      if (!ok) return
      button.disabled = true
      button.textContent = '校准中…'
      const result = await rebindAccountRegion()
      const slot = el.querySelector('[data-region-slot]')
      if (!result || result.ok !== true) {
        const code = String(result?.error || 'request_failed')
        toast({
          title: '发行区校准失败',
          kicker: 'REGION',
          desc: REGION_ERRORS[code] || REGION_ERRORS.request_failed,
          tone: 'red',
          icon: 'alert',
          duration: 5200
        })
        button.disabled = false
        button.innerHTML = `重新校准发行区${icon('arrow', 12)}`
        return
      }
      ctx.account = { ...ctx.account, region: result.region }
      if (slot) slot.innerHTML = regionMarkup(result.region)
      bindRegionFix()
      const stillPending = result.region.needsReview === true
      toast({
        title: stillPending ? '仍未解析出国家/地区' : `发行区已校准为 ${result.region.name}`,
        kicker: 'REGION',
        desc: stillPending ? '这次机会已用完，账号转入人工复核。' : `新发行区 ${result.region.code}；落户后不可再更改。`,
        tone: stillPending ? '' : 'green',
        icon: stillPending ? 'info' : 'check',
        duration: 5600
      })
    })
  }
  bindRegionFix()

  el.addEventListener('pointerenter', () => ctx.audio.hover(), { once: true })

  return {
    el,
    destroy() {
      clearInterval(timer)
      unsubEvents()
    }
  }
}
