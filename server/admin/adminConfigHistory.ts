/**
 * 联机配置版本历史
 *
 * 每次写入（保存或回滚）落一条完整快照，用于"改错了快速复原"。
 * 只保留最近 60 条：配置项少、体积小，但没必要留一年前的倍速。
 *
 * 与审计日志的分工：审计记录"谁在什么时候改了什么字段"，这里保存"当时完整的值"。
 * 两者都只追加，不允许删改历史版本。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { OnlineConfig } from '../config'

export interface ConfigVersion {
  id: string
  at: number
  actor: string
  note?: string
  /** 完整快照：回滚直接用它覆盖 */
  config: OnlineConfig
  changed: string[]
  restartRequired: string[]
}

export type ConfigVersionSummary = Omit<ConfigVersion, 'config'>

const MAX_VERSIONS = 60

export const configHistoryFile = (dataDir: string): string => join(dataDir, 'admin-config-history.json')

const toSummary = (version: ConfigVersion): ConfigVersionSummary => ({
  id: version.id,
  at: version.at,
  actor: version.actor,
  note: version.note,
  changed: version.changed,
  restartRequired: version.restartRequired
})

export class ConfigHistory {
  private readonly file: string
  private versions: ConfigVersion[] = []
  private seq = 0

  constructor(dataDir: string) {
    this.file = configHistoryFile(dataDir)
    this.versions = this.read()
  }

  private read(): ConfigVersion[] {
    if (!existsSync(this.file)) return []
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as unknown
      const raw = Array.isArray(parsed) ? parsed : (parsed as { versions?: unknown })?.versions
      if (!Array.isArray(raw)) return []
      return raw.filter((item): item is ConfigVersion => Boolean(item) && typeof item === 'object').slice(-MAX_VERSIONS)
    } catch {
      return []
    }
  }

  private persist(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify({ versions: this.versions }, null, 2), 'utf8')
      renameSync(tmp, this.file)
    } catch (error) {
      console.error('[admin] 写入配置版本历史失败', error)
    }
  }

  /** 追加一个版本；`changed` 为空时返回 null（没有变化就不占版本号） */
  record(input: {
    actor: string
    config: OnlineConfig
    changed: string[]
    restartRequired: string[]
    note?: string
  }): ConfigVersion | null {
    if (input.changed.length === 0) return null
    const at = Date.now()
    const version: ConfigVersion = {
      id: `v_${at.toString(36)}_${(++this.seq).toString(36)}`,
      at,
      actor: input.actor,
      note: input.note,
      config: { ...input.config },
      changed: [...input.changed],
      restartRequired: [...input.restartRequired]
    }
    this.versions.push(version)
    if (this.versions.length > MAX_VERSIONS) this.versions.splice(0, this.versions.length - MAX_VERSIONS)
    this.persist()
    return version
  }

  /** 新版本在前 */
  list(limit = MAX_VERSIONS): ConfigVersionSummary[] {
    const size = Math.max(1, Math.min(limit, MAX_VERSIONS))
    return this.versions.slice(-size).reverse().map(toSummary)
  }

  get(id: string): ConfigVersion | null {
    return this.versions.find(version => version.id === id) ?? null
  }

  latest(): ConfigVersionSummary | null {
    const last = this.versions[this.versions.length - 1]
    return last ? toSummary(last) : null
  }

  count(): number {
    return this.versions.length
  }
}
