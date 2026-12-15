/** 后台管理页面脚本；由 adminUi.ts 组合。新模块见 adminScriptExtensions.ts，在同一个 IIFE 内拼接。 */
import { ADMIN_SCRIPT_EXTENSIONS } from './adminScriptExtensions'
import { ADMIN_PROGRESSION_SCRIPT } from './adminProgressionUi'

export const ADMIN_SCRIPT = String.raw`
(function () {
  'use strict';

  var state = {
    csrf: '',
    view: 'overview',
    config: null,
    configData: null,
    configQuery: '',
    hotKeys: [],
    restartKeys: [],
    overview: null,
    saves: [],
    saveQuery: '',
    saveAudit: null,
    accounts: [],
    groupQuery: '',
    accountStatus: '',
    mods: null,
    deploy: null,
    deployJobs: [],
    deployCurrent: null,
    deployTimer: null,
    deployLastState: '',
    deployKey: '',
    deployCurrentKey: '',
    deployJobsKey: '',
    alerts: null,
    alertsActive: [],
    audit: [],
    auditFilter: { type: '', range: '24h', actor: '', q: '', risk: false },
    progression: null,
    progressionTab: 'quests',
    progressionDraft: null,
    progressionQuest: null,
    progressionAchievement: null,
    progressionQuery: '',
    progressionSource: '',
    progressionBackups: [],
    progressionLbQuery: null,
    mail: null,
    mailBusy: false,
    mailTestTo: '',
    events: [],
    unread: 0,
    sseOk: false,
    timer: null,
    busy: false
  };

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtDate(ts) {
    if (!ts) return '—';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '—';
    var p = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fmtDuration(seconds) {
    var s = Math.max(0, Math.floor(seconds || 0));
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); s -= m * 60;
    if (d) return d + ' 天 ' + h + ' 小时';
    if (h) return h + ' 小时 ' + m + ' 分';
    if (m) return m + ' 分 ' + s + ' 秒';
    return s + ' 秒';
  }
  function fmtSize(bytes) {
    var n = Number(bytes || 0);
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }
  function shortHash(hash) { return hash ? String(hash).slice(0, 10) : '—'; }

  function toast(message, kind) {
    var root = $('toast-root');
    var el = document.createElement('div');
    el.className = 'toast ' + (kind || 'ok');
    el.textContent = message;
    root.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transition = 'opacity .2s';
      setTimeout(function () { el.remove(); }, 220);
    }, 2800);
  }

  async function api(path, options) {
    var opts = options || {};
    var headers = opts.headers || {};
    headers['Content-Type'] = 'application/json';
    if (state.csrf) headers['x-admin-csrf'] = state.csrf;
    var response = await fetch(path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: 'same-origin'
    });
    if (response.status === 401) {
      showLogin();
      throw new Error('未登录');
    }
    var payload = null;
    try { payload = await response.json(); } catch (e) { payload = null; }
    if (!response.ok) {
      var message = payload && payload.error ? payload.error : ('HTTP ' + response.status);
      var issues = payload && payload.issues;
      if (issues && issues.length) {
        message += '：' + (issues[0].path ? issues[0].path + ' ' : '') + (issues[0].message || issues[0].code || '');
      }
      throw new Error(message);
    }
    return payload;
  }

  function showLogin() {
    $('shell').classList.add('hidden');
    $('login').classList.remove('hidden');
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    stopEvents();
    setTimeout(function () { $('login-password').focus(); }, 30);
  }
  function showShell() {
    $('login').classList.add('hidden');
    $('shell').classList.remove('hidden');
    // 事件流要带会话 Cookie，登录后再连；重复登录会先关旧连接
    connectEvents();
  }

  $('login-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    var button = $('login-btn');
    var error = $('login-error');
    error.textContent = '';
    button.disabled = true;
    try {
      var result = await api('/api/login', { method: 'POST', body: { password: $('login-password').value, totp: $('login-totp').value.trim() } });
      state.csrf = result.csrf;
      $('login-password').value = '';
      $('login-totp').value = '';
      showShell();
      await switchView('overview');
    } catch (cause) {
      error.textContent = cause.message === 'wrong_password' ? '密码或动态验证码错误' : (cause.message === 'too_many_attempts' ? '尝试次数过多，请稍后再试' : cause.message);
    } finally {
      button.disabled = false;
    }
  });

  $('logout-btn').addEventListener('click', async function () {
    try { await api('/api/logout', { method: 'POST', body: {} }); } catch (e) {}
    state.csrf = '';
    showLogin();
  });

  $('nav').addEventListener('click', function (event) {
    var button = event.target.closest('[data-view]');
    if (!button) return;
    switchView(button.getAttribute('data-view'));
  });

  $('refresh-btn').addEventListener('click', function () { loadView(state.view); });

  $('admin-password-btn').addEventListener('click', function () {
    openModal('修改后台密码',
      '<div class="form-grid">' +
        '<div class="field span-3"><label>当前密码</label><input id="admin-current-password" type="password" autocomplete="current-password"></div>' +
        '<div class="field span-3"><label>新密码（至少 8 位）</label><input id="admin-next-password" type="password" autocomplete="new-password"></div>' +
        '<div class="field span-3"><label>确认新密码</label><input id="admin-confirm-password" type="password" autocomplete="new-password"></div>' +
      '</div>' +
      '<div class="warn-box">修改后所有后台会话会立即失效，需要用新密码重新登录。</div>',
      '<button class="btn" data-close>取消</button><button class="btn primary" id="admin-password-ok">更新密码</button>'
    );
    $('admin-password-ok').addEventListener('click', async function () {
      var button = $('admin-password-ok');
      var current = $('admin-current-password').value;
      var next = $('admin-next-password').value;
      if (next.length < 6) { toast('新密码至少 6 位', 'err'); return; }
      if (next !== $('admin-confirm-password').value) { toast('两次输入的新密码不一致', 'err'); return; }
      button.disabled = true;
      try {
        await api('/api/admin-password', { method: 'POST', body: { current: current, next: next } });
        state.csrf = '';
        closeModal();
        showLogin();
        toast('后台密码已更新，请重新登录', 'ok');
      } catch (cause) {
        toast('修改失败：' + cause.message, 'err');
      } finally {
        button.disabled = false;
      }
    });
  });

  function setTitle(title) { $('view-title').textContent = title; }

  async function switchView(view) {
    if (state.view === 'deploy' && view !== 'deploy') stopDeployPoll();
    state.view = view;
    var items = document.querySelectorAll('.nav-item');
    for (var i = 0; i < items.length; i++) {
      var current = items[i].getAttribute('data-view') === view;
      items[i].classList.toggle('active', current);
      /* 13.4：选中态用 aria-current 表达，样式挂在属性选择器上也能成立 */
      if (current) items[i].setAttribute('aria-current', 'page');
      else items[i].removeAttribute('aria-current');
    }
    var titles = viewTitles();
    setTitle(titles[view] || view);
    await loadView(view);
  }

  async function loadView(view) {
    var root = $('view');
    root.innerHTML = '<div class="loading">读取中…</div>';
    try {
      if (view === 'overview') {
        var data = await api('/api/overview');
        state.overview = data;
        state.unread = state.unread || 0;
        updateSidebarAlerts(data.alerts || []);
        renderOverview(data);
      } else if (view === 'deploy') {
        await loadDeploy();
      } else if (view === 'alerts') {
        var alerts = await api('/api/alerts');
        state.alertsActive = alerts.active || [];
        renderAlertsView(alerts);
      } else if (view === 'config') {
        var cfg = await api('/api/config');
        state.config = cfg.config;
        state.hotKeys = cfg.hotKeys || [];
        state.restartKeys = cfg.restartKeys || [];
        renderConfig(cfg);
      } else if (view === 'saves') {
        var saves = await api('/api/saves');
        state.saves = saves.saves || [];
        renderSaves(state.saves);
      } else if (view === 'progression') {
        await loadProgression();
      } else if (view === 'mail') {
        var mail = await api('/api/mail');
        state.mail = mail;
        renderMailView(mail);
      } else if (view === 'accounts') {
        var accounts = await api('/api/accounts');
        state.accounts = accounts.accounts || [];
        renderAccounts(state.accounts);
      } else if (view === 'mods') {
        var mods = await api('/api/mods');
        state.mods = mods;
        renderMods(mods);
      } else if (view === 'audit') {
        var audit = await api('/api/audit?' + auditQuery());
        state.audit = audit.entries || [];
        renderAudit(state.audit);
      }
    } catch (cause) {
      root.innerHTML = '<div class="card"><div class="card-body dim">加载失败：' + esc(cause.message) + '</div></div>';
    }
  }

  function renderOverview(data) {
    var s = data.server;
    $('side-port').textContent = '端口 ' + s.port + ' · ' + s.players + ' 存档';
    $('side-uptime').textContent = '运行 ' + fmtDuration(s.uptime);
    $('live-text').textContent = '在线 ' + s.online + ' / ' + s.players;
    $('live-dot').className = 'dot' + (data.alerts && data.alerts.length ? (data.plugins.errors ? ' err' : ' warn') : (data.plugins.errors ? ' warn' : ''));
    var packs = data.content && data.content.packs ? data.content.packs.length : 0;
    var html = '';
    html += meterStrip(data);
    html += alertBar(data.alerts);
    html += '<div class="grid-4">';
    html += statCard('在线玩家', s.online, '账号 ' + s.accounts + ' · 存档 ' + s.saves, 'ok');
    html += statCard('服务端 Tick', s.tick, '运行 ' + fmtDuration(s.uptime), '');
    html += statCard('内容包', packs, 'hash ' + shortHash(data.content && data.content.hash), '');
    html += statCard('插件', data.plugins.loaded + '/' + data.plugins.total, data.plugins.errors ? data.plugins.errors + ' 个错误' : '全部正常', data.plugins.errors ? 'accent' : 'ok');
    html += '</div>';
    html += '<div class="grid-2">';
    html += '<div class="card"><div class="card-head"><h3>联机配置</h3><div class="right">' +
      (data.configHistory ? '<span class="badge">上次 ' + fmtDate(data.configHistory.at) + '</span>' : '') +
      '<button class="btn sm" data-go="config">编辑</button></div></div><div class="card-body">';
    html += infoRows([
      ['注册', data.config.registrationMode === 'open' ? '开放' : '关闭'],
      ['账号上限', data.config.maxAccounts ? String(data.config.maxAccounts) : '不限'],
      ['每账号设备上限', String(data.config.maxDevicesPerAccount)],
      ['游戏倍速', String(data.config.gameSpeed)],
      ['可见性', data.config.visibility],
      ['公告', data.config.motd || '未设置']
    ]);
    html += '</div></div>';
    html += '<div class="card"><div class="card-head"><h3>服务端</h3></div><div class="card-body">';
    html += infoRows([
      ['游戏端口', String(s.port)],
      ['数据目录', s.dataDir],
      ['内容目录', s.contentDir],
      ['命令队列', String(s.queueDepth || 0)],
      ['插件 simHash', data.plugins.simHash ? shortHash(data.plugins.simHash) : '—'],
      ['Prometheus', s.metricsUrl || '—']
    ]);
    html += '</div></div>';
    html += '</div>';
    html += '<div class="grid-2">';
    html += healthCard(data.health);
    html += eventCard(data.events, 6);
    html += '</div>';
    html += '<div class="card"><div class="card-head"><h3>最近审计</h3><div class="right"><button class="btn sm" data-go="audit">查看全部</button></div></div><div class="card-body"><div class="list">';
    if (!data.audit || !data.audit.length) html += '<div class="empty">暂无记录</div>';
    else {
      data.audit.forEach(function (entry) {
        html += '<div class="item"><div class="grow"><div class="title">' + esc(entry.type) + ' <span class="badge">' + esc(entry.actor) + '</span></div><div class="sub">' + fmtDate(entry.at) + (entry.accountName ? ' · ' + esc(entry.accountName) : '') + (entry.detail ? ' · ' + esc(entry.detail) : '') + '</div></div></div>';
      });
    }
    html += '</div></div></div>';
    $('view').innerHTML = html;
    bindEventOpen();
  }

  function statCard(k, v, s, tone) {
    return '<div class="card stat ' + tone + '"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s) + '</div></div>';
  }
  /* 后台账号列表只展示掩码邮箱，完整地址只在玩家自己的账号页出现 */
  function maskEmail(value) {
    var text = String(value || '');
    var at = text.indexOf('@');
    if (at <= 0) return text;
    var name = text.slice(0, at);
    var head = name.slice(0, Math.min(2, name.length));
    return head + '***' + text.slice(at);
  }

  function infoRows(rows) {    var html = '';
    rows.forEach(function (row) {
      html += '<div class="kv">';
      html += '<span class="k">' + esc(row[0]) + '</span><span class="v mono">' + esc(row[1]) + '</span></div>';
    });
    return html;
  }

  function renderConfig(data) {
    renderConfigView(data);
  }

  function renderSaves(saves) {
    renderSavesView(saves);
  }

  function onSaveAction(event) {
    var button = event.target.closest('[data-action]');
    if (!button) return;
    var row = button.closest('[data-save]');
    if (!row) return;
    var id = row.getAttribute('data-save');
    var save = null;
    for (var i = 0; i < state.saves.length; i++) if (state.saves[i].id === id) save = state.saves[i];
    if (!save) return;
    var action = button.getAttribute('data-action');
    if (action === 'backup') {
      api('/api/saves/' + encodeURIComponent(id) + '/backup', { method: 'POST', body: {} })
        .then(function (result) { toast('已备份：' + result.backup.id, 'ok'); })
        .catch(function (cause) { toast('备份失败：' + cause.message, 'err'); });
      return;
    }
    if (action === 'backups') { showBackups(save); return; }
    if (action === 'migrate') { showMigrate(save); return; }
    if (action === 'reset') {
      confirmDialog('重置存档', '将把「' + save.name + '」的工厂、科技、发现与聊天重置为新档，保留账号和母星。服务器会先自动备份当前存档。', '重置', async function () {
        try {
          var result = await api('/api/saves/' + encodeURIComponent(id) + '/reset', { method: 'POST', body: {} });
          toast('存档已重置' + (result.wasOnline ? '，玩家已断开' : ''), 'ok');
          loadView('saves');
        } catch (cause) { toast('重置失败：' + cause.message, 'err'); }
      }, true);
      return;
    }
    if (action === 'delete') {
      confirmDialog('删除存档', '将删除「' + save.name + '」的在线存档，账号保留；下次登录会创建新档。删除前会自动备份。', '删除存档', async function () {
        try {
          var result = await api('/api/saves/' + encodeURIComponent(id), { method: 'DELETE' });
          toast('存档已删除' + (result.wasOnline ? '，玩家已断开' : ''), 'ok');
          loadView('saves');
        } catch (cause) { toast('删除失败：' + cause.message, 'err'); }
      }, true);
    }
  }

  function showMigrate(targetSave) {
    var candidates = state.saves.filter(function (item) { return item.id !== targetSave.id; });
    if (!candidates.length) {
      toast('没有其它存档可作为迁移来源', 'err');
      return;
    }
    candidates.sort(function (a, b) { return (b.lastSeenAt || 0) - (a.lastSeenAt || 0); });
    var optionHtml = '';
    candidates.forEach(function (item) {
      optionHtml += '<option value="' + esc(item.id) + '">' + esc(item.name) + ' · ' + esc(item.id) +
        ' · 第 ' + esc(item.cycle) + ' 周目 · ' + esc(item.points) + ' 分' + (item.online ? ' · 在线' : '') + '</option>';
    });
    var body =
      '<div class="field"><label for="migrate-filter">筛选源存档</label><input id="migrate-filter" type="text" placeholder="输入昵称或玩家 ID" /></div>' +
      '<div class="field"><label for="migrate-source">源存档（要接管谁的进度）</label><select id="migrate-source">' + optionHtml + '</select></div>' +
      '<div class="field"><label for="migrate-mode">迁移方式</label><select id="migrate-mode">' +
        '<option value="move">迁移：目标接管进度，源账号下次登录重新开局</option>' +
        '<option value="copy">复制：源存档保持不变，目标获得一份副本</option>' +
      '</select></div>' +
      '<div class="warn-box">目标「' + esc(targetSave.name) + '」的当前存档会先自动备份。目标账号保留昵称、头像与母星，聊天记录不会迁移；在线玩家会被断开。</div>';
    openModal('存档迁移 · ' + targetSave.name, body,
      '<button class="btn" data-close>取消</button><button class="btn primary" id="do-migrate">确认迁移</button>');

    $('migrate-filter').addEventListener('input', function () {
      var query = this.value.trim().toLowerCase();
      var select = $('migrate-source');
      select.innerHTML = '';
      var matched = 0;
      candidates.forEach(function (item) {
        var text = (item.name + ' ' + item.id).toLowerCase();
        if (query && text.indexOf(query) < 0) return;
        var option = document.createElement('option');
        option.value = item.id;
        option.textContent = item.name + ' · ' + item.id + ' · 第 ' + item.cycle + ' 周目 · ' + item.points + ' 分' + (item.online ? ' · 在线' : '');
        select.appendChild(option);
        matched += 1;
      });
      if (!matched) {
        var empty = document.createElement('option');
        empty.value = '';
        empty.textContent = '没有匹配的存档';
        select.appendChild(empty);
      }
    });

    $('do-migrate').addEventListener('click', async function () {
      var button = $('do-migrate');
      var sourceId = $('migrate-source').value;
      var mode = $('migrate-mode').value;
      if (!sourceId) { toast('请选择一个源存档', 'err'); return; }
      button.disabled = true;
      try {
        var result = await api('/api/saves/' + encodeURIComponent(targetSave.id) + '/migrate', {
          method: 'POST',
          body: { sourceId: sourceId, mode: mode }
        });
        closeModal();
        toast((mode === 'copy' ? '存档已复制' : '存档已迁移') + (result.saved ? '' : '（落盘失败，请检查日志）'), result.saved ? 'ok' : 'err');
        loadView('saves');
      } catch (cause) {
        toast('迁移失败：' + cause.message, 'err');
      } finally {
        button.disabled = false;
      }
    });
  }

  async function showBackups(save) {
    var result;
    try { result = await api('/api/saves/' + encodeURIComponent(save.id) + '/backups'); }
    catch (cause) { toast('读取备份失败：' + cause.message, 'err'); return; }
    var body = '<div class="list">';
    if (!result.backups.length) body += '<div class="empty">还没有备份</div>';
    else result.backups.forEach(function (backup) {
      body += '<div class="item"><div class="grow"><div class="title">' + esc(backup.id) + '</div><div class="sub">' + fmtDate(backup.createdAt) + ' · ' + esc(backup.reason) + ' · ' + fmtSize(backup.sizeBytes) + '</div></div>' +
        '<button class="btn sm" data-restore="' + esc(backup.id) + '">恢复</button></div>';
    });
    body += '</div>';
    openModal('存档备份 · ' + save.name, body, '<button class="btn" data-close>关闭</button>');
    var layer = document.querySelector('.modal-layer');
    layer.addEventListener('click', function (event) {
      var button = event.target.closest('[data-restore]');
      if (!button) return;
      var backupId = button.getAttribute('data-restore');
      confirmDialog('恢复备份', '将用备份 ' + backupId + ' 覆盖当前存档；恢复前会自动备份当前存档。', '恢复', async function () {
        try {
          await api('/api/saves/' + encodeURIComponent(save.id) + '/restore', { method: 'POST', body: { backupId: backupId } });
          closeModal();
          toast('已恢复备份', 'ok');
          loadView('saves');
        } catch (cause) { toast('恢复失败：' + cause.message, 'err'); }
      }, true);
    });
  }

  function renderAccounts(accounts) {
    var query = (state.groupQuery || '').toLowerCase();
    var status = state.accountStatus || '';
    var list = accounts.filter(function (account) {
      if (status === 'online' && !(account.player && account.player.online)) return false;
      if (status === 'disabled' && account.status !== 'disabled') return false;
      if (status === 'active' && account.status === 'disabled') return false;
      if (!query) return true;
      if ((account.name + ' ' + account.id + ' ' + (account.email || '') + ' ' + (account.region ? account.region.code + ' ' + account.region.name : '')).toLowerCase().indexOf(query) >= 0) return true;
      return account.devices.some(function (device) {
        return (device.label + ' ' + device.id).toLowerCase().indexOf(query) >= 0;
      });
    });
    var html = '<div class="card"><div class="card-head"><h3>账号</h3><div class="right">' +
      '<input type="search" id="account-search" value="' + esc(state.groupQuery || '') + '" placeholder="昵称 / ID / 邮箱 / 设备" style="width:180px" />' +
      '<select id="account-status" style="width:112px">' +
        '<option value=""' + (status === '' ? ' selected' : '') + '>全部状态</option>' +
        '<option value="online"' + (status === 'online' ? ' selected' : '') + '>在线</option>' +
        '<option value="active"' + (status === 'active' ? ' selected' : '') + '>正常</option>' +
        '<option value="disabled"' + (status === 'disabled' ? ' selected' : '') + '>已禁用</option></select>' +
      '<span class="badge">' + list.length + ' / ' + accounts.length + '</span>' +
      '<button class="btn sm" id="accounts-refresh">刷新</button></div></div>';
    html += '<div class="table-wrap"><table><thead><tr><th>账号</th><th>邮箱</th><th>状态</th><th>设备</th><th>存档</th><th>创建 / 最近</th><th></th></tr></thead><tbody>';
    if (!list.length) html += '<tr><td colspan="7"><div class="empty">没有匹配的账号</div></td></tr>';
    list.forEach(function (account) {
      var statusBadge = account.status === 'disabled' ? '<span class="badge err">已禁用</span>' : '<span class="badge ok">正常</span>';
      var devices = '';
      account.devices.forEach(function (device) {
        devices += '<div class="item item--tight"><div class="grow"><div class="title title--sm">' + esc(device.label) + '</div><div class="sub mono">' + esc(device.id) + '<br>' + fmtDate(device.boundAt) + '</div></div>' +
          '<button class="btn sm ghost" data-unbind="' + esc(device.id) + '">解绑</button></div>';
      });
      if (!devices) devices = '<span class="dim">未绑定</span>';
      var accountFlags = '';
      if (account.duplicateName) accountFlags += ' <span class="badge warn">同名 ' + esc(account.duplicateCount || 2) + '</span>';
      var regionBadge = account.region
        ? '<span class="badge' + (account.region.needsReview ? ' warn' : '') + '">' + esc(account.region.code + (account.region.name ? ' ' + account.region.name : '')) + (account.region.needsReview ? ' 待复核' : '') + '</span>'
        : '<span class="badge warn">未绑定发行区</span>';
      html += '<tr data-account="' + esc(account.id) + '">';
      html += '<td><div><b>' + esc(account.name) + '</b> ' + (account.role === 'admin' ? '<span class="badge accent">admin</span>' : '') + regionBadge + accountFlags + '</div><div class="mono dim">' + esc(account.id) + '</div></td>';
      html += '<td><div class="mono">' + (account.email ? esc(maskEmail(account.email)) : '<span class="dim">未绑定</span>') + '</div>' +
        (account.email ? (account.emailVerified ? '<span class="badge ok">已验证</span>' : '<span class="badge warn">待验证</span>') : '') + '</td>';
      html += '<td>' + statusBadge + '</td>';
      html += '<td class="col-devices">' + devices + '</td>';
      html += '<td class="mono">' + (account.player ? (account.player.online ? '<span class="badge ok">在线</span> ' : '') + fmtSize(account.player.saveSize) : '<span class="dim">无</span>') + '</td>';
      html += '<td class="nowrap mono dim">' + fmtDate(account.createdAt) + '<br>' + fmtDate(account.lastSeenAt) + '</td>';
      html += '<td><div class="actions">';
      html += '<button class="btn sm" data-account-action="status">' + (account.status === 'disabled' ? '启用' : '禁用') + '</button>';
      html += '<button class="btn sm" data-account-action="password">重置密码</button>';
      html += '<button class="btn sm" data-account-action="merge">合并</button>';
      html += '<button class="btn sm danger" data-account-action="delete">注销</button>';
      html += '</div></td></tr>';
    });
    html += '</tbody></table></div></div>';
    $('view').innerHTML = html;
    $('accounts-refresh').addEventListener('click', function () { loadView('accounts'); });
    $('account-search').addEventListener('input', function (event) {
      var caret = event.currentTarget.selectionStart;
      state.groupQuery = event.currentTarget.value.trim();
      renderAccounts(accounts);
      var again = $('account-search');
      if (again) { again.focus(); again.setSelectionRange(caret, caret); }
    });
    $('account-status').addEventListener('change', function (event) {
      state.accountStatus = event.currentTarget.value;
      renderAccounts(accounts);
    });
  }

  function onAccountAction(event) {
    var unbind = event.target.closest('[data-unbind]');
    var row = event.target.closest('[data-account]');
    if (!row) return;
    var accountId = row.getAttribute('data-account');
    var account = null;
    for (var i = 0; i < state.accounts.length; i++) if (state.accounts[i].id === accountId) account = state.accounts[i];
    if (!account) return;

    if (unbind) {
      var deviceId = unbind.getAttribute('data-unbind');
      confirmDialog('解绑设备', '解绑后该设备不再属于「' + account.name + '」，可以绑定其它账号。若该设备正在游戏，会被断开。', '解绑', async function () {
        try {
          await api('/api/accounts/' + encodeURIComponent(accountId) + '/unbind', { method: 'POST', body: { deviceId: deviceId } });
          toast('设备已解绑', 'ok');
          loadView('accounts');
        } catch (cause) { toast('解绑失败：' + cause.message, 'err'); }
      }, true);
      return;
    }

    var action = event.target.closest('[data-account-action]');
    if (!action) return;
    var kind = action.getAttribute('data-account-action');
    if (kind === 'status') {
      var next = account.status === 'disabled' ? 'active' : 'disabled';
      confirmDialog(next === 'disabled' ? '禁用账号' : '启用账号', next === 'disabled' ? '禁用后该账号的设备令牌立即失效，玩家会被断开；设备绑定保留。' : '启用后玩家可以用原设备与密码重新登录。', next === 'disabled' ? '禁用' : '启用', async function () {
        try {
          await api('/api/accounts/' + encodeURIComponent(accountId) + '/status', { method: 'POST', body: { status: next } });
          toast('账号状态已更新', 'ok');
          loadView('accounts');
        } catch (cause) { toast('操作失败：' + cause.message, 'err'); }
      }, next === 'disabled');
      return;
    }
    if (kind === 'password') {
      openModal('重置密码 · ' + account.name,
        '<div class="field"><label for="new-account-password">新密码（至少 4 位）</label><input id="new-account-password" type="text" autocomplete="new-password" /></div>' +
        '<div class="warn-box">重置后该账号所有设备的登录令牌立即失效，玩家需要重新登录。</div>',
        '<button class="btn" data-close>取消</button><button class="btn primary" id="do-reset-password">重置</button>');
      $('do-reset-password').addEventListener('click', async function () {
        try {
          await api('/api/accounts/' + encodeURIComponent(accountId) + '/password', { method: 'POST', body: { password: $('new-account-password').value } });
          closeModal();
          toast('密码已重置', 'ok');
          loadView('accounts');
        } catch (cause) { toast('重置失败：' + cause.message, 'err'); }
      });
      return;
    }
    if (kind === 'merge') {
      showMerge(account);
      return;
    }
    if (kind === 'delete') {
      confirmDialog('注销账号', '将永久删除账号「' + account.name + '」、设备绑定与在线存档；删除前自动备份。此操作不可撤销。', '永久注销', async function () {
        try {
          await api('/api/accounts/' + encodeURIComponent(accountId), { method: 'DELETE' });
          toast('账号已注销', 'ok');
          loadView('accounts');
        } catch (cause) { toast('注销失败：' + cause.message, 'err'); }
      }, true);
    }
  }

  function showMerge(keepAccount) {
    var candidates = state.accounts.filter(function (item) { return item.id !== keepAccount.id; });
    if (!candidates.length) {
      toast('没有其它账号可以合并', 'err');
      return;
    }
    var duplicateIds = keepAccount.duplicateIds || [];
    candidates.sort(function (a, b) {
      var aDup = duplicateIds.indexOf(a.id) >= 0 ? 1 : 0;
      var bDup = duplicateIds.indexOf(b.id) >= 0 ? 1 : 0;
      if (aDup !== bDup) return bDup - aDup;
      return (b.lastSeenAt || 0) - (a.lastSeenAt || 0);
    });
    var optionHtml = '';
    candidates.forEach(function (item) {
      optionHtml += '<option value="' + esc(item.id) + '">' + esc(item.name) + ' · ' + esc(item.id) +
        (item.duplicateName ? ' · 同名' : '') + (item.player && item.player.online ? ' · 在线' : '') + '</option>';
    });
    var body =
      '<div class="field"><label for="merge-account">要并入的账号（合并后会被删除）</label><select id="merge-account">' + optionHtml + '</select></div>' +
      '<div class="field"><label for="merge-save-mode">存档处理</label><select id="merge-save-mode">' +
        '<option value="keep">保留当前账号「' + esc(keepAccount.name) + '」的存档</option>' +
        '<option value="merge">用被合并账号的存档覆盖当前账号</option>' +
      '</select></div>' +
      '<div class="warn-box">设备绑定与登录令牌会转移到保留账号；被合并账号会被永久删除。保留账号的昵称与密码不变，合并后玩家需要用保留账号的昵称和密码登录。双方存档都会先自动备份。</div>';
    openModal('合并账号 · 保留 ' + keepAccount.name, body,
      '<button class="btn" data-close>取消</button><button class="btn danger" id="do-merge">合并并删除</button>');

    $('do-merge').addEventListener('click', async function () {
      var button = $('do-merge');
      var mergeId = $('merge-account').value;
      var saveMode = $('merge-save-mode').value;
      if (!mergeId) { toast('请选择要合并的账号', 'err'); return; }
      button.disabled = true;
      try {
        var result = await api('/api/accounts/' + encodeURIComponent(keepAccount.id) + '/merge', {
          method: 'POST',
          body: { mergeId: mergeId, saveMode: saveMode }
        });
        closeModal();
        toast('账号已合并，转移设备 ' + result.devicesMoved + ' 台' + (result.saved ? '' : '（落盘失败，请检查日志）'), result.saved ? 'ok' : 'err');
        loadView('accounts');
      } catch (cause) {
        toast('合并失败：' + cause.message, 'err');
      } finally {
        button.disabled = false;
      }
    });
  }

  function renderMods(mods) {
    var html = '';
    html += '<div class="card"><div class="card-head"><h3>运行环境</h3></div><div class="card-body">';
    html += infoRows([
      ['内容目录', mods.contentDir],
      ['内容 hash', mods.content.hash],
      ['内容包', mods.content.packs.map(function (p) { return p.id + '@' + p.version; }).join(' · ') || '仅 core'],
      ['安全模式', mods.safeMode ? '开启' : '关闭'],
      ['分发 pin', Object.keys(mods.pins || {}).map(function (id) { return id + '@' + mods.pins[id]; }).join(' · ') || '未设置']
    ]);
    html += '<p class="form-note">启用 / 禁用 / 上传 / 回滚会写入磁盘，需重启服务端后生效。</p></div></div>';

    html += '<div class="card"><div class="card-head"><h3>上传模组包</h3></div><div class="card-body">';
    html += '<p class="form-note">支持包含 pack.json 和/或 manifest.json 的 .zip；上传后先进入待审核区，确认信息无误再启用。</p>';
    html += '<div class="save-bar save-bar--inline"><input id="mods-upload" type="file" accept=".zip,application/zip" /><span class="spacer"></span><button class="btn primary" id="mods-upload-btn">上传</button></div>';
    html += '</div></div>';

    html += '<div class="card"><div class="card-head"><h3>待审核</h3><div class="right"><span class="badge">' + (mods.staged || []).length + ' 个</span></div></div><div class="table-wrap"><table><thead><tr><th>模组</th><th>类型</th><th>哈希</th><th>文件</th><th>上传时间</th><th></th></tr></thead><tbody>';
    if (!(mods.staged || []).length) html += '<tr><td colspan="6"><div class="empty">没有待审核的上传</div></td></tr>';
    (mods.staged || []).forEach(function (item) {
      html += '<tr>';
      html += '<td><div><b>' + esc(item.name) + '</b></div><div class="mono dim">' + esc(item.id) + '@' + esc(item.version) + '</div></td>';
      html += '<td><span class="badge accent">' + esc(item.kind) + '</span></td>';
      html += '<td class="mono dim">' + shortHash(item.sha256) + '</td>';
      html += '<td class="mono dim">' + esc(item.files.length) + ' 个 · ' + fmtSize(item.bytes) + '</td>';
      html += '<td class="nowrap">' + fmtDate(item.createdAt) + '</td>';
      html += '<td><button class="btn sm primary" data-enable-upload="' + esc(item.uploadId) + '">启用</button></td>';
      html += '</tr>';
    });
    html += '</tbody></table></div></div>';

    html += '<div class="card"><div class="card-head"><h3>内容包与插件</h3><div class="right"><span class="badge">' + mods.packs.length + ' 个内容包</span></div></div><div class="table-wrap"><table><thead><tr><th>模组</th><th>类型</th><th>运行时状态</th><th>哈希 / 行为</th><th>内容包</th><th>插件</th><th>版本管理</th></tr></thead><tbody>';
    if (!mods.packs.length) html += '<tr><td colspan="7"><div class="empty">mods/ 目录为空</div></td></tr>';
    var knownPacks = {};
    mods.packs.forEach(function (pack) {
      knownPacks[pack.id] = true;
      var status = pack.pluginStatus === 'loaded' ? '<span class="badge ok">loaded</span>' : (pack.pluginStatus === 'error' ? '<span class="badge err">error</span>' : (pack.pluginStatus === 'disabled' ? '<span class="badge warn">disabled</span>' : '<span class="badge">数据包</span>'));
      html += '<tr data-mod="' + esc(pack.id) + '">';
      html += '<td><div><b>' + esc(pack.name) + '</b></div><div class="mono dim">' + esc(pack.id) + '@' + esc(pack.version) + ' · ' + esc(pack.dirName) + '</div>' + (pack.error ? '<div class="badge err">' + esc(pack.error) + '</div>' : '') + '</td>';
      html += '<td>' + (pack.hasPlugin ? '<span class="badge accent">plugin</span>' : '<span class="badge">content</span>') + '</td>';
      html += '<td>' + status + '</td>';
      html += '<td class="mono dim">' + (pack.codeHash ? shortHash(pack.codeHash) : '—') + (pack.hasPlugin ? '<br>' + pack.behaviors + ' 行为 · ' + pack.systems + ' 系统' : '') + '</td>';
      html += '<td><label class="toggle"><input type="checkbox" data-pack-toggle="' + esc(pack.id) + '"' + (pack.packEnabled ? ' checked' : '') + ' /><span>' + (pack.packEnabled ? '启用' : '禁用') + '</span></label></td>';
      html += '<td>' + (pack.hasPlugin ? '<label class="toggle"><input type="checkbox" data-plugin-toggle="' + esc(pack.id) + '"' + (pack.pluginEnabled ? ' checked' : '') + ' /><span>' + (pack.pluginEnabled ? '启用' : '禁用') + '</span></label>' : '<span class="dim">—</span>') + '</td>';
      html += '<td><div class="actions"><button class="btn sm" data-rollback="' + esc(pack.id) + '">备份/回滚</button><button class="btn sm" data-pin="' + esc(pack.id) + '" data-version="' + esc(pack.version) + '">Pin</button></div>' + (mods.pins && mods.pins[pack.id] ? '<div class="badge warn">pin ' + esc(mods.pins[pack.id]) + '</div>' : '') + '</td>';
      html += '</tr>';
    });
    (mods.plugins || []).forEach(function (plugin) {
      if (knownPacks[plugin.pluginId]) return;
      var status = plugin.status === 'loaded' ? '<span class="badge ok">loaded</span>' : '<span class="badge err">' + esc(plugin.error || plugin.status || 'error') + '</span>';
      html += '<tr data-mod="' + esc(plugin.pluginId) + '">';
      html += '<td><div><b>' + esc(plugin.name || plugin.pluginId) + '</b></div><div class="mono dim">' + esc(plugin.pluginId) + '@' + esc(plugin.version || '?') + ' · 仅插件</div></td>';
      html += '<td><span class="badge accent">plugin</span></td>';
      html += '<td>' + status + '</td>';
      html += '<td class="mono dim">' + shortHash(plugin.codeHash) + '<br>' + plugin.behaviors.length + ' 行为 · ' + plugin.systems.length + ' 系统</td>';
      html += '<td><span class="dim">—</span></td>';
      html += '<td><label class="toggle"><input type="checkbox" data-plugin-toggle="' + esc(plugin.pluginId) + '"' + (plugin.enabled ? ' checked' : '') + ' /><span>' + (plugin.enabled ? '启用' : '禁用') + '</span></label></td>';
      html += '</tr>';
    });
    html += '</tbody></table></div></div>';
    html += '<div class="save-bar"><span class="state" id="mods-state">分别控制内容包加载与插件运行；勾选后点击保存</span><span class="spacer"></span><button class="btn primary" id="mods-save">保存模组开关</button></div>';
    $('view').innerHTML = html;
    $('mods-save').addEventListener('click', saveMods);
    $('mods-upload-btn').addEventListener('click', uploadMod);
    bindModActions(mods);
  }

  async function apiRaw(path, bytes, contentType) {
    var headers = { 'Content-Type': contentType || 'application/zip' };
    if (state.csrf) headers['x-admin-csrf'] = state.csrf;
    var response = await fetch(path, { method: 'POST', headers: headers, body: bytes, credentials: 'same-origin' });
    if (response.status === 401) { showLogin(); throw new Error('未登录'); }
    var payload = null;
    try { payload = await response.json(); } catch (e) { payload = null; }
    if (!response.ok) {
      var detail = payload && payload.issues ? payload.issues.join('；') : '';
      throw new Error((payload && payload.error ? payload.error : ('HTTP ' + response.status)) + (detail ? '：' + detail : ''));
    }
    return payload;
  }

  async function uploadMod() {
    var input = $('mods-upload');
    var file = input && input.files && input.files[0];
    if (!file) { toast('请选择 .zip 模组包', 'err'); return; }
    var button = $('mods-upload-btn');
    button.disabled = true;
    try {
      var result = await apiRaw('/api/mods/upload', await file.arrayBuffer(), 'application/zip');
      toast('已上传到待审核：' + result.staged.id + '@' + result.staged.version, 'ok');
      loadView('mods');
    } catch (cause) {
      toast('上传失败：' + cause.message, 'err');
    } finally {
      button.disabled = false;
    }
  }

  function bindModActions(mods) {
    var enableButtons = document.querySelectorAll('[data-enable-upload]');
    for (var i = 0; i < enableButtons.length; i += 1) {
      enableButtons[i].addEventListener('click', function (event) {
        var uploadId = event.currentTarget.getAttribute('data-enable-upload');
        confirmDialog('启用模组', '将把暂存包写入 mods/ 目录，旧版本会先备份。需要重启服务端后生效。', '确认启用', async function () {
          try {
            var result = await api('/api/mods/staged/' + uploadId + '/enable', { method: 'POST', body: {} });
            toast('已启用 ' + result.id + '@' + result.version + (result.backupId ? '，旧版本已备份' : ''), 'ok');
            loadView('mods');
          } catch (cause) {
            toast('启用失败：' + cause.message, 'err');
          }
        });
      });
    }
    var rollbackButtons = document.querySelectorAll('[data-rollback]');
    for (var j = 0; j < rollbackButtons.length; j += 1) {
      rollbackButtons[j].addEventListener('click', function (event) {
        var id = event.currentTarget.getAttribute('data-rollback');
        var backups = (mods.backups || []).filter(function (item) { return item.id === id; });
        if (!backups.length) { toast('该模组还没有备份；启用新版本时会自动备份旧版本', 'err'); return; }
        var rows = backups.map(function (item) {
          return '<div class="item"><div class="grow"><div class="title">' + esc(item.version) + ' <span class="badge">' + esc(item.backupId) + '</span></div><div class="sub">' + fmtDate(item.createdAt) + '</div></div><button class="btn sm" data-restore="' + esc(item.backupId) + '">回滚</button></div>';
        }).join('');
        openModal('版本备份：' + id, '<div class="list">' + rows + '</div>', '<button class="btn" data-close>关闭</button>');
        var restoreButtons = document.querySelectorAll('[data-restore]');
        for (var k = 0; k < restoreButtons.length; k += 1) {
          restoreButtons[k].addEventListener('click', async function (restoreEvent) {
            var backupId = restoreEvent.currentTarget.getAttribute('data-restore');
            restoreEvent.currentTarget.disabled = true;
            try {
              var result = await api('/api/mods/' + id + '/rollback', { method: 'POST', body: { backupId: backupId } });
              toast('已回滚到 ' + result.version + '，重启服务端后生效', 'ok');
              closeModal();
              loadView('mods');
            } catch (cause) {
              toast('回滚失败：' + cause.message, 'err');
              restoreEvent.currentTarget.disabled = false;
            }
          });
        }
      });
    }
    var pinButtons = document.querySelectorAll('[data-pin]');
    for (var p = 0; p < pinButtons.length; p += 1) {
      pinButtons[p].addEventListener('click', async function (pinEvent) {
        var id = pinEvent.currentTarget.getAttribute('data-pin');
        var version = pinEvent.currentTarget.getAttribute('data-version');
        var current = (mods.pins || {})[id] || '';
        var next = window.prompt('输入要 pin 的版本（留空取消 pin）', current || version);
        if (next === null) return;
        try {
          var result = await api('/api/mods/' + id + '/pin', { method: 'POST', body: { version: next.trim() || null } });
          toast('pin 已更新：' + (next.trim() || '已取消'), 'ok');
          state.mods.pins = result.pins;
          loadView('mods');
        } catch (cause) {
          toast('pin 失败：' + cause.message, 'err');
        }
      });
    }
  }

  async function saveMods() {
    var disabledPacks = [];
    var disabledPlugins = [];
    var packInputs = document.querySelectorAll('[data-pack-toggle]');
    for (var i = 0; i < packInputs.length; i++) {
      if (!packInputs[i].checked) disabledPacks.push(packInputs[i].getAttribute('data-pack-toggle'));
    }
    var pluginInputs = document.querySelectorAll('[data-plugin-toggle]');
    for (var j = 0; j < pluginInputs.length; j++) {
      if (!pluginInputs[j].checked) disabledPlugins.push(pluginInputs[j].getAttribute('data-plugin-toggle'));
    }
    try {
      var result = await api('/api/config', { method: 'PUT', body: { config: { disabledMods: disabledPacks, disabledPlugins: disabledPlugins } } });
      toast(result.restartRequired && result.restartRequired.length ? '已保存，重启服务端后生效' : '模组开关已保存', 'ok');
      loadView('mods');
    } catch (cause) { toast('保存失败：' + cause.message, 'err'); }
  }

  function renderAudit(entries) {
    renderAuditView(entries);
  }

  function openModal(title, body, footer, wide) {
    $('modal-root').innerHTML = '<div class="modal-layer"><div class="modal' + (wide ? ' wide' : '') + '" role="dialog" aria-modal="true"><div class="modal-head"><h3>' + esc(title) + '</h3><button class="x" data-close aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button></div><div class="modal-body">' + body + '</div><div class="modal-foot">' + (footer || '<button class="btn" data-close>关闭</button>') + '</div></div></div>';
    $('modal-root').addEventListener('click', function (event) {
      if (event.target.closest('[data-close]') || (event.target.classList && event.target.classList.contains('modal-layer'))) closeModal();
    });
    var first = document.querySelector('.modal input');
    if (first) setTimeout(function () { first.focus(); }, 30);
  }
  function closeModal() { $('modal-root').innerHTML = ''; }

  function confirmDialog(title, description, confirmText, action, danger) {
    openModal(title,
      '<div class="dialog-text">' + esc(description) + '</div>' + (danger ? '<div class="warn-box danger-box">此操作会修改在线数据，请确认玩家已离线或接受被断开。</div>' : ''),
      '<button class="btn" data-close>取消</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" id="confirm-ok">' + esc(confirmText) + '</button>');
    $('confirm-ok').addEventListener('click', async function () {
      var button = $('confirm-ok');
      button.disabled = true;
      try { await action(); closeModal(); }
      finally { button.disabled = false; }
    });
  }

  document.addEventListener('click', function (event) {
    var go = event.target.closest('[data-go]');
    if (go) switchView(go.getAttribute('data-go'));
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeModal();
  });

  async function boot() {
    try {
      var session = await api('/api/session');
      if (session.authenticated) {
        state.csrf = session.csrf;
        showShell();
        await switchView('overview');
        return;
      }
    } catch (error) {
      // 未登录按登录页处理
    }
    showLogin();
  }

  setInterval(function () {
    if (state.view === 'overview' && !$('shell').classList.contains('hidden')) {
      api('/api/overview').then(function (data) {
        state.overview = data;
        renderOverview(data);
      }).catch(function () {});
    }
  }, 20000);

  ${ADMIN_SCRIPT_EXTENSIONS}
  ${ADMIN_PROGRESSION_SCRIPT}

  initExtensions();
  boot();
})();
`
