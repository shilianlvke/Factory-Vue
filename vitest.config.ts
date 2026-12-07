import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'coverage',
      include: ['src/core/version.ts', 'src/core/commands.ts', 'src/content/runtime.ts', 'src/plugins/trust.ts', 'server/accounts.ts'],
      exclude: ['**/*.d.ts']
    }
  }
})
