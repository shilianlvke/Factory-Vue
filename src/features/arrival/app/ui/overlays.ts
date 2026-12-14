/* ============================================================
   ui · overlays (settings / saves / legal)
   ============================================================ */

import { escapeHTML, getSaves, getSettings, homeworldInfo, relativeTime, resetStore, setSettings } from '../state'
import { closeModal, confirmModal, icon, openModal, planetSlot, toast } from './components'

const QUALITY = [
  ['ultra', '极致', '原生分辨率 · 4× MSAA'],
  ['high', '高', '推荐档位 · 平衡画质'],
  ['balanced', '均衡', '中端显卡 / 核显'],
  ['saver', '省电', '低分辨率 · 关闭 MSAA']
]

const EVENTS = [
  ['frequent', '频繁', '16–28 秒'],
  ['standard', '标准', '32–54 秒'],
  ['rare', '稀有', '62–96 秒'],
  ['off', '关闭', '仅静态星空']
]

const MOTION = [
  ['full', '完整', '运镜 / 视差 / 漂浮'],
  ['reduced', '克制', '缩短过渡与动效'],
  ['static', '静止', '瞬时切换，无漂浮']
]

export function openSettings(ctx: any) {
  const st = getSettings()
  const seg = (name: any, rows: any, value: any) => `
    <div class="seg" data-seg="${name}">
      ${rows.map(([v, label]: any) => `<button type="button" data-value="${v}" class="${value === v ? 'is-on' : ''}">${label}</button>`).join('')}
    </div>
  `
  const toggle = (name: any, label: any, desc: any, on: any) => `
    <div class="switch-row">
      <div class="switch-copy"><b>${label}</b><span>${desc}</span></div>
      <button class="switch ${on ? 'is-on' : ''}" type="button" data-toggle="${name}" aria-pressed="${on}"></button>
    </div>
  `

  openModal({
    title: '设置',
    sub: 'SYSTEM CONFIG · LOCAL',
    wide: true,
    body: `
      <div style="display:grid;gap:22px">
        <section>
          <div class="hw-label" style="margin-top:0"><b>渲染质量</b> QUALITY</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
            ${seg(
              'quality',
              QUALITY.map(([v, l]: any) => [v, l]),
              st.quality
            )}
            <span class="mono" style="font-size:12px;color:var(--ink-4)">${QUALITY.find((q: any) => q[0] === st.quality)?.[2] || ''}</span>
          </div>
        </section>

        <section>
          <div class="hw-label"><b>随机星空事件</b> EVENTS</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
            ${seg('events', EVENTS, st.events)}
            <span class="mono" style="font-size:12px;color:var(--ink-4)">${EVENTS.find((e: any) => e[0] === st.events)?.[2] || ''}</span>
          </div>
        </section>

        <section>
          <div class="hw-label"><b>动态效果</b> MOTION</div>
          ${seg('motion', MOTION, st.motion)}
        </section>

        <section>
          <div class="hw-label"><b>界面与诊断</b> INTERFACE</div>
          ${toggle('sound', '界面音效', '程序化环境低鸣与操作提示音', st.sound)}
          ${toggle('fps', '帧率读数', '在 HUD 右侧显示实时 FPS', st.fps)}
        </section>

        <section style="display:flex;align-items:center;justify-content:space-between;gap:16px;padding-top:4px">
          <div>
            <div class="switch-copy"><b>清空本地档案</b><span>删除账号、会话、存档与设置，无法撤销</span></div>
          </div>
          <button class="btn btn-danger btn-sm" type="button" data-reset>${icon('trash', 12)} 清空并重启</button>
        </section>
      </div>
    `,
    foot: `
      <span class="foot-note">设置立即生效，并写入本地档案。</span>
      <button class="btn btn-primary" type="button" data-done>完成</button>
    `,
    onReady: (root: any) => {
      root.querySelector('[data-done]').addEventListener('click', () => closeModal())

      root.querySelectorAll('[data-seg]').forEach((group: any) => {
        group.querySelectorAll('button').forEach((b: any) => {
          b.addEventListener('click', () => {
            if (b.classList.contains('is-on')) return
            group.querySelectorAll('button').forEach((x: any) => x.classList.remove('is-on'))
            b.classList.add('is-on')
            const name = group.dataset.seg
            const value = b.dataset.value
            setSettings({ [name]: value })
            ctx.audio.click()
            if (name === 'quality') {
              ctx.world.applyQuality(value)
              const note = group.parentElement.querySelector('.mono')
              if (note) note.textContent = QUALITY.find((q: any) => q[0] === value)?.[2] || ''
            }
            if (name === 'events') {
              ctx.world.events.setFrequency(value)
              const note = group.parentElement.querySelector('.mono')
              if (note) note.textContent = EVENTS.find((e: any) => e[0] === value)?.[2] || ''
              if (value !== 'off') {
                toast({
                  title: '星空事件已启用',
                  kicker: 'EVENT SCHEDULER',
                  desc: EVENTS.find((e: any) => e[0] === value)?.[2],
                  tone: 'cool',
                  icon: 'spark',
                  duration: 3600
                })
              }
            }
            if (name === 'motion') ctx.applyMotion(value)
          })
        })
      })

      root.querySelectorAll('[data-toggle]').forEach((b: any) => {
        b.addEventListener('click', () => {
          const name = b.dataset.toggle
          const on = !b.classList.contains('is-on')
          b.classList.toggle('is-on', on)
          b.setAttribute('aria-pressed', String(on))
          setSettings({ [name]: on })
          if (name === 'sound') ctx.audio.setEnabled(on)
          if (name === 'fps') ctx.refreshHud()
          ctx.audio.click()
        })
      })

      root.querySelector('[data-reset]').addEventListener('click', async () => {
        const ok = await confirmModal({
          title: '清空全部本地档案？',
          sub: 'DESTRUCTIVE ACTION',
          desc: '账号、会话、存档、设置与母星坐标都会被删除，页面将重新启动。此操作无法撤销。',
          confirmText: '清空并重启',
          danger: true
        })
        if (!ok) return
        ctx.bridge?.resetLocalData?.()
        resetStore()
        setTimeout(() => location.reload(), 280)
      })
    }
  })
}

export function openSaves(ctx: any, account: any) {
  const saves = getSaves(account.id)
  const playableSaves = saves.filter((save: any) => save.locked !== true)
  const hw = account.homeworld ? homeworldInfo(account.homeworld) : null
  const hasSave = saves.length > 0
  const hasPlayable = playableSaves.length > 0
  openModal({
    title: '单机存档',
    sub: `LOCAL ARCHIVE · ${account.callsign} · ${saves.length ? `${saves.length} ${saves.length === 1 ? 'SLOT' : 'SLOTS'}` : 'EMPTY'}`,
    wide: true,
    body: hasSave
      ? `
      <div class="save-list">
        ${saves
          .map(
            (s: any) => `
          <div class="save-item ${s.locked ? 'is-locked' : ''}">
            ${planetSlot(s.planetId || hw?.planet.id || 'verdant', 42)}
            <div class="save-item-main">
              <b>${escapeHTML(s.name)}</b>
              <span>周期 ${Number(s.cycle) || 1} · ${escapeHTML(s.planet || hw?.name || '未知坐标')}${
                s.locked ? ` · 归属 ${escapeHTML(s.ownerName || '未知账号')}` : ''
              }</span>
              <em>${escapeHTML(s.playtime || '0h 00m')} · 更新于 ${relativeTime(s.updated)}</em>
            </div>
            <div class="save-actions">
              ${
                s.locked
                  ? `<button class="btn btn-sm btn-ghost" type="button" disabled>${icon('lock', 11)} 已锁定</button>`
                  : `<button class="btn btn-sm btn-amber" type="button" data-load="${s.id}">${icon('play', 11)} 载入</button>`
              }
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `
      : `<div class="empty">本机还没有单机存档。<br />选择“开始新远征”会按你的母星坐标建立第一颗星球。</div>`,
    foot: `
      <span class="foot-note">单机存档只保存在当前浏览器；导入、导出与清档在游戏内“数据”页完成。</span>
      <button class="btn btn-ghost" type="button" data-close>关闭</button>
      ${
        hasPlayable
          ? `<button class="btn btn-primary" type="button" data-manage>${icon('settings', 12)} 打开数据管理</button>`
          : `<button class="btn btn-primary" type="button" data-new>${icon('plus', 12)} 开始新远征</button>`
      }
    `,
    onReady: (root: any) => {
      root.querySelector('[data-close]').addEventListener('click', () => closeModal())
      root.querySelector('[data-manage]')?.addEventListener('click', () => {
        closeModal()
        ctx.bridge?.openDataManager?.(ctx.account)
      })
      root.querySelector('[data-new]')?.addEventListener('click', () => {
        closeModal()
        ctx.audio.open()
        setTimeout(() => ctx.startVoyage({ mode: 'single', save: null }), 280)
      })
      root.querySelectorAll('[data-load]').forEach((b: any) => {
        b.addEventListener('click', () => {
          const save = playableSaves.find((s: any) => s.id === b.dataset.load)
          if (!save) return
          closeModal()
          ctx.audio.open()
          setTimeout(() => ctx.startVoyage({ mode: 'single', save }), 280)
        })
      })
    }
  })
}

export function openTerms() {
  openModal({
    title: '抵达协议与本地数据条款',
    sub: 'ARRIVAL PROTOCOL · LOCAL TERMS',
    wide: true,
    body: `
      <div style="font-size:13.5px;line-height:1.9;color:var(--ink-2);display:grid;gap:14px">
        <p><b style="color:var(--ink)">1. 服务范围</b><br />抵达协议负责账号建立、母星选择、单机存档入口与联机宇宙连接。完成跃迁后会进入真实的工厂经营界面，不再只是静态演示。</p>
        <p><b style="color:var(--ink)">2. 本地与联机数据</b><br />抵达档案写入浏览器 <span class="mono">localStorage</span>（键名 <span class="mono">factory-vue.arrival.v2</span>），通行密钥仅保存加盐哈希。单人存档默认留在本机；首次进入联机宇宙时，昵称、简介、头像与母星资料会同步到所选服务器。</p>
        <p><b style="color:var(--ink)">3. 设备与安全</b><br />联机账号会绑定当前设备，并在服务器保留登录令牌。请勿在共享设备上勾选“保持本地会话”；离开甲板前请退出登录。</p>
        <p><b style="color:var(--ink)">4. 第三方资源</b><br />界面使用 Three.js、Archivo 与 JetBrains Mono 等开源资源；游戏 Logo 来自项目 <span class="mono">public/Logo.svg</span>。</p>
        <p><b style="color:var(--ink)">5. 备案信息</b><br />页脚备案号为占位内容，正式上线前必须替换为真实备案信息。</p>
      </div>
    `,
    foot: `<button class="btn btn-primary" type="button" data-ok>我知道了</button>`,
    onReady: (root: any) => {
      root.querySelector('[data-ok]').addEventListener('click', () => closeModal())
    }
  })
}

export function openLegal(kind: any) {
  const icp = kind === 'icp'
  openModal({
    title: icp ? 'ICP 备案信息（占位）' : '公安联网备案信息（占位）',
    sub: 'COMPLIANCE PLACEHOLDER',
    body: `
      <p style="font-size:13px;line-height:1.85;color:var(--ink-2)">
        当前展示的是占位备案号：<span class="mono" style="color:var(--amber-2)">${icp ? '蜀ICP备2026000000号-1' : '川公网安备 51010000000000号'}</span>。
        正式发布前必须替换为真实主体备案信息，并将链接指向工信部或公安备案查询页面。
      </p>
      <div class="form-note" style="margin-top:16px">${icon('alert', 14)}<span>占位备案号不得用于生产环境。</span></div>
    `,
    foot: `<button class="btn btn-primary" type="button" data-ok>关闭</button>`,
    onReady: (root: any) => {
      root.querySelector('[data-ok]').addEventListener('click', () => closeModal())
    }
  })
}
