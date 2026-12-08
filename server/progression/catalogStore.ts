import path from 'node:path'
import { rename } from 'node:fs/promises'
import {
  atomicWriteJson,
  cloneJson,
  ensureDir,
  listFiles,
  readJson,
  readJsonIfExists,
  removeFile,
  safeFileId,
  timestampId
} from './catalogPersistence'
import { buildBuiltinCatalog } from '@/config/progression/builtin'
import { catalogRevision, normalizeCatalog, questDefinitionHash, achievementDefinitionHash } from '@/logic/progression/catalog'
import type { CatalogFile, ProgressionCatalog } from '@/logic/progression/contracts'
import { validateCatalog, type ValidationResult } from './catalogValidation'

export type CatalogStatus = 'published' | 'draft'

export interface CatalogSummary {
  revision: string
  version: number
  quests: number
  achievements: number
  updatedAt: string
  note?: string
  actor?: string
}

export interface BackupSummary {
  id: string
  version: number
  revision: string
  reason: CatalogFile['reason']
  actor?: string
  note?: string
  createdAt: string
  size: number
  fromVersion?: number
}

export interface CatalogStoreEvent {
  type: 'bootstrap' | 'draft-saved' | 'published' | 'rollback' | 'restore' | 'baseline-restored' | 'corrupt-fallback'
  version: number
  revision: string
  actor?: string
  note?: string
}

export interface CatalogStoreOptions {
  dataDir: string
  now?: () => Date
  onEvent?: (event: CatalogStoreEvent) => void
  logger?: (message: string) => void
}

const MAX_BACKUPS = 60
const CATALOG_JSON_LIMIT = 5 * 1024 * 1024

const withoutRevision = (catalog: ProgressionCatalog): CatalogFile['catalog'] => {
  const clone = cloneJson(catalog) as unknown as Record<string, unknown>
  delete clone.revision
  delete clone.version
  return clone as unknown as CatalogFile['catalog']
}

const catalogFromFile = (file: CatalogFile): ProgressionCatalog => {
  if (!file || file.schemaVersion !== 1 || !file.catalog) throw new Error('catalog_file_invalid')
  const catalog = normalizeCatalog({ ...file.catalog, version: file.version } as Omit<ProgressionCatalog, 'revision'> & {
    revision?: string
  }, file.version)
  if (file.revision && file.revision !== catalog.revision) throw new Error('catalog_revision_mismatch')
  if (file.version !== catalog.version) throw new Error('catalog_version_mismatch')
  return catalog
}

const fileFor = (
  kind: CatalogFile['kind'],
  catalog: ProgressionCatalog,
  input: {
    version: number
    now: string
    createdAt?: string
    actor?: string
    note?: string
    reason?: CatalogFile['reason']
    fromVersion?: number
    backupId?: string
  }
): CatalogFile => {
  const normalized = normalizeCatalog(catalog, input.version)
  return {
    schemaVersion: 1,
    kind,
    revision: normalized.revision,
    version: normalized.version,
    createdAt: input.createdAt ?? input.now,
    updatedAt: input.now,
    actor: input.actor,
    note: input.note,
    reason: input.reason,
    fromVersion: input.fromVersion,
    backupId: input.backupId,
    size: Buffer.byteLength(JSON.stringify(normalized), 'utf8'),
    catalog: withoutRevision(normalized)
  }
}

export class CatalogStore {
  readonly root: string
  readonly publishedPath: string
  readonly draftPath: string
  readonly draftPrevPath: string
  readonly baselineDir: string
  readonly backupDir: string

  private published: ProgressionCatalog | null = null
  private draft: ProgressionCatalog | null = null
  private baseline: ProgressionCatalog | null = null
  private baselineFile: CatalogFile | null = null
  private readonly now: () => Date
  private readonly onEvent?: (event: CatalogStoreEvent) => void
  private readonly logger?: (message: string) => void
  private queue: Promise<unknown> = Promise.resolve()

  constructor(options: CatalogStoreOptions) {
    this.root = path.join(options.dataDir, 'progression')
    this.publishedPath = path.join(this.root, 'published.json')
    this.draftPath = path.join(this.root, 'draft.json')
    this.draftPrevPath = path.join(this.root, 'draft.prev.json')
    this.baselineDir = path.join(this.root, 'baseline')
    this.backupDir = path.join(this.root, 'backups')
    this.now = options.now ?? (() => new Date())
    this.onEvent = options.onEvent
    this.logger = options.logger
  }

  get publishedCatalog(): ProgressionCatalog {
    if (!this.published) throw new Error('catalog_not_initialized')
    return this.published
  }

  get draftCatalog(): ProgressionCatalog {
    if (!this.draft) throw new Error('catalog_not_initialized')
    return this.draft
  }

  get baselineCatalog(): ProgressionCatalog {
    if (!this.baseline) throw new Error('catalog_not_initialized')
    return this.baseline
  }

  summaryOf(status: CatalogStatus): CatalogSummary {
    const fileCatalog = status === 'published' ? this.published : this.draft
    if (!fileCatalog) throw new Error('catalog_not_initialized')
    return {
      revision: fileCatalog.revision,
      version: fileCatalog.version,
      quests: fileCatalog.quests.length,
      achievements: fileCatalog.achievements.length,
      updatedAt: status === 'published' ? this.publishedUpdatedAt : this.draftUpdatedAt,
      note: status === 'published' ? this.publishedNote : this.draftNote,
      actor: status === 'published' ? this.publishedActor : this.draftActor
    }
  }

  private publishedUpdatedAt = ''
  private draftUpdatedAt = ''
  private publishedNote?: string
  private draftNote?: string
  private publishedActor?: string
  private draftActor?: string

  private async withLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => undefined)
    return run
  }

  private emit(event: CatalogStoreEvent): void {
    try {
      this.onEvent?.(event)
    } catch {
      // 事件监听不能影响持久化结果
    }
  }

  private async readCatalogFile(file: string, expectedKind: CatalogFile['kind']): Promise<CatalogFile> {
    const parsed = await readJson<CatalogFile>(file)
    const catalog = catalogFromFile(parsed)
    if (parsed.kind !== expectedKind) throw new Error(`catalog_kind_mismatch:${parsed.kind}`)
    if ((parsed.catalog as { revision?: string }).revision !== undefined) throw new Error('catalog_embedded_revision_invalid')
    void catalog
    return parsed
  }

  private async quarantine(file: string): Promise<string> {
    const target = `${file}.corrupt-${timestampId(this.now())}`
    try {
      await rename(file, target)
    } catch {
      // 隔离失败保留原文件，仍然走内存回退
    }
    return target
  }

  private async loadBaseline(): Promise<void> {
    await ensureDir(this.baselineDir)
    const builtin = buildBuiltinCatalog()
    const hash = builtin.revision.slice(0, 12)
    const file = path.join(this.baselineDir, `builtin-${hash}.json`)
    let existing: CatalogFile | null = null
    try {
      existing = await readJsonIfExists<CatalogFile>(file)
    } catch {
      await this.quarantine(file)
    }
    if (existing) {
      try {
        this.baselineFile = existing
        this.baseline = catalogFromFile(existing)
        return
      } catch {
        await this.quarantine(file)
      }
    }
    const now = this.now().toISOString()
    const baselineFile = fileFor('baseline', builtin, {
      version: 1,
      now,
      actor: 'system',
      note: '原版内置 Catalog 自动基线'
    })
    await atomicWriteJson(file, baselineFile)
    this.baselineFile = baselineFile
    this.baseline = builtin
  }

  private async latestValidBackup(): Promise<CatalogFile | null> {
    const files = await listFiles(this.backupDir)
    for (const info of files) {
      try {
        return await this.readCatalogFile(path.join(this.backupDir, info.name), 'backup')
      } catch {
        continue
      }
    }
    return null
  }

  private async loadPublished(): Promise<void> {
    let existing: CatalogFile | null = null
    try {
      existing = await readJsonIfExists<CatalogFile>(this.publishedPath)
    } catch (error) {
      const quarantined = await this.quarantine(this.publishedPath)
      this.logger?.(`[progression] published.json 解析失败，已隔离到 ${quarantined}：${(error as Error).message}`)
    }
    if (existing) {
      try {
        const file = await this.readCatalogFile(this.publishedPath, 'published')
        this.published = catalogFromFile(file)
        this.publishedUpdatedAt = file.updatedAt
        this.publishedNote = file.note
        this.publishedActor = file.actor
        return
      } catch (error) {
        const quarantined = await this.quarantine(this.publishedPath)
        this.logger?.(`[progression] published.json 损坏，已隔离到 ${quarantined}：${(error as Error).message}`)
      }
    }
    const backup = await this.latestValidBackup()
    if (backup) {
      this.published = catalogFromFile(backup)
      this.publishedUpdatedAt = backup.updatedAt
      this.publishedNote = backup.note
      this.publishedActor = backup.actor
      await atomicWriteJson(this.publishedPath, fileFor('published', this.published, {
        version: this.published.version,
        now: this.now().toISOString(),
        actor: 'system',
        note: `从备份 ${backup.backupId ?? backup.createdAt} 恢复`
      }))
      this.emit({ type: 'corrupt-fallback', version: this.published.version, revision: this.published.revision })
      return
    }
    if (!this.baseline) throw new Error('baseline_missing')
    const now = this.now().toISOString()
    this.published = normalizeCatalog({ ...this.baseline, version: 1 }, 1)
    this.publishedUpdatedAt = now
    this.publishedNote = 'bootstrap'
    this.publishedActor = 'system'
    const file = fileFor('published', this.published, { version: 1, now, actor: 'system', note: 'bootstrap', reason: 'bootstrap' })
    await atomicWriteJson(this.publishedPath, file)
    await this.writeBackup(this.published, 'bootstrap', 'system', '首次启动从内置基线生成', 0)
    this.emit({ type: 'bootstrap', version: 1, revision: this.published.revision })
  }

  private async loadDraft(): Promise<void> {
    let existing: CatalogFile | null = null
    try {
      existing = await readJsonIfExists<CatalogFile>(this.draftPath)
    } catch {
      await this.quarantine(this.draftPath)
    }
    if (existing) {
      try {
        const file = await this.readCatalogFile(this.draftPath, 'draft')
        this.draft = catalogFromFile(file)
        this.draftUpdatedAt = file.updatedAt
        this.draftNote = file.note
        this.draftActor = file.actor
        return
      } catch {
        await this.quarantine(this.draftPath)
      }
    }
    const now = this.now().toISOString()
    this.draft = normalizeCatalog({ ...this.publishedCatalog }, this.publishedCatalog.version)
    this.draftUpdatedAt = now
    this.draftNote = '从已发布版本初始化草稿'
    this.draftActor = 'system'
    await atomicWriteJson(this.draftPath, fileFor('draft', this.draft, {
      version: this.draft.version,
      now,
      actor: 'system',
      note: this.draftNote
    }))
  }

  async init(): Promise<void> {
    await ensureDir(this.root)
    await ensureDir(this.backupDir)
    await this.loadBaseline()
    await this.loadPublished()
    await this.loadDraft()
  }

  private async writeBackup(
    catalog: ProgressionCatalog,
    reason: NonNullable<CatalogFile['reason']>,
    actor: string | undefined,
    note: string | undefined,
    fromVersion: number
  ): Promise<string> {
    const now = this.now()
    const stamp = timestampId(now)
    const base = `${stamp}-v${catalog.version}-${reason}-${Math.random().toString(36).slice(2, 6)}`
    const backupId = base
    const file = path.join(this.backupDir, `${safeFileId(base)}.json`)
    await atomicWriteJson(file, fileFor('backup', catalog, {
      version: catalog.version,
      now: now.toISOString(),
      actor,
      note,
      reason,
      fromVersion,
      backupId
    }))
    await this.pruneBackups()
    return backupId
  }

  private async pruneBackups(): Promise<void> {
    const files = await listFiles(this.backupDir)
    for (const info of files.slice(MAX_BACKUPS)) await removeFile(path.join(this.backupDir, info.name))
  }

  async listBackups(): Promise<BackupSummary[]> {
    const files = await listFiles(this.backupDir)
    const result: BackupSummary[] = []
    for (const info of files) {
      try {
        const file = await readJson<CatalogFile>(path.join(this.backupDir, info.name))
        const catalog = catalogFromFile(file)
        result.push({
          id: info.name.replace(/\.json$/, ''),
          version: file.version,
          revision: catalog.revision,
          reason: file.reason,
          actor: file.actor,
          note: file.note,
          createdAt: file.createdAt,
          size: info.size,
          fromVersion: file.fromVersion
        })
      } catch {
        // 损坏备份不出现在列表，不阻塞其它备份恢复
      }
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async readBackup(backupId: string): Promise<CatalogFile> {
    const id = safeFileId(backupId.replace(/\.json$/, ''))
    return this.readCatalogFile(path.join(this.backupDir, `${id}.json`), 'backup')
  }

  async getBaselineFile(): Promise<CatalogFile> {
    if (!this.baselineFile) throw new Error('baseline_missing')
    return cloneJson(this.baselineFile)
  }

  async saveDraft(catalog: ProgressionCatalog, actor: string, note?: string, expectedVersion?: number): Promise<CatalogSummary> {
    return this.withLock(async () => {
      const current = this.draftCatalog
      if (expectedVersion !== undefined && expectedVersion !== current.version) throw new Error('conflict')
      const validation = validateCatalog(catalog)
      if (!validation.ok) throw new Error(`catalog_invalid:${validation.issues.find(issue => issue.level === 'error')?.code}`)
      const nextVersion = current.version + 1
      const normalized = normalizeCatalog(catalog, nextVersion)
      const now = this.now().toISOString()
      if (Buffer.byteLength(JSON.stringify(normalized), 'utf8') > CATALOG_JSON_LIMIT) throw new Error('catalog_too_large')
      const previous = fileFor('draft', current, {
        version: current.version,
        now,
        actor: this.draftActor,
        note: this.draftNote
      })
      await atomicWriteJson(this.draftPrevPath, previous)
      const file = fileFor('draft', normalized, { version: nextVersion, now, actor, note })
      await atomicWriteJson(this.draftPath, file)
      this.draft = normalized
      this.draftUpdatedAt = now
      this.draftNote = note
      this.draftActor = actor
      this.emit({ type: 'draft-saved', version: normalized.version, revision: normalized.revision, actor, note })
      return this.summaryOf('draft')
    })
  }

  async publish(actor: string, note?: string, expectedVersion?: number): Promise<CatalogSummary> {
    return this.withLock(async () => {
      const published = this.publishedCatalog
      if (expectedVersion !== undefined && expectedVersion !== published.version) throw new Error('conflict')
      const draft = this.draftCatalog
      const validation = validateCatalog(draft)
      if (!validation.ok) throw new Error(`catalog_invalid:${validation.issues.find(issue => issue.level === 'error')?.code}`)
      const nextVersion = Math.max(published.version, draft.version) + 1
      const normalized = normalizeCatalog(draft, nextVersion)
      await this.writeBackup(published, 'publish', actor, note, published.version)
      const now = this.now().toISOString()
      await atomicWriteJson(this.publishedPath, fileFor('published', normalized, { version: nextVersion, now, actor, note }))
      this.published = normalized
      this.publishedUpdatedAt = now
      this.publishedNote = note
      this.publishedActor = actor
      this.draft = normalizeCatalog({ ...normalized }, nextVersion)
      this.draftUpdatedAt = now
      this.draftNote = note
      this.draftActor = actor
      await atomicWriteJson(this.draftPath, fileFor('draft', this.draft, { version: nextVersion, now, actor, note }))
      this.emit({ type: 'published', version: nextVersion, revision: normalized.revision, actor, note })
      return this.summaryOf('published')
    })
  }

  private async replacePublished(target: ProgressionCatalog, reason: CatalogFile['reason'], actor: string, note?: string): Promise<CatalogSummary> {
    const current = this.publishedCatalog
    await this.writeBackup(current, 'pre-restore', actor, note, current.version)
    const nextVersion = current.version + 1
    const normalized = normalizeCatalog(target, nextVersion)
    const now = this.now().toISOString()
    await atomicWriteJson(this.publishedPath, fileFor('published', normalized, {
      version: nextVersion,
      now,
      actor,
      note,
      reason,
      fromVersion: current.version
    }))
    this.published = normalized
    this.publishedUpdatedAt = now
    this.publishedNote = note
    this.publishedActor = actor
    this.draft = normalizeCatalog({ ...normalized }, nextVersion)
    this.draftUpdatedAt = now
    this.draftNote = note
    this.draftActor = actor
    await atomicWriteJson(this.draftPath, fileFor('draft', this.draft, { version: nextVersion, now, actor, note }))
    this.emit({ type: reason === 'rollback' ? 'rollback' : 'restore', version: nextVersion, revision: normalized.revision, actor, note })
    return this.summaryOf('published')
  }

  async rollback(version: number, actor: string, note?: string): Promise<CatalogSummary> {
    return this.withLock(async () => {
      const files = await listFiles(this.backupDir)
      let found: CatalogFile | null = null
      for (const info of files) {
        try {
          const file = await this.readCatalogFile(path.join(this.backupDir, info.name), 'backup')
          if (file.version === version) {
            found = file
            break
          }
        } catch {
          continue
        }
      }
      if (!found) throw new Error('backup_not_found')
      return this.replacePublished(catalogFromFile(found), 'rollback', actor, note)
    })
  }

  async restoreBackup(backupId: string, actor: string, note?: string): Promise<CatalogSummary> {
    return this.withLock(async () => {
      const file = await this.readBackup(backupId)
      return this.replacePublished(catalogFromFile(file), 'restore', actor, note)
    })
  }

  async restoreBaseline(scope: 'builtin-only' | 'full', actor: string, note?: string): Promise<CatalogSummary> {
    return this.withLock(async () => {
      const baseline = cloneJson(this.baselineCatalog)
      if (scope === 'builtin-only') {
        const current = this.publishedCatalog
        const adminQuests = current.quests.filter(quest => quest.source === 'admin')
        const adminAchievements = current.achievements.filter(achievement => achievement.source === 'admin')
        baseline.quests = [...baseline.quests, ...adminQuests]
        baseline.achievements = [...baseline.achievements, ...adminAchievements]
        for (const [id, entry] of Object.entries(current.retired.quests)) {
          if (adminQuests.some(quest => quest.id === id) || !baseline.quests.some(quest => quest.id === id)) baseline.retired.quests[id] = entry
        }
        for (const [id, entry] of Object.entries(current.retired.achievements)) {
          if (adminAchievements.some(achievement => achievement.id === id) || !baseline.achievements.some(achievement => achievement.id === id)) {
            baseline.retired.achievements[id] = entry
          }
        }
      }
      return this.replacePublished(baseline, 'restore', actor, note ?? `从原版基线恢复（${scope}）`)
    })
  }

  /** 重新计算定义哈希；后台保存前调用，保证 builtinHash 与内容一致 */
  refreshHashes(catalog: ProgressionCatalog): ProgressionCatalog {
    const next = cloneJson(catalog)
    next.quests = next.quests.map(quest => ({ ...quest, builtinHash: questDefinitionHash(quest) }))
    next.achievements = next.achievements.map(achievement => ({ ...achievement, builtinHash: achievementDefinitionHash(achievement) }))
    return normalizeCatalog(next, next.version)
  }

  validate(catalog: ProgressionCatalog): ValidationResult {
    return validateCatalog(catalog)
  }

  revisionOf(catalog: ProgressionCatalog): string {
    return catalogRevision(catalog)
  }
}
