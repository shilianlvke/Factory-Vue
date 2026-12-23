import { afterCommit } from './db/operations'
/**
 * 静态资源服务：托管构建产物（docs/），并支持 SPA 回退
 *
 * 安全约束：
 * - 任何畸形 URL（非法百分号编码、超长路径、NUL 字节）都只返回 4xx，不向调用方抛异常；
 * - 文件读取失败（不存在 / 权限 / 竞态删除）不会让 Node 进程退出；
 * - 目录穿越仍然由 resolve 后的前缀校验拦截。
 */
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
}

/** 路径长度上限：超过后直接 414，避免为异常请求做无意义的文件系统操作 */
const MAX_PATH_LENGTH = 4096

/**
 * 游戏页面 CSP。
 *
 * 插件 iframe 使用 srcdoc + 内联脚本（iframe 自身还有更严格的 CSP），
 * 因此 script-src 需要允许内联；WASM 插件需要 wasm-unsafe-eval。
 * 仍禁止 object/base/form 注入，并限制外连与 worker 来源。
 */
export const GAME_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self' ws: wss: https:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: data:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ')

/** 基础安全响应头；HTML 额外加 CSP。 */
export const applySecurityHeaders = (res: ServerResponse, options: { html?: boolean } = {}): void => {
  if (res.headersSent) return
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (options.html) res.setHeader('Content-Security-Policy', GAME_CSP)
}

const sendText = (res: ServerResponse, status: number, body: string): void => {
  if (res.headersSent) {
    res.destroy()
    return
  }
  applySecurityHeaders(res)
  res.statusCode = status
  res.setHeader('Content-Type', 'text/plain; charset=utf-8')
  res.end(body)
}

/** 构建一个静态文件处理函数（内部所有异常均在本地消化） */
export const createStaticHandler = (rootDir: string) => {
  const root = resolve(rootDir)

  return (req: IncomingMessage, res: ServerResponse): void => {
    applySecurityHeaders(res)
    let pathname: string
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      pathname = decodeURIComponent(url.pathname)
    } catch {
      // 非法百分号编码（/%、/%ZZ、/%E0%A4%A 等）与非法 URL 一律按坏请求处理
      sendText(res, 400, 'Bad Request')
      return
    }

    if (pathname.length > MAX_PATH_LENGTH) {
      sendText(res, 414, 'URI Too Long')
      return
    }

    // NUL 字节与其它控制字符不是合法文件路径；直接拒绝，避免落入 SPA 回退
    if (/[\u0000-\u001f]/.test(pathname)) {
      sendText(res, 400, 'Bad Request')
      return
    }

    // 文件系统对反斜杠的解释不同，统一在 SPA 回退之前拒绝。
    if (pathname.includes('\\')) {
      sendText(res, 403, 'Forbidden')
      return
    }

    // 逃生页：清掉 Service Worker 缓存并回到首页
    if (pathname === '/reset-sw') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(`<!doctype html><meta charset="utf-8"><title>reset</title>
<script>
(async () => {
  try { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))) } catch {}
  try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())) } catch {}
  location.replace('/')
})()
</script>重置中…`)
      return
    }

    if (pathname.endsWith('/')) pathname += 'index.html'

    // 去掉开头的斜杠，拼接后校验是否仍在 root 内（防目录穿越）
    let filePath: string
    try {
      const relative = pathname.replace(/^[/\\]+/, '')
      filePath = resolve(join(root, relative))
    } catch {
      // NUL 字节等非法路径在 resolve 阶段抛错；按坏请求处理
      sendText(res, 400, 'Bad Request')
      return
    }
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      res.statusCode = 403
      res.end('Forbidden')
      return
    }

    const serveFile = (target: string, status = 200): void => {
      let stat: ReturnType<typeof statSync>
      try {
        stat = statSync(target)
        if (!stat.isFile()) {
          sendText(res, 404, 'Not Found')
          return
        }
      } catch {
        // 文件不存在 / 权限不足 / 与 existsSync 之间被删除：按 404 处理
        sendText(res, 404, 'Not Found')
        return
      }
      res.statusCode = status
      const mime = MIME_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream'
      res.setHeader('Content-Type', mime)
      if (mime.startsWith('text/html')) applySecurityHeaders(res, { html: true })
      res.setHeader('Content-Length', String(stat.size))
      // 带 hash 的静态资源可以长缓存，HTML 不缓存
      if (extname(target) === '.html') {
        res.setHeader('Cache-Control', 'no-cache')
      } else if (target.includes(`${sep}assets${sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      }
      const stream = createReadStream(target)
      stream.on('error', error => {
        console.error(`[http] 静态文件读取失败：${target}`, error)
        if (res.headersSent) res.destroy()
        else sendText(res, 500, 'Internal Server Error')
      })
      res.on('close', () => {
        if (!stream.destroyed) stream.destroy()
      })
      stream.pipe(res)
    }

    if (existsSync(filePath)) {
      serveFile(filePath)
      return
    }

    // SPA 回退
    const indexFile = join(root, 'index.html')
    if (existsSync(indexFile)) {
      serveFile(indexFile, 200)
      return
    }

    res.statusCode = 404
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end('Not Found（请先执行 pnpm build 生成 docs/）')
  }
}

/** 输出 JSON 响应 */
export const sendJson = (res: ServerResponse, status: number, payload: unknown): void => {
  const body = JSON.stringify(payload)
  applySecurityHeaders(res)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Content-Length', Buffer.byteLength(body))
  afterCommit(() => res.end(body))
}
