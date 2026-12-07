/**
 * 后台管理页面（组合模块，无构建依赖）
 *
 * 只通过同源 /api/* 读写；CSRF token 由登录接口下发。
 * 样式与脚本分别位于 adminStyles.ts / adminScript.ts，便于维护与按需替换。
 */
import { ADMIN_SCRIPT } from './adminScript'
import { ADMIN_STYLES } from './adminStyles'

export const ADMIN_HTML = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Factory Control · 联机后台</title>
<style>
${ADMIN_STYLES}
</style>
</head>
<body>
<div id="login" class="login-wrap">
  <form id="login-form" class="login-card" autocomplete="off">
    <div class="brand">
      <div class="brand-mark">FC</div>
      <div>
        <h1>Factory Control</h1>
        <small>MULTIPLAYER ADMIN</small>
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
    <button class="btn primary" type="submit" id="login-btn">进入控制台</button>
    <p class="login-error" id="login-error" role="alert"></p>
  </form>
</div>

<div id="shell" class="shell hidden">
  <aside class="side">
    <div class="brand">
      <div class="brand-mark">FC</div>
      <div>
        <h1>Factory Control</h1>
        <small>MULTIPLAYER ADMIN</small>
      </div>
    </div>
    <nav id="nav">
      <button class="nav-item active" data-view="overview"><span class="ico">▦</span>总览</button>
      <button class="nav-item" data-view="config"><span class="ico">⚙</span>联机设置</button>
      <button class="nav-item" data-view="saves"><span class="ico">▤</span>在线存档</button>
      <button class="nav-item" data-view="accounts"><span class="ico">◉</span>账号</button>
      <button class="nav-item" data-view="mods"><span class="ico">▣</span>模组</button>
      <button class="nav-item" data-view="audit"><span class="ico">≡</span>审计日志</button>
    </nav>
    <div class="side-foot">
      <b id="side-port">--</b>
      <span id="side-uptime">--</span>
    </div>
  </aside>

  <main class="main">
    <header class="topbar">
      <h2 id="view-title">总览</h2>
      <div class="meta">
        <span class="dot" id="live-dot"></span>
        <span id="live-text">在线 0 / 0</span>
        <button class="btn sm ghost" id="refresh-btn">刷新</button>
        <button class="btn sm ghost" id="admin-password-btn">改密</button>
        <button class="btn sm ghost" id="logout-btn">退出</button>
      </div>
    </header>
    <div id="view" class="view"></div>
  </main>
</div>

<div id="modal-root"></div>
<div id="toast-root"></div>

<script>
${ADMIN_SCRIPT}
</script>
</body>
</html>`.replaceAll('<\\/script>', '</script>')
