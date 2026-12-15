/**
 * 后台管理页面样式；由 adminUi.ts 组合。
 *
 * 视觉规范：.codex/项目文档/设计/界面视觉体系规范.md 第十六章（后台控制台层）。
 * 语义值不在此处硬编码：直接内联 src/styles/shell/tokens.css（构建期 `?raw` 文本导入），
 * 因此色彩、字号阶梯、圆角、动效、状态色与主界面共用同一份唯一来源。
 *
 * 后台固定档位（页面无偏好存储，不引入运行时配置）：
 *   data-theme    跟随 prefers-color-scheme（见 adminUi.ts 的 head 脚本）
 *   data-accent   blue（默认强调色）
 *   data-material off（实心控件，控制台可读性优先）
 *
 * 记录在案的偏差：
 *   - 保留原生 <select>（零构建约束）。用 appearance:none + color-scheme 让闭合态与
 *     Input 同几何、原生弹层呈主题色，替代 13.2.1 的自定义 Select。
 *   - 表格行内危险操作使用 danger-soft 变体（8.2 的 material=on 形态），避免密集行里
 *     出现成片实心红块。
 */
import tokensCss from '../../src/styles/shell/tokens.css?raw'

export const ADMIN_STYLES = String.raw`
${tokensCss}

  /* ============================================================
   * 一、基础复位与全局状态
   * ============================================================ */
  :root {
    /* 后台专属尺寸：侧栏宽度对齐壳层抽屉 */
    --admin-side-w: var(--drawer-w);
    --admin-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0;
    background: var(--window-solid);
    color: var(--text-1);
    font-family: var(--font-ui);
    font-size: var(--fs-13);
    line-height: 1.45;
    -webkit-font-smoothing: antialiased;
  }
  button, input, select, textarea { font: inherit; color: inherit; }
  button { background: none; border: 0; cursor: pointer; }
  a { color: var(--accent-ink); text-decoration: none; }
  a:hover { text-decoration: underline; }
  svg { flex: none; }
  .hidden { display: none !important; }
  ::selection { background: var(--selection-bg); color: var(--text-1); }

  /* 12.2：全局聚焦环；文本控件豁免外环，改 1px 描边 */
  :where(:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
  :where(input, select, textarea):focus-visible { outline: none; }

  /* ============================================================
   * 二、窗口骨架（对应 10.1 六区壳层：8px 外边距 → 抽屉 → 主卡）
   * ============================================================ */
  .shell {
    height: 100dvh;
    display: grid;
    grid-template-columns: var(--admin-side-w) minmax(0, 1fr);
    gap: 8px;
    padding: 8px;
  }
  .side {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 10px;
    background: var(--nav-solid);
    border: 1px solid var(--line);
    border-radius: var(--r-card);
    overflow: hidden;
  }
  .main {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--r-card);
    overflow: hidden;
  }

  /* ---------- 品牌块 ---------- */
  .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .brand-mark {
    width: 30px; height: 30px; flex: none;
    display: grid; place-items: center;
    border-radius: var(--r-ctl);
    background: var(--accent-soft);
    border: 1px solid color-mix(in srgb, var(--accent) 32%, var(--line));
    color: var(--accent-ink);
    font-size: var(--fs-12);
    font-weight: 700;
    letter-spacing: .04em;
  }
  .brand-text { min-width: 0; }
  .brand h1 {
    margin: 0;
    color: var(--text-1);
    font-size: var(--fs-13);
    font-weight: 650;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .brand small {
    display: block;
    margin-top: 1px;
    color: var(--text-3);
    font-size: var(--fs-10);
    letter-spacing: .12em;
    text-transform: uppercase;
  }
  .side .brand {
    padding: 2px 4px 10px;
    border-bottom: 1px solid var(--line);
  }

  /* ---------- 一级导航（对应 13.4 二级抽屉：2px 左标 + accent-soft） ---------- */
  .nav { display: grid; gap: 2px; }
  .nav-item {
    position: relative;
    display: flex; align-items: center; gap: 9px;
    min-height: 36px;
    padding: 7px 10px;
    border-radius: var(--r-nav);
    color: var(--text-2);
    font-size: var(--fs-12);
    text-align: left;
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
  }
  .nav-item svg { width: 16px; height: 16px; }
  .nav-item:hover { background: var(--hover); color: var(--text-1); }
  .nav-item:active { background: var(--active); }
  .nav-item.active,
  .nav-item[aria-current='page'] {
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-weight: 600;
  }
  .nav-item.active::before,
  .nav-item[aria-current='page']::before {
    content: '';
    position: absolute;
    left: 0; top: 50%;
    width: 2px; height: 16px;
    margin-top: -8px;
    border-radius: 1px;
    background: var(--accent);
  }

  /* ---------- 标题栏（--tb-h） ---------- */
  .topbar {
    flex: none;
    display: flex; align-items: center; gap: 12px;
    height: var(--tb-h);
    padding: 0 22px;
    border-bottom: 1px solid var(--line);
    background: var(--chrome-solid);
  }
  .tb-title { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
  .topbar h2 {
    margin: 0;
    color: var(--text-1);
    font-size: var(--fs-13);
    font-weight: 650;
    white-space: nowrap;
  }
  .crumb {
    color: var(--text-3);
    font-size: var(--fs-11);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .meta { margin-left: auto; display: flex; align-items: center; gap: 8px; min-width: 0; }
  .live {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 0 8px; height: 22px;
    border-radius: 999px;
    background: var(--surface-3);
    color: var(--text-2);
    font-size: var(--fs-11);
    white-space: nowrap;
  }
  .dot {
    width: 6px; height: 6px; border-radius: 50%;
    background: var(--success);
    box-shadow: 0 0 0 3px var(--success-soft);
  }
  .dot.warn { background: var(--warn); box-shadow: 0 0 0 3px var(--warn-soft); }
  .dot.err { background: var(--danger); box-shadow: 0 0 0 3px var(--danger-soft); }

  /* ---------- 状态栏（--status-h） ---------- */
  .statusbar {
    flex: none;
    display: flex; align-items: center; gap: 14px;
    height: var(--status-h);
    padding: 0 22px;
    border-top: 1px solid var(--line);
    background: var(--chrome-solid);
    color: var(--text-3);
    font-size: var(--fs-11);
  }
  .statusbar b {
    color: var(--text-2);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .sb-spacer { flex: 1; }
  .sb-hint { color: var(--text-3); }

  /* ---------- 内容滚动区（22px 24px 26px） ---------- */
  .view {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 22px 24px 26px;
    scrollbar-width: thin;
  }
  .view > * + * { margin-top: 12px; }
  .view > * { min-width: 0; }

  /* ============================================================
   * 三、控件（13.1 按钮 / 13.2 表单）
   * ============================================================ */
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    height: 32px;
    padding: 0 12px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-ctl);
    background: var(--ctl-bg);
    color: var(--text-1);
    font-size: var(--fs-12);
    white-space: nowrap;
    transition: background var(--dur) var(--ease), border-color var(--dur) var(--ease), color var(--dur) var(--ease);
  }
  .btn svg { width: 16px; height: 16px; }
  .btn:hover { background: var(--hover); }
  .btn:active { background: var(--active); }
  .btn.primary {
    border-color: var(--ctl-primary-border);
    background: var(--ctl-primary-bg);
    color: var(--ctl-primary-ink);
  }
  .btn.primary:hover { background: var(--ctl-primary-hover); }
  .btn.danger {
    border-color: color-mix(in srgb, var(--danger) 40%, var(--line));
    background: var(--danger-soft);
    color: var(--danger);
  }
  .btn.danger:hover { background: color-mix(in srgb, var(--danger) 20%, transparent); }
  .btn.ghost {
    border-color: transparent;
    background: transparent;
    color: var(--text-2);
  }
  .btn.ghost:hover { background: var(--hover); color: var(--text-1); }
  .btn.sm {
    height: 26px;
    padding: 0 8px;
    font-size: var(--fs-11);
  }
  .btn.sm svg { width: 14px; height: 14px; }
  .btn.block { width: 100%; height: 36px; }
  .btn[disabled], .btn:disabled,
  .btn.primary[disabled], .btn.danger[disabled], .btn.ghost[disabled] {
    border-color: var(--disabled-border);
    background: var(--disabled-bg);
    color: var(--disabled-ink);
    cursor: not-allowed;
  }

  .field { display: grid; gap: 6px; margin-bottom: 12px; }
  .field > label { color: var(--text-2); font-size: var(--fs-11); }
  input[type='text'], input[type='password'], input[type='number'], input[type='search'], select {
    width: 100%;
    height: 32px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-2);
    color: var(--text-1);
    font-size: var(--fs-12);
    outline: none;
    transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease);
  }
  input:hover, select:hover { border-color: var(--line-strong); }
  input:focus, select:focus { border-color: var(--focus); }
  input[aria-invalid='true'] { border-color: var(--danger); }
  input:disabled, select:disabled {
    border-color: var(--disabled-border);
    background: var(--disabled-bg);
    color: var(--disabled-ink);
    cursor: not-allowed;
  }
  input::placeholder { color: var(--text-3); }
  input[type='number'] { text-align: right; font-variant-numeric: tabular-nums; }
  select {
    appearance: none;
    padding-right: 26px;
    background-repeat: no-repeat;
    background-position: right 8px center;
    background-size: 12px 12px;
    cursor: pointer;
  }
  html[data-theme='dark'] select {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%2398a4b2' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  }
  html[data-theme='light'] select {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%23667180' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  }
  input[type='file'] {
    width: 100%;
    height: auto;
    padding: 4px 6px;
    font-size: var(--fs-11);
  }
  input[type='file']::file-selector-button {
    height: 22px;
    margin-right: 8px;
    padding: 0 8px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-ctl);
    background: var(--surface-solid);
    color: var(--text-1);
    font: inherit;
    cursor: pointer;
  }

  .form-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 16px; }
  .form-grid .field { margin-bottom: 0; }
  .form-grid .span-2 { grid-column: span 2; }
  .form-grid .span-3 { grid-column: span 3; }
  .form-note { margin: 8px 0 0; color: var(--text-3); font-size: var(--fs-11); line-height: 1.5; }
  .section-title {
    margin: 16px 0 8px;
    color: var(--text-3);
    font-size: var(--fs-10);
    letter-spacing: .06em;
  }
  .toggle { display: flex; align-items: center; gap: 8px; min-height: 32px; }
  .toggle input { width: 16px; height: 16px; accent-color: var(--accent); cursor: pointer; }
  .toggle span { color: var(--text-2); font-size: var(--fs-11); }

  /* ============================================================
   * 四、卡片与数据展示（13.3 / 13.6）
   * ============================================================ */
  .card {
    min-width: 0;
    border: 1px solid var(--line);
    border-radius: var(--r-card);
    background: var(--surface-2);
    overflow: hidden;
  }
  .card-head {
    display: flex; align-items: center; gap: 8px;
    padding: 10px 13px;
    border-bottom: 1px solid var(--line);
  }
  .card-head h3 {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-12);
    font-weight: 600;
  }
  .card-head .right { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .card-body { padding: 12px 13px; }

  .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .tab-row { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 13px 12px; border-top: 1px solid var(--line); }
  .plain { margin: 0; padding-left: 16px; }
  .plain li { margin: 2px 0; }

  .stat { padding: 12px 13px; }
  .stat .k { color: var(--text-3); font-size: var(--fs-11); }
  .stat .v {
    margin-top: 6px;
    color: var(--text-1);
    font-size: var(--fs-20);
    font-weight: 650;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .stat .s { margin-top: 4px; color: var(--text-3); font-size: var(--fs-11); }
  .stat.accent .v { color: var(--accent-ink); }
  .stat.ok .v { color: var(--success); }
  .stat.warn .v { color: var(--warn); }

  .table-wrap { overflow: auto; }
  table { width: 100%; border-collapse: collapse; }
  th, td {
    padding: 6px 10px;
    border-bottom: 1px solid var(--line);
    text-align: left;
    vertical-align: middle;
  }
  th {
    color: var(--text-3);
    font-size: var(--fs-10);
    font-weight: 500;
    letter-spacing: .04em;
    white-space: nowrap;
  }
  td { color: var(--text-2); font-size: var(--fs-11); }
  td b { color: var(--text-1); font-weight: 600; }
  tbody tr:last-child td { border-bottom: 0; }
  tbody tr:hover { background: var(--hover); }

  .col-mods { max-width: 240px; }

  .mono {
    font-family: var(--admin-mono);
    font-variant-numeric: tabular-nums;
  }
  .muted { color: var(--text-2); }
  .dim { color: var(--text-3); }
  .nowrap { white-space: nowrap; }

  .badge {
    display: inline-flex; align-items: center; gap: 4px;
    height: 18px;
    padding: 0 7px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface-3);
    color: var(--text-2);
    font-size: var(--fs-10);
    font-weight: 500;
    white-space: nowrap;
  }
  .badge.ok {
    border-color: color-mix(in srgb, var(--success) 32%, var(--line));
    background: var(--success-soft);
    color: var(--success);
  }
  .badge.warn {
    border-color: color-mix(in srgb, var(--warn) 32%, var(--line));
    background: var(--warn-soft);
    color: var(--warn);
  }
  .badge.err {
    border-color: color-mix(in srgb, var(--danger) 32%, var(--line));
    background: var(--danger-soft);
    color: var(--danger);
  }
  .badge.accent {
    border-color: color-mix(in srgb, var(--accent) 32%, var(--line));
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }

  /* 键值行（概览信息块） */
  .kv { display: flex; align-items: baseline; gap: 12px; justify-content: space-between; padding: 6px 0; }
  .kv + .kv { border-top: 1px solid var(--line); }
  .kv .k { color: var(--text-3); font-size: var(--fs-11); flex: none; }
  .kv .v {
    color: var(--text-1);
    font-size: var(--fs-11);
    font-weight: 500;
    text-align: right;
    overflow-wrap: anywhere;
  }

  /* 列表与空/加载态（13.7） */
  .list { display: grid; gap: 6px; }
  .item {
    display: flex; align-items: flex-start; gap: 8px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-3);
  }
  .item .grow { flex: 1; min-width: 0; }
  .item .title {
    display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
    color: var(--text-1);
    font-size: var(--fs-12);
    font-weight: 600;
  }
  .item .title--sm { font-size: var(--fs-11); }
  .item .sub { margin-top: 2px; color: var(--text-3); font-size: var(--fs-11); }
  .item--tight { padding: 6px 8px; margin-bottom: 4px; }
  .empty { padding: 20px 12px; color: var(--text-3); text-align: center; font-size: var(--fs-11); }
  .loading { padding: 24px; color: var(--text-3); text-align: center; font-size: var(--fs-11); }

  /* 保存条 */
  .save-bar {
    position: sticky;
    bottom: 0;
    z-index: 5;
    display: flex; align-items: center; gap: 8px;
    padding: 10px 0;
    border-top: 1px solid var(--line);
    /* 与标题栏 / 状态栏同级：吸底时不能透出下方内容 */
    background: var(--chrome-solid);
  }
  .save-bar .state { color: var(--text-3); font-size: var(--fs-11); }
  .save-bar .spacer { flex: 1; }
  .save-bar--inline { position: static; padding: 0; border-top: 0; background: none; }

  /* ============================================================
   * 五、浮层（13.5）：遮罩 --scrim，窗口 --shadow-window
   * ============================================================ */
  .modal-layer {
    position: fixed; inset: 0; z-index: 100;
    display: grid; place-items: center;
    padding: 20px;
    background: var(--scrim);
    backdrop-filter: blur(2px);
  }
  .modal {
    width: min(520px, 100%);
    max-height: min(80vh, 640px);
    overflow: auto;
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: var(--surface-solid);
    box-shadow: var(--shadow-window);
  }
  /* 宽版浮层：差异表、计划表这类需要横向空间的场景 */
  .modal.wide { width: min(760px, 100%); }
  .modal-head {
    display: flex; align-items: center; gap: 8px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--line);
  }
  .modal-head h3 { margin: 0; color: var(--text-1); font-size: var(--fs-14); font-weight: 650; }
  .modal-head .x {
    margin-left: auto;
    display: grid; place-items: center;
    width: 26px; height: 26px;
    border-radius: var(--r-ctl);
    color: var(--text-2);
    transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
  }
  .modal-head .x svg { width: 16px; height: 16px; }
  .modal-head .x:hover { background: var(--hover); color: var(--text-1); }
  .modal-body { padding: 14px; }
  .modal-foot {
    display: flex; justify-content: flex-end; gap: 8px;
    padding: 10px 14px;
    border-top: 1px solid var(--line);
  }
  .dialog-text { color: var(--text-2); font-size: var(--fs-12); line-height: 1.65; }

  .warn-box {
    margin-top: 10px;
    padding: 8px 11px;
    border: 1px solid color-mix(in srgb, var(--warn) 32%, var(--line));
    border-radius: var(--r-ctl);
    background: var(--warn-soft);
    color: var(--warn);
    font-size: var(--fs-11);
    line-height: 1.55;
  }
  .danger-box {
    border-color: color-mix(in srgb, var(--danger) 32%, var(--line));
    background: var(--danger-soft);
    color: var(--danger);
  }

  /* 级别 1 提示：顶部居中，与主界面 Sonner 同位置 */
  #toast-root {
    position: fixed;
    top: 12px; left: 50%;
    transform: translateX(-50%);
    z-index: 200;
    display: flex; flex-direction: column; align-items: center; gap: 6px;
    pointer-events: none;
  }
  .toast {
    max-width: min(420px, calc(100vw - 24px));
    padding: 8px 12px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-card);
    background: var(--surface-solid);
    box-shadow: var(--shadow-pop);
    color: var(--text-1);
    font-size: var(--fs-11);
    animation: toast-in var(--dur) var(--ease);
  }
  .toast.ok { border-color: color-mix(in srgb, var(--success) 40%, var(--line)); color: var(--success); }
  .toast.err { border-color: color-mix(in srgb, var(--danger) 40%, var(--line)); color: var(--danger); }
  @keyframes toast-in {
    from { opacity: 0; transform: translateY(-4px); }
    to { opacity: 1; transform: none; }
  }

  code { font-family: var(--admin-mono); font-size: var(--fs-11); }

  /* ============================================================
   * 六、登录页（沉浸例外的收敛版：单卡 + --shadow-pop，无氛围渐变）
   * ============================================================ */
  .login-wrap {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 24px;
  }
  .login-card {
    width: min(380px, 100%);
    padding: 20px 22px 22px;
    border: 1px solid var(--line);
    border-radius: var(--r-card);
    background: var(--surface-solid);
    box-shadow: var(--shadow-pop);
  }
  .login-card .brand { padding-bottom: 12px; border-bottom: 1px solid var(--line); }
  .login-card p.hint {
    margin: 12px 0 16px;
    color: var(--text-3);
    font-size: var(--fs-11);
    line-height: 1.55;
  }
  .login-error {
    min-height: 16px;
    margin: 8px 0 0;
    color: var(--danger);
    font-size: var(--fs-11);
  }

  /* ============================================================
   * 七、扩展模块（态势感知 / 命令面板 / 批量治理 / 版本历史）
   * 全部复用三～六节的令牌与几何，只新增"排列方式"，不新增色值。
   * ============================================================ */

  /* ---------- 实时指标带：一格一指标，数值等宽，趋势用极简折线 ---------- */
  .meter-strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
  .meter {
    min-width: 0;
    padding: 8px 10px 7px;
    border: 1px solid var(--line);
    border-radius: var(--r-card);
    background: var(--surface-2);
  }
  .meter .k {
    color: var(--text-3);
    font-size: var(--fs-10);
    letter-spacing: .04em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .meter .v {
    margin-top: 4px;
    color: var(--text-1);
    font-size: var(--fs-16);
    font-weight: 650;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .meter .v small { margin-left: 2px; color: var(--text-3); font-size: var(--fs-10); font-weight: 500; }
  .meter .t { margin-top: 5px; height: 14px; }
  .meter.warn .v { color: var(--warn); }
  .meter.crit .v { color: var(--danger); }
  .meter.ok .v { color: var(--success); }
  .spark { display: block; width: 100%; height: 14px; }
  .spark path { fill: none; stroke: var(--chart-emerald); stroke-width: 1.25; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
  .spark.warn path { stroke: var(--chart-amber); }
  .spark.crit path { stroke: var(--danger); }
  .spark .base { stroke: var(--line); stroke-width: 1; }

  /* ---------- 告警条 ---------- */
  .alert-bar {
    display: grid;
    gap: 6px;
    padding: 9px 11px;
    border: 1px solid color-mix(in srgb, var(--warn) 32%, var(--line));
    border-radius: var(--r-card);
    background: var(--warn-soft);
  }
  .alert-bar.crit { border-color: color-mix(in srgb, var(--danger) 34%, var(--line)); background: var(--danger-soft); }
  .alert-bar .head {
    display: flex; align-items: center; gap: 7px;
    color: var(--text-1);
    font-size: var(--fs-11);
    font-weight: 600;
  }
  .alert-bar .head .right { margin-left: auto; display: flex; gap: 6px; }
  .alert-line { display: flex; align-items: baseline; gap: 8px; color: var(--text-2); font-size: var(--fs-11); }
  .alert-line .m { color: var(--text-1); font-weight: 600; }
  .alert-line .x { margin-left: auto; color: var(--text-3); font-size: var(--fs-10); white-space: nowrap; }

  /* ---------- 依赖健康 ---------- */
  .health-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .health-item {
    min-width: 0;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-3);
  }
  .health-item .h { display: flex; align-items: center; gap: 6px; color: var(--text-2); font-size: var(--fs-11); }
  .health-item .d { margin-top: 3px; color: var(--text-3); font-size: var(--fs-10); overflow-wrap: anywhere; }
  .health-item .h .dot { width: 5px; height: 5px; }

  /* ---------- 命令面板：Ctrl/⌘ K ---------- */
  .cmd-layer {
    position: fixed; inset: 0; z-index: 300;
    display: grid;
    place-items: start center;
    padding: 12vh 16px 16px;
    background: var(--scrim);
    backdrop-filter: blur(2px);
  }
  .cmd-box {
    width: min(620px, 100%);
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: var(--surface-solid);
    box-shadow: var(--shadow-window);
    overflow: hidden;
  }
  .cmd-input {
    width: 100%;
    height: 44px;
    padding: 0 14px;
    border: 0;
    border-bottom: 1px solid var(--line);
    border-radius: 0;
    background: transparent;
    font-size: var(--fs-13);
  }
  .cmd-input:hover { border-bottom-color: var(--line-strong); }
  .cmd-list { max-height: 54vh; overflow: auto; padding: 6px; scrollbar-width: thin; }
  .cmd-group { padding: 7px 8px 3px; color: var(--text-3); font-size: var(--fs-10); letter-spacing: .06em; }
  .cmd-item {
    display: flex; align-items: center; gap: 9px;
    width: 100%;
    padding: 7px 9px;
    border-radius: var(--r-ctl);
    color: var(--text-1);
    font-size: var(--fs-12);
    text-align: left;
  }
  .cmd-item .hint { margin-left: auto; color: var(--text-3); font-size: var(--fs-10); white-space: nowrap; }
  .cmd-item[aria-selected='true'] {
    background: var(--selection-bg);
    box-shadow: inset 2px 0 0 var(--accent);
  }
  .cmd-item:hover { background: var(--selection-bg-hover); }
  .cmd-empty { padding: 20px; color: var(--text-3); font-size: var(--fs-11); text-align: center; }
  .cmd-foot {
    display: flex; gap: 12px;
    padding: 7px 12px;
    border-top: 1px solid var(--line);
    color: var(--text-3);
    font-size: var(--fs-10);
  }
  .kbd {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 16px; height: 16px;
    padding: 0 4px;
    border: 1px solid var(--line-strong);
    border-radius: 3px;
    background: var(--surface-3);
    color: var(--text-2);
    font-family: var(--admin-mono);
    font-size: var(--fs-9);
    line-height: 1;
  }

  /* ---------- 事件流 ---------- */
  .ev-item { display: flex; align-items: flex-start; gap: 8px; padding: 7px 2px; }
  .ev-item + .ev-item { border-top: 1px solid var(--line); }
  .ev-item .bar { width: 2px; align-self: stretch; border-radius: 1px; background: var(--line-strong); flex: none; }
  .ev-item.crit .bar { background: var(--danger); }
  .ev-item.warn .bar { background: var(--warn); }
  .ev-item.info .bar { background: var(--accent); }
  .ev-item .grow { min-width: 0; flex: 1; }
  .ev-item .t { color: var(--text-1); font-size: var(--fs-11); font-weight: 600; }
  .ev-item .d { margin-top: 1px; color: var(--text-3); font-size: var(--fs-10); overflow-wrap: anywhere; }
  .ev-item .w { color: var(--text-3); font-size: var(--fs-10); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .pill-count {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 14px; height: 14px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--danger-soft);
    color: var(--danger);
    font-size: var(--fs-9);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .sb-btn {
    height: 18px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 3px;
    color: var(--text-3);
    font-size: var(--fs-10);
  }
  .sb-btn:hover { background: var(--hover); color: var(--text-1); }

  /* ---------- 变更预演 / 版本历史 ---------- */
  .diff-before { color: var(--danger); text-decoration: line-through; text-decoration-thickness: 1px; }
  .diff-after { color: var(--success); }
  .diff-arrow { color: var(--text-3); }
  .timeline { display: grid; gap: 2px; }
  .ver {
    display: flex; align-items: center; gap: 8px;
    padding: 7px 9px;
    border: 1px solid transparent;
    border-radius: var(--r-ctl);
    font-size: var(--fs-11);
  }
  .ver:hover { background: var(--hover); border-color: var(--line); }
  .ver .id { color: var(--text-3); font-family: var(--admin-mono); font-size: var(--fs-10); }
  .ver .when { color: var(--text-2); font-variant-numeric: tabular-nums; }
  .ver .who { margin-left: auto; color: var(--text-3); font-size: var(--fs-10); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40%; }

  /* ---------- 批量治理 ---------- */
  .tbl-check { width: 14px; height: 14px; accent-color: var(--accent); cursor: pointer; }
  .batch-bar {
    position: sticky;
    bottom: 0;
    z-index: 6;
    display: flex; align-items: center; gap: 8px;
    margin-top: 10px;
    padding: 8px 11px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-card);
    background: var(--chrome-solid);
    box-shadow: var(--shadow-pop);
  }
  .batch-bar .n { color: var(--text-1); font-size: var(--fs-11); font-weight: 600; font-variant-numeric: tabular-nums; }
  .batch-bar .spacer { flex: 1; }

  /* ---------- 检索与筛选 ---------- */
  .filters { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .filters .field { margin-bottom: 0; }
  .filters .span-2 { grid-column: span 2; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 4px;
    height: 24px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface-3);
    color: var(--text-2);
    font-size: var(--fs-10);
  }
  .chip:hover { border-color: var(--line-strong); color: var(--text-1); }
  .chip.on {
    border-color: color-mix(in srgb, var(--accent) 40%, var(--line));
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  .chip .n { color: var(--text-3); font-variant-numeric: tabular-nums; }
  .chip.on .n { color: var(--accent-ink); }

  /* ---------- 密度档位（仅影响行高与内边距，不改字号阶梯） ---------- */
  html[data-density='cozy'] .view { padding: 26px 28px 30px; }
  html[data-density='cozy'] th,
  html[data-density='cozy'] td { padding: 10px 12px; }
  html[data-density='cozy'] .card-body { padding: 15px 16px; }
  html[data-density='cozy'] .meter { padding: 10px 12px 9px; }
  html[data-density='cozy'] .section-title { margin: 18px 0 10px; }

  /* 进度与排行榜：沿用控制台卡片/表格令牌，只补双栏、抽屉文本域与分页 */
  .prog-shell .card-head { align-items: flex-start; gap: 12px; flex-wrap: wrap; }
  .prog-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-left: auto; }
  .prog-meta { font-size: var(--fs-11); margin-top: 4px; }
  .prog-toolbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
  .prog-toolbar input, .prog-toolbar select { width: auto; min-width: 120px; }
  .prog-toolbar input[type='search'] { flex: 1 1 220px; }
  .prog-actions { display: flex; gap: 4px; flex-wrap: wrap; }
  .prog-section-title { margin: 18px 0 8px; color: var(--text-2); font-size: var(--fs-11); letter-spacing: .04em; }
  .prog-textarea {
    width: 100%;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-2);
    color: var(--text-1);
    font: inherit;
    line-height: 1.5;
    resize: vertical;
    outline: none;
  }
  .prog-textarea:focus { border-color: var(--focus); }
  .prog-pre {
    max-height: 260px;
    overflow: auto;
    margin: 0;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-2);
    color: var(--text-2);
    font-size: var(--fs-11);
    white-space: pre-wrap;
  }
  .prog-detail-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .prog-detail-grid h4 { margin: 0 0 6px; font-size: var(--fs-12); color: var(--text-2); }
  .prog-baseline { margin-bottom: 12px; }
  .prog-baseline-row { display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
  .prog-pager { display: flex; gap: 10px; align-items: center; justify-content: flex-end; margin-top: 12px; }
  .prog-list { margin: 0; padding-left: 18px; line-height: 1.8; }
  .prog-rule { max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
  .pill {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 7px;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface-2);
    color: var(--text-2);
    font-size: var(--fs-10);
    white-space: nowrap;
  }
  .pill.ok { border-color: color-mix(in srgb, var(--success) 50%, transparent); color: var(--success); }
  .pill.warn { border-color: color-mix(in srgb, var(--warn) 50%, transparent); color: var(--warn); }
  .pill.danger { border-color: color-mix(in srgb, var(--danger) 50%, transparent); color: var(--danger); }
  .pill.accent { border-color: color-mix(in srgb, var(--accent) 50%, transparent); color: var(--accent); }

  @media (max-width: 640px) {
    .prog-detail-grid { grid-template-columns: minmax(0, 1fr); }
    .prog-tabs { margin-left: 0; }
  }

  /* ---------- 部署管理：状态卡 + 动作块 + 任务日志 ---------- */
  .deploy-action-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .deploy-action {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-2);
  }
  .deploy-action--wide { grid-column: 1 / -1; }
  .deploy-action .t { color: var(--text-1); font-size: var(--fs-12); font-weight: 600; }
  .deploy-action p {
    margin: 0;
    min-height: 30px;
    color: var(--text-3);
    font-size: var(--fs-10);
    line-height: 1.5;
  }
  .deploy-action-buttons { justify-content: flex-start; }
  .deploy-advanced {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  .deploy-advanced summary {
    cursor: pointer;
    color: var(--text-2);
    font-size: var(--fs-11);
  }
  .deploy-advanced summary:hover { color: var(--text-1); }
  .deploy-agent-box { display: grid; gap: 6px; margin-top: 12px; }
  .deploy-cmd { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .deploy-cmd code,
  .deploy-inline-cmd {
    padding: 2px 6px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-3);
    color: var(--text-1);
    font-family: var(--admin-mono);
    font-size: var(--fs-10);
    overflow-wrap: anywhere;
  }
  .deploy-inline-cmd { display: inline-block; }
  .deploy-cmd-block {
    margin: 8px 0 12px;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-2);
    color: var(--text-2);
    font-family: var(--admin-mono);
    font-size: var(--fs-10);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .deploy-log {
    max-height: 320px;
    overflow: auto;
    margin: 10px 0 0;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-ctl);
    background: var(--surface-2);
    color: var(--text-2);
    font-family: var(--admin-mono);
    font-size: var(--fs-10);
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .deploy-log--modal { max-height: 58vh; margin-top: 8px; }
  .deploy-job-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    color: var(--text-2);
    font-size: var(--fs-11);
  }
  .deploy-ref { padding: 0; }
  .deploy-ref summary {
    padding: 10px 13px;
    cursor: pointer;
    color: var(--text-1);
    font-size: var(--fs-12);
    font-weight: 600;
  }
  .deploy-ref summary:hover { background: var(--hover); }
  .deploy-ref[open] summary { border-bottom: 1px solid var(--line); }
  .deploy-ref .card-body { padding-top: 8px; }

  /* ============================================================
   * 八、响应式（11.1 三档：1100 / 640 / 380）
   * ============================================================ */
  @media (max-width: 1100px) {
    .shell {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    .side {
      flex-direction: row;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      overflow-x: auto;
    }
    .side .brand {
      flex: none;
      padding: 0 10px 0 0;
      margin-right: 2px;
      border-bottom: 0;
      border-right: 1px solid var(--line);
    }
    .side .brand-text { display: none; }
    .nav { display: flex; gap: 2px; }
    .nav-item { min-height: 32px; padding: 6px 10px; white-space: nowrap; }
    .nav-item.active::before,
    .nav-item[aria-current='page']::before {
      left: 8px; right: 8px; top: auto; bottom: 0;
      width: auto; height: 2px; margin-top: 0;
    }
    .grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .form-grid .span-3 { grid-column: span 2; }
    .meter-strip { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .health-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .filters .span-2 { grid-column: span 2; }
  }

  @media (max-width: 640px) {
    .shell { padding: 0; gap: 0; }
    .side { border-radius: 0; border-left: 0; border-right: 0; border-top: 0; }
    .main { border: 0; border-radius: 0; }
    .topbar { height: 52px; padding: 0 14px; }
    .crumb { display: none; }
    .view { padding: 16px 14px 24px; }
    .statusbar { padding: 0 14px; gap: 10px; }
    .sb-hint { display: none; }
    .grid-4, .grid-2, .form-grid { grid-template-columns: minmax(0, 1fr); }
    .deploy-action-grid { grid-template-columns: minmax(0, 1fr); }
    .deploy-log { max-height: 240px; }
    .deploy-job-meta { gap: 6px; }
    .form-grid .span-2, .form-grid .span-3 { grid-column: span 1; }
    .meter-strip, .health-grid, .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .filters .span-2 { grid-column: span 2; }
    .tb-label { display: none; }
    .meta { gap: 4px; }
    .login-wrap { padding: 16px; }
  }

  @media (max-width: 380px) {
    .side .brand { padding-right: 8px; }
    .brand-mark { display: none; }
  }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: .01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: .01ms !important;
    }
  }
`
