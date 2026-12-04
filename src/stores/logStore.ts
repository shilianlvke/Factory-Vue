import { defineStore } from 'pinia'

export type LogLevel = 'info' | 'ok' | 'warn' | 'err'

export interface LogEntry {
  t: string
  lv: LogLevel
  msg: string
}

function nowTime(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const useLogStore = defineStore('log', {
  state: () => ({
    logs: [] as LogEntry[]
  }),
  actions: {
    log(level: LogLevel, msg: string) {
      this.logs.unshift({ t: nowTime(), lv: level, msg })
      if (this.logs.length > 90) this.logs.pop()
    },
    clear() {
      this.logs = []
    }
  }
})
