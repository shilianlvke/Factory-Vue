/** 服务端插件 Worker 单独打包；主入口与 Worker 必须同目录，便于 main.js 用 URL 定位。 */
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
  build: {
    ssr: path.resolve(root, 'server/pluginWorker.ts'),
    outDir: path.resolve(root, 'server-dist'),
    emptyOutDir: false,
    target: 'node20',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        entryFileNames: 'plugin-worker.js',
        format: 'es'
      }
    }
  }
})
