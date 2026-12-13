/**
 * HTTP 健壮性冒烟测试（R1 / A1）
 *
 * 验证：
 * 1. 畸形百分号编码、超长路径、NUL 字节、目录穿越都只返回 4xx，不抛出进程级异常；
 * 2. 缺失静态文件与 SPA 回退行为不变；
 * 3. 连续 100 次畸形请求后，游戏服务仍能响应 /health 与 /api/info。
 *
 * 运行：pnpm smoke:http
 */
import './node-shims'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from '../server/app'
import type { RunningServer } from '../server/app'
import { createStaticHandler } from '../server/http'

const fail = (message: string): never => {
  console.error(`❌ ${message}`)
  process.exit(1)
}

const assert = (condition: unknown, message: string): void => {
  if (!condition) fail(message)
}

/** 用原始 socket 发送请求，绕过 Node 客户端对非法 URL 的预校验 */
const rawRequest = (port: number, target: string): Promise<{ status: number; body: string }> =>
  new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`)
    })
    let data = ''
    socket.setEncoding('utf8')
    socket.on('data', chunk => {
      data += chunk
    })
    socket.on('end', () => {
      const match = data.match(/^HTTP\/1\.1 (\d{3})/)
      resolve({ status: match ? Number(match[1]) : 0, body: data })
    })
    socket.on('error', reject)
    socket.setTimeout(5000, () => {
      socket.destroy()
      reject(new Error(`请求超时：${target.slice(0, 40)}`))
    })
  })

const listen = (
  handler: ReturnType<typeof createStaticHandler>
): Promise<{ port: number; close: () => Promise<void> }> =>
  new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      try {
        handler(req, res)
      } catch (error) {
        console.error('[test] 静态处理器抛出异常', error)
        if (!res.headersSent) {
          res.statusCode = 500
          res.end('error')
        } else {
          res.destroy()
        }
      }
    })
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      resolve({
        port,
        close: () => new Promise<void>(resolveClose => server.close(() => resolveClose()))
      })
    })
  })

const main = async (): Promise<void> => {
  const root = mkdtempSync(join(tmpdir(), 'factory-http-'))
  const goodDir = join(root, 'good')
  const emptyDir = join(root, 'empty')
  const dataDir = join(root, 'data')
  mkdirSync(goodDir, { recursive: true })
  mkdirSync(emptyDir, { recursive: true })
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(join(goodDir, 'index.html'), '<!doctype html><title>index</title>', 'utf8')
  writeFileSync(join(goodDir, 'asset.txt'), 'static-ok', 'utf8')

  const good = await listen(createStaticHandler(goodDir))
  const empty = await listen(createStaticHandler(emptyDir))
  let running: RunningServer | null = null

  try {
    // 1) 畸形请求：必须返回 4xx，不能崩溃
    const malformed: Array<{ target: string; expect: number[] }> = [
      { target: '/%', expect: [400] },
      { target: '/%E0%A4%A', expect: [400] },
      { target: '/%ZZ', expect: [400] },
      { target: '/%00', expect: [400, 403] },
      { target: `/${'a'.repeat(8000)}`, expect: [400, 414, 431] },
      { target: '/..%2f..%2fetc%2fpasswd', expect: [403] },
      { target: '/..%5c..%5cwindows%5csystem32', expect: [403] }
    ]
    for (const item of malformed) {
      const response = await rawRequest(good.port, item.target)
      assert(
        item.expect.includes(response.status),
        `畸形请求 ${item.target.slice(0, 24)} 返回 ${response.status}，期望 ${item.expect.join('/')}`
      )
    }
    console.log('[http] 畸形 URL 均返回 4xx，未抛出异常')

    // 2) 正常静态资源 / SPA 回退 / reset-sw 行为不变
    const asset = await rawRequest(good.port, '/asset.txt')
    assert(asset.status === 200 && asset.body.includes('static-ok'), '正常静态资源读取失败')
    const spa = await rawRequest(good.port, '/some/route')
    assert(spa.status === 200 && spa.body.includes('<title>index</title>'), 'SPA 回退失败')
    const reset = await rawRequest(good.port, '/reset-sw')
    assert(reset.status === 200 && reset.body.includes('重置中'), '/reset-sw 行为异常')

    // 3) 没有 index.html 时缺失文件返回 404，而不是异常或 200
    const missing = await rawRequest(empty.port, '/missing.js')
    assert(missing.status === 404, `缺失静态文件返回 ${missing.status}，期望 404`)
    console.log('[http] 静态资源、SPA 回退与 /reset-sw 行为不变')

    // 4) 真实游戏服务：连续 100 次畸形请求后仍存活
    running = await startServer({
  requireEmailVerification: false,
      port: 0,
      host: '127.0.0.1',
      staticDir: goodDir,
      dataDir,
      tickMs: 3_600_000,
      autosaveMs: 3_600_000
    })
    const base = `http://127.0.0.1:${running.port}`
    for (let i = 0; i < 100; i += 1) {
      const targets = ['/%', '/%E0%A4%A', '/%ZZ', '/..%2f..%2f']
      const response = await rawRequest(running.port, targets[i % targets.length]!)
      assert(response.status >= 400 && response.status < 600, `第 ${i + 1} 次畸形请求返回 ${response.status}`)
    }
    const health = (await (await fetch(`${base}/health`)).json()) as { ok?: boolean }
    assert(health.ok === true, '连续畸形请求后 /health 不可用')
    const info = (await (await fetch(`${base}/api/info`)).json()) as { protocolVersion?: number }
    assert(typeof info.protocolVersion === 'number', '连续畸形请求后 /api/info 不可用')
    console.log('[http] 连续 100 次畸形请求后游戏服务仍存活')
  } finally {
    if (running) await running.close()
    await good.close()
    await empty.close()
    rmSync(root, { recursive: true, force: true })
  }

  console.log('✅ HTTP 健壮性冒烟测试通过')
}

main().catch(error => {
  console.error('[http] 冒烟测试失败', error)
  process.exit(1)
})
