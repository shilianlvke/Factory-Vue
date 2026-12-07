import { createServer, type Server } from 'node:http'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createStaticHandler, sendJson } from '../../server/http'

const servers: Server[] = []
const dirs: string[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve()))))
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

const listen = async (handler: Parameters<typeof createServer>[1]): Promise<string> => {
  const server = createServer(handler)
  servers.push(server)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return `http://127.0.0.1:${port}`
}

describe('static security headers', () => {
  it('HTML 带 CSP 与基础安全头，静态资源带 nosniff', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'factory-http-'))
    dirs.push(dir)
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="app"></div>')
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)')
    const base = await listen(createStaticHandler(dir))

    const html = await fetch(`${base}/`)
    expect(html.status).toBe(200)
    expect(html.headers.get('x-content-type-options')).toBe('nosniff')
    expect(html.headers.get('referrer-policy')).toBe('no-referrer')
    expect(html.headers.get('x-frame-options')).toBe('DENY')
    expect(html.headers.get('content-security-policy')).toContain("default-src 'self'")

    const asset = await fetch(`${base}/assets/app.js`)
    expect(asset.status).toBe(200)
    expect(asset.headers.get('x-content-type-options')).toBe('nosniff')
    expect(asset.headers.get('content-security-policy')).toBeNull()

    const fallback = await fetch(`${base}/missing-route`)
    expect(fallback.status).toBe(200)
    expect(fallback.headers.get('content-security-policy')).toContain("object-src 'none'")
  })

  it('JSON 响应带基础安全头但不带 CSP', async () => {
    const base = await listen((_req, res) => sendJson(res, 200, { ok: true }))
    const response = await fetch(`${base}/api/info`)
    expect(response.status).toBe(200)
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-security-policy')).toBeNull()
    await expect(response.json()).resolves.toEqual({ ok: true })
  })
})
