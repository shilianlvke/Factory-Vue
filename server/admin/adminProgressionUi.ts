/**
 * 后台「进度」页脚本片段。
 *
 * 不依赖前端构建链：与 adminScript 共享同一个 IIFE 的 state/api/esc/toast/openModal。
 * 四个 tab：任务、成就、排行榜、备份与基线。
 */
export const ADMIN_PROGRESSION_SCRIPT = String.raw`
  var PROG_TABS = [
    { id: 'quests', label: '任务' },
    { id: 'achievements', label: '成就' },
    { id: 'leaderboard', label: '排行榜' },
    { id: 'backups', label: '备份与基线' }
  ];

  var PROG_GOAL_TYPES = ['produce', 'building', 'buildingLevel', 'buildingTotal', 'material', 'payload', 'ship', 'research', 'wave', 'outpost', 'routeCapacity', 'cycle', 'launch', 'powerMachine'];
  var PROG_RULE_KINDS = ['stat', 'counter', 'flag', 'collection', 'predicate', 'builtin'];

  function progTabLabel(id) {
    for (var i = 0; i < PROG_TABS.length; i += 1) if (PROG_TABS[i].id === id) return PROG_TABS[i].label;
    return id;
  }

  function renderProgressionFrame() {
    var tabs = PROG_TABS.map(function (tab) {
      return '<button class="btn sm ' + (state.progressionTab === tab.id ? 'primary' : 'ghost') + '" data-prog-tab="' + tab.id + '">' + esc(tab.label) + '</button>';
    }).join('');
    $('view').innerHTML =
      '<div class="card prog-shell"><div class="card-head"><div><h3>进度与排行榜</h3>' +
      '<div class="dim prog-meta">已发布 v' + esc(state.progression ? state.progression.published.version : '—') +
      ' · revision ' + esc(state.progression ? state.progression.published.revision.slice(0, 12) : '—') +
      ' · 草稿 v' + esc(state.progression ? state.progression.draft.version : '—') + '</div></div>' +
      '<div class="prog-tabs">' + tabs + '</div></div>' +
      '<div class="card-body" id="prog-content"><div class="loading">读取中…</div></div></div>';
  }

  async function loadProgression() {
    state.progression = await api('/api/progression/catalog');
    var draft = await api('/api/progression/catalog?status=draft&full=1');
    state.progressionDraft = draft.catalog;
    renderProgressionFrame();
    await renderProgressionTab();
  }

  async function refreshProgression() {
    state.progression = await api('/api/progression/catalog');
    var draft = await api('/api/progression/catalog?status=draft&full=1');
    state.progressionDraft = draft.catalog;
    renderProgressionFrame();
    await renderProgressionTab();
  }

  async function renderProgressionTab() {
    if (!$('prog-content')) return;
    if (state.progressionTab === 'quests') renderProgQuests();
    else if (state.progressionTab === 'achievements') renderProgAchievements();
    else if (state.progressionTab === 'leaderboard') await renderProgLeaderboard();
    else await renderProgBackups();
  }

  function progToolbar(extra) {
    return '<div class="prog-toolbar">' + extra + '</div>';
  }

  function renderProgQuests() {
    var catalog = state.progressionDraft;
    if (!catalog) return;
    var search = (state.progressionQuery || '').toLowerCase();
    var active = catalog.quests.filter(function (q) {
      if (state.progressionSource && q.source !== state.progressionSource) return false;
      if (!search) return true;
      return (q.id + ' ' + q.name).toLowerCase().indexOf(search) >= 0;
    }).sort(function (a, b) { return a.chapter - b.chapter || a.order - b.order; });
    var retired = Object.keys(catalog.retired.quests).map(function (id) {
      var q = catalog.quests.find(function (item) { return item.id === id; });
      return { id: id, entry: catalog.retired.quests[id], quest: q };
    });
    var rows = active.map(function (q) {
      return '<tr><td class="mono">' + esc(q.id) + '</td><td>' + esc(q.name) + '</td><td>' + esc(q.chapter) + ' · ' + esc(q.order) + '</td>' +
        '<td>' + (q.enabled ? '<span class="pill ok">启用</span>' : '<span class="pill">停用</span>') + '</td>' +
        '<td>' + (q.source === 'admin' ? '<span class="pill accent">后台</span>' : '<span class="pill">内置</span>') + '</td>' +
        '<td class="mono">v' + esc(q.version) + '</td>' +
        '<td class="prog-actions"><button class="btn sm ghost" data-prog-action="quest-edit" data-id="' + esc(q.id) + '">编辑</button>' +
        '<button class="btn sm ghost" data-prog-action="quest-duplicate" data-id="' + esc(q.id) + '">复制</button>' +
        '<button class="btn sm danger" data-prog-action="quest-retire" data-id="' + esc(q.id) + '">退役</button>' +
        (q.source === 'admin' ? '<button class="btn sm danger" data-prog-action="quest-purge" data-id="' + esc(q.id) + '">清除</button>' : '') + '</td></tr>';
    }).join('');
    var retiredRows = retired.map(function (item) {
      return '<tr><td class="mono">' + esc(item.id) + '</td><td>' + esc(item.quest ? item.quest.name : '—') + '</td>' +
        '<td><span class="pill warn">' + (item.entry.mode === 'purge' ? '已清除' : '已退役') + '</span></td>' +
        '<td class="mono">' + esc(item.entry.retiredBy || '—') + '</td>' +
        '<td><button class="btn sm ghost" data-prog-action="quest-restore" data-id="' + esc(item.id) + '">恢复</button></td></tr>';
    }).join('');
    $('prog-content').innerHTML =
      progToolbar('<input type="search" id="prog-search" placeholder="搜索 id / 名称" value="' + esc(state.progressionQuery) + '" />' +
        '<select id="prog-source"><option value="">全部来源</option><option value="builtin"' + (state.progressionSource === 'builtin' ? ' selected' : '') + '>内置</option><option value="admin"' + (state.progressionSource === 'admin' ? ' selected' : '') + '>后台</option></select>' +
        '<button class="btn sm" data-prog-action="quest-new">新建任务</button>' +
        '<button class="btn sm" data-prog-action="validate">校验草稿</button>' +
        '<button class="btn sm primary" data-prog-action="publish">发布</button>' +
        '<button class="btn sm ghost" data-prog-action="export-draft">导出草稿</button>' +
        '<button class="btn sm ghost" data-prog-action="import">导入 JSON</button>') +
      '<div class="table-wrap"><table class="table"><thead><tr><th>ID</th><th>名称</th><th>章节 · 顺序</th><th>状态</th><th>来源</th><th>版本</th><th>操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="dim">没有任务</td></tr>') + '</tbody></table></div>' +
      (retired.length ? '<div class="prog-section-title">退役 / 清除</div><div class="table-wrap"><table class="table"><thead><tr><th>ID</th><th>名称</th><th>状态</th><th>操作者</th><th>操作</th></tr></thead><tbody>' + retiredRows + '</tbody></table></div>' : '');
    var searchInput = $('prog-search');
    if (searchInput) searchInput.addEventListener('input', function () {
      state.progressionQuery = searchInput.value;
      renderProgQuests();
      var next = $('prog-search');
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    });
    var source = $('prog-source');
    if (source) source.addEventListener('change', function () {
      state.progressionSource = source.value;
      renderProgQuests();
    });
  }

  function questOfDraft(id) {
    return state.progressionDraft.quests.find(function (q) { return q.id === id; });
  }

  function mapToLines(value) {
    if (!value) return '';
    return Object.keys(value).map(function (k) { return k + ':' + value[k]; }).join('\n');
  }

  function linesToMap(text) {
    var map = {};
    String(text || '').split('\n').forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var index = line.indexOf(':');
      if (index < 0) throw new Error('奖励格式应为 id:数量：' + line);
      var key = line.slice(0, index).trim();
      var amount = Number(line.slice(index + 1).trim());
      if (!key || !isFinite(amount) || amount <= 0) throw new Error('奖励数量非法：' + line);
      map[key] = amount;
    });
    return map;
  }

  function rewardFields(reward, prefix) {
    reward = reward || {};
    return '<div class="form-grid">' +
      '<div class="field"><label>暗物质</label><input type="number" id="' + prefix + '-dark" min="1" value="' + esc(reward.darkMatter || '') + '" /></div>' +
      '<div class="field"><label>模块槽 +N</label><input type="number" id="' + prefix + '-slot" min="1" max="10" value="' + esc(reward.moduleSlotBonus || '') + '" /></div>' +
      '<div class="field"><label>工程服</label><select id="' + prefix + '-suit"><option value="">无</option><option value="basic"' + (reward.suit === 'basic' ? ' selected' : '') + '>basic</option><option value="reinforced"' + (reward.suit === 'reinforced' ? ' selected' : '') + '>reinforced</option><option value="modular"' + (reward.suit === 'modular' ? ' selected' : '') + '>modular</option></select></div>' +
      '<div class="field"><label>配方（逗号分隔）</label><input type="text" id="' + prefix + '-recipes" value="' + esc((reward.unlockRecipes || []).join(',')) + '" /></div></div>' +
      '<div class="field"><label>材料奖励（每行 材料id:数量）</label><textarea id="' + prefix + '-materials" rows="3" class="prog-textarea">' + esc(mapToLines(reward.materials)) + '</textarea></div>' +
      '<div class="form-grid">' +
      '<div class="field"><label>载荷奖励</label><textarea id="' + prefix + '-payloads" rows="2" class="prog-textarea">' + esc(mapToLines(reward.payloads)) + '</textarea></div>' +
      '<div class="field"><label>建筑奖励</label><textarea id="' + prefix + '-buildings" rows="2" class="prog-textarea">' + esc(mapToLines(reward.buildings)) + '</textarea></div>' +
      '<div class="field"><label>舰船奖励</label><textarea id="' + prefix + '-ships" rows="2" class="prog-textarea">' + esc(mapToLines(reward.ships)) + '</textarea></div>' +
      '<div class="field"><label>建筑等级奖励</label><textarea id="' + prefix + '-levels" rows="2" class="prog-textarea">' + esc(mapToLines(reward.buildingLevels)) + '</textarea></div></div>';
  }

  function readReward(prefix) {
    var reward = {};
    var dark = Number($(prefix + '-dark').value);
    if (isFinite(dark) && dark > 0) reward.darkMatter = dark;
    var slot = Number($(prefix + '-slot').value);
    if (isFinite(slot) && slot > 0) reward.moduleSlotBonus = slot;
    var suit = $(prefix + '-suit').value;
    if (suit) reward.suit = suit;
    var recipes = $(prefix + '-recipes').value.split(',').map(function (v) { return v.trim(); }).filter(Boolean);
    if (recipes.length) reward.unlockRecipes = recipes;
    var materials = linesToMap($(prefix + '-materials').value);
    if (Object.keys(materials).length) reward.materials = materials;
    var payloads = linesToMap($(prefix + '-payloads').value);
    if (Object.keys(payloads).length) reward.payloads = payloads;
    var buildings = linesToMap($(prefix + '-buildings').value);
    if (Object.keys(buildings).length) reward.buildings = buildings;
    var ships = linesToMap($(prefix + '-ships').value);
    if (Object.keys(ships).length) reward.ships = ships;
    var levels = linesToMap($(prefix + '-levels').value);
    if (Object.keys(levels).length) reward.buildingLevels = levels;
    return reward;
  }

  function openQuestEditor(id) {
    var quest = id ? questOfDraft(id) : null;
    var isNew = !quest;
    var draft = state.progressionDraft;
    var chapterOptions = draft.chapters.map(function (chapter) {
      return '<option value="' + chapter.number + '"' + (quest && quest.chapter === chapter.number ? ' selected' : '') + '>' + chapter.number + ' · ' + esc(chapter.name) + '</option>';
    }).join('');
    var main = quest ? quest.main : { type: 'buildingTotal', amount: 1 };
    var sub = quest ? JSON.stringify(quest.sub || [], null, 2) : '[]';
    var body = '<div class="form-grid">' +
      '<div class="field"><label>任务 ID</label><input type="text" id="pq-id" value="' + esc(quest ? quest.id : 'admin-') + '"' + (isNew ? '' : ' disabled') + ' placeholder="admin-..." /></div>' +
      '<div class="field"><label>章节</label><select id="pq-chapter">' + chapterOptions + '</select></div>' +
      '<div class="field"><label>章节内顺序</label><input type="number" id="pq-order" min="1" value="' + esc(quest ? quest.order : '') + '" /></div>' +
      '<div class="field"><label>启用</label><select id="pq-enabled"><option value="1"' + (!quest || quest.enabled ? ' selected' : '') + '>启用</option><option value="0"' + (quest && !quest.enabled ? ' selected' : '') + '>停用</option></select></div></div>' +
      '<div class="field"><label>名称</label><input type="text" id="pq-name" maxlength="80" value="' + esc(quest ? quest.name : '') + '" /></div>' +
      '<div class="field"><label>描述</label><textarea id="pq-desc" rows="2" class="prog-textarea">' + esc(quest ? (quest.desc || '') : '') + '</textarea></div>' +
      '<div class="form-grid"><div class="field"><label>主目标类型</label><select id="pq-main-type">' + PROG_GOAL_TYPES.map(function (type) { return '<option value="' + type + '"' + (main.type === type ? ' selected' : '') + '>' + type + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>主目标主体</label><input type="text" id="pq-main-target" value="' + esc(main.target === undefined ? '' : main.target) + '" placeholder="材料/建筑/科技/舰船/波次号" /></div>' +
      '<div class="field"><label>主目标数量</label><input type="number" id="pq-main-amount" min="1" value="' + esc(main.amount) + '" /></div></div>' +
      '<div class="field"><label>子目标 JSON（[{type,target,amount}]）</label><textarea id="pq-sub" rows="4" class="prog-textarea">' + esc(sub) + '</textarea></div>' +
      '<div class="prog-section-title">奖励</div>' + rewardFields(quest ? quest.reward : {}, 'pq-reward') +
      '<div class="field"><label>标签（逗号分隔）</label><input type="text" id="pq-tags" value="' + esc(quest && quest.tags ? quest.tags.join(',') : '') + '" /></div>' +
      (isNew ? '' : '<div class="dim prog-meta">内置哈希 ' + esc(quest.builtinHash ? quest.builtinHash.slice(0, 16) : '—') + ' · v' + esc(quest.version) + '</div>');
    openModal(isNew ? '新建任务' : ('编辑任务 · ' + quest.id), body,
      '<button class="btn" data-close>取消</button><button class="btn primary" id="pq-save">保存草稿</button>', true);
    $('pq-save').addEventListener('click', async function () {
      var button = $('pq-save');
      button.disabled = true;
      try {
        var targetValue = $('pq-main-target').value.trim();
        var payload;
        try {
          payload = {
            id: $('pq-id').value.trim(),
            chapter: Number($('pq-chapter').value),
            order: Number($('pq-order').value) || undefined,
            name: $('pq-name').value.trim(),
            desc: $('pq-desc').value.trim() || undefined,
            enabled: $('pq-enabled').value === '1',
            main: { type: $('pq-main-type').value, target: targetValue === '' ? undefined : (isFinite(Number(targetValue)) && $('pq-main-type').value === 'wave' ? Number(targetValue) : targetValue), amount: Number($('pq-main-amount').value) },
            sub: JSON.parse($('pq-sub').value || '[]'),
            tags: $('pq-tags').value.split(',').map(function (v) { return v.trim(); }).filter(Boolean),
            reward: readReward('pq-reward')
          };
        } catch (parseError) { toast(parseError.message, 'err'); return; }
        if (isNew) await api('/api/progression/quests?version=' + state.progressionDraft.version, { method: 'POST', body: payload });
        else await api('/api/progression/quests/' + encodeURIComponent(quest.id) + '?version=' + state.progressionDraft.version + '&itemVersion=' + quest.version, { method: 'PUT', body: payload });
        closeModal();
        toast(isNew ? '任务已加入草稿' : '任务草稿已保存', 'ok');
        await refreshProgression();
      } catch (cause) { toast('保存失败：' + cause.message, 'err'); }
      finally { button.disabled = false; }
    });
  }

  function openAchievementEditor(id) {
    var achievement = id ? state.progressionDraft.achievements.find(function (a) { return a.id === id; }) : null;
    var isNew = !achievement;
    var rule = achievement ? achievement.rule : { kind: 'counter', key: 'launch.count', gte: 1 };
    var body = '<div class="form-grid">' +
      '<div class="field"><label>成就 ID</label><input type="text" id="pa-id" value="' + esc(achievement ? achievement.id : 'admin-') + '"' + (isNew ? '' : ' disabled') + ' /></div>' +
      '<div class="field"><label>顺序</label><input type="number" id="pa-order" min="1" value="' + esc(achievement ? achievement.order : '') + '" /></div>' +
      '<div class="field"><label>启用</label><select id="pa-enabled"><option value="1"' + (!achievement || achievement.enabled ? ' selected' : '') + '>启用</option><option value="0"' + (achievement && !achievement.enabled ? ' selected' : '') + '>停用</option></select></div>' +
      '<div class="field"><label>隐藏</label><select id="pa-hidden"><option value="0"' + (!achievement || !achievement.hidden ? ' selected' : '') + '>显示</option><option value="1"' + (achievement && achievement.hidden ? ' selected' : '') + '>隐藏</option></select></div></div>' +
      '<div class="field"><label>名称</label><input type="text" id="pa-name" value="' + esc(achievement ? achievement.name : '') + '" /></div>' +
      '<div class="field"><label>描述</label><textarea id="pa-desc" rows="2" class="prog-textarea">' + esc(achievement ? achievement.desc : '') + '</textarea></div>' +
      '<div class="prog-section-title">成就规则</div><div class="form-grid">' +
      '<div class="field"><label>规则类型</label><select id="pa-rule-kind">' + PROG_RULE_KINDS.map(function (kind) { return '<option value="' + kind + '"' + (rule.kind === kind ? ' selected' : '') + '>' + kind + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>key / 字段</label><input type="text" id="pa-rule-key" value="' + esc(rule.key || '') + '" placeholder="stat key / counter key / flag" /></div>' +
      '<div class="field"><label>比较符（stat）</label><select id="pa-rule-op"><option value="gte"' + (rule.op === 'gte' ? ' selected' : '') + '>gte</option><option value="eq"' + (rule.op === 'eq' ? ' selected' : '') + '>eq</option></select></div>' +
      '<div class="field"><label>阈值 gte / min</label><input type="number" id="pa-rule-gte" min="1" value="' + esc(rule.gte || rule.min || '') + '" /></div>' +
      '<div class="field"><label>stat 值（数字或 true/false）</label><input type="text" id="pa-rule-value" value="' + esc(typeof rule.value === 'undefined' ? '' : rule.value) + '" /></div>' +
      '<div class="field"><label>集合 what</label><input type="text" id="pa-rule-what" value="' + esc(rule.what || '') + '" placeholder="allMaterials" /></div>' +
      '<div class="field"><label>builtin evaluator</label><input type="text" id="pa-builtin-evaluator" value="' + esc(rule.evaluator || '') + '" placeholder="calculator / bankrupt（只读算法）" /></div>' +
      '<div class="field"><label>builtin 参数 JSON</label><input type="text" id="pa-builtin-params" value="' + esc(rule.params ? JSON.stringify(rule.params) : '') + '" /></div></div>' +
      '<div class="prog-section-title">奖励</div>' + rewardFields(achievement ? achievement.reward : {}, 'pa-reward');
    openModal(isNew ? '新建成就' : ('编辑成就 · ' + achievement.id), body,
      '<button class="btn" data-close>取消</button><button class="btn primary" id="pa-save">保存草稿</button>', true);
    $('pa-save').addEventListener('click', async function () {
      var button = $('pa-save');
      button.disabled = true;
      try {
        var kind = $('pa-rule-kind').value;
        var parsedRule;
        if (kind === 'stat') {
          var raw = $('pa-rule-value').value.trim();
          var value = raw === 'true' ? true : (raw === 'false' ? false : (isFinite(Number(raw)) ? Number(raw) : raw));
          parsedRule = { kind: 'stat', key: $('pa-rule-key').value.trim(), op: $('pa-rule-op').value, value: value };
        } else if (kind === 'counter') {
          parsedRule = { kind: 'counter', key: $('pa-rule-key').value.trim(), gte: Number($('pa-rule-gte').value) };
        } else if (kind === 'flag') {
          parsedRule = { kind: 'flag', key: $('pa-rule-key').value.trim(), value: true };
        } else if (kind === 'collection') {
          parsedRule = { kind: 'collection', what: $('pa-rule-what').value.trim() || 'allMaterials', min: Number($('pa-rule-gte').value) || undefined };
        } else if (kind === 'predicate') {
          parsedRule = { kind: 'predicate', key: 'outpostsActive', gte: Number($('pa-rule-gte').value) };
        } else {
          parsedRule = { kind: 'builtin', evaluator: $('pa-builtin-evaluator').value.trim(), params: JSON.parse($('pa-builtin-params').value || '{}') };
        }
        var payload = {
          id: $('pa-id').value.trim(),
          order: Number($('pa-order').value) || undefined,
          name: $('pa-name').value.trim(),
          desc: $('pa-desc').value.trim(),
          enabled: $('pa-enabled').value === '1',
          hidden: $('pa-hidden').value === '1',
          rule: parsedRule,
          reward: readReward('pa-reward')
        };
        if (isNew) await api('/api/progression/achievements?version=' + state.progressionDraft.version, { method: 'POST', body: payload });
        else await api('/api/progression/achievements/' + encodeURIComponent(achievement.id) + '?version=' + state.progressionDraft.version + '&itemVersion=' + achievement.version, { method: 'PUT', body: payload });
        closeModal();
        toast(isNew ? '成就已加入草稿' : '成就草稿已保存', 'ok');
        await refreshProgression();
      } catch (cause) { toast('保存失败：' + cause.message, 'err'); }
      finally { button.disabled = false; }
    });
  }

  function renderProgAchievements() {
    var achievements = (state.progressionDraft ? state.progressionDraft.achievements : []).slice().sort(function (a, b) { return a.order - b.order; });
    var rows = achievements.map(function (a) {
      return '<tr><td class="mono">' + esc(a.id) + '</td><td>' + esc(a.name) + '</td><td><span class="pill">' + esc(a.rule.kind) + '</span></td>' +
        '<td class="mono prog-rule">' + esc(a.rule.kind === 'builtin' ? a.rule.evaluator : (a.rule.key || a.rule.what || '')) + '</td>' +
        '<td>' + (a.enabled ? '<span class="pill ok">启用</span>' : '<span class="pill">停用</span>') + '</td>' +
        '<td>' + (a.source === 'admin' ? '<span class="pill accent">后台</span>' : '<span class="pill">内置</span>') + '</td>' +
        '<td class="mono">v' + esc(a.version) + '</td>' +
        '<td class="prog-actions"><button class="btn sm ghost" data-prog-action="achievement-edit" data-id="' + esc(a.id) + '">编辑</button>' +
        '<button class="btn sm danger" data-prog-action="achievement-retire" data-id="' + esc(a.id) + '">退役</button>' +
        (a.source === 'admin' ? '<button class="btn sm danger" data-prog-action="achievement-purge" data-id="' + esc(a.id) + '">清除</button>' : '') + '</td></tr>';
    }).join('');
    var retired = Object.keys((state.progressionDraft && state.progressionDraft.retired ? state.progressionDraft.retired.achievements : {}) || {}).map(function (id) {
      var entry = state.progressionDraft.retired.achievements[id];
      return '<tr><td class="mono">' + esc(id) + '</td><td><span class="pill warn">' + (entry.mode === 'purge' ? '已清除' : '已退役') + '</span></td>' +
        '<td class="mono">' + esc(entry.retiredBy || '—') + '</td>' +
        '<td><button class="btn sm ghost" data-prog-action="achievement-restore" data-id="' + esc(id) + '">恢复</button></td></tr>';
    }).join('');
    $('prog-content').innerHTML = progToolbar('<button class="btn sm" data-prog-action="achievement-new">新建成就</button>' +
      '<button class="btn sm" data-prog-action="validate">校验草稿</button>' +
      '<button class="btn sm primary" data-prog-action="publish">发布</button>') +
      '<div class="table-wrap"><table class="table"><thead><tr><th>ID</th><th>名称</th><th>规则</th><th>key / 参数</th><th>状态</th><th>来源</th><th>版本</th><th>操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="8" class="dim">没有成就</td></tr>') + '</tbody></table></div>' +
      (retired ? '<div class="prog-section-title">退役 / 清除</div><div class="table-wrap"><table class="table"><thead><tr><th>ID</th><th>状态</th><th>操作者</th><th>操作</th></tr></thead><tbody>' + retired + '</tbody></table></div>' : '');
  }

  async function renderProgLeaderboard() {
    var query = state.progressionLbQuery || { category: 'production', cycle: '', page: 1, pageSize: 20, search: '' };
    var path = '/api/leaderboard?category=' + encodeURIComponent(query.category) + '&page=' + query.page + '&pageSize=' + query.pageSize;
    if (query.cycle !== '' && query.cycle !== undefined) path += '&cycle=' + encodeURIComponent(query.cycle);
    if (query.search) path += '&search=' + encodeURIComponent(query.search);
    var result = await api(path);
    state.progressionLbQuery = query;
    var page = result.page;
    var rows = page.entries.map(function (entry) {
      return '<tr><td class="mono">' + entry.rank + '</td><td>' + esc(entry.name) + ' <span class="dim mono">' + esc(entry.playerId) + '</span></td>' +
        '<td class="mono">' + esc(entry.values.production) + '</td><td class="mono">' + esc(entry.values.launchCount) + '</td>' +
        '<td class="mono">' + esc(entry.values.maxWave) + '</td><td class="mono">' + esc(entry.values.outposts) + '</td>' +
        '<td>' + (entry.online ? '<span class="pill ok">在线</span>' : '<span class="pill">离线</span>') + '</td>' +
        '<td><button class="btn sm ghost" data-prog-action="leaderboard-detail" data-id="' + esc(entry.playerId) + '">详情</button></td></tr>';
    }).join('');
    $('prog-content').innerHTML = progToolbar(
      '<select id="plb-category"><option value="production"' + (query.category === 'production' ? ' selected' : '') + '>产能</option><option value="launchCount"' + (query.category === 'launchCount' ? ' selected' : '') + '>发射</option><option value="maxWave"' + (query.category === 'maxWave' ? ' selected' : '') + '>最高波次</option><option value="outposts"' + (query.category === 'outposts' ? ' selected' : '') + '>前哨</option></select>' +
      '<input type="number" id="plb-cycle" placeholder="周目（空为全部）" value="' + esc(query.cycle) + '" />' +
      '<input type="search" id="plb-search" placeholder="昵称 / id" value="' + esc(query.search) + '" />' +
      '<button class="btn sm" data-prog-action="leaderboard-query">查询</button>' +
      '<button class="btn sm ghost" data-prog-action="leaderboard-refresh">刷新快照</button>' +
      '<button class="btn sm ghost" data-prog-action="leaderboard-export">导出 CSV</button>' +
      '<span class="dim prog-meta">共 ' + esc(page.total) + ' 人 · ' + (page.stale ? '缓存未就绪' : '60 秒缓存') + '</span>') +
      '<div class="table-wrap"><table class="table"><thead><tr><th>名次</th><th>玩家</th><th>产能</th><th>发射</th><th>最高波次</th><th>前哨</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="8" class="dim">没有玩家</td></tr>') + '</tbody></table></div>' +
      '<div class="prog-pager"><button class="btn sm" data-prog-action="leaderboard-prev"' + (query.page <= 1 ? ' disabled' : '') + '>上一页</button>' +
      '<span class="dim">第 ' + query.page + ' 页</span>' +
      '<button class="btn sm" data-prog-action="leaderboard-next"' + (query.page * query.pageSize >= page.total ? ' disabled' : '') + '>下一页</button></div>';
  }

  async function openPlayerProgress(id) {
    try {
      var result = await api('/api/progression/players/' + encodeURIComponent(id));
      var p = result.player;
      var body = '<div class="prog-detail-grid"><div><h4>战役</h4><pre class="prog-pre">' + esc(JSON.stringify(p.campaign, null, 2)) + '</pre></div>' +
        '<div><h4>成就</h4><pre class="prog-pre">' + esc(JSON.stringify(p.achievements, null, 2)) + '</pre></div>' +
        '<div><h4>统计</h4><pre class="prog-pre">' + esc(JSON.stringify(p.stats, null, 2)) + '</pre></div></div>';
      openModal('玩家进度 · ' + p.name, body, '<button class="btn" data-close>关闭</button>', true);
    } catch (cause) { toast('读取失败：' + cause.message, 'err'); }
  }

  async function renderProgBackups() {
    var baseline = await api('/api/progression/baseline');
    var backupResult = await api('/api/progression/backups');
    var backups = backupResult.backups || [];
    state.progressionBackups = backups;
    var b = baseline.baseline;
    var rows = backups.map(function (backup) {
      return '<tr><td class="mono">' + esc(backup.id) + '</td><td class="mono">v' + esc(backup.version) + '</td><td>' + esc(backup.reason || '—') + '</td>' +
        '<td>' + esc(backup.actor || '—') + '</td><td class="dim">' + esc(backup.note || '') + '</td><td class="mono">' + Math.round(backup.size / 1024) + ' KB</td>' +
        '<td><button class="btn sm ghost" data-prog-action="backup-restore" data-id="' + esc(backup.id) + '">恢复</button></td></tr>';
    }).join('');
    $('prog-content').innerHTML =
      '<div class="card prog-baseline"><div class="card-body"><div class="prog-baseline-row"><div><strong>原版基线</strong><div class="dim mono">' + esc(b.revision.slice(0, 16)) + ' · v' + esc(b.version) + ' · ' + esc(b.createdAt) + '</div></div>' +
      '<button class="btn sm" data-prog-action="baseline-builtin">恢复内置</button><button class="btn sm danger" data-prog-action="baseline-full">完整恢复</button></div></div></div>' +
      '<div class="prog-section-title">历史备份 · 最近 60 份</div><div class="table-wrap"><table class="table"><thead><tr><th>ID</th><th>版本</th><th>原因</th><th>操作者</th><th>备注</th><th>大小</th><th>操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="dim">暂无备份</td></tr>') + '</tbody></table></div>' +
      '<div class="prog-section-title">高级</div><div class="prog-toolbar"><button class="btn sm ghost" data-prog-action="export-published">导出已发布</button><button class="btn sm ghost" data-prog-action="export-draft">导出草稿</button><button class="btn sm ghost" data-prog-action="import">导入 JSON 到草稿</button></div>';
  }

  async function progValidate() {
    try {
      var result = await api('/api/progression/validate', { method: 'POST', body: {} });
      var issues = (result.validation.issues || []).map(function (issue) {
        return '<tr><td>' + (issue.level === 'error' ? '<span class="pill danger">错误</span>' : '<span class="pill warn">警告</span>') + '</td><td class="mono">' + esc(issue.path) + '</td><td>' + esc(issue.code) + '</td><td>' + esc(issue.message) + '</td></tr>';
      }).join('');
      var diff = result.diff;
      var diffText = '任务 +' + diff.quests.filter(function (x) { return x.kind === 'added'; }).length +
        ' ~' + diff.quests.filter(function (x) { return x.kind === 'changed'; }).length +
        ' -' + diff.quests.filter(function (x) { return x.kind === 'removed'; }).length +
        ' · 成就 +' + diff.achievements.filter(function (x) { return x.kind === 'added'; }).length +
        ' ~' + diff.achievements.filter(function (x) { return x.kind === 'changed'; }).length +
        ' -' + diff.achievements.filter(function (x) { return x.kind === 'removed'; }).length;
      var affected = diff.affectedPlayers.map(function (p) {
        return '<li>' + esc(p.name) + '：ready ' + esc(p.readyReset.join(',') || '无') + '；前置新增 ' + esc(p.skipped.join(',') || '无') + '</li>';
      }).join('');
      openModal('发布前校验', '<div class="dim">' + esc(diffText) + '</div>' +
        '<div class="table-wrap"><table class="table"><thead><tr><th>级别</th><th>路径</th><th>代码</th><th>说明</th></tr></thead><tbody>' +
        (issues || '<tr><td colspan="4" class="dim">没有发现问题</td></tr>') + '</tbody></table></div>' +
        '<div class="prog-section-title">受影响的玩家</div><ul class="prog-list">' + (affected || '<li class="dim">没有玩家受到影响</li>') + '</ul>',
        '<button class="btn" data-close>关闭</button>', true);
    } catch (cause) { toast('校验失败：' + cause.message, 'err'); }
  }

  async function progPublish() {
    openModal('发布进度 Catalog', '<div class="warn-box">只允许在服务器维护窗口发布。发布后在线客户端会立即收到新 Catalog；维护完成需提升协议版本并强制更新旧客户端。</div>' +
      '<div class="field"><label>发布备注</label><input type="text" id="prog-publish-note" placeholder="例如：第七章新增 2 条任务" /></div>' +
      '<div class="field"><label><input type="checkbox" id="prog-publish-maintenance" /> 我确认当前是维护窗口</label></div>',
      '<button class="btn" data-close>取消</button><button class="btn primary" id="prog-publish-ok">校验并发布</button>');
    $('prog-publish-ok').addEventListener('click', async function () {
      var button = $('prog-publish-ok');
      if (!$('prog-publish-maintenance').checked) { toast('必须确认维护窗口', 'err'); return; }
      button.disabled = true;
      try {
        var summary = await api('/api/progression/publish?version=' + state.progression.published.version, { method: 'POST', body: { maintenance: true, note: $('prog-publish-note').value.trim() } });
        closeModal();
        toast('已发布 v' + summary.published.version, 'ok');
        await refreshProgression();
      } catch (cause) { toast('发布失败：' + cause.message, 'err'); }
      finally { button.disabled = false; }
    });
  }

  function progExport(status) {
    window.location.href = '/api/progression/export?status=' + status;
  }

  function progImport() {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = async function () {
        try {
          var parsed = JSON.parse(String(reader.result || '{}'));
          var catalog = parsed.catalog || parsed;
          await api('/api/progression/import?version=' + state.progressionDraft.version, { method: 'POST', body: { catalog: catalog } });
          toast('已导入草稿', 'ok');
          await refreshProgression();
        } catch (cause) { toast('导入失败：' + cause.message, 'err'); }
      };
      reader.readAsText(file);
    });
    input.click();
  }

  async function progDeleteQuest(id, mode) {
    var quest = questOfDraft(id);
    if (!quest) return;
    if (mode === 'purge') {
      openModal('物理清除任务', '<div class="warn-box danger-box">物理清除只允许后台新增且没有任何玩家引用的任务。清除前自动保存备份，但玩家存档中的历史引用仍会保留墓碑。</div>' +
        '<div class="field"><label>输入任务 ID 确认</label><input type="text" id="prog-purge-confirm" placeholder="' + esc(id) + '" /></div>',
        '<button class="btn" data-close>取消</button><button class="btn danger" id="prog-purge-ok">确认清除</button>');
      $('prog-purge-ok').addEventListener('click', async function () {
        if ($('prog-purge-confirm').value.trim() !== id) { toast('ID 不匹配', 'err'); return; }
        try {
          await api('/api/progression/quests/' + encodeURIComponent(id) + '?mode=purge&version=' + state.progressionDraft.version, { method: 'DELETE' });
          closeModal(); toast('已物理清除', 'ok'); await refreshProgression();
        } catch (cause) { toast('清除失败：' + cause.message, 'err'); }
      });
      return;
    }
    confirmDialog('退役任务', '退役后任务不再出现在玩家任务列表；玩家已领取记录保留。该操作只写草稿，发布后生效。', '退役', async function () {
      await api('/api/progression/quests/' + encodeURIComponent(id) + '?mode=retire&version=' + state.progressionDraft.version, { method: 'DELETE' });
      toast('任务已退役', 'ok'); await refreshProgression();
    });
  }

  async function progDeleteAchievement(id, mode) {
    if (mode === 'purge') {
      openModal('物理清除成就', '<div class="warn-box danger-box">物理清除只允许后台新增且没有玩家解锁引用的成就。清除前自动保存备份，玩家存档只保留历史 id。</div>' +
        '<div class="field"><label>输入成就 ID 确认</label><input type="text" id="prog-ach-purge-confirm" placeholder="' + esc(id) + '" /></div>',
        '<button class="btn" data-close>取消</button><button class="btn danger" id="prog-ach-purge-ok">确认清除</button>');
      $('prog-ach-purge-ok').addEventListener('click', async function () {
        if ($('prog-ach-purge-confirm').value.trim() !== id) { toast('ID 不匹配', 'err'); return; }
        try {
          await api('/api/progression/achievements/' + encodeURIComponent(id) + '?mode=purge&version=' + state.progressionDraft.version, { method: 'DELETE' });
          closeModal(); toast('已物理清除', 'ok'); await refreshProgression();
        } catch (cause) { toast('清除失败：' + cause.message, 'err'); }
      });
      return;
    }
    confirmDialog('退役成就', '退役后成就从玩家列表消失；已解锁记录保留，不会重复发奖。发布后生效。', '退役', async function () {
      await api('/api/progression/achievements/' + encodeURIComponent(id) + '?mode=retire&version=' + state.progressionDraft.version, { method: 'DELETE' });
      toast('成就已退役', 'ok'); await refreshProgression();
    });
  }

  function progRestoreQuest(id) {
    confirmDialog('恢复任务', '恢复后任务默认处于停用状态，需要重新启用并发布。', '恢复', async function () {
      await api('/api/progression/quests/' + encodeURIComponent(id) + '/restore?version=' + state.progressionDraft.version, { method: 'POST', body: {} });
      toast('任务已恢复为草稿', 'ok'); await refreshProgression();
    });
  }

  function progRestoreAchievement(id) {
    confirmDialog('恢复成就', '恢复后成就默认处于停用状态，需要重新启用并发布。', '恢复', async function () {
      await api('/api/progression/achievements/' + encodeURIComponent(id) + '/restore?version=' + state.progressionDraft.version, { method: 'POST', body: {} });
      toast('成就已恢复为草稿', 'ok'); await refreshProgression();
    });
  }

  function progDuplicateQuest(id) {
    openModal('复制任务', '<div class="field"><label>新任务 ID（admin- 前缀）</label><input type="text" id="prog-dup-id" value="admin-copy-' + Date.now().toString(36) + '" /></div>',
      '<button class="btn" data-close>取消</button><button class="btn primary" id="prog-dup-ok">复制</button>');
    $('prog-dup-ok').addEventListener('click', async function () {
      try {
        await api('/api/progression/quests/' + encodeURIComponent(id) + '/duplicate?version=' + state.progressionDraft.version, { method: 'POST', body: { id: $('prog-dup-id').value.trim() } });
        closeModal(); toast('已复制为停用草稿', 'ok'); await refreshProgression();
      } catch (cause) { toast('复制失败：' + cause.message, 'err'); }
    });
  }

  async function onProgressionClick(event) {
    var tab = event.target.closest('[data-prog-tab]');
    if (tab) {
      state.progressionTab = tab.getAttribute('data-prog-tab');
      renderProgressionFrame();
      await renderProgressionTab();
      return;
    }
    var button = event.target.closest('[data-prog-action]');
    if (!button) return;
    var action = button.getAttribute('data-prog-action');
    var id = button.getAttribute('data-id');
    if (action === 'quest-new') openQuestEditor(null);
    else if (action === 'quest-edit') openQuestEditor(id);
    else if (action === 'quest-duplicate') progDuplicateQuest(id);
    else if (action === 'quest-retire') await progDeleteQuest(id, 'retire');
    else if (action === 'quest-purge') await progDeleteQuest(id, 'purge');
    else if (action === 'quest-restore') progRestoreQuest(id);
    else if (action === 'achievement-new') openAchievementEditor(null);
    else if (action === 'achievement-edit') openAchievementEditor(id);
    else if (action === 'achievement-retire') await progDeleteAchievement(id, 'retire');
    else if (action === 'achievement-purge') await progDeleteAchievement(id, 'purge');
    else if (action === 'achievement-restore') progRestoreAchievement(id);
    else if (action === 'validate') await progValidate();
    else if (action === 'publish') await progPublish();
    else if (action === 'export-draft') progExport('draft');
    else if (action === 'export-published') progExport('published');
    else if (action === 'import') progImport();
    else if (action === 'leaderboard-detail') await openPlayerProgress(id);
    else if (action === 'leaderboard-refresh') { await api('/api/leaderboard/refresh', { method: 'POST', body: {} }); await renderProgLeaderboard(); toast('排行榜缓存已刷新', 'ok'); }
    else if (action === 'leaderboard-export') {
      var exportQuery = state.progressionLbQuery || { category: 'production', cycle: '', search: '' };
      var exportPath = '/api/leaderboard/export?category=' + encodeURIComponent(exportQuery.category);
      if (exportQuery.cycle !== '' && exportQuery.cycle !== undefined) exportPath += '&cycle=' + encodeURIComponent(exportQuery.cycle);
      if (exportQuery.search) exportPath += '&search=' + encodeURIComponent(exportQuery.search);
      window.location.href = exportPath;
    }
    else if (action === 'leaderboard-query') {
      state.progressionLbQuery = { category: $('plb-category').value, cycle: $('plb-cycle').value, page: 1, pageSize: 20, search: $('plb-search').value };
      await renderProgLeaderboard();
    }
    else if (action === 'leaderboard-prev') { var q = state.progressionLbQuery; q.page = Math.max(1, q.page - 1); await renderProgLeaderboard(); }
    else if (action === 'leaderboard-next') { var q2 = state.progressionLbQuery; q2.page += 1; await renderProgLeaderboard(); }
    else if (action === 'backup-restore') {
      confirmDialog('恢复备份', '恢复前会先给当前版本写一份 pre-restore 备份。恢复只更换定义，不回滚玩家已领取/已解锁奖励。', '恢复', async function () {
        await api('/api/progression/backups/' + encodeURIComponent(id) + '/restore', { method: 'POST', body: {} });
        toast('已从备份恢复', 'ok'); await refreshProgression();
      }, true);
    }
    else if (action === 'baseline-builtin') {
      confirmDialog('恢复内置基线', '只重置内置任务/成就，保留后台新增定义。恢复前自动备份当前版本。', '恢复内置', async function () {
        await api('/api/progression/baseline/restore', { method: 'POST', body: { scope: 'builtin-only' } });
        toast('已恢复内置基线', 'ok'); await refreshProgression();
      });
    }
    else if (action === 'baseline-full') {
      confirmDialog('完整恢复基线', '整份 Catalog 回到原版，后台新增任务/成就会被清除；恢复前自动备份。', '完整恢复', async function () {
        await api('/api/progression/baseline/restore', { method: 'POST', body: { scope: 'full' } });
        toast('已完整恢复基线', 'ok'); await refreshProgression();
      }, true);
    }
  }

  $('view').addEventListener('click', onProgressionClick);
`
