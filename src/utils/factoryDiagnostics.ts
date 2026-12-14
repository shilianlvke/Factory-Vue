declare global {
  interface Window {
    factoryDiagnostics?: {
      record(event: string, detail?: string): void
      suspect(label: string, detail: string): void
      report(): string
      show(): void
      watch(stage: string): void
      done(): void
      mounted(): void
      failure(stage: string): void
    }
  }
}

/** 共享模块在浏览器和 Node 中都可能运行。 */
export const getFactoryDiagnostics = () => globalThis.window?.factoryDiagnostics
