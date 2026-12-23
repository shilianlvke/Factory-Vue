/**
 * 服务端构建配置：把 server/ 打包成可在 Node 直接运行的 ESM 文件
 */
import { defineConfig } from 'vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

export default defineConfig({
  root,
  publicDir: false,
  resolve: {
    alias: { '@': path.resolve(root, 'src') }
  },
  // pg / ws / fflate / vue / nodemailer / maxmind 都是运行期依赖；vue 仅因运行时 Catalog 的 shallowRef 进入服务端。
  // 全部打进入口后运行阶段不再需要 node_modules / pnpm；任何运行期依赖都必须在此登记，
  // 否则容器内会 ERR_MODULE_NOT_FOUND。
  ssr: {
    noExternal: [
      'pg',
      'pg-pool',
      'pg-protocol',
      'pg-types',
      'pg-connection-string',
      'pgpass',
      'pg-cloudflare',
      'postgres-array',
      'postgres-bytea',
      'postgres-date',
      'postgres-interval',
      'split2',
      'xtend',
      'ws',
      'fflate',
      'vue',
      'nodemailer',
      'maxmind'
    ]
  },
  build: {
    ssr: path.resolve(root, 'server/main.ts'),
    outDir: path.resolve(root, 'server-dist'),
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        entryFileNames: 'main.js',
        chunkFileNames: 'chunks/[name]-[hash].js'
      }
    }
  }
})
