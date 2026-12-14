/* ============================================================
   ui · 05 business preview
   ============================================================ */

import { escapeHTML, getSaves, homeworldInfo } from '../state'
import { avatarSlot, icon, orbitMark, planetSlot, toast } from './components'

export function createPreview(ctx: any, opts: any = {}) {
  const account = ctx.account
  const voyage = { ...(ctx.voyage || {}), ...opts }
  const mode = voyage.mode || 'single'
  const saves = getSaves(account.id)
  const universe = voyage.universe
  const hw = account.homeworld ? homeworldInfo(account.homeworld) : null
  const save =
    mode === 'multi'
      ? { name: `${universe?.name || '起源'} · 共享星区`, day: 1, planet: '共享星图' }
      : voyage.save === null
        ? { name: '新建存档', day: 1, planet: hw?.planetName || '待落位' }
        : voyage.save ||
          saves.find((item: any) => item.locked !== true) || { name: '未经记录的抵达', day: 1, planet: '未知坐标' }
  const sidePlanet = hw
    ? `<div class="side-planet" data-code="${escapeHTML(hw.planet.code)}">
          <div class="side-planet-top"><span>HOMEWORLD</span><span class="pill is-on"><i></i>SYNCED</span></div>
          <div class="side-planet-main">
            ${planetSlot(hw.planet.id, 86)}
            <div class="side-planet-copy">
              <b>${escapeHTML(hw.planetName)}</b>
              <span>${escapeHTML(hw.code)}</span>
              <p>${escapeHTML(hw.planet.tags.join(' · '))}</p>
            </div>
          </div>
          <div class="side-rows">
            <div class="side-row"><span>星系</span><b>${escapeHTML(hw.galaxy.name)}</b></div>
            <div class="side-row"><span>轨道</span><b>${escapeHTML(hw.orbit.name)} · ${escapeHTML(hw.orbit.dist)}</b></div>
            <div class="side-row"><span>类型</span><b>${escapeHTML(hw.planet.name)} / ${escapeHTML(hw.planet.code)}</b></div>
            <div class="side-row"><span>权限</span><b class="ok">${mode === 'multi' ? 'SHARED' : 'COMMANDER'}</b></div>
          </div>
        </div>`
    : `<div class="side-planet is-pending" data-code="ON ARRIVAL">
          <div class="side-planet-top"><span>HOMEWORLD</span><span class="pill"><i></i>PENDING</span></div>
          <div class="side-planet-main"><div class="side-planet-copy"><b>出生坐标待定</b><span>SELECT ON DEPARTURE</span><p>单机或宇宙确定后，在出生坐标场景中完成首次落位。</p></div></div>
        </div>`

  const power = [38, 44, 41, 52, 49, 60, 57, 68, 63, 74, 70, 82]
  const W = 520
  const H = 112
  const linePoints = power.map((v: any, i: any) => [
    Math.round((i / (power.length - 1)) * W),
    Math.round(H - (v / 100) * (H - 8) - 2)
  ])
  const linePath = linePoints.map(([x, y]: any, i: any) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')
  const areaPath = `${linePath} L${W} ${H} L0 ${H} Z`

  const el: any = document.createElement('section')
  el.className = 'view preview-view'
  el.innerHTML = `
    <header class="preview-top">
      <button class="ptop-back" type="button" data-back>${icon('back', 13)} 返回甲板</button>
      <div class="ptop-brand">${orbitMark(18)} FACTORIO VUE TS</div>
      <div class="ptop-planet">
        ${planetSlot(hw?.planet.id || 'verdant', 24)}
        <div><b>${escapeHTML(hw?.planetName || '出生坐标待定')}</b><span>${escapeHTML(hw?.code || 'ON ARRIVAL')}</span></div>
      </div>
      <div class="ptop-res">
        <span class="res-item">${icon('power', 12)}<b>486</b> MW <em>+4.1%</em></span>
        <span class="res-item">${icon('database', 12)}<b>12.4k</b> 铁矿</span>
        <span class="res-item">${icon('spark', 12)}<b>342</b> 科研/min</span>
      </div>
      <div class="ptop-user">
        ${avatarSlot(account.profile, 28)}
        <div><b>${escapeHTML(account.profile?.displayName || account.callsign)}</b><span>${escapeHTML(account.callsign)}</span></div>
      </div>
    </header>

    <div class="preview-body">
      <nav class="preview-rail">
        <button class="rail-btn is-on" type="button" data-rail="总览">${icon('grid', 17)}<span>总览</span></button>
        <button class="rail-btn" type="button" data-rail="产线">${icon('industry', 17)}<span>产线</span></button>
        <button class="rail-btn" type="button" data-rail="电力">${icon('power', 17)}<span>电力</span></button>
        <button class="rail-btn" type="button" data-rail="物流">${icon('ship', 17)}<span>物流</span></button>
        <button class="rail-btn" type="button" data-rail="科研">${icon('spark', 17)}<span>科研</span></button>
        <span class="rail-spacer"></span>
        <button class="rail-btn" type="button" data-settings>${icon('settings', 17)}<span>设置</span></button>
      </nav>

      <main class="preview-main">
        <div class="preview-main-head">
          <div>
            <h1>${escapeHTML(save.name)} <span style="color:var(--ink-4);font-size:14px">/ ${mode === 'multi' ? 'SHARED WORLD' : 'LOCAL SAVE'}</span></h1>
            <p>${
              mode === 'multi'
                ? `联机 · ${escapeHTML(universe?.name || '起源')} · ${escapeHTML(universe?.address || 'wss://origin.factory-vue.ts')}`
                : `单机 · 本地存档 · 第 ${save.day || 1} 日`
            } · 母星同步率 98.2% · 光链路稳定</p>
          </div>
          <span class="preview-badge">${icon('eye', 11)} PREVIEW BUILD · 非完整业务</span>
        </div>

        <div class="kpi-grid">
          <div class="kpi">
            <span>${icon('industry', 12)} 总产能</span>
            <b>1,284<i>/min</i></b>
            <em>+12.4% 较上一周期</em>
          </div>
          <div class="kpi">
            <span>${icon('power', 12)} 电力网络</span>
            <b>486<i>MW</i></b>
            <em>+4.1% 供给稳定</em>
          </div>
          <div class="kpi">
            <span>${icon('user', 12)} 常住人口</span>
            <b>12,480</b>
            <em>+128 本周期抵达</em>
          </div>
          <div class="kpi">
            <span>${icon('spark', 12)} 科研产出</span>
            <b>342<i>/min</i></b>
            <em>+8.6% 遗迹解析中</em>
          </div>
        </div>

        <div class="preview-columns">
          <div>
            <section class="preview-panel">
              <div class="pp-head"><span>生产线 · PRODUCTION CHAIN</span><b>4 NODES · 98.2%</b></div>
              <div class="pp-body">
                <div class="chain">
                  <div class="chain-node">
                    <div class="cn-top"><span>N-01</span>${icon('database', 12)}</div>
                    <b>铁矿采掘</b><em>+ 420 /min</em>
                  </div>
                  <span class="chain-arrow"></span>
                  <div class="chain-node">
                    <div class="cn-top"><span>N-02</span>${icon('industry', 12)}</div>
                    <b>初级冶炼</b><em>+ 268 /min</em>
                  </div>
                  <span class="chain-arrow"></span>
                  <div class="chain-node">
                    <div class="cn-top"><span>N-03</span>${icon('settings', 12)}</div>
                    <b>构件装配</b><em>+ 184 /min</em>
                  </div>
                  <span class="chain-arrow"></span>
                  <div class="chain-node">
                    <div class="cn-top"><span>N-04</span>${icon('ship', 12)}</div>
                    <b>轨道物流</b><em>+ 96 /min</em>
                  </div>
                </div>
              </div>
            </section>

            <section class="preview-panel" style="margin-top:12px">
              <div class="pp-head"><span>电力网络 · POWER GRID</span><b>GRID STABLE · 100%</b></div>
              <div class="pp-body">
                <div class="chart">
                  <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
                    <defs>
                      <linearGradient id="pwrGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stop-color="rgba(224,160,97,0.28)" />
                        <stop offset="1" stop-color="rgba(224,160,97,0)" />
                      </linearGradient>
                    </defs>
                    <line class="grid-line" x1="0" y1="20" x2="${W}" y2="20" />
                    <line class="grid-line" x1="0" y1="56" x2="${W}" y2="56" />
                    <line class="grid-line" x1="0" y1="92" x2="${W}" y2="92" />
                    <path class="area" d="${areaPath}" />
                    <path class="line" d="${linePath}" />
                  </svg>
                </div>
                <div class="chart-meta"><span>12 周期平均负载 68%</span><span>峰值 <b>82%</b> · 无过载</span></div>
              </div>
            </section>
          </div>

          <section class="preview-panel">
            <div class="pp-head"><span>任务队列 · QUEUE</span><b>3 ACTIVE</b></div>
            <div class="pp-body" style="padding:0 14px 8px">
              <table class="mission-table">
                <thead><tr><th>任务</th><th>进度</th><th>状态</th></tr></thead>
                <tbody>
                  <tr><td><b>扩建冶炼阵列</b></td><td>68%</td><td><span class="pill is-warn"><i></i>进行中</span></td></tr>
                  <tr><td><b>扫描遗迹环带</b></td><td>41%</td><td><span class="pill is-warn"><i></i>进行中</span></td></tr>
                  <tr><td><b>训练第二批工程师</b></td><td>100%</td><td><span class="pill is-on"><i></i>已完成</span></td></tr>
                </tbody>
              </table>
            </div>
            <div class="pp-head" style="border-top:1px solid var(--line);border-bottom:0"><span>下个周期</span><b>+ 3 任务</b></div>
            <div class="pp-body" style="padding-top:0">
              <div class="loading-line"><i></i></div>
              <div class="chart-meta"><span>业务模块总览</span><span>OVERVIEW</span></div>
            </div>
          </section>
        </div>
      </main>

      <aside class="preview-side">
        ${sidePlanet}
        <div class="side-note">
          <b>ARRIVAL NOTE</b>
          这是跃迁后的总览预览，用于确认场景衔接与信息架构。完整产线、电力与物流在真实工厂界面中继续。
        </div>
        <button class="side-back" type="button" data-back>${icon('back', 13)} 返回指挥甲板</button>
      </aside>
    </div>
  `

  el.querySelectorAll('[data-back]').forEach((b: any) => {
    b.addEventListener('click', () => {
      ctx.audio.click()
      ctx.go('hub')
    })
  })
  el.querySelector('[data-settings]').addEventListener('click', () => {
    ctx.audio.click()
    ctx.openSettings()
  })
  el.querySelectorAll('[data-rail]').forEach((b: any) => {
    b.addEventListener('click', () => {
      if (b.classList.contains('is-on')) return
      ctx.audio.hover()
      toast({
        title: '模块未接入预览',
        kicker: 'OVERVIEW BUILD',
        desc: `「${b.dataset.rail}」暂未加入总览预览，请进入真实工厂继续操作。`,
        tone: 'cool',
        icon: 'info',
        duration: 4200
      })
    })
  })

  ctx.world.setHomeworld(account.homeworld)

  return { el, destroy() {} }
}
