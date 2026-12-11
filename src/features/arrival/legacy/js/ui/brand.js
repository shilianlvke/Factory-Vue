/* ============================================================
   ui · 01 brand
   ============================================================ */

import { icon, orbitMark } from './components.js';
import { accountsList } from '../state.js';

export function createBrand(ctx) {
  const el = document.createElement('section');
  el.className = 'view brand-view';
  el.innerHTML = `
    <div class="view-inner brand-copy">
      <div class="brand-mark" data-reveal style="--d:0">
        <img src="${ctx.logo}" alt="FACTORIO VUE TS" />
      </div>
      <div class="brand-eyebrow eyebrow" data-reveal style="--d:1">DEEP SPACE ACCESS · 深空接入</div>
      <h1 class="brand-title" data-reveal style="--d:2">
        <span class="line-1">ARRIVAL</span>
        <span class="line-2">PROTOCOL</span>
      </h1>
      <div class="brand-wordmark" data-reveal style="--d:3">
        <b>FACTORIO VUE TS</b><span>/</span><em>抵达协议</em>
      </div>
      <p class="brand-tagline" data-reveal style="--d:3">
        从一颗尚未命名的行星开始。建立第一条产线，点亮第一座熔炉，然后让整条旋臂看见你的坐标。
      </p>
      <div class="brand-actions" data-reveal style="--d:4">
        <button class="cta" type="button" data-start>
          <span class="cta-orb">${icon('orbit', 17)}</span>
          <span class="cta-text">
            <b>开始探索</b>
            <small>INITIATE ARRIVAL SEQUENCE</small>
          </span>
          <span class="cta-arrow">${icon('arrow', 18)}</span>
        </button>
      </div>
    </div>

    <footer class="brand-footer" data-reveal style="--d:5">
      <a href="#" data-legal="icp">蜀ICP备2026000000号-1</a>
      <span class="sep"></span>
      <a href="#" data-legal="police">川公网安备 51010000000000号</a>
      <span class="sep"></span>
      <span>© 2026 FACTORIO VUE TS</span>
      <span class="build"><i></i>BUILD 0.9.4</span>
    </footer>
  `;

  const cta = el.querySelector('[data-start]');
  cta.addEventListener('mouseenter', () => ctx.audio.hover());
  cta.addEventListener('click', () => {
    if (cta.classList.contains('is-launching')) return;
    cta.classList.add('is-launching');
    ctx.audio.click();
    ctx.audio.open();
    ctx.go('auth', { mode: accountsList().length ? 'login' : 'register', delay: 260 });
  });

  el.querySelectorAll('[data-legal]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      ctx.openLegal(a.dataset.legal);
    });
  });

  return { el, destroy() {} };
}
