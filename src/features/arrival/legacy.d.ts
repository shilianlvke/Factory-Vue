declare module '*/legacy/js/ui/app.js' {
  export function startArrival(root: ShadowRoot, bridge: unknown): Promise<void>
  export function stopArrival(): void
}

declare module '*/legacy/js/ui/components.js' {
  export function sigilDataUrl(value: string, size?: number): string
}
