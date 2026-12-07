/** 后台管理页面样式；由 adminUi.ts 组合。 */
export const ADMIN_STYLES = String.raw`
  :root {
    --bg: #0c0f13;
    --panel: #12171d;
    --panel-2: #171d25;
    --line: #26303b;
    --line-strong: #344252;
    --text: #e6edf4;
    --muted: #8d9bab;
    --dim: #61707f;
    --accent: #e0793a;
    --accent-soft: rgba(224, 121, 58, .14);
    --ok: #63c58b;
    --warn: #e5b45c;
    --err: #ee7b7b;
    --radius: 10px;
    --mono: "JetBrains Mono", "Cascadia Code", Consolas, monospace;
    --ui: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0;
    background:
      radial-gradient(1200px 600px at 85% -10%, rgba(224,121,58,.10), transparent 60%),
      linear-gradient(180deg, #0c0f13, #0a0d11 70%);
    color: var(--text);
    font-family: var(--ui);
    font-size: 13px;
    line-height: 1.45;
    -webkit-font-smoothing: antialiased;
  }
  button, input, select { font: inherit; color: inherit; }
  button { cursor: pointer; }
  a { color: var(--accent); }
  .hidden { display: none !important; }

  /* ---------- login ---------- */
  .login-wrap {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px;
  }
  .login-card {
    width: min(380px, 100%);
    border: 1px solid var(--line);
    border-radius: 14px;
    background: linear-gradient(180deg, rgba(23,29,37,.96), rgba(15,20,26,.96));
    box-shadow: 0 30px 80px rgba(0,0,0,.45);
    padding: 28px;
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand-mark {
    width: 38px; height: 38px; flex: none;
    border-radius: 9px;
    display: grid; place-items: center;
    background: var(--accent-soft);
    border: 1px solid rgba(224,121,58,.5);
    color: var(--accent);
    font-family: var(--mono);
    font-size: 17px;
    font-weight: 700;
  }
  .brand h1 { margin: 0; font-size: 15px; letter-spacing: .08em; text-transform: uppercase; }
  .brand small { display: block; margin-top: 2px; color: var(--dim); font-size: 10px; letter-spacing: .14em; }
  .login-card p.hint { margin: 20px 0 18px; color: var(--muted); font-size: 12px; }
  .field { display: grid; gap: 6px; margin-bottom: 14px; }
  .field label { color: var(--muted); font-size: 11px; letter-spacing: .04em; }
  input[type=text], input[type=password], input[type=number], select {
    width: 100%;
    min-height: 36px;
    padding: 7px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 7px;
    background: #0e1319;
    color: var(--text);
    outline: none;
  }
  input:focus, select:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 32px;
    padding: 5px 12px;
    border: 1px solid var(--line-strong);
    border-radius: 7px;
    background: var(--panel-2);
    color: var(--text);
    white-space: nowrap;
  }
  .btn:hover { border-color: #4a5b6e; background: #1b232c; }
  .btn.primary { border-color: rgba(224,121,58,.65); background: var(--accent-soft); color: #ffb98c; }
  .btn.primary:hover { background: rgba(224,121,58,.22); }
  .btn.danger { border-color: rgba(238,123,123,.5); color: #ffb4b4; background: rgba(238,123,123,.08); }
  .btn.danger:hover { background: rgba(238,123,123,.16); }
  .btn.ghost { background: transparent; }
  .btn.sm { min-height: 26px; padding: 2px 8px; font-size: 11px; border-radius: 6px; }
  .btn[disabled] { opacity: .5; cursor: not-allowed; }
  .login-card .btn.primary { width: 100%; min-height: 38px; }
  .login-error { min-height: 18px; margin: 10px 0 0; color: var(--err); font-size: 12px; }

  /* ---------- shell ---------- */
  .shell { min-height: 100vh; display: grid; grid-template-columns: 210px minmax(0, 1fr); }
  .side {
    border-right: 1px solid var(--line);
    background: linear-gradient(180deg, rgba(18,23,29,.96), rgba(12,15,19,.96));
    padding: 18px 12px;
    display: flex; flex-direction: column; gap: 18px;
    position: sticky; top: 0; height: 100vh;
  }
  .side .brand h1 { font-size: 13px; }
  .side nav { display: grid; gap: 3px; }
  .nav-item {
    display: flex; align-items: center; gap: 9px;
    min-height: 34px; padding: 6px 9px;
    border: 0; border-radius: 7px;
    background: none; color: var(--muted);
    text-align: left;
  }
  .nav-item:hover { background: rgba(255,255,255,.04); color: var(--text); }
  .nav-item.active { background: var(--accent-soft); color: #ffb98c; }
  .nav-item .ico { width: 16px; text-align: center; font-family: var(--mono); font-size: 12px; }
  .side-foot { margin-top: auto; color: var(--dim); font-size: 10px; line-height: 1.6; }
  .side-foot b { display: block; color: var(--muted); font-weight: 500; }

  .main { min-width: 0; padding: 0 22px 32px; }
  .topbar {
    position: sticky; top: 0; z-index: 20;
    display: flex; align-items: center; gap: 12px;
    min-height: 58px;
    margin: 0 -22px 18px;
    padding: 0 22px;
    border-bottom: 1px solid var(--line);
    background: rgba(12,15,19,.86);
    backdrop-filter: blur(10px);
  }
  .topbar h2 { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: .02em; }
  .topbar .meta { margin-left: auto; display: flex; align-items: center; gap: 10px; color: var(--dim); font-size: 11px; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 3px rgba(99,197,139,.12); }
  .dot.warn { background: var(--warn); box-shadow: 0 0 0 3px rgba(229,180,92,.12); }

  .view { display: grid; gap: 14px; max-width: 1240px; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .card {
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: linear-gradient(180deg, rgba(23,29,37,.72), rgba(16,21,27,.72));
    min-width: 0;
  }
  .card-head { display: flex; align-items: center; gap: 10px; padding: 13px 15px; border-bottom: 1px solid var(--line); }
  .card-head h3 { margin: 0; font-size: 12px; font-weight: 600; letter-spacing: .05em; color: #cdd8e3; text-transform: uppercase; }
  .card-head .right { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .card-body { padding: 14px 15px; }
  .stat { padding: 14px 15px; }
  .stat .k { color: var(--dim); font-size: 10px; letter-spacing: .08em; text-transform: uppercase; }
  .stat .v { margin-top: 6px; font: 600 24px/1.1 var(--mono); }
  .stat .s { margin-top: 5px; color: var(--muted); font-size: 11px; }
  .stat.accent .v { color: var(--accent); }
  .stat.ok .v { color: var(--ok); }

  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 9px 12px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: middle; }
  th { color: var(--dim); font-size: 10px; font-weight: 500; letter-spacing: .07em; text-transform: uppercase; }
  td { font-size: 12px; }
  tr:last-child td { border-bottom: 0; }
  tbody tr:hover { background: rgba(255,255,255,.02); }
  .mono { font-family: var(--mono); font-size: 11px; }
  .muted { color: var(--muted); }
  .dim { color: var(--dim); }
  .nowrap { white-space: nowrap; }
  .badge {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 1px 6px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    color: var(--muted);
    font-size: 10px;
    white-space: nowrap;
  }
  .badge.ok { color: var(--ok); border-color: rgba(99,197,139,.35); background: rgba(99,197,139,.08); }
  .badge.warn { color: var(--warn); border-color: rgba(229,180,92,.35); background: rgba(229,180,92,.08); }
  .badge.err { color: var(--err); border-color: rgba(238,123,123,.35); background: rgba(238,123,123,.08); }
  .badge.accent { color: #ffb98c; border-color: rgba(224,121,58,.4); background: var(--accent-soft); }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }

  .form-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 16px; }
  .form-grid .span-2 { grid-column: span 2; }
  .form-grid .span-3 { grid-column: span 3; }
  .toggle { display: flex; align-items: center; gap: 9px; min-height: 36px; }
  .toggle input { width: 15px; height: 15px; accent-color: var(--accent); }
  .toggle span { color: var(--muted); font-size: 11px; }
  .form-note { margin: 8px 0 0; color: var(--dim); font-size: 11px; }
  .section-title { margin: 18px 0 8px; color: var(--dim); font-size: 10px; letter-spacing: .1em; text-transform: uppercase; }
  .save-bar {
    position: sticky; bottom: 0;
    display: flex; align-items: center; gap: 10px;
    margin-top: 14px;
    padding: 10px 0 2px;
    background: linear-gradient(180deg, transparent, rgba(12,15,19,.92) 30%);
  }
  .save-bar .state { color: var(--dim); font-size: 11px; }
  .save-bar .spacer { flex: 1; }

  .list { display: grid; gap: 8px; }
  .item {
    display: flex; align-items: flex-start; gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: rgba(255,255,255,.012);
  }
  .item .grow { flex: 1; min-width: 0; }
  .item .title { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-weight: 600; }
  .item .sub { margin-top: 3px; color: var(--dim); font-size: 11px; }
  .empty { padding: 22px 12px; color: var(--dim); text-align: center; font-size: 12px; }

  .modal-layer {
    position: fixed; inset: 0; z-index: 100;
    display: grid; place-items: center;
    padding: 20px;
    background: rgba(3,5,8,.68);
    backdrop-filter: blur(3px);
  }
  .modal {
    width: min(520px, 100%);
    max-height: min(80vh, 640px);
    overflow: auto;
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: #12171d;
    box-shadow: 0 30px 90px rgba(0,0,0,.55);
  }
  .modal-head { display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--line); }
  .modal-head h3 { margin: 0; font-size: 13px; }
  .modal-head .x { margin-left: auto; border: 0; background: none; color: var(--dim); font-size: 18px; line-height: 1; }
  .modal-body { padding: 16px; }
  .modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--line); }
  .warn-box {
    margin-top: 10px;
    border: 1px solid rgba(229,180,92,.3);
    border-radius: 8px;
    background: rgba(229,180,92,.07);
    padding: 9px 11px;
    color: #e9c98d;
    font-size: 11px;
    line-height: 1.55;
  }
  .danger-box {
    border-color: rgba(238,123,123,.35);
    background: rgba(238,123,123,.07);
    color: #ffb4b4;
  }

  .toast {
    position: fixed; right: 18px; bottom: 18px; z-index: 200;
    max-width: 360px;
    padding: 10px 13px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: #171d25;
    box-shadow: 0 16px 40px rgba(0,0,0,.4);
    font-size: 12px;
  }
  .toast.ok { border-color: rgba(99,197,139,.4); color: #b9eccb; }
  .toast.err { border-color: rgba(238,123,123,.4); color: #ffc0c0; }

  code { font-family: var(--mono); font-size: 11px; }
  .loading { padding: 24px; color: var(--dim); text-align: center; }

  @media (max-width: 980px) {
    .shell { grid-template-columns: 1fr; }
    .side { position: static; height: auto; flex-direction: row; align-items: center; overflow-x: auto; }
    .side nav { display: flex; gap: 4px; }
    .nav-item { white-space: nowrap; }
    .side-foot { display: none; }
    .main { padding: 0 14px 24px; }
    .topbar { margin: 0 -14px 14px; padding: 0 14px; }
    .grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .form-grid .span-3 { grid-column: span 2; }
  }
  @media (max-width: 640px) {
    .grid-4, .grid-2, .form-grid { grid-template-columns: 1fr; }
    .form-grid .span-2, .form-grid .span-3 { grid-column: span 1; }
    .topbar .meta { display: none; }
  }
`
