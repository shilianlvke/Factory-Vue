/**
 * 后台管理页面（组合模块，无构建依赖）
 *
 * 只通过同源 /api/* 读写；CSRF token 由登录接口下发。
 * 样式与脚本分别位于 adminStyles.ts / adminScript.ts，便于维护与按需替换。
 *
 * 视觉：DESIGN_UI_SYSTEM 第十六章。结构对齐六区壳层（8px 外边距 → 抽屉 → 主卡
 * 内含标题栏 / 滚动区 / 状态栏），图标统一 16px 内联 lucide 线性路径，
 * 颜色与字号全部来自 tokens.css（由 adminStyles.ts 构建期内联）。
 */
import { ADMIN_SCRIPT } from './adminScript'
import { ADMIN_STYLES } from './adminStyles'

export const ADMIN_HTML = String.raw`<!doctype html>
<html lang="zh-CN" data-theme="dark" data-accent="blue" data-material="off">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Factory Control · 联机后台</title>
<script>
/* 跟随系统深浅色：与主界面 data-theme 同一套令牌分支，无手动切换入口。
 * 密度档位是唯一落到 localStorage 的偏好：它是使用习惯，不是视觉风格档位。 */
(function () {
  try {
    var light = window.matchMedia('(prefers-color-scheme: light)').matches;
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
    var density = window.localStorage.getItem('admin-density');
    document.documentElement.setAttribute('data-density', density === 'cozy' ? 'cozy' : 'compact');
  } catch (error) {}
})();
</script>
<style>
${ADMIN_STYLES}
</style>
</head>
<body>
<div id="login" class="login-wrap">
  <form id="login-form" class="login-card" autocomplete="off">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">FC</div>
      <div class="brand-text">
        <h1>Factory Control</h1>
        <small>Multiplayer Admin</small>
      </div>
    </div>
    <p class="hint">独立后台管理通道。登录后可配置联机参数、管理在线存档、账号与模组。</p>
    <div class="field">
      <label for="login-password">管理密码</label>
      <input id="login-password" type="password" autocomplete="current-password" placeholder="ADMIN_PASSWORD" />
    </div>
    <div class="field" id="login-totp-field">
      <label for="login-totp">动态验证码</label>
      <input id="login-totp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="启用 2FA 后必填，否则留空" />
    </div>
    <button class="btn primary block" type="submit" id="login-btn">进入控制台</button>
    <p class="login-error" id="login-error" role="alert"></p>
  </form>
</div>

<div id="shell" class="shell hidden">
  <aside class="side">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">FC</div>
      <div class="brand-text">
        <h1>Factory Control</h1>
        <small>Multiplayer Admin</small>
      </div>
    </div>
    <nav id="nav" class="nav" aria-label="后台模块">
      <button class="nav-item active" data-view="overview" aria-current="page" title="总览">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>
        <span class="lbl">总览</span>
      </button>
      <button class="nav-item" data-view="deploy" title="部署管理">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></svg>
        <span class="lbl">部署</span>
      </button>
      <button class="nav-item" data-view="alerts" title="告警">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
        <span class="lbl">告警</span>
      </button>
      <button class="nav-item" data-view="config" title="联机设置">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/></svg>
        <span class="lbl">联机设置</span>
      </button>
      <button class="nav-item" data-view="mail" title="官方邮箱">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
        <span class="lbl">邮件</span>
      </button>
      <button class="nav-item" data-view="saves" title="在线存档">        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/></svg>
        <span class="lbl">在线存档</span>
      </button>
      <button class="nav-item" data-view="progression" title="进度">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-7"/><circle cx="7" cy="15" r="1"/><circle cx="11" cy="11" r="1"/><circle cx="14" cy="14" r="1"/><circle cx="19" cy="7" r="1"/></svg>
        <span class="lbl">进度</span>
      </button>
      <button class="nav-item" data-view="coordinates" title="坐标运营">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18"/></svg>
        <span class="lbl">坐标</span>
      </button>
      <button class="nav-item" data-view="accounts" title="账号">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
        <span class="lbl">账号</span>
      </button>
      <button class="nav-item" data-view="mods" title="模组">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 8.7 5 8.7-5"/></svg>
        <span class="lbl">模组</span>
      </button>
      <button class="nav-item" data-view="audit" title="审计日志">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/></svg>
        <span class="lbl">审计日志</span>
      </button>
    </nav>
  </aside>

  <main class="main">
    <header class="topbar">
      <div class="tb-title">
        <h2 id="view-title">总览</h2>
        <span class="crumb">Factory Control · 联机后台</span>
      </div>
      <div class="meta">
        <span class="live"><span class="dot" id="live-dot"></span><span id="live-text">在线 0 / 0</span></span>
        <button class="btn sm ghost" id="palette-btn" title="命令面板（Ctrl / ⌘ + K）" aria-label="打开命令面板">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          <span class="tb-label">搜索</span>
          <span class="kbd">K</span>
        </button>
        <button class="btn sm ghost" id="events-btn" title="事件流" aria-label="打开事件流">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
          <span class="tb-label">事件</span>
          <span class="pill-count hidden" id="events-count">0</span>
        </button>
        <button class="btn sm ghost" id="refresh-btn" title="刷新当前视图" aria-label="刷新当前视图">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
          <span class="tb-label">刷新</span>
        </button>
        <button class="btn sm ghost" id="admin-password-btn" title="修改后台密码" aria-label="修改后台密码">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.6 17.4A2 2 0 0 0 2 18.8V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.2a2 2 0 0 0 1.4-.6l.8-.8a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>
          <span class="tb-label">改密</span>
        </button>
        <button class="btn sm ghost" id="logout-btn" title="退出登录" aria-label="退出登录">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/></svg>
          <span class="tb-label">退出</span>
        </button>
      </div>
    </header>

    <div id="view" class="view"></div>

    <footer class="statusbar">
      <span><b id="side-port">--</b></span>
      <span id="side-uptime">--</span>
      <span id="side-alerts">--</span>
      <span class="sb-spacer"></span>
      <span id="sse-state" class="sb-hint">事件流未连接</span>
      <button class="sb-btn" id="density-btn" title="切换行高密度">紧凑</button>
    </footer>
  </main>
</div>

<div id="modal-root"></div>
<div id="toast-root" aria-live="polite"></div>

<script>
${ADMIN_SCRIPT}
</script>
</body>
</html>`.replaceAll('<\\/script>', '</script>')
