/**
 * 后台管理页面脚本（扩展模块）；由 adminScript.ts 在同一个 IIFE 内拼接。
 *
 * 与主脚本共享作用域：`$` / `esc` / `api` / `toast` / `state` / `openModal` 等都在外层定义。
 *
 * 本文件只放"新模块"：实时指标带、告警规则、事件流（SSE）、命令面板、批量治理、
 * 数据驱动的配置表单与预演、审计检索、密度档位。
 * 约定与主脚本一致：ES5 语法、字符串拼接（不写模板字符串，避免外层 String.raw 提前求值）。
 */

export const ADMIN_SCRIPT_PLUS = String.raw`
  /* ============================================================
   * 八、扩展模块：态势感知 / 告警 / 事件流 / 命令面板 / 批量治理
   * ============================================================ */

  var SAMPLE_MAX = 60;
  var samples = { online: [], tickP50: [], tickP95: [], queue: [], heap: [], save: [] };
  var eventSource = null;
  var palette = { items: [], index: 0, root: null, timer: null };

  function fmtNum(value, digits) {
    var n = Number(value);
    if (!isFinite(n)) return '—';
    var fixed = typeof digits === 'number' ? n.toFixed(digits) : String(Math.round(n));
    return fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function pushSample(key, value) {
    var n = Number(value);
    if (!isFinite(n) || n < 0) return;
    var list = samples[key];
    if (!list) return;
    list.push(n);
    if (list.length > SAMPLE_MAX) list.splice(0, list.length - SAMPLE_MAX);
  }

  /** 极简折线：viewBox 固定 100x14，容器负责拉伸 */
  function sparkPath(values) {
    if (!values || values.length < 2) return '';
    var max = 0;
    var i;
    for (i = 0; i < values.length; i++) if (values[i] > max) max = values[i];
    if (max <= 0) max = 1;
    var step = 100 / (values.length - 1);
    var d = '';
    for (i = 0; i < values.length; i++) {
      d += (i ? ' L' : 'M') + (i * step).toFixed(2) + ',' + (13 - (values[i] / max) * 11).toFixed(2);
    }
    return d;
  }

  function spark(values, tone) {
    if (!values || values.length < 2) return '';
    return '<svg class="spark ' + (tone || '') + '" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true"><path d="' + sparkPath(values) + '"/></svg>';
  }

  function meterTile(label, value, unit, tone, values) {
    return '<div class="meter ' + (tone || '') + '">' +
      '<div class="k">' + esc(label) + '</div>' +
      '<div class="v">' + esc(value) + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</div>' +
      '<div class="t">' + spark(values, tone) + '</div>' +
      '</div>';
  }

  /** 六格指标带：CCU / tick P50 / tick P95 / 队列 / 堆内存 / 存档耗时 */
  function meterStrip(data) {
    var m = data.metrics || {};
    var tick = m.tick || {};
    var save = m.save || {};
    var sample = m.sample || {};
    pushSample('online', data.server ? data.server.online : 0);
    pushSample('tickP50', tick.p50);
    pushSample('tickP95', tick.p95);
    pushSample('queue', sample.queueDepth);
    pushSample('heap', m.heapUsedMb);
    pushSample('save', save.avg);
    var p50 = Math.round(tick.p50 || 0);
    var p95 = Math.round(tick.p95 || 0);
    var queue = Math.round(sample.queueDepth || 0);
    var heap = Math.round(m.heapUsedMb || 0);
    var saveAvg = Math.round(save.avg || 0);
    var html = '<div class="meter-strip">';
    html += meterTile('在线 CCU', String(data.server ? data.server.online : 0), '人', '', samples.online);
    html += meterTile('Tick P50', String(p50), 'ms', p50 >= 200 ? (p50 >= 500 ? 'crit' : 'warn') : '', samples.tickP50);
    html += meterTile('Tick P95', String(p95), 'ms', p95 >= 200 ? (p95 >= 500 ? 'crit' : 'warn') : '', samples.tickP95);
    html += meterTile('命令队列', String(queue), '条', queue > 50 ? 'warn' : '', samples.queue);
    html += meterTile('堆内存', String(heap), 'MB', heap >= 1024 ? 'warn' : '', samples.heap);
    html += meterTile('存档耗时', String(saveAvg), 'ms', saveAvg >= 300 ? 'warn' : '', samples.save);
    return html + '</div>';
  }

  /** 活跃告警条：有告警才出现，点右上角进规则页 */
  function alertBar(alerts) {
    if (!alerts || !alerts.length) return '';
    var crit = false;
    var i;
    for (i = 0; i < alerts.length; i++) if (alerts[i].severity === 'crit') crit = true;
    var html = '<div class="alert-bar' + (crit ? ' crit' : '') + '">';
    html += '<div class="head"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
    html += '当前 ' + alerts.length + ' 条告警';
    html += '<span class="right"><button class="btn sm ghost" data-go="alerts">查看规则</button></span></div>';
    alerts.forEach(function (alert) {
      html += '<div class="alert-line"><span class="m">' + esc(alert.label) + '</span><span class="mono">' + esc(alert.text) + '</span>' +
        '<span class="x">' + fmtDate(alert.since) + ' 起</span></div>';
    });
    return html + '</div>';
  }

  function healthCard(health) {
    if (!health || !health.checks) return '';
    var html = '<div class="card"><div class="card-head"><h3>依赖健康</h3><div class="right">' +
      (health.ok ? '<span class="badge ok">一致</span>' : '<span class="badge warn">有偏差</span>') +
      '</div></div><div class="card-body"><div class="health-grid">';
    health.checks.forEach(function (check) {
      var tone = check.state === 'crit' ? 'err' : (check.state === 'warn' ? 'warn' : '');
      html += '<div class="health-item"><div class="h"><span class="dot ' + tone + '"></span>' + esc(check.label) + '</div>' +
        '<div class="d">' + esc(check.detail) + '</div></div>';
    });
    return html + '</div></div></div>';
  }

  function eventLine(event) {
    var tone = event.level === 'crit' ? 'crit' : (event.level === 'warn' ? 'warn' : 'info');
    return '<div class="ev-item ' + tone + '"><span class="bar"></span><div class="grow">' +
      '<div class="t">' + esc(event.title) + '</div>' +
      (event.detail ? '<div class="d">' + esc(event.detail) + '</div>' : '') +
      '</div><span class="w">' + fmtDate(event.at) + '</span></div>';
  }

  function eventCard(events, limit) {
    var list = (events || []).slice(0, limit || 6);
    var html = '<div class="card"><div class="card-head"><h3>事件流</h3><div class="right">' +
      (state.sseOk ? '<span class="badge ok">实时</span>' : '<span class="badge">未连接</span>') +
      '<button class="btn sm" id="events-open">全部</button></div></div><div class="card-body">';
    if (!list.length) html += '<div class="empty">暂无事件</div>';
    else list.forEach(function (event) { html += eventLine(event); });
    return html + '</div></div>';
  }

  function bindEventOpen() {
    var button = $('events-open');
    if (button) button.addEventListener('click', openEventCenter);
  }

  /* ------------------------------ 告警视图 ------------------------------ */

  function renderAlertsView(data) {
    state.alerts = data;
    var rules = data.rules || [];
    var active = data.active || [];
    var meta = data.metrics || [];
    var labels = data.severityLabels || {};
    var html = '';

    html += '<div class="card"><div class="card-head"><h3>当前告警</h3><div class="right">' +
      (active.length ? '<span class="badge err">' + active.length + ' 条</span>' : '<span class="badge ok">无</span>') +
      '<button class="btn sm" id="alerts-refresh">重新评估</button></div></div><div class="card-body">';
    if (!active.length) html += '<div class="empty">当前没有触发中的告警</div>';
    else {
      html += '<div class="list">';
      active.forEach(function (alert) {
        html += '<div class="item"><div class="grow"><div class="title">' +
          '<span class="badge ' + (alert.severity === 'crit' ? 'err' : (alert.severity === 'info' ? 'accent' : 'warn')) + '">' + esc(labels[alert.severity] || alert.severity) + '</span>' +
          esc(alert.label) + '</div><div class="sub">' + esc(alert.text) +
          ' · ' + fmtDate(alert.since) + ' 起' + (alert.note ? ' · ' + esc(alert.note) : '') + '</div></div></div>';
      });
      html += '</div>';
    }
    html += '</div></div>';

    html += '<div class="card"><div class="card-head"><h3>指标样本</h3><div class="right"><span class="badge">每 5 秒评估</span></div></div><div class="card-body"><div class="table-wrap"><table><thead><tr><th>指标</th><th>当前值</th><th>口径</th></tr></thead><tbody>';
    meta.forEach(function (item) {
      var value = data.sample ? data.sample[item.metric] : null;
      html += '<tr><td><b>' + esc(item.label) + '</b></td><td class="mono">' + (value === null || value === undefined ? '—' : esc(String(value))) + ' ' + esc(item.unit) + '</td><td class="dim">' + esc(item.hint) + '</td></tr>';
    });
    html += '</tbody></table></div></div></div>';

    html += '<div class="card"><div class="card-head"><h3>规则</h3><div class="right"><span class="badge">' + rules.length + ' 条</span><button class="btn sm" id="rule-add">新增规则</button></div></div><div class="card-body"><div class="table-wrap"><table><thead><tr><th>启用</th><th>指标</th><th>条件</th><th>阈值</th><th>级别</th><th>说明</th><th></th></tr></thead><tbody>';
    if (!rules.length) html += '<tr><td colspan="7"><div class="empty">还没有规则</div></td></tr>';
    rules.forEach(function (rule) {
      var metaItem = null;
      for (var i = 0; i < meta.length; i++) if (meta[i].metric === rule.metric) metaItem = meta[i];
      html += '<tr data-rule-row="' + esc(rule.id) + '">';
      html += '<td><input class="tbl-check" type="checkbox" data-rule-field="enabled"' + (rule.enabled ? ' checked' : '') + ' /></td>';
      html += '<td><b>' + esc(metaItem ? metaItem.label : rule.metric) + '</b><div class="dim mono">' + esc(rule.metric) + '</div></td>';
      html += '<td class="mono">' + (rule.op === 'gt' ? '>' : '&lt;') + '</td>';
      html += '<td><input type="number" data-rule-field="threshold" value="' + esc(rule.threshold) + '" style="width:96px" />' +
        '<span class="dim"> ' + esc(metaItem ? metaItem.unit : '') + '</span></td>';
      html += '<td><select data-rule-field="severity" style="width:88px">' +
        '<option value="info"' + (rule.severity === 'info' ? ' selected' : '') + '>提示</option>' +
        '<option value="warn"' + (rule.severity === 'warn' ? ' selected' : '') + '>警告</option>' +
        '<option value="crit"' + (rule.severity === 'crit' ? ' selected' : '') + '>严重</option></select></td>';
      html += '<td class="dim">' + esc(rule.note || '—') + '</td>';
      html += '<td><div class="actions"><button class="btn sm danger" data-rule-remove="' + esc(rule.id) + '">删除</button></div></td>';
      html += '</tr>';
    });
    html += '</tbody></table></div><p class="form-note">规则保存在 data/admin-alerts.json；累计计数器（命令拒绝、存档失败）不参与阈值告警——它们需要的是速率而不是阈值。</p></div></div>';

    html += '<div class="save-bar"><span class="state" id="alerts-state">修改阈值或级别后保存</span><span class="spacer"></span>' +
      '<button class="btn" id="alerts-reload">放弃修改</button><button class="btn primary" id="alerts-save">保存规则</button></div>';
    $('view').innerHTML = html;

    $('alerts-refresh').addEventListener('click', function () { loadView('alerts'); });
    $('alerts-reload').addEventListener('click', function () { loadView('alerts'); });
    $('alerts-save').addEventListener('click', saveAlertRules);
    $('rule-add').addEventListener('click', addAlertRule);
    var removes = document.querySelectorAll('[data-rule-remove]');
    for (var r = 0; r < removes.length; r++) {
      removes[r].addEventListener('click', function (event) {
        var id = event.currentTarget.getAttribute('data-rule-remove');
        confirmDialog('删除告警规则', '删除后该条件不再触发告警；历史事件仍保留在事件流与审计里。', '删除', async function () {
          var remaining = (state.alerts.rules || []).filter(function (item) { return item.id !== id; });
          await putAlertRules(remaining);
        }, true);
      });
    }
  }

  async function putAlertRules(rules) {
    try {
      var result = await api('/api/alerts', { method: 'PUT', body: { rules: rules } });
      if (result.issues && result.issues.length) toast('已保存，但有 ' + result.issues.length + ' 条被忽略', 'err');
      else toast('告警规则已保存（' + result.rules.length + ' 条）', 'ok');
      await loadView('alerts');
    } catch (cause) {
      toast('保存失败：' + cause.message, 'err');
    }
  }

  async function saveAlertRules() {
    var button = $('alerts-save');
    button.disabled = true;
    if ($('alerts-state')) $('alerts-state').textContent = '保存中…';
    var rows = document.querySelectorAll('[data-rule-row]');
    var byId = {};
    (state.alerts.rules || []).forEach(function (rule) { byId[rule.id] = rule; });
    var next = [];
    for (var i = 0; i < rows.length; i++) {
      var id = rows[i].getAttribute('data-rule-row');
      var base = byId[id];
      if (!base) continue;
      var enabled = rows[i].querySelector('[data-rule-field="enabled"]');
      var threshold = rows[i].querySelector('[data-rule-field="threshold"]');
      var severity = rows[i].querySelector('[data-rule-field="severity"]');
      next.push({
        id: base.id,
        metric: base.metric,
        op: base.op,
        threshold: Number(threshold.value),
        severity: severity.value,
        enabled: enabled.checked,
        note: base.note
      });
    }
    try {
      await putAlertRules(next);
    } finally {
      button.disabled = false;
    }
  }

  function addAlertRule() {
    var meta = (state.alerts && state.alerts.metrics) || [];
    var options = meta.map(function (item) {
      return '<option value="' + esc(item.metric) + '" data-direction="' + esc(item.direction) + '">' + esc(item.label) + '（' + esc(item.unit) + '）</option>';
    }).join('');
    openModal('新增告警规则',
      '<div class="form-grid">' +
        '<div class="field span-3"><label>指标</label><select id="rule-metric">' + options + '</select></div>' +
        '<div class="field span-3"><label>阈值</label><input id="rule-threshold" type="number" value="100" /><p class="form-note" id="rule-direction">高于阈值时触发</p></div>' +
        '<div class="field span-3"><label>级别</label><select id="rule-severity"><option value="warn">警告</option><option value="crit">严重</option><option value="info">提示</option></select></div>' +
        '<div class="field span-3"><label>说明（可选）</label><input id="rule-note" type="text" maxlength="120" placeholder="例如：周末活动前盯一下" /></div>' +
      '</div>',
      '<button class="btn" data-close>取消</button><button class="btn primary" id="rule-ok">添加</button>');
    var metricSelect = $('rule-metric');
    function syncDirection() {
      var option = metricSelect.options[metricSelect.selectedIndex];
      $('rule-direction').textContent = option.getAttribute('data-direction') === 'low' ? '低于阈值时触发' : '高于阈值时触发';
    }
    metricSelect.addEventListener('change', syncDirection);
    syncDirection();
    $('rule-ok').addEventListener('click', async function () {
      var button = $('rule-ok');
      var metric = metricSelect.value;
      var threshold = Number($('rule-threshold').value);
      if (!isFinite(threshold)) { toast('阈值必须是数字', 'err'); return; }
      var direction = metricSelect.options[metricSelect.selectedIndex].getAttribute('data-direction');
      button.disabled = true;
      var rules = (state.alerts.rules || []).concat([{
        id: 'rule_' + metric + '_' + Date.now().toString(36),
        metric: metric,
        op: direction === 'low' ? 'lt' : 'gt',
        threshold: threshold,
        severity: $('rule-severity').value,
        enabled: true,
        note: $('rule-note').value.trim() || undefined
      }]);
      try {
        await putAlertRules(rules);
        closeModal();
      } finally {
        button.disabled = false;
      }
    });
  }

  /* ------------------------------ 事件流 ------------------------------ */

  function refreshEventBadge(unread) {
    var badge = $('events-count');
    if (!badge) return;
    if (unread > 0) {
      badge.textContent = unread > 99 ? '99+' : String(unread);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  function setSseState(ok, detail) {
    state.sseOk = ok;
    var node = $('sse-state');
    if (node) node.textContent = detail || (ok ? '事件流已连接' : '事件流未连接');
  }

  function stopEvents() {
    if (eventSource) {
      try { eventSource.close(); } catch (error) {}
      eventSource = null;
    }
    setSseState(false, '事件流未连接');
  }

  function connectEvents() {
    if (typeof window.EventSource !== 'function') {
      setSseState(false, '浏览器不支持事件流');
      return;
    }
    if (eventSource) { try { eventSource.close(); } catch (error) {} }
    eventSource = new window.EventSource('/api/events/stream');
    eventSource.onopen = function () { setSseState(true); };
    eventSource.onerror = function () { setSseState(false, '事件流重连中…'); };
    eventSource.onmessage = function (message) {
      var payload = null;
      try { payload = JSON.parse(message.data); } catch (error) { return; }
      if (!payload) return;
      if (payload.type === 'hello') {
        state.events = payload.events || [];
        state.alertsActive = payload.alerts || [];
        setSseState(true);
        if (payload.sample) updateSidebarAlerts(payload.alerts || []);
        refreshEventBadge(0);
        return;
      }
      if (payload.type === 'event' && payload.event) {
        state.events.unshift(payload.event);
        if (state.events.length > 200) state.events.length = 200;
        state.unread = (state.unread || 0) + 1;
        refreshEventBadge(state.unread);
        if (payload.event.kind === 'alert' || payload.event.level === 'crit') {
          toast(payload.event.title + (payload.event.detail ? ' · ' + payload.event.detail : ''), payload.event.level === 'crit' ? 'err' : 'ok');
        }
        if (state.view === 'overview') loadView('overview');
      }
    };
  }

  function updateSidebarAlerts(alerts) {
    var node = $('side-alerts');
    if (!node) return;
    var crit = 0;
    (alerts || []).forEach(function (alert) { if (alert.severity === 'crit') crit += 1; });
    node.innerHTML = alerts && alerts.length
      ? '<b>' + alerts.length + '</b> 条告警' + (crit ? '（' + crit + ' 严重）' : '')
      : '无告警';
  }

  async function openEventCenter() {
    state.unread = 0;
    refreshEventBadge(0);
    var events = state.events || [];
    try {
      var result = await api('/api/events?limit=120');
      events = result.events || events;
      state.events = events;
      setSseState(state.sseOk, state.sseOk ? '事件流已连接 · ' + result.subscribers + ' 个订阅' : '轮询读取');
    } catch (cause) {
      toast('读取事件失败：' + cause.message, 'err');
    }
    var body = '<div class="list">';
    if (!events.length) body += '<div class="empty">暂无事件</div>';
    else events.forEach(function (event) {
      body += '<div class="item"><div class="grow"><div class="title">' + esc(event.title) +
        ' <span class="badge ' + (event.level === 'crit' ? 'err' : (event.level === 'warn' ? 'warn' : 'accent')) + '">' + esc(event.kind) + '</span></div>' +
        '<div class="sub">' + fmtDate(event.at) + (event.detail ? ' · ' + esc(event.detail) : '') + '</div></div></div>';
    });
    body += '</div>';
    openModal('事件流', body, '<button class="btn" data-close>关闭</button>');
  }

  /* ------------------------------ 命令面板 ------------------------------ */

  function paletteJumpCommands() {
    var titles = viewTitles();
    return Object.keys(titles).map(function (view) {
      return {
        group: '跳转',
        label: titles[view],
        hint: '模块',
        run: function () { switchView(view); }
      };
    });
  }

  function paletteActionCommands() {
    return [
      { group: '动作', label: '刷新当前视图', hint: 'R', run: function () { loadView(state.view); } },
      { group: '动作', label: '打开事件流', hint: 'E', run: openEventCenter },
      {
        group: '动作',
        label: '切换密度（紧凑 / 舒适）',
        hint: 'D',
        run: function () { toggleDensity(); }
      },
      {
        group: '动作',
        label: '扫描存档体检',
        hint: 'S',
        run: function () {
          switchView('saves').then(function () {
            var button = $('audit-run');
            if (button) button.click();
          });
        }
      },
      {
        group: '动作',
        label: '复制 /metrics 抓取地址',
        hint: 'M',
        run: function () {
          var url = state.overview && state.overview.server ? state.overview.server.metricsUrl : '';
          if (!url) { toast('总览加载后才有地址', 'err'); return; }
          navigator.clipboard.writeText(url).then(function () { toast('已复制：' + url, 'ok'); }).catch(function () { toast(url, 'ok'); });
        }
      },
      {
        group: '动作',
        label: '修改后台密码',
        hint: '',
        run: function () { var button = $('admin-password-btn'); if (button) button.click(); }
      }
    ];
  }

  function renderPaletteList() {
    var list = palette.root.querySelector('.cmd-list');
    if (!palette.items.length) {
      list.innerHTML = '<div class="cmd-empty">没有匹配项</div>';
      return;
    }
    var html = '';
    var lastGroup = '';
    palette.items.forEach(function (item, index) {
      if (item.group !== lastGroup) {
        html += '<div class="cmd-group">' + esc(item.group) + '</div>';
        lastGroup = item.group;
      }
      html += '<button class="cmd-item" role="option" data-idx="' + index + '" aria-selected="' + (index === palette.index ? 'true' : 'false') + '">' +
        '<span>' + esc(item.label) + '</span>' +
        (item.hint ? '<span class="hint">' + esc(item.hint) + '</span>' : '') + '</button>';
    });
    list.innerHTML = html;
    var active = list.querySelector('[data-idx="' + palette.index + '"]');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
  }

  function setPaletteItems(items) {
    palette.items = items;
    palette.index = 0;
    renderPaletteList();
  }

  function openPalette() {
    if (palette.root) closePalette();
    var root = document.createElement('div');
    root.className = 'cmd-layer';
    root.innerHTML = '<div class="cmd-box" role="dialog" aria-modal="true" aria-label="命令面板">' +
      '<input class="cmd-input" id="cmd-input" type="text" placeholder="跳转模块、搜索玩家 / 存档 / 模组 / 配置项…" autocomplete="off" spellcheck="false" />' +
      '<div class="cmd-list" role="listbox"></div>' +
      '<div class="cmd-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> 选择</span><span><span class="kbd">Enter</span> 执行</span><span><span class="kbd">Esc</span> 关闭</span></div>' +
      '</div>';
    document.body.appendChild(root);
    palette.root = root;
    root.addEventListener('click', function (event) {
      if (event.target === root) closePalette();
      var item = event.target.closest('[data-idx]');
      if (item) runPaletteItem(Number(item.getAttribute('data-idx')));
    });
    var input = root.querySelector('#cmd-input');
    input.addEventListener('input', function () {
      var value = input.value.trim();
      if (palette.timer) clearTimeout(palette.timer);
      if (!value) { setPaletteItems(paletteJumpCommands().concat(paletteActionCommands())); return; }
      palette.timer = setTimeout(function () { searchPalette(value); }, 160);
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        palette.index = Math.min(palette.items.length - 1, palette.index + 1);
        renderPaletteList();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        palette.index = Math.max(0, palette.index - 1);
        renderPaletteList();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        runPaletteItem(palette.index);
      }
    });
    setPaletteItems(paletteJumpCommands().concat(paletteActionCommands()));
    setTimeout(function () { input.focus(); }, 20);
  }

  function closePalette() {
    if (!palette.root) return;
    palette.root.remove();
    palette.root = null;
    palette.items = [];
  }

  function runPaletteItem(index) {
    var item = palette.items[index];
    if (!item) return;
    closePalette();
    try { item.run(); } catch (error) { toast('执行失败：' + error.message, 'err'); }
  }

  async function searchPalette(query) {
    var local = [];
    var needle = query.toLowerCase();
    paletteJumpCommands().forEach(function (item) {
      if (item.label.toLowerCase().indexOf(needle) >= 0) local.push(item);
    });
    paletteActionCommands().forEach(function (item) {
      if (item.label.toLowerCase().indexOf(needle) >= 0) local.push(item);
    });
    try {
      var result = await api('/api/search?q=' + encodeURIComponent(query));
      (result.accounts || []).forEach(function (account) {
        local.push({
          group: '账号',
          label: account.name,
          hint: account.status === 'disabled' ? '已禁用' : (account.devices + ' 台设备'),
          run: function () {
            state.groupQuery = query;
            switchView('accounts');
          }
        });
      });
      (result.saves || []).forEach(function (save) {
        local.push({
          group: '存档',
          label: save.name,
          hint: save.online ? '在线' : fmtSize(save.sizeBytes),
          run: function () {
            state.saveQuery = query;
            switchView('saves');
          }
        });
      });
      (result.mods || []).forEach(function (mod) {
        local.push({
          group: '模组',
          label: mod.id,
          hint: mod.version,
          run: function () { switchView('mods'); }
        });
      });
      (result.config || []).forEach(function (field) {
        local.push({
          group: '配置项',
          label: field.label,
          hint: field.group,
          run: function () {
            state.configQuery = field.label;
            switchView('config');
          }
        });
      });
    } catch (error) {}
    if (!palette.root) return;
    setPaletteItems(local);
  }

  /* ------------------------------ 密度 ------------------------------ */

  function currentDensity() {
    return document.documentElement.getAttribute('data-density') === 'cozy' ? 'cozy' : 'compact';
  }

  function syncDensityButton() {
    var button = $('density-btn');
    if (button) button.textContent = currentDensity() === 'cozy' ? '舒适' : '紧凑';
  }

  function toggleDensity() {
    var next = currentDensity() === 'cozy' ? 'compact' : 'cozy';
    document.documentElement.setAttribute('data-density', next);
    try { window.localStorage.setItem('admin-density', next); } catch (error) {}
    syncDensityButton();
    toast(next === 'cozy' ? '已切换到舒适密度' : '已切换到紧凑密度', 'ok');
  }

  /* ------------------------------ 批量治理 ------------------------------ */

  function selectedSaves() {
    var out = [];
    var boxes = document.querySelectorAll('[data-pick]');
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) out.push(boxes[i].getAttribute('data-pick'));
    return out;
  }

  function syncBatchBar() {
    var ids = selectedSaves();
    var count = $('batch-count');
    if (count) count.textContent = ids.length + ' 项已选';
    var buttons = ['batch-backup', 'batch-reset', 'batch-delete'];
    for (var i = 0; i < buttons.length; i++) {
      var button = $(buttons[i]);
      if (button) button.disabled = ids.length === 0;
    }
  }

  function planHtml(plan) {
    var html = '<div class="table-wrap"><table><thead><tr><th>玩家</th><th>状态</th><th>说明</th></tr></thead><tbody>';
    plan.steps.forEach(function (step) {
      var state = step.blocked ? '<span class="badge err">跳过</span>' : '<span class="badge ok">将执行</span>';
      var notes = [];
      if (step.reason) notes.push(step.reason);
      if (step.backupFirst) notes.push('执行前自动备份');
      notes = notes.concat(step.warnings);
      html += '<tr><td><b>' + esc(step.name) + '</b><div class="mono dim">' + esc(step.id) + '</div></td><td>' + state + '</td><td class="dim">' + esc(notes.join(' · ') || '—') + '</td></tr>';
    });
    if (plan.missing.length) {
      html += '<tr><td colspan="3" class="dim">以下目标已不存在：' + esc(plan.missing.join('、')) + '</td></tr>';
    }
    return html + '</tbody></table></div>';
  }

  async function runBatch(action) {
    var ids = selectedSaves();
    if (!ids.length) { toast('先勾选要处理的存档', 'err'); return; }
    var labels = { backup: '备份', reset: '重置', delete: '删除' };
    var danger = action !== 'backup';
    var plan = null;
    try {
      var preview = await api('/api/saves/batch', { method: 'POST', body: { action: action, ids: ids, dryRun: true } });
      plan = preview.plan;
    } catch (cause) {
      toast('预演失败：' + cause.message, 'err');
      return;
    }
    var body = '<div class="dialog-text">将' + esc(labels[action]) + ' ' + plan.executable + ' 份存档' +
      (plan.blocked ? '（' + plan.blocked + ' 份会被跳过）' : '') +
      (plan.totalBytes ? '，合计 ' + fmtSize(plan.totalBytes) : '') + '。</div>';
    body += planHtml(plan);
    if (danger) {
      body += '<div class="field" style="margin-top:12px"><label>操作原因（写入审计，必填）</label>' +
        '<input id="batch-note" type="text" maxlength="160" placeholder="例如：清理 10 月测试档，工单 #231" /></div>';
      body += '<div class="warn-box danger-box">' + (action === 'delete' ? '删除后账号保留，下次登录会建新档；存档分片会先自动备份。' : '重置会清空工厂、科技与发现，账号与母星保留；执行前自动备份。') + '</div>';
    }
    openModal(labels[action] + '计划',
      body,
      '<button class="btn" data-close>取消</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" id="batch-ok"' + (danger ? ' disabled' : '') + '>执行' + esc(labels[action]) + '</button>');
    if (danger) {
      var noteInput = $('batch-note');
      noteInput.addEventListener('input', function () {
        $('batch-ok').disabled = noteInput.value.trim().length < 2;
      });
      setTimeout(function () { noteInput.focus(); }, 30);
    }
    $('batch-ok').addEventListener('click', async function () {
      var button = $('batch-ok');
      button.disabled = true;
      try {
        var result = await api('/api/saves/batch', {
          method: 'POST',
          body: {
            action: action,
            ids: ids,
            dryRun: false,
            note: danger && $('batch-note') ? $('batch-note').value.trim() : ''
          }
        });
        var failed = (result.results || []).filter(function (item) { return !item.ok; }).length;
        toast(failed ? '完成，' + failed + ' 项失败' : '已完成 ' + labels[action], failed ? 'err' : 'ok');
        closeModal();
        await loadView('saves');
      } catch (cause) {
        toast('执行失败：' + cause.message, 'err');
        button.disabled = false;
      }
    });
  }

  /* ------------------------------ 配置：数据驱动表单 + 预演 ------------------------------ */

  function configFieldHtml(field) {
    var value = state.config ? state.config[field.key] : '';
    var badge = field.impact === 'restart' ? ' <span class="badge warn">需重启</span>' : '';
    var online = field.affectsOnline ? ' <span class="badge accent">影响在线</span>' : '';
    var control = '';
    if (field.type === 'select') {
      control = '<select data-cfg="' + esc(field.key) + '" data-cfg-type="select">' +
        (field.options || []).map(function (option) {
          return '<option value="' + esc(option.value) + '"' + (String(value) === option.value ? ' selected' : '') + '>' + esc(option.label) + '</option>';
        }).join('') + '</select>';
    } else if (field.type === 'boolean') {
      // 勾选框旁只放动作词，说明文字在下方，避免同一句话出现两次
      control = '<label class="toggle"><input type="checkbox" data-cfg="' + esc(field.key) + '" data-cfg-type="boolean"' + (value ? ' checked' : '') + ' /><span>启用</span></label>';
    } else if (field.type === 'number') {
      control = '<input type="number" data-cfg="' + esc(field.key) + '" data-cfg-type="number"' +
        (field.min !== undefined ? ' min="' + field.min + '"' : '') +
        (field.max !== undefined ? ' max="' + field.max + '"' : '') +
        (field.step !== undefined ? ' step="' + field.step + '"' : '') +
        ' value="' + esc(value) + '" data-min="' + (field.min === undefined ? '' : field.min) + '" data-max="' + (field.max === undefined ? '' : field.max) + '" />';
    } else {
      control = '<input type="text" data-cfg="' + esc(field.key) + '" data-cfg-type="text"' +
        (field.max !== undefined ? ' maxlength="' + field.max + '"' : '') +
        ' value="' + esc(value) + '" placeholder="' + esc(field.placeholder || '') + '" />';
    }
    var help = field.help ? '<p class="form-note">' + esc(field.help) + (field.unit ? '（单位：' + esc(field.unit) + '）' : '') + '</p>' : '';
    return '<div class="field" data-field="' + esc(field.key) + '"><label>' + esc(field.label) + badge + online + '</label>' + control + help + '</div>';
  }

  function configGroupsHtml(data) {
    var fields = data.fields || [];
    var query = (state.configQuery || '').toLowerCase();
    var groups = data.groups || [];
    var html = '';
    groups.forEach(function (group) {
      var list = fields.filter(function (field) {
        if (field.group !== group) return false;
        if (!query) return true;
        return (field.label + ' ' + field.key).toLowerCase().indexOf(query) >= 0;
      });
      if (!list.length) return;
      var restart = list.some(function (field) { return field.impact === 'restart'; });
      html += '<div class="card"><div class="card-head"><h3>' + esc(group) + '</h3><div class="right">' +
        (restart ? '<span class="badge warn">含需重启项</span>' : '<span class="badge accent">即时生效</span>') +
        '</div></div><div class="card-body"><div class="form-grid">' +
        list.map(function (field) { return configFieldHtml(field); }).join('') +
        '</div></div></div>';
    });
    if (!html) html = '<div class="card"><div class="card-body dim">没有匹配的配置项</div></div>';
    return html;
  }

  function configHistoryHtml(data) {
    var list = data.history || [];
    var html = '<div class="card"><div class="card-head"><h3>版本历史</h3><div class="right"><span class="badge">最近 ' + list.length + ' 次</span></div></div><div class="card-body">';
    if (!list.length) html += '<div class="empty">还没有保存过配置</div>';
    else {
      html += '<div class="timeline">';
      list.forEach(function (version) {
        html += '<div class="ver"><span class="when">' + fmtDate(version.at) + '</span>' +
          '<span class="badge">' + esc((version.changed || []).join(' · ') || '无字段') + '</span>' +
          (version.note ? '<span class="dim">' + esc(version.note) + '</span>' : '') +
          '<span class="who mono">' + esc(version.id) + '</span>' +
          '<button class="btn sm" data-ver="' + esc(version.id) + '">查看</button></div>';
      });
      html += '</div>';
    }
    return html + '</div></div>';
  }

  function renderConfigView(data) {
    state.config = data.config;
    state.configData = data;
    var query = state.configQuery || '';
    var html = '<div class="card"><div class="card-head"><h3>配置检索</h3><div class="right">' +
      '<span class="badge accent">预演后再保存</span></div></div><div class="card-body">' +
      '<div class="filters"><div class="field span-2"><label>按名称搜索</label>' +
      '<input type="search" id="cfg-search" value="' + esc(query) + '" placeholder="例如：倍速 / 存档 / motd" /></div>' +
      '<div class="field span-2"><label>影响面</label><p class="form-note" style="margin:6px 0 0">' +
      '"即时生效"改变立刻作用于在线玩家；"需重启"写入 server-config.json，下次启动生效。</p></div></div>' +
      '</div></div>';
    html += '<div id="cfg-groups">' + configGroupsHtml(data) + '</div>';
    html += configHistoryHtml(data);
    html += '<div class="save-bar"><span class="state" id="cfg-state">修改后先预演，再保存</span><span class="spacer"></span>' +
      '<button class="btn" id="cfg-reload">放弃修改</button>' +
      '<button class="btn" id="cfg-preview">预演变更</button>' +
      '<button class="btn primary" id="cfg-save">保存并应用</button></div>';
    $('view').innerHTML = html;

    var search = $('cfg-search');
    search.addEventListener('input', function (event) {
      state.configQuery = event.currentTarget.value.trim();
      // 只重建分组区：搜索框不重渲染，输入法与光标都不受影响
      var host = $('cfg-groups');
      if (host) host.innerHTML = configGroupsHtml(data);
    });
    $('cfg-reload').addEventListener('click', function () { state.configQuery = ''; loadView('config'); });
    $('cfg-preview').addEventListener('click', previewConfig);
    $('cfg-save').addEventListener('click', saveConfigNow);
    var verButtons = document.querySelectorAll('[data-ver]');
    for (var i = 0; i < verButtons.length; i++) {
      verButtons[i].addEventListener('click', function (event) {
        openVersion(event.currentTarget.getAttribute('data-ver'));
      });
    }
  }

  function collectConfig() {
    var payload = {};
    var controls = document.querySelectorAll('[data-cfg]');
    for (var i = 0; i < controls.length; i++) {
      var key = controls[i].getAttribute('data-cfg');
      var type = controls[i].getAttribute('data-cfg-type');
      if (type === 'boolean') payload[key] = controls[i].checked;
      else if (type === 'number') payload[key] = Number(controls[i].value);
      else payload[key] = controls[i].value;
    }
    return payload;
  }

  function validateConfig() {
    var problems = [];
    var controls = document.querySelectorAll('[data-cfg][data-cfg-type="number"]');
    for (var i = 0; i < controls.length; i++) {
      var value = Number(controls[i].value);
      var min = controls[i].getAttribute('data-min');
      var max = controls[i].getAttribute('data-max');
      var invalid = false;
      if (!isFinite(value)) invalid = true;
      if (min !== '' && min !== null && value < Number(min)) invalid = true;
      if (max !== '' && max !== null && value > Number(max)) invalid = true;
      controls[i].setAttribute('aria-invalid', invalid ? 'true' : 'false');
      if (invalid) problems.push(controls[i].getAttribute('data-cfg'));
    }
    return problems;
  }

  function diffRowsHtml(rows) {
    if (!rows || !rows.length) return '<div class="empty">没有变化</div>';
    var html = '<div class="table-wrap"><table><thead><tr><th>配置项</th><th>当前</th><th></th><th>保存后</th><th>影响面</th></tr></thead><tbody>';
    var cell = function (value) {
      var text = value === '' || value === null || value === undefined ? '（空）' : String(value);
      return esc(text);
    };
    rows.forEach(function (row) {
      html += '<tr><td><b>' + esc(row.label) + '</b><div class="dim mono">' + esc(row.key) + '</div></td>' +
        '<td class="mono diff-before">' + cell(row.before) + '</td>' +
        '<td class="diff-arrow">→</td>' +
        '<td class="mono diff-after">' + cell(row.after) + '</td>' +
        '<td>' + (row.impact === 'restart' ? '<span class="badge warn">需重启</span>' : '<span class="badge accent">即时生效</span>') +
        (row.affectsOnline ? ' <span class="badge err">影响在线</span>' : '') + '</td></tr>';
      if (row.clamped !== undefined) {
        html += '<tr><td colspan="5" class="dim">提交值 ' + esc(String(row.clamped)) + ' 超出允许范围，已收敛到 ' + esc(String(row.after)) + '</td></tr>';
      }
    });
    return html + '</tbody></table></div>';
  }

  async function previewConfig() {
    var problems = validateConfig();
    if (problems.length) { toast('有 ' + problems.length + ' 项超出允许范围：' + problems.join('、'), 'err'); return; }
    var button = $('cfg-preview');
    button.disabled = true;
    try {
      var result = await api('/api/config/preview', { method: 'POST', body: { config: collectConfig() } });
      var summary = result.empty
        ? '<div class="dialog-text">与当前配置完全一致，保存不会产生新版本。</div>'
        : '<div class="dialog-text">共 ' + result.rows.length + ' 项变更' +
          (result.restartRequired.length ? '，其中 ' + result.restartRequired.length + ' 项需要重启服务端' : '') +
          (result.affectsOnline ? '；部分变更会立刻影响在线玩家' : '') + '。</div>';
      openModal('变更预演', summary + diffRowsHtml(result.rows),
        '<button class="btn" data-close>关闭</button>' +
        (result.empty ? '' : '<button class="btn primary" id="preview-apply">确认保存</button>'), true);
      if (!result.empty) {
        $('preview-apply').addEventListener('click', async function () {
          var applyButton = $('preview-apply');
          applyButton.disabled = true;
          closeModal();
          await saveConfigNow();
        });
      }
    } catch (cause) {
      toast('预演失败：' + cause.message, 'err');
    } finally {
      button.disabled = false;
    }
  }

  async function saveConfigNow() {
    var problems = validateConfig();
    if (problems.length) { toast('有 ' + problems.length + ' 项超出允许范围：' + problems.join('、'), 'err'); return; }
    var button = $('cfg-save');
    if (button) button.disabled = true;
    if ($('cfg-state')) $('cfg-state').textContent = '保存中…';
    try {
      var result = await api('/api/config', { method: 'PUT', body: { config: collectConfig() } });
      if (!result.changed.length) {
        toast('没有变化，未写入新版本', 'ok');
      } else {
        toast(result.restartRequired.length
          ? '已保存；需重启：' + result.restartRequired.join(', ')
          : '配置已保存并生效（' + result.changed.length + ' 项）', 'ok');
      }
      await loadView('config');
    } catch (cause) {
      if ($('cfg-state')) $('cfg-state').textContent = '保存失败';
      toast('保存失败：' + cause.message, 'err');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function openVersion(id) {
    try {
      var result = await api('/api/config/history/' + encodeURIComponent(id));
      var version = result.version;
      var body = '<div class="dialog-text">版本 <span class="mono">' + esc(version.id) + '</span> · ' + fmtDate(version.at) +
        ' · ' + esc(version.actor) + (version.note ? ' · ' + esc(version.note) : '') + '</div>';
      body += '<div class="section-title">与当前配置的差异</div>';
      body += diffRowsHtml(result.diff);
      openModal('版本详情', body,
        '<button class="btn" data-close>关闭</button><button class="btn danger" id="ver-rollback">回滚到此版本</button>');
      $('ver-rollback').addEventListener('click', function () {
        confirmDialog('回滚配置',
          '将把 ' + version.changed.join('、') + ' 等字段恢复为 ' + fmtDate(version.at) + ' 的值，并生成一条新的回滚版本记录。',
          '回滚', async function () {
            try {
              var applied = await api('/api/config/rollback', { method: 'POST', body: { id: version.id } });
              toast(applied.restartRequired.length ? '已回滚；需重启：' + applied.restartRequired.join(',') : '已回滚配置', 'ok');
              closeModal();
              await loadView('config');
            } catch (cause) {
              toast('回滚失败：' + cause.message, 'err');
            }
          }, true);
      });
    } catch (cause) {
      toast('读取版本失败：' + cause.message, 'err');
    }
  }

  /* ------------------------------ 存档：体检 + 筛选 + 批量 ------------------------------ */

  function savesAuditCard() {
    var report = state.saveAudit;
    var html = '<div class="card"><div class="card-head"><h3>存档体检</h3><div class="right">' +
      (report ? '<span class="badge">' + fmtDate(report.scannedAt) + ' 扫描</span>' : '<span class="badge">未扫描</span>') +
      '<button class="btn sm" id="audit-run">扫描</button></div></div><div class="card-body">';
    if (!report) {
      html += '<div class="dim">扫描损坏档、孤儿档、内容不一致与长期未上线存档，只读不改数据。</div>';
    } else {
      html += '<div class="chips" style="margin-bottom:8px">' +
        '<span class="chip">共 <span class="n">' + report.total + '</span></span>' +
        '<span class="chip">健康 <span class="n">' + report.healthy + '</span></span>' +
        '<span class="chip">有问题 <span class="n">' + report.items.length + '</span></span>' +
        '<span class="chip">账号无档 <span class="n">' + report.accountsWithoutSave.length + '</span></span></div>';
      var codes = [];
      Object.keys(report.byCode || {}).forEach(function (code) {
        if (report.byCode[code] > 0) codes.push(code);
      });
      if (codes.length) {
        html += '<div class="chips">';
        codes.forEach(function (code) {
          var meta = report.issueMeta && report.issueMeta[code] ? report.issueMeta[code] : { label: code, level: 'info' };
          html += '<button class="chip" data-audit-code="' + esc(code) + '">' + esc(meta.label) +
            ' <span class="n">' + report.byCode[code] + '</span></button>';
        });
        html += '</div>';
      }
      if (!report.items.length) html += '<div class="empty">没有发现需要处理的存档</div>';
      else {
        html += '<div class="list" style="margin-top:8px">';
        report.items.slice(0, 12).forEach(function (item) {
          html += '<div class="item item--tight"><div class="grow"><div class="title title--sm">' +
            '<span class="badge ' + (item.level === 'crit' ? 'err' : (item.level === 'warn' ? 'warn' : '')) + '">' +
            esc(item.level === 'crit' ? '严重' : (item.level === 'warn' ? '警告' : '提示')) + '</span>' + esc(item.name) + '</div>' +
            '<div class="sub">' + item.issues.map(function (issue) {
              return esc(issue.code) + '：' + esc(issue.detail);
            }).join(' · ') + '</div></div>' +
            '<button class="btn sm" data-goto-save="' + esc(item.id) + '">定位</button></div>';
        });
        if (report.items.length > 12) html += '<div class="dim">另有 ' + (report.items.length - 12) + ' 条，导出或筛选后查看。</div>';
        html += '</div>';
      }
    }
    return html + '</div></div>';
  }

  /**
   * 导入存档：读取后台「下载」得到的完整玩家 JSON，选择目标账号后覆盖。
   * 服务端会先自动备份目标当前档；这里只负责选文件、选目标与二次确认。
   */
  function openImportSave() {
    openModal('导入存档',
      '<div class="field"><label for="import-file">存档文件</label>' +
        '<input id="import-file" type="file" accept=".json,application/json" />' +
        '<div class="dim" id="import-file-info">选择用「下载」导出的玩家 JSON；导入前会自动备份目标当前存档。</div></div>' +
      '<div class="field"><label for="import-target">目标账号</label>' +
        '<select id="import-target"><option value="">按文件内玩家 ID</option></select>' +
        '<div class="dim">选择已有账号时，文件里的玩家 ID 会重写为该账号；目标没有存档时会直接新建。</div></div>' +
      '<div class="field"><label for="import-note">备注（可选）</label>' +
        '<input id="import-note" type="text" maxlength="200" placeholder="例如：玩家申诉恢复本地档" /></div>',
      '<button class="btn" data-close>取消</button><button class="btn primary" id="import-submit" disabled>导入</button>',
      true);

    var importPlayer = null;
    var importSourceId = '';
    var fileInput = $('import-file');
    var targetSelect = $('import-target');
    var info = $('import-file-info');
    var submit = $('import-submit');

    function syncTarget() {
      if (!targetSelect || !importSourceId) return;
      for (var i = 0; i < targetSelect.options.length; i++) {
        if (targetSelect.options[i].value === importSourceId) {
          targetSelect.value = importSourceId;
          return;
        }
      }
    }

    api('/api/accounts').then(function (data) {
      if (!targetSelect) return;
      (data.accounts || []).forEach(function (account) {
        var option = document.createElement('option');
        option.value = account.id;
        option.textContent = account.name + ' · ' + account.id;
        targetSelect.appendChild(option);
      });
      syncTarget();
    }).catch(function () {
      // 账号列表失败不影响“按文件内玩家 ID”导入
    });

    fileInput.addEventListener('change', function () {
      importPlayer = null;
      importSourceId = '';
      submit.disabled = true;
      var file = fileInput.files && fileInput.files[0];
      if (!file) {
        info.textContent = '选择用「下载」导出的玩家 JSON；导入前会自动备份目标当前存档。';
        return;
      }
      info.textContent = '正在读取 ' + file.name + ' …';
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var parsed = JSON.parse(String(reader.result || ''));
          var player = parsed && parsed.player ? parsed.player : parsed;
          if (!player || typeof player !== 'object' || typeof player.id !== 'string' || !player.id) {
            throw new Error('文件不是有效的玩家存档（缺少 id）');
          }
          if (!Array.isArray(player.planets) || !player.planets.length) {
            throw new Error('文件不是有效的玩家存档（缺少 planets）');
          }
          importPlayer = player;
          importSourceId = player.id;
          info.textContent = '玩家 ' + (player.name || '未命名') + ' · ' + player.id + ' · ' + fmtSize(file.size);
          syncTarget();
          submit.disabled = false;
        } catch (cause) {
          info.textContent = '读取失败：' + cause.message;
        }
      };
      reader.onerror = function () { info.textContent = '读取失败，请重试'; };
      reader.readAsText(file, 'utf-8');
    });

    submit.addEventListener('click', function () {
      if (!importPlayer) return;
      var targetId = targetSelect.value || importSourceId;
      var note = $('import-note').value.trim();
      var summary = '将用「' + (importPlayer.name || '未命名') + '」的存档覆盖目标 ' + targetId + '。';
      if (targetId !== importSourceId) summary += ' 文件内玩家 ID 会重写为 ' + targetId + '。';
      confirmDialog('确认导入存档', summary + ' 导入前会先自动备份目标当前档；若目标在线会被立即断开。', '导入', async function () {
        try {
          var result = await api('/api/saves/import', {
            method: 'POST',
            body: { player: importPlayer, targetId: targetId, note: note }
          });
          toast('存档已导入：' + (result.targetId || targetId) + (result.wasOnline ? '（在线玩家已断开）' : ''), 'ok');
          loadView('saves');
        } catch (cause) {
          toast('导入失败：' + cause.message, 'err');
        }
      }, true);
    });
  }

  function renderSavesView(saves) {
    state.saves = saves;
    var query = (state.saveQuery || '').toLowerCase();
    var list = saves.filter(function (save) {
      if (!query) return true;
      return (save.name + ' ' + save.id + ' ' + (save.accountName || '')).toLowerCase().indexOf(query) >= 0;
    });
    var html = savesAuditCard();
    html += '<div class="card"><div class="card-head"><h3>在线存档</h3><div class="right">' +
      '<input type="search" id="save-search" value="' + esc(state.saveQuery || '') + '" placeholder="筛选玩家 / ID" style="width:180px" />' +
      '<span class="badge">' + list.length + ' / ' + saves.length + '</span>' +
      '<button class="btn sm primary" id="saves-import">导入存档</button>' +
      '<button class="btn sm" id="saves-refresh">刷新</button></div></div>';
    html += '<div class="table-wrap"><table><thead><tr>' +
      '<th style="width:26px"><input class="tbl-check" type="checkbox" id="pick-all" aria-label="全选" /></th>' +
      '<th>玩家</th><th>状态</th><th>进度</th><th>存档</th><th>模组</th><th>最近在线</th><th></th></tr></thead><tbody>';
    if (!list.length) html += '<tr><td colspan="8"><div class="empty">没有匹配的存档</div></td></tr>';
    list.forEach(function (save) {
      var status = save.online ? '<span class="badge ok">在线</span>' : '<span class="badge">离线</span>';
      var contentBadge = save.contentOk === true ? '<span class="badge ok">内容一致</span>' : (save.contentOk === false ? '<span class="badge warn">内容不一致</span>' : '<span class="badge">旧档</span>');
      var mods = '';
      if (save.mods && save.mods.length) {
        save.mods.forEach(function (mod) {
          mods += '<span class="badge' + (save.missingMods.indexOf(mod.id) >= 0 ? ' err' : '') + '">' + esc(mod.id) + '</span> ';
        });
      } else {
        mods = '<span class="dim">core</span>';
      }
      html += '<tr data-save="' + esc(save.id) + '">';
      html += '<td><input class="tbl-check" type="checkbox" data-pick="' + esc(save.id) + '" aria-label="选择 ' + esc(save.name) + '" /></td>';
      var flags = '';
      if (save.accountExists === false) flags += ' <span class="badge err">无账号</span>';
      if (save.duplicateName) flags += ' <span class="badge warn">同名 ' + esc(save.duplicateCount || 2) + '</span>';
      html += '<td><div><b>' + esc(save.name) + '</b>' + flags + '</div><div class="mono dim">' + esc(save.id) + ' · ' + esc(save.accountName) + '</div></td>';
      html += '<td>' + status + '</td>';
      html += '<td class="mono">第 ' + esc(save.cycle) + ' 周目 · ' + esc(save.points) + ' 分<br><span class="dim">' + esc(save.planets) + ' 星球</span></td>';
      html += '<td><div class="mono">' + fmtSize(save.sizeBytes) + '</div><div>' + contentBadge + '</div>' + (save.legacySave ? '<div class="dim">尚未写入存档元信息</div>' : '') + '</td>';
      html += '<td class="col-mods">' + mods + '</td>';
      html += '<td class="nowrap">' + fmtDate(save.lastSeenAt) + '</td>';
      html += '<td><div class="actions">';
      html += '<a class="btn sm" href="/api/saves/' + encodeURIComponent(save.id) + '/download">下载</a>';
      html += '<button class="btn sm" data-action="backup">备份</button>';
      html += '<button class="btn sm" data-action="backups">备份列表</button>';
      html += '<button class="btn sm" data-action="migrate">迁移</button>';
      html += '<button class="btn sm" data-action="reset">重置</button>';
      html += '<button class="btn sm danger" data-action="delete">删除</button>';
      html += '</div></td></tr>';
    });
    html += '</tbody></table></div></div>';
    html += '<div class="batch-bar"><span class="n" id="batch-count">0 项已选</span>' +
      '<span class="dim">批量操作会先预演，确认后逐项自动备份</span><span class="spacer"></span>' +
      '<button class="btn sm" id="batch-clear">清空选择</button>' +
      '<button class="btn sm" id="batch-backup" disabled>批量备份</button>' +
      '<button class="btn sm" id="batch-reset" disabled>批量重置</button>' +
      '<button class="btn sm danger" id="batch-delete" disabled>批量删除</button></div>';
    $('view').innerHTML = html;

    $('saves-refresh').addEventListener('click', function () { loadView('saves'); });
    $('saves-import').addEventListener('click', openImportSave);
    $('audit-run').addEventListener('click', runSaveAudit);
    $('save-search').addEventListener('input', function (event) {
      state.saveQuery = event.currentTarget.value.trim();
      var caret = event.currentTarget.selectionStart;
      renderSavesView(saves);
      var again = $('save-search');
      if (again) { again.focus(); again.setSelectionRange(caret, caret); }
    });
    $('pick-all').addEventListener('change', function (event) {
      var boxes = document.querySelectorAll('[data-pick]');
      for (var i = 0; i < boxes.length; i++) boxes[i].checked = event.currentTarget.checked;
      syncBatchBar();
    });
    var boxes = document.querySelectorAll('[data-pick]');
    for (var b = 0; b < boxes.length; b++) boxes[b].addEventListener('change', syncBatchBar);
    $('batch-clear').addEventListener('click', function () {
      var all = document.querySelectorAll('[data-pick]');
      for (var i = 0; i < all.length; i++) all[i].checked = false;
      var head = $('pick-all');
      if (head) head.checked = false;
      syncBatchBar();
    });
    $('batch-backup').addEventListener('click', function () { runBatch('backup'); });
    $('batch-reset').addEventListener('click', function () { runBatch('reset'); });
    $('batch-delete').addEventListener('click', function () { runBatch('delete'); });
    var codeChips = document.querySelectorAll('[data-audit-code]');
    for (var c = 0; c < codeChips.length; c++) {
      codeChips[c].addEventListener('click', function (event) {
        var code = event.currentTarget.getAttribute('data-audit-code');
        toast('按 ' + code + ' 筛选：可在体检明细里对上号，导出走审计页', 'ok');
      });
    }
    var goto = document.querySelectorAll('[data-goto-save]');
    for (var g = 0; g < goto.length; g++) {
      goto[g].addEventListener('click', function (event) {
        var id = event.currentTarget.getAttribute('data-goto-save');
        state.saveQuery = id;
        renderSavesView(saves);
      });
    }
    syncBatchBar();
  }

  async function runSaveAudit() {
    var button = $('audit-run');
    if (button) { button.disabled = true; button.textContent = '扫描中…'; }
    try {
      var report = await api('/api/saves/audit', { method: 'POST', body: {} });
      state.saveAudit = report;
      toast('扫描完成：' + report.items.length + ' 份存档有问题', report.items.length ? 'err' : 'ok');
      renderSavesView(state.saves);
    } catch (cause) {
      toast('扫描失败：' + cause.message, 'err');
      if (button) { button.disabled = false; button.textContent = '扫描'; }
    }
  }

  /* ------------------------------ 审计检索 ------------------------------ */

  function auditTypeOptions() {
    return [
      ['', '全部类型'],
      ['admin.', '后台操作'],
      ['admin.save_', '存档操作'],
      ['admin.account_', '账号操作'],
      ['admin.config', '配置变更'],
      ['admin.mod_', '模组操作'],
      ['account.', '玩家账号'],
      ['admin.login_failed', '登录失败']
    ];
  }

  function renderAuditView(entries) {
    var filter = state.auditFilter;
    var html = '<div class="card"><div class="card-head"><h3>审计检索</h3><div class="right">' +
      '<span class="badge">' + entries.length + ' 条</span>' +
      '<a class="btn sm" href="/api/audit/export?' + auditQuery() + '">导出 CSV</a></div></div><div class="card-body">';
    html += '<div class="filters">';
    html += '<div class="field"><label>类型</label><select id="audit-type">' +
      auditTypeOptions().map(function (item) {
        return '<option value="' + esc(item[0]) + '"' + (filter.type === item[0] ? ' selected' : '') + '>' + esc(item[1]) + '</option>';
      }).join('') + '</select></div>';
    html += '<div class="field"><label>时间范围</label><select id="audit-range">' +
      [['1h', '最近 1 小时'], ['24h', '最近 24 小时'], ['7d', '最近 7 天'], ['', '全部']].map(function (item) {
        return '<option value="' + esc(item[0]) + '"' + (filter.range === item[0] ? ' selected' : '') + '>' + esc(item[1]) + '</option>';
      }).join('') + '</select></div>';
    html += '<div class="field"><label>操作者</label><input type="search" id="audit-actor" value="' + esc(filter.actor) + '" placeholder="admin:1.2.3.4" /></div>';
    html += '<div class="field"><label>关键词</label><input type="search" id="audit-q" value="' + esc(filter.q) + '" placeholder="玩家、详情、类型" /></div>';
    html += '</div>';
    html += '<div class="chips" style="margin-top:8px">' +
      '<button class="chip' + (filter.risk ? ' on' : '') + '" id="audit-risk">只看高危</button>' +
      '<button class="chip" id="audit-reset">重置筛选</button></div>';
    html += '</div></div>';

    html += '<div class="card"><div class="card-head"><h3>记录</h3></div><div class="card-body"><div class="list">';
    if (!entries.length) html += '<div class="empty">没有匹配的记录</div>';
    else entries.forEach(function (entry) {
      var risk = (entry.type.indexOf('delete') >= 0 || entry.type.indexOf('merge') >= 0 || entry.type.indexOf('password') >= 0 || entry.type.indexOf('reset') >= 0);
      html += '<div class="item"><div class="grow"><div class="title">' + esc(entry.type) +
        ' <span class="badge">' + esc(entry.actor) + '</span>' +
        (risk ? ' <span class="badge err">高危</span>' : '') + '</div><div class="sub">' + fmtDate(entry.at) +
        (entry.accountName ? ' · ' + esc(entry.accountName) : '') +
        (entry.deviceLabel ? ' · ' + esc(entry.deviceLabel) : '') +
        (entry.detail ? ' · ' + esc(entry.detail) : '') + '</div></div></div>';
    });
    html += '</div></div></div>';
    $('view').innerHTML = html;

    $('audit-type').addEventListener('change', function (event) {
      state.auditFilter.type = event.currentTarget.value;
      loadView('audit');
    });
    $('audit-range').addEventListener('change', function (event) {
      state.auditFilter.range = event.currentTarget.value;
      loadView('audit');
    });
    $('audit-risk').addEventListener('click', function () {
      state.auditFilter.risk = !state.auditFilter.risk;
      loadView('audit');
    });
    $('audit-reset').addEventListener('click', function () {
      state.auditFilter = { type: '', range: '24h', actor: '', q: '', risk: false };
      loadView('audit');
    });
    ['audit-actor', 'audit-q'].forEach(function (id) {
      var node = $(id);
      node.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        state.auditFilter[id === 'audit-actor' ? 'actor' : 'q'] = event.currentTarget.value.trim();
        loadView('audit');
      });
    });
  }

  function auditQuery() {
    var filter = state.auditFilter;
    var parts = ['limit=300'];
    if (filter.type) parts.push('type=' + encodeURIComponent(filter.type));
    if (filter.actor) parts.push('actor=' + encodeURIComponent(filter.actor));
    if (filter.q) parts.push('q=' + encodeURIComponent(filter.q));
    if (filter.risk) parts.push('risk=1');
    var spans = { '1h': 3600000, '24h': 86400000, '7d': 604800000 };
    if (spans[filter.range]) parts.push('since=' + (Date.now() - spans[filter.range]));
    return parts.join('&');
  }

  /* ------------------------------ 视图标题与初始化 ------------------------------ */

  function viewTitles() {
    return { overview: '总览', alerts: '告警', config: '联机设置', saves: '在线存档', progression: '进度与排行榜', accounts: '账号', mods: '模组', audit: '审计日志' };
  }

  function initExtensions() {
    syncDensityButton();
    // 行内操作统一委托一次：表格反复重渲染不会重复绑定，也不会重复触发
    $('view').addEventListener('click', onSaveAction);
    $('view').addEventListener('click', onAccountAction);
    var densityBtn = $('density-btn');
    if (densityBtn) densityBtn.addEventListener('click', toggleDensity);
    var paletteBtn = $('palette-btn');
    if (paletteBtn) paletteBtn.addEventListener('click', openPalette);
    var eventsBtn = $('events-btn');
    if (eventsBtn) eventsBtn.addEventListener('click', openEventCenter);
    document.addEventListener('keydown', function (event) {
      var key = String(event.key || '').toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault();
        if (palette.root) closePalette();
        else openPalette();
        return;
      }
      if (event.key === 'Escape' && palette.root) { closePalette(); return; }
      if (palette.root) return;
      var tag = (event.target && event.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (key === 'd') { toggleDensity(); return; }
      if (key === 'e') { openEventCenter(); return; }
      if (key === 'r' || key === '/') { event.preventDefault(); loadView(state.view); }
    });
  }
`
