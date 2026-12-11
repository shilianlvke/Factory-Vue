/* ============================================================
   ui · overlays (settings / saves / legal)
   ============================================================ */

import {
  addSave,
  escapeHTML,
  getSaves,
  getSettings,
  homeworldInfo,
  relativeTime,
  removeSave,
  resetStore,
  setSettings,
} from '../state.js';
import {
  closeModal,
  confirmModal,
  icon,
  openModal,
  planetSlot,
  toast,
} from './components.js';

const QUALITY = [
  ['ultra', '极致', '原生分辨率 · 4× MSAA'],
  ['high', '高', '推荐档位 · 平衡画质'],
  ['balanced', '均衡', '中端显卡 / 核显'],
  ['saver', '省电', '低分辨率 · 关闭 MSAA'],
];

const EVENTS = [
  ['frequent', '频繁', '16–28 秒'],
  ['standard', '标准', '32–54 秒'],
  ['rare', '稀有', '62–96 秒'],
  ['off', '关闭', '仅静态星空'],
];

const MOTION = [
  ['full', '完整', '运镜 / 视差 / 漂浮'],
  ['reduced', '克制', '缩短过渡与动效'],
  ['static', '静止', '瞬时切换，无漂浮'],
];

export function openSettings(ctx) {
  const st = getSettings();
  const seg = (name, rows, value) => `
    <div class="seg" data-seg="${name}">
      ${rows.map(([v, label]) => `<button type="button" data-value="${v}" class="${value === v ? 'is-on' : ''}">${label}</button>`).join('')}
    </div>
  `;
  const toggle = (name, label, desc, on) => `
    <div class="switch-row">
      <div class="switch-copy"><b>${label}</b><span>${desc}</span></div>
      <button class="switch ${on ? 'is-on' : ''}" type="button" data-toggle="${name}" aria-pressed="${on}"></button>
    </div>
  `;

  openModal({
    title: '设置',
    sub: 'SYSTEM CONFIG · LOCAL',
    wide: true,
    body: `
      <div style="display:grid;gap:22px">
        <section>
          <div class="hw-label" style="margin-top:0"><b>渲染质量</b> QUALITY</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
            ${seg('quality', QUALITY.map(([v, l]) => [v, l]), st.quality)}
            <span class="mono" style="font-size:8px;color:var(--ink-4)">${QUALITY.find((q) => q[0] === st.quality)?.[2] || ''}</span>
          </div>
        </section>

        <section>
          <div class="hw-label"><b>随机星空事件</b> EVENTS</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
            ${seg('events', EVENTS, st.events)}
            <span class="mono" style="font-size:8px;color:var(--ink-4)">${EVENTS.find((e) => e[0] === st.events)?.[2] || ''}</span>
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
    onReady: (root) => {
      root.querySelector('[data-done]').addEventListener('click', () => closeModal());

      root.querySelectorAll('[data-seg]').forEach((group) => {
        group.querySelectorAll('button').forEach((b) => {
          b.addEventListener('click', () => {
            if (b.classList.contains('is-on')) return;
            group.querySelectorAll('button').forEach((x) => x.classList.remove('is-on'));
            b.classList.add('is-on');
            const name = group.dataset.seg;
            const value = b.dataset.value;
            setSettings({ [name]: value });
            ctx.audio.click();
            if (name === 'quality') {
              ctx.world.applyQuality(value);
              const note = group.parentElement.querySelector('.mono');
              if (note) note.textContent = QUALITY.find((q) => q[0] === value)?.[2] || '';
            }
            if (name === 'events') {
              ctx.world.events.setFrequency(value);
              const note = group.parentElement.querySelector('.mono');
              if (note) note.textContent = EVENTS.find((e) => e[0] === value)?.[2] || '';
              if (value !== 'off') {
                toast({ title: '星空事件已启用', kicker: 'EVENT SCHEDULER', desc: EVENTS.find((e) => e[0] === value)?.[2], tone: 'cool', icon: 'spark', duration: 3600 });
              }
            }
            if (name === 'motion') ctx.applyMotion(value);
          });
        });
      });

      root.querySelectorAll('[data-toggle]').forEach((b) => {
        b.addEventListener('click', () => {
          const name = b.dataset.toggle;
          const on = !b.classList.contains('is-on');
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-pressed', String(on));
          setSettings({ [name]: on });
          if (name === 'sound') ctx.audio.setEnabled(on);
          if (name === 'fps') ctx.refreshHud();
          ctx.audio.click();
        });
      });

      root.querySelector('[data-reset]').addEventListener('click', async () => {
        const ok = await confirmModal({
          title: '清空全部本地档案？',
          sub: 'DESTRUCTIVE ACTION',
          desc: '账号、会话、存档、设置与母星坐标都会被删除，页面将重新启动。此操作无法撤销。',
          confirmText: '清空并重启',
          danger: true,
        });
        if (!ok) return;
        resetStore();
        location.reload();
      });
    },
  });
}

export function openSaves(ctx, account) {
  const saves = getSaves(account.id);
  const hw = homeworldInfo(account.homeworld);
  openModal({
    title: '单机存档',
    sub: `LOCAL ARCHIVE · ${account.callsign} · ${saves.length} SLOTS`,
    wide: true,
    body: saves.length ? `
      <div class="save-list">
        ${saves.map((s) => `
          <div class="save-item">
            ${planetSlot(s.planetId || hw.planet.id, 42)}
            <div class="save-item-main">
              <b>${escapeHTML(s.name)}</b>
              <span>第 ${Number(s.day) || 1} 日 · ${escapeHTML(s.planet || hw.name)}</span>
              <em>${escapeHTML(s.playtime || '0h 00m')} · 更新于 ${relativeTime(s.updated)}</em>
            </div>
            <div class="save-actions">
              <button class="btn btn-sm btn-amber" type="button" data-load="${s.id}">${icon('play', 11)} 载入</button>
              <button class="icon-btn is-quiet" type="button" data-del="${s.id}" aria-label="删除存档">${icon('trash', 13)}</button>
            </div>
          </div>
        `).join('')}
      </div>
    ` : `<div class="empty">还没有单机存档。<br />创建一份新存档，或从指挥甲板开始第一次抵达。</div>`,
    foot: `
      <span class="foot-note">存档只保存在当前浏览器。</span>
      <button class="btn btn-ghost" type="button" data-close>关闭</button>
      <button class="btn btn-primary" type="button" data-new>${icon('plus', 12)} 新建存档</button>
    `,
    onReady: (root) => {
      root.querySelector('[data-close]').addEventListener('click', () => closeModal());
      root.querySelector('[data-new]').addEventListener('click', () => {
        ctx.audio.click();
        openNewSave(ctx, account);
      });
      root.querySelectorAll('[data-load]').forEach((b) => {
        b.addEventListener('click', () => {
          const save = saves.find((s) => s.id === b.dataset.load);
          if (!save) return;
          closeModal();
          ctx.audio.open();
          setTimeout(() => ctx.startVoyage({ mode: 'single', save }), 320);
        });
      });
      root.querySelectorAll('[data-del]').forEach((b) => {
        b.addEventListener('click', async () => {
          const save = saves.find((s) => s.id === b.dataset.del);
          if (!save) return;
          const ok = await confirmModal({
            title: `删除「${save.name}」？`,
            sub: 'DELETE SAVE',
            desc: '该存档会从本地档案中移除，无法恢复。',
            confirmText: '删除存档',
            danger: true,
          });
          if (!ok) return;
          removeSave(account.id, save.id);
          ctx.audio.error();
          toast({ title: '存档已删除', kicker: 'LOCAL ARCHIVE', tone: 'red', icon: 'trash', duration: 3200 });
          closeModal();
          setTimeout(() => openSaves(ctx, account), 340);
        });
      });
    },
  });
}

function openNewSave(ctx, account) {
  const hw = homeworldInfo(account.homeworld);
  openModal({
    title: '新建单机存档',
    sub: 'NEW LOCAL SAVE',
    body: `
      <div class="form-grid" style="gap:16px">
        <label class="field span-2">
          <span class="field-label">存档名称 <b>REQUIRED</b></span>
          <span class="input-shell"><input name="saveName" maxlength="18" value="新的前哨" placeholder="例如：曙光前哨" /></span>
          <span class="field-msg"></span>
        </label>
        <div class="field">
          <span class="field-label">起始位置 <b>FIXED</b></span>
          <span class="input-shell"><input value="${escapeHTML(hw.name)}" disabled /></span>
          <span class="field-msg">使用当前档案的母星坐标</span>
        </div>
        <div class="field">
          <span class="field-label">游戏模式 <b>SOLO</b></span>
          <span class="input-shell"><input value="单人 · 本地" disabled /></span>
          <span class="field-msg">原型不写入真实游戏进度</span>
        </div>
      </div>
    `,
    foot: `
      <button class="btn btn-ghost" type="button" data-cancel>取消</button>
      <button class="btn btn-primary" type="button" data-create>创建并载入</button>
    `,
    onReady: (root) => {
      const input = root.querySelector('input[name="saveName"]');
      input.focus();
      input.select();
      root.querySelector('[data-cancel]').addEventListener('click', () => {
        closeModal();
        setTimeout(() => openSaves(ctx, account), 320);
      });
      const create = () => {
        const name = input.value.trim();
        if (!name) {
          input.closest('.field').classList.add('has-error');
          input.closest('.field').querySelector('.field-msg').textContent = '请输入存档名称。';
          ctx.audio.error();
          return;
        }
        const save = addSave(account.id, { name, day: 1, planet: hw.name, planetId: hw.planet.id });
        ctx.audio.success();
        closeModal();
        setTimeout(() => ctx.startVoyage({ mode: 'single', save }), 320);
      };
      root.querySelector('[data-create]').addEventListener('click', create);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') create();
      });
    },
  });
}

export function openTerms() {
  openModal({
    title: '抵达协议与本地数据条款',
    sub: 'ARRIVAL PROTOCOL · PROTOTYPE TERMS',
    wide: true,
    body: `
      <div style="font-size:11px;line-height:1.95;color:var(--ink-2);display:grid;gap:14px">
        <p><b style="color:var(--ink)">1. 原型性质</b><br />本页面是 FACTORIO VUE TS 登录体验的可审核原型，不包含真实游戏业务，不连接生产服务器。所有按钮、存档与宇宙状态均为演示数据。</p>
        <p><b style="color:var(--ink)">2. 本地数据</b><br />账号、会话、母星坐标、设置与存档写入浏览器 <span class="mono">localStorage</span>（键名 <span class="mono">fv.arrival.v1</span>）。通行密钥仅以加盐哈希形式保存，原型不发送任何网络请求。清理站点数据会同时删除档案与存档。</p>
        <p><b style="color:var(--ink)">3. 演示档案</b><br />演示档案 ARCLIGHT 的通行密钥为 <span class="mono">arrival</span>，仅用于审阅完整场景流。请勿在原型中填写真实密码。</p>
        <p><b style="color:var(--ink)">4. 第三方资源</b><br />界面内联 Three.js、Archivo 与 JetBrains Mono 字体，均为开源资源；Logo 来自项目 <span class="mono">public/Logo.svg</span>。原型可离线以 <span class="mono">file://</span> 打开。</p>
        <p><b style="color:var(--ink)">5. 备案信息</b><br />页脚备案号是占位内容，上线前必须替换为真实备案信息。详见原型 README。</p>
      </div>
    `,
    foot: `<button class="btn btn-primary" type="button" data-ok>我知道了</button>`,
    onReady: (root) => {
      root.querySelector('[data-ok]').addEventListener('click', () => closeModal());
    },
  });
}

export function openLegal(kind) {
  const icp = kind === 'icp';
  openModal({
    title: icp ? 'ICP 备案信息（占位）' : '公安联网备案信息（占位）',
    sub: 'COMPLIANCE PLACEHOLDER',
    body: `
      <p style="font-size:11px;line-height:1.9;color:var(--ink-2)">
        当前展示的是原型占位备案号：<span class="mono" style="color:var(--amber-2)">${icp ? '蜀ICP备2026000000号-1' : '川公网安备 51010000000000号'}</span>。
        正式发布前必须替换为真实主体备案信息，并将链接指向工信部或公安备案查询页面。
      </p>
      <div class="form-note" style="margin-top:16px">${icon('alert', 14)}<span>占位备案号不得用于生产环境。</span></div>
    `,
    foot: `<button class="btn btn-primary" type="button" data-ok>关闭</button>`,
    onReady: (root) => {
      root.querySelector('[data-ok]').addEventListener('click', () => closeModal());
    },
  });
}
