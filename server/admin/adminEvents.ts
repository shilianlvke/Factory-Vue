/**
 * 后台事件总线
 *
 * 后台需要"出事第一时间知道"：告警触发、高危操作、系统事件都汇到同一条流，
 * 由 `/api/events`（SSE）推给页面，替代 20 秒轮询。
 *
 * 约束：
 * - 只保留最近 200 条环形缓冲，进程内不落盘（历史事件走审计日志）；
 * - 订阅者上限受控，页面刷新失败不会让连接无限堆积；
 * - 不记录密码、令牌等敏感值，detail 由调用方保证脱敏。
 */

export type AdminEventLevel = 'info' | 'warn' | 'crit'
export type AdminEventKind = 'alert' | 'audit' | 'system'

export interface AdminEvent {
  id: string
  at: number
  kind: AdminEventKind
  level: AdminEventLevel
  title: string
  detail?: string
}

export interface AdminEventInput {
  kind: AdminEventKind
  level: AdminEventLevel
  title: string
  detail?: string
}

const MAX_EVENTS = 200
/** 同时打开的 SSE 连接上限：每个后台标签页一条，超出后拒绝 */
export const MAX_EVENT_SUBSCRIBERS = 8

export class AdminEventBus {
  private readonly events: AdminEvent[] = []
  private readonly subscribers = new Set<(event: AdminEvent) => void>()
  private seq = 0

  publish(input: AdminEventInput): AdminEvent {
    const event: AdminEvent = {
      id: `e_${Date.now().toString(36)}_${(++this.seq).toString(36)}`,
      at: Date.now(),
      kind: input.kind,
      level: input.level,
      title: input.title,
      detail: input.detail
    }
    this.events.push(event)
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS)
    for (const listener of this.subscribers) {
      try {
        listener(event)
      } catch {
        // 单个订阅者异常不影响其它连接
      }
    }
    return event
  }

  /** 最近的事件，按时间倒序 */
  recent(limit = 60): AdminEvent[] {
    const size = Math.max(1, Math.min(limit, MAX_EVENTS))
    return this.events.slice(-size).reverse()
  }

  subscribe(listener: (event: AdminEvent) => void): () => void {
    this.subscribers.add(listener)
    return () => this.subscribers.delete(listener)
  }

  subscriberCount(): number {
    return this.subscribers.size
  }
}

/** 高危操作：需要即时提醒的审计类型前缀 */
const HIGH_RISK_AUDIT_TYPES = [
  'admin.save_delete',
  'admin.save_reset',
  'admin.save_restore',
  'admin.save_import',
  'admin.save_migrate',
  'admin.account_delete',
  'admin.account_merge',
  'admin.account_disable',
  'admin.account_reset_password',
  'admin.device_unbind',
  'admin.mod_rollback',
  'admin.mod_enable',
  'admin.mod_upload',
  'admin.deploy.deploy',
  'admin.deploy.update',
  'admin.deploy.stop',
  'admin.deploy.restart',
  'admin.deploy.clear',
  'admin.deploy.git_reset',
  'admin.progression.catalog.publish',
  'admin.progression.catalog.rollback',
  'admin.progression.quest.purge',
  'admin.progression.achievement.purge',
  'admin.progression.baseline.restore',
  'admin.progression.backup.restore',
  'admin.password_change'
] as const

export const isHighRiskAuditType = (type: string): boolean =>
  (HIGH_RISK_AUDIT_TYPES as readonly string[]).includes(type)

/** 高危操作的中文短名，用于事件流标题 */
export const HIGH_RISK_LABELS: Record<string, string> = {
  'admin.save_delete': '删除存档',
  'admin.save_reset': '重置存档',
  'admin.save_restore': '恢复备份',
  'admin.save_import': '导入存档',
  'admin.save_migrate': '迁移存档',
  'admin.account_delete': '注销账号',
  'admin.account_merge': '合并账号',
  'admin.account_disable': '禁用账号',
  'admin.account_reset_password': '重置密码',
  'admin.device_unbind': '解绑设备',
  'admin.mod_rollback': '模组回滚',
  'admin.mod_enable': '启用模组',
  'admin.mod_upload': '上传模组',
  'admin.deploy.deploy': '部署服务',
  'admin.deploy.update': '更新部署',
  'admin.deploy.stop': '停止服务',
  'admin.deploy.restart': '重启服务',
  'admin.deploy.clear': '清空存档并部署',
  'admin.deploy.git_reset': '强制同步仓库',
  'admin.progression.catalog.publish': '发布进度 Catalog',
  'admin.progression.catalog.rollback': '回滚进度 Catalog',
  'admin.progression.quest.purge': '物理清除任务',
  'admin.progression.achievement.purge': '物理清除成就',
  'admin.progression.baseline.restore': '恢复原版进度基线',
  'admin.progression.backup.restore': '恢复进度备份',
  'admin.password_change': '修改后台密码'
}
