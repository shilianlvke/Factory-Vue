import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

// esbuild is hoisted inside pnpm's virtual store in this repo
const esbuildPath = path.join(root, '../../node_modules/.pnpm/node_modules/esbuild/lib/main.js');
const { build } = await import(pathToFileURL(esbuildPath).href);
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));

const t0 = Date.now();

// ---- fonts (single variable file per family, inlined as base64) ----
const fontDefs = [
  { family: 'Archivo', file: 'assets/fonts/archivo-400.woff2', weight: '100 900' },
  { family: 'JetBrains Mono', file: 'assets/fonts/jetbrains-mono-400.woff2', weight: '100 800' },
];
const fontCss = fontDefs
  .map((f) => {
    const b64 = fs.readFileSync(path.join(root, f.file)).toString('base64');
    return `@font-face{font-family:'${f.family}';src:url(data:font/woff2;base64,${b64}) format('woff2');font-weight:${f.weight};font-style:normal;font-display:swap;}`;
  })
  .join('\n');

// ---- css ----
const cssFiles = ['src/styles/base.css', 'src/styles/components.css', 'src/styles/scenes.css'];
let css = cssFiles.filter(exists).map(read).join('\n\n');
css = `${fontCss}\n${css}`;

// ---- js ----
const result = await build({
  entryPoints: [path.join(root, 'src/js/main.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome110', 'edge110', 'safari16'],
  write: false,
  minify: false,
  legalComments: 'none',
  logLevel: 'warning',
});
let js = result.outputFiles[0].text;
js = js.replace(/<\/script/gi, '<\\/script');

// ---- assets ----
const logo = fs.readFileSync(path.join(root, '../../public/Logo.svg')).toString('base64');
const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#070a0f"/><circle cx="32" cy="32" r="12" fill="none" stroke="#e8a55c" stroke-width="2"/><ellipse cx="32" cy="32" rx="25" ry="9" fill="none" stroke="#d9e3ea" stroke-width="1.5" transform="rotate(-24 32 32)"/><circle cx="32" cy="32" r="4" fill="#e8a55c"/></svg>`;
const favicon = `data:image/svg+xml;base64,${Buffer.from(faviconSvg).toString('base64')}`;

const html = read('src/index.html')
  .replaceAll('__CSS__', () => css)
  .replaceAll('__JS__', () => js)
  .replaceAll('__LOGO__', () => `data:image/svg+xml;base64,${logo}`)
  .replaceAll('__FAVICON__', () => favicon);

const outFile = path.join(root, 'index.html');
fs.writeFileSync(outFile, html);
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`built ${outFile}`);
console.log(`html ${kb(Buffer.byteLength(html))} · js ${kb(Buffer.byteLength(js))} · css ${kb(Buffer.byteLength(css))} · ${Date.now() - t0}ms`);
