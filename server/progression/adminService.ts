import { cloneJson } from './catalogPersistence'
import type { CatalogStore, BackupSummary, CatalogSummary } from './catalogStore'
import type { AdminDomainService } from '../admin/adminDomain'
import type { AchievementDefV2, CampaignQuestDef, ProgressionCatalog, RetiredEntry } from '@/logic/progression/contracts'
import { validateCatalog, type ValidationIssue } from './catalogValidation'
import { achievementDefinitionHash, questDefinitionHash } from '@/logic/progression/catalog'

export class AdminProgressionError extends Error {
  readonly status: number
  readonly issues?: ValidationIssue[]

  constructor(status: number, message: string, issues?: ValidationIssue[]) {
    super(message)
    this.status = status
    this.issues = issues
  }
}

export interface ProgressionAdminOptions {
  store: CatalogStore
  domain: AdminDomainService
  onPublish?: (catalog: ProgressionCatalog) => void
  onRollback?: (catalog: ProgressionCatalog) => void
  now?: () => Date
}

export interface CatalogDiff {
  quests: Array<{ id: string; kind: 'added' | 'removed' | 'changed'; fields?: string[] }>
  achievements: Array<{ id: string; kind: 'added' | 'removed' | 'changed'; fields?: string[] }>
  affectedPlayers: Array<{ playerId: string; name: string; readyReset: string[]; skipped: string[] }>
}

const questFields: (keyof CampaignQuestDef)[] = [
  'chapter',
  'order',
  'name',
  'desc',
  'main',
  'sub',
  'reward',
  'enabled',
  'tags'
]

const achievementFields: (keyof AchievementDefV2)[] = ['name', 'desc', 'reward', 'rule', 'enabled', 'order', 'hidden']

const diffFields = <T extends Record<string, unknown>>(before: T, after: T, fields: (keyof T)[]): string[] =>
  fields.filter(field => JSON.stringify(before[field]) !== JSON.stringify(after[field])).map(String)

const truthyRefs = (account: { campaignClaimed?: string[]; campaignReady?: string[]; campaignAnchorId?: string }) => ({
  claimed: new Set(account.campaignClaimed ?? []),
  ready: new Set(account.campaignReady ?? []),
  anchor: account.campaignAnchorId
})

export class ProgressionAdminService {
  private readonly store: CatalogStore
  private readonly domain: AdminDomainService
  private readonly onPublish?: (catalog: ProgressionCatalog) => void
  private readonly onRollback?: (catalog: ProgressionCatalog) => void
  private readonly now: () => Date

  constructor(options: ProgressionAdminOptions) {
    this.store = options.store
    this.domain = options.domain
    this.onPublish = options.onPublish
    this.onRollback = options.onRollback
    this.now = options.now ?? (() => new Date())
  }

  summary(): { published: CatalogSummary; draft: CatalogSummary } {
    return { published: this.store.summaryOf('published'), draft: this.store.summaryOf('draft') }
  }

  getCatalog(status: 'published' | 'draft'): ProgressionCatalog {
    return cloneJson(status === 'published' ? this.store.publishedCatalog : this.store.draftCatalog)
  }

  listQuests(status: 'published' | 'draft', query: { search?: string; chapter?: number; source?: string; enabled?: string }): {
    quests: CampaignQuestDef[]
    chapters: ProgressionCatalog['chapters']
    total: number
    retired: Record<string, RetiredEntry>
  } {
    const catalog = this.getCatalog(status)
    const search = query.search?.trim().toLowerCase()
    const quests = catalog.quests
      .filter(quest => !query.chapter || quest.chapter === query.chapter)
      .filter(quest => !query.source || quest.source === query.source)
      .filter(quest => !query.enabled || String(quest.enabled) === query.enabled)
      .filter(quest => !search || quest.id.toLowerCase().includes(search) || quest.name.toLowerCase().includes(search))
      .sort((a, b) => a.chapter - b.chapter || a.order - b.order || a.id.localeCompare(b.id))
    return { quests, chapters: catalog.chapters, total: catalog.quests.length, retired: catalog.retired.quests }
  }

  getQuest(id: string, status: 'published' | 'draft'): CampaignQuestDef {
    const quest = this.getCatalog(status).quests.find(item => item.id === id)
    if (!quest) throw new AdminProgressionError(404, 'quest_not_found')
    return quest
  }

  listAchievements(status: 'published' | 'draft', query: { search?: string; source?: string; enabled?: string }): {
    achievements: AchievementDefV2[]
    retired: Record<string, RetiredEntry>
    total: number
  } {
    const catalog = this.getCatalog(status)
    const search = query.search?.trim().toLowerCase()
    const achievements = catalog.achievements
      .filter(item => !query.source || item.source === query.source)
      .filter(item => !query.enabled || String(item.enabled) === query.enabled)
      .filter(item => !search || item.id.toLowerCase().includes(search) || item.name.toLowerCase().includes(search))
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    return { achievements, retired: catalog.retired.achievements, total: catalog.achievements.length }
  }

  getAchievement(id: string, status: 'published' | 'draft'): AchievementDefV2 {
    const achievement = this.getCatalog(status).achievements.find(item => item.id === id)
    if (!achievement) throw new AdminProgressionError(404, 'achievement_not_found')
    return achievement
  }

  private async save(draft: ProgressionCatalog, actor: string, note?: string, expectedVersion?: number): Promise<CatalogSummary> {
    const refreshed = this.store.refreshHashes(draft)
    // 在进入存储层前校验，保留字段级 issues 给后台展示；存储层只负责落盘。
    const validation = validateCatalog(refreshed)
    if (!validation.ok) throw new AdminProgressionError(400, 'catalog_invalid', validation.issues)
    return this.store.saveDraft(refreshed, actor, note, expectedVersion)
  }

  private nextQuestOrder(catalog: ProgressionCatalog, chapter: number): number {
    return Math.max(0, ...catalog.quests.filter(quest => quest.chapter === chapter).map(quest => quest.order)) + 1
  }

  private nextAchievementOrder(catalog: ProgressionCatalog): number {
    return Math.max(0, ...catalog.achievements.map(item => item.order)) + 1
  }

  async createQuest(input: Partial<CampaignQuestDef>, actor: string, expectedVersion?: number): Promise<CatalogSummary> {
    const draft = this.getCatalog('draft')
    const id = typeof input.id === 'string' ? input.id.trim() : ''
    if (!id.startsWith('admin-')) throw new AdminProgressionError(400, 'admin_id_required')
    if (draft.quests.some(quest => quest.id === id) || draft.retired.quests[id]) throw new AdminProgressionError(409, 'quest_id_conflict')
    if (!input.chapter || !draft.chapters.some(chapter => chapter.number === input.chapter && chapter.enabled)) {
      throw new AdminProgressionError(400, 'chapter_invalid')
    }
    const now = this.now().toISOString()
    const quest: CampaignQuestDef = {
      id,
      chapter: input.chapter,
      order: input.order ?? this.nextQuestOrder(draft, input.chapter),
      name: input.name ?? id,
      desc: input.desc,
      main: input.main ?? { type: 'buildingTotal', amount: 1 },
      sub: input.sub ?? [],
      reward: input.reward ?? {},
      enabled: input.enabled !== false,
      source: 'admin',
      version: 1,
      createdAt: now,
      updatedAt: now,
      tags: input.tags
    }
    draft.quests.push(quest)
    return this.save(draft, actor, `新增任务 ${id}`, expectedVersion)
  }

  async updateQuest(id: string, patch: Partial<CampaignQuestDef>, actor: string, expectedVersion?: number, itemVersion?: number): Promise<CatalogSummary> {
    const draft = this.getCatalog('draft')
    const quest = draft.quests.find(item => item.id === id)
    if (!quest) throw new AdminProgressionError(404, 'quest_not_found')
    if (itemVersion !== undefined && quest.version !== itemVersion) throw new AdminProgressionError(409, 'quest_version_conflict')
    for (const field of questFields) {
      if (field in patch && patch[field] !== undefined) {
        ;(quest as unknown as Record<string, unknown>)[field] = patch[field]
      }
    }
    quest.version += 1
    quest.updatedAt = this.now().toISOString()
    quest.builtinHash = questDefinitionHash(quest)
    return this.save(draft, actor, `修改任务 ${id}`, expectedVersion)
  }

  private playerRefs(): Array<{ playerId: string; name: string; account: { campaignClaimed?: string[]; campaignReady?: string[]; achievements?: string[] } }> {
    return this.domain.listPlayers().map(player => ({
      playerId: player.id,
      name: player.name,
      account: player.factory
    }))
  }

  questRefs(id: string): { claimed: string[]; ready: string[] } {
    const claimed: string[] = []
    const ready: string[] = []
    for (const player of this.playerRefs()) {
      const refs = truthyRefs(player.account)
      if (refs.claimed.has(id)) claimed.push(player.playerId)
      if (refs.ready.has(id)) ready.push(player.playerId)
    }
    return { claimed, ready }
  }

  achievementRefs(id: string): string[] {
    return this.playerRefs().filter(player => (player.account.achievements ?? []).includes(id)).map(player => player.playerId)
  }

  async deleteQuest(id: string, mode: 'retire' | 'purge', actor: string, reason?: string, expectedVersion?: number): Promise<CatalogSummary> {
    const draft = this.getCatalog('draft')
    const quest = draft.quests.find(item => item.id === id)
    if (!quest) throw new AdminProgressionError(404, 'quest_not_found')
    const refs = this.questRefs(id)
    const hadPlayerRefs = refs.claimed.length > 0 || refs.ready.length > 0
    if (mode === 'purge') {
      if (quest.source !== 'admin') throw new AdminProgressionError(409, 'builtin_purge_forbidden')
      if (hadPlayerRefs) throw new AdminProgressionError(409, 'quest_has_player_refs', [{ path: 'id', code: 'refs_exist', message: `仍有 ${refs.claimed.length + refs.ready.length} 名玩家引用该任务`, level: 'error' }])
      draft.quests = draft.quests.filter(item => item.id !== id)
    } else {
      quest.enabled = false
      quest.version += 1
      quest.updatedAt = this.now().toISOString()
    }
    draft.retired.quests[id] = {
      retiredAt: this.now().toISOString(),
      retiredBy: actor,
      reason,
      mode,
      hadPlayerRefs
    }
    return this.save(draft, actor, `${mode === 'purge' ? '物理清除' : '退役'}任务 ${id}（引用 ${refs.claimed.length + refs.ready.length}）`, expectedVersion)
  }

  async restoreQuest(id: string, actor: string, expectedVersion?: number): Promise<CatalogSummary> {
    const draft = this.getCatalog('draft')
    const quest = draft.quests.find(item => item.id === id)
    const retired = draft.retired.quests[id]
    if (!quest && !retired) throw new AdminProgressionError(404, 'quest_not_found')
    delete draft.retired.quests[id]
    if (quest) {
      quest.enabled = false
      quest.version += 1
      quest.updatedAt = this.now().toISOString()
    }
    return this.save(draft, actor, `恢复任务 ${id}（默认禁用，需重新启用）`, expectedVersion)
  }

  async duplicateQuest(id: string, newId: string, actor: string, expectedVersion?: number): Promise<CatalogSummary> {
    const draft = this.getCatalog('draft')
    const source = draft.quests.find(item => item.id === id)
    if (!source) throw new AdminProgressionError(404, 'quest_not_found')
    if (!newId.startsWith('admin-') || draft.quests.some(item => item.id === newId) || draft.retired.quests[newId]) {
      throw new AdminProgressionError(409, 'quest_id_conflict')
    }
    const now = this.now().toISOString()
    draft.quests.push({
      ...cloneJson(source),
      id: newId,
      order: this.nextQuestOrder(draft, source.chapter),
      enabled: false,
      source: 'admin',
      version: 1,
      createdAt: now,
      updatedAt: now,
      tags: [...(source.tags ?? []), 'copy']
    })
    return this.save(draft, actor, `复制任务 ${id} → ${newId}`, expectedVersion)
  }

  async createAchievement(input: Partial<AchievementDefV2>, actor: string, expectedVersion?: number): Promise<CatalogSummary> {
    const draft = this.getCatalog('draft')
    const id = typeof input.id === 'string' ? input.id.trim() : ''
    if (!id.startsWith('admin-')) throw new AdminProgressionError(400, 'admin_id_required')
    if (draft.achievements.some(item => item.id === id) || draft.retired.achievements[id]) throw new AdminProgressionError(409, 'achievement_id_conflict')
    const now = this.now().toISOString()
    const achievement: AchievementDefV2 = {
      id,
      name: input.name ?? id,
      desc: input.desc ?? '',
      reward: input.reward ?? {},
      rule: input.rule ?? { kind: 'counter', key: 'launch.count', gte: 1 },
      enabled: input.enabled !== false,
      order: input.order ?? this.nextAchievementOrder(draft),
      hidden: input.hidden,
      source: 'admin',
      version: 1,
      createdAt: now,
      updatedAt: now
    }
    draft.achievements.push(achievement)
    return this.save(draft, actor, `新增成就 ${id}`, expectedVersion)
  }

  async updateAchievement(id: string, patch: Partial<AchievementDefV2>, actor: string, expectedVersion?: number, itemVersion?: number): Promise<CatalogSummary> {
    const draft = this.getCatalog('draft')
    const achievement = draft.achievements.find(item => item.id === id)
    if (!achievement) throw new AdminProgressionError(404, 'achievement_not_found')
    if (itemVersion !== undefined && achievement.version !== itemVersion) throw new AdminProgressionError(409, 'achievement_version_conflict')
    for (const field of achievementFields) {
      if (field in patch && patch[field] !== undefined) {
        ;(achievement as unknown as Record<string, unknown>)[field] = patch[field]
      }
    }
    achievement.version += 1
    achievement.updatedAt = this.now().toISOString()
    achievement.builtinHash = achievementDefinitionHash(achievement)
    return this.save(draft, actor, `修改成就 ${id}`, expectedVersion)
  }

  async deleteAchievement(id: string, mode: 'retire' | 'purge', actor: string, reason?: string, expectedVersion?: number): Promise<CatalogSummary> {
    const draft = this.getCatalog('draft')
    const achievement = draft.achievements.find(item => item.id === id)
    if (!achievement) throw new AdminProgressionError(404, 'achievement_not_found')
    const refs = this.achievementRefs(id)
    const hadPlayerRefs = refs.length > 0
    if (mode === 'purge') {
      if (achievement.source !== 'admin') throw new AdminProgressionError(409, 'builtin_purge_forbidden')
      if (hadPlayerRefs) throw new AdminProgressionError(409, 'achievement_has_player_refs', [{ path: 'id', code: 'refs_exist', message: `仍有 ${refs.length} 名玩家已解锁该成就`, level: 'error' }])
      draft.achievements = draft.achievements.filter(item => item.id !== id)
    } else {
      achievement.enabled = false
      achievement.version += 1
      achievement.updatedAt = this.now().toISOString()
    }
    draft.retired.achievements[id] = {
      retiredAt: this.now().toISOString(),
      retiredBy: actor,
      reason,
      mode,
      hadPlayerRefs
    }
    return this.save(draft, actor, `${mode === 'purge' ? '物理清除' : '退役'}成就 ${id}（引用 ${refs.length}）`, expectedVersion)
  }

  async restoreAchievement(id: string, actor: string, expectedVersion?: number): Promise<CatalogSummary> {
    const draft = this.getCatalog('draft')
    const achievement = draft.achievements.find(item => item.id === id)
    if (!achievement && !draft.retired.achievements[id]) throw new AdminProgressionError(404, 'achievement_not_found')
    delete draft.retired.achievements[id]
    if (achievement) {
      achievement.enabled = false
      achievement.version += 1
      achievement.updatedAt = this.now().toISOString()
    }
    return this.save(draft, actor, `恢复成就 ${id}（默认禁用，需重新启用）`, expectedVersion)
  }

  validateDraft(): { validation: ReturnType<typeof validateCatalog>; diff: CatalogDiff } {
    const draft = this.store.refreshHashes(this.getCatalog('draft'))
    const validation = validateCatalog(draft)
    const published = this.getCatalog('published')
    const quests: CatalogDiff['quests'] = []
    const achievements: CatalogDiff['achievements'] = []
    const publishedQuest = new Map(published.quests.map(quest => [quest.id, quest]))
    const draftQuest = new Map(draft.quests.map(quest => [quest.id, quest]))
    for (const quest of draft.quests) {
      const before = publishedQuest.get(quest.id)
      if (!before) quests.push({ id: quest.id, kind: 'added' })
      else {
        const fields = diffFields(before as unknown as Record<string, unknown>, quest as unknown as Record<string, unknown>, questFields)
        if (fields.length) quests.push({ id: quest.id, kind: 'changed', fields })
      }
    }
    for (const quest of published.quests) if (!draftQuest.has(quest.id)) quests.push({ id: quest.id, kind: 'removed' })
    const publishedAchievement = new Map(published.achievements.map(item => [item.id, item]))
    const draftAchievement = new Map(draft.achievements.map(item => [item.id, item]))
    for (const achievement of draft.achievements) {
      const before = publishedAchievement.get(achievement.id)
      if (!before) achievements.push({ id: achievement.id, kind: 'added' })
      else {
        const fields = diffFields(before as unknown as Record<string, unknown>, achievement as unknown as Record<string, unknown>, achievementFields)
        if (fields.length) achievements.push({ id: achievement.id, kind: 'changed', fields })
      }
    }
    for (const achievement of published.achievements) if (!draftAchievement.has(achievement.id)) achievements.push({ id: achievement.id, kind: 'removed' })
    const affectedPlayers: CatalogDiff['affectedPlayers'] = []
    for (const player of this.playerRefs()) {
      const refs = truthyRefs(player.account)
      const readyReset = [...refs.ready].filter(id => {
        const before = publishedQuest.get(id)
        const after = draftQuest.get(id)
        return before && after && questFields.some(field => field !== 'enabled' && JSON.stringify(before[field]) !== JSON.stringify(after[field]))
      })
      const skipped: string[] = []
      if (refs.anchor) {
        const anchorBefore = publishedQuest.get(refs.anchor)
        const anchorAfter = draftQuest.get(refs.anchor)
        const anchorChapter = anchorAfter?.chapter ?? anchorBefore?.chapter
        const anchorOrder = anchorAfter?.order ?? anchorBefore?.order
        if (anchorChapter !== undefined && anchorOrder !== undefined) {
          for (const quest of draft.quests) {
            if (refs.claimed.has(quest.id)) continue
            const beforeAnchor = quest.chapter < anchorChapter || (quest.chapter === anchorChapter && quest.order < anchorOrder)
            if (beforeAnchor && !refs.ready.has(quest.id)) skipped.push(quest.id)
          }
        }
      }
      if (readyReset.length || skipped.length) affectedPlayers.push({ playerId: player.playerId, name: player.name, readyReset, skipped })
    }
    return { validation, diff: { quests, achievements, affectedPlayers } }
  }

  async publish(actor: string, note?: string, expectedVersion?: number): Promise<CatalogSummary> {
    const validation = validateCatalog(this.store.refreshHashes(this.getCatalog('draft')))
    if (!validation.ok) throw new AdminProgressionError(400, 'catalog_invalid', validation.issues)
    const summary = await this.store.publish(actor, note, expectedVersion)
    this.onPublish?.(this.store.publishedCatalog)
    return summary
  }

  async rollback(version: number, actor: string, note?: string): Promise<CatalogSummary> {
    const summary = await this.store.rollback(version, actor, note)
    this.onRollback?.(this.store.publishedCatalog)
    return summary
  }

  async restoreBackup(backupId: string, actor: string, note?: string): Promise<CatalogSummary> {
    const summary = await this.store.restoreBackup(backupId, actor, note)
    this.onRollback?.(this.store.publishedCatalog)
    return summary
  }

  async restoreBaseline(scope: 'builtin-only' | 'full', actor: string, note?: string): Promise<CatalogSummary> {
    const summary = await this.store.restoreBaseline(scope, actor, note)
    this.onRollback?.(this.store.publishedCatalog)
    return summary
  }

  async importDraft(catalog: ProgressionCatalog, actor: string, note?: string, expectedVersion?: number): Promise<CatalogSummary> {
    const validation = validateCatalog(catalog)
    if (!validation.ok) throw new AdminProgressionError(400, 'catalog_invalid', validation.issues)
    return this.store.saveDraft(catalog, actor, note ?? '导入 JSON', expectedVersion)
  }

  listBackups(): Promise<BackupSummary[]> {
    return this.store.listBackups()
  }

  readBackup(id: string): Promise<unknown> {
    return this.store.readBackup(id)
  }

  getBaseline(): Promise<unknown> {
    return this.store.getBaselineFile()
  }

  async playerProgress(playerId: string): Promise<unknown> {
    const player = this.domain.getPlayer(playerId)
    if (!player) throw new AdminProgressionError(404, 'player_not_found')
    return {
      playerId,
      name: player.name,
      cycle: player.factory.cycle.cycle,
      catalogRevision: this.store.publishedCatalog.revision,
      campaign: {
        claimed: player.factory.campaignClaimed,
        ready: player.factory.campaignReady,
        readyHash: player.factory.campaignReadyHash,
        anchorId: player.factory.campaignAnchorId,
        anchorChapter: player.factory.campaignAnchorChapter,
        anchorOrder: player.factory.campaignAnchorOrder,
        skipped: player.factory.campaignSkipped
      },
      achievements: player.factory.achievements,
      stats: player.factory.achStats,
      progression: player.factory.progression
    }
  }
}
