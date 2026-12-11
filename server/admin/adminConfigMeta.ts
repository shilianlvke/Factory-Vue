/**
 * 后台配置字段元数据
 *
 * 一份描述同时服务三件事：后台表单渲染、变更预演的影响面、版本历史的 diff 展示。
 * 之前这三处的字段名、分组、提示各写一遍，加一个配置项要改三处；现在只有这里。
 *
 * `impact`：
 * - `hot`：写入即生效；
 * - `restart`：写入 data/server-config.json，下次启动生效。
 *
 * `affectsOnline` 只表示"改了会让在线玩家当场感知"，不表示危险等级。
 */
import type { OnlineConfig } from '../config'

export type ConfigFieldType = 'select' | 'number' | 'boolean' | 'text'
export type ConfigGroup = '账号与注册' | '世界与联机' | '存档与性能'

export interface ConfigFieldOption {
  value: string
  label: string
}

export interface ConfigFieldMeta {
  key: keyof OnlineConfig
  label: string
  group: ConfigGroup
  type: ConfigFieldType
  impact: 'hot' | 'restart'
  affectsOnline: boolean
  options?: ConfigFieldOption[]
  min?: number
  max?: number
  step?: number
  unit?: string
  placeholder?: string
  help?: string
}

/**
 * 表单字段。数组类配置（disabledMods / disabledPlugins）由"模组"页维护，
 * 不在此列表内，避免同一个值有两个可写入口。
 */
export const CONFIG_FIELDS: readonly ConfigFieldMeta[] = [
  {
    key: 'registrationMode',
    label: '注册模式',
    group: '账号与注册',
    type: 'select',
    impact: 'hot',
    affectsOnline: false,
    options: [
      { value: 'open', label: '开放注册' },
      { value: 'closed', label: '关闭注册' }
    ],
    help: '关闭后新设备无法建号，已登录玩家不受影响。'
  },
  {
    key: 'maxAccounts',
    label: '账号上限',
    group: '账号与注册',
    type: 'number',
    impact: 'hot',
    affectsOnline: false,
    min: 0,
    max: 100000,
    unit: '个',
    help: '0 表示不限。达到上限后注册会被拒绝。'
  },
  {
    key: 'maxDevicesPerAccount',
    label: '每账号设备上限',
    group: '账号与注册',
    type: 'number',
    impact: 'hot',
    affectsOnline: false,
    min: 1,
    max: 32,
    unit: '台',
    help: '超出时自动解绑最早的设备。'
  },
  {
    key: 'allowDeviceSelfUnbind',
    label: '允许玩家自行解绑设备',
    group: '账号与注册',
    type: 'boolean',
    impact: 'hot',
    affectsOnline: false,
    help: '需要密码校验；关闭后只能由后台解绑。'
  },
  {
    key: 'requireEmailVerification',
    label: '注册必须验证邮箱',
    group: '账号与注册',
    type: 'boolean',
    impact: 'hot',
    affectsOnline: false,
    help: '开启后新账号必须先通过邮箱验证码；老账号仍可登录，之后在账号页补验。邮件服务未配置时新注册会失败。'
  },
  {
    key: 'gameSpeed',
    label: '游戏倍速',
    group: '世界与联机',
    type: 'number',
    impact: 'hot',
    affectsOnline: true,
    min: 0.1,
    max: 100,
    step: 0.1,
    unit: '×',
    help: '即时作用于所有在线玩家；限时活动前后调整要留公告。'
  },
  {
    key: 'visibility',
    label: '世界可见性',
    group: '世界与联机',
    type: 'select',
    impact: 'hot',
    affectsOnline: true,
    options: [
      { value: 'public', label: 'public（推荐）' },
      { value: 'full', label: 'full（调试）' }
    ],
    help: 'full 会把完整世界状态下发给客户端，仅排障时短时使用。'
  },
  {
    key: 'locale',
    label: '默认语言',
    group: '世界与联机',
    type: 'select',
    impact: 'hot',
    affectsOnline: false,
    options: [
      { value: 'zh-CN', label: '简体中文' },
      { value: 'en-US', label: 'English' }
    ],
    help: '新玩家首次进入时使用的语言，已有玩家保持各自偏好。'
  },
  {
    key: 'commandRateLimit',
    label: '每秒命令上限',
    group: '世界与联机',
    type: 'number',
    impact: 'hot',
    affectsOnline: true,
    min: 1,
    max: 1000,
    unit: '条/秒',
    help: '按会话计；调低会让高频操作立刻被限流。'
  },
  {
    key: 'motd',
    label: '登录页公告',
    group: '世界与联机',
    type: 'text',
    impact: 'hot',
    affectsOnline: false,
    max: 200,
    placeholder: '例如：周六 20:00 重启维护',
    help: '显示在登录页联机面板，最多 200 字。'
  },
  {
    key: 'tickMs',
    label: 'Tick 间隔',
    group: '存档与性能',
    type: 'number',
    impact: 'restart',
    affectsOnline: false,
    min: 50,
    max: 60000,
    unit: 'ms',
    help: '改小提高模拟精度，同时放大 CPU 占用。'
  },
  {
    key: 'autosaveMs',
    label: '自动存档间隔',
    group: '存档与性能',
    type: 'number',
    impact: 'restart',
    affectsOnline: false,
    min: 1000,
    max: 3600000,
    unit: 'ms',
    help: '越短越安全，但落盘越频繁。'
  },
  {
    key: 'safeMode',
    label: '安全模式',
    group: '存档与性能',
    type: 'boolean',
    impact: 'restart',
    affectsOnline: false,
    help: '只加载纯数据插件，禁用全部 WASM 行为。'
  }
]

export const CONFIG_FIELD_MAP: Record<string, ConfigFieldMeta> = Object.fromEntries(
  CONFIG_FIELDS.map(field => [field.key, field])
)

export const CONFIG_GROUP_ORDER: readonly ConfigGroup[] = ['账号与注册', '世界与联机', '存档与性能']

/** 单字段影响面文案 */
export const impactText = (key: string): string => {
  const field = CONFIG_FIELD_MAP[key]
  if (!field) return '未知配置项'
  const base = field.impact === 'hot' ? '即时生效' : '需重启'
  return field.affectsOnline ? `${base} · 影响在线玩家` : base
}

export interface ConfigDiffRow {
  key: string
  label: string
  group: string
  before: unknown
  after: unknown
  impact: 'hot' | 'restart'
  affectsOnline: boolean
  /** 服务端会把提交值收敛到合法区间时，这里给出收敛后的值 */
  clamped?: unknown
}

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * 计算两份配置的差异。只比较 CONFIG_FIELDS 覆盖的字段：
 * 数组类字段（模组开关）由模组页负责，混进配置预演会把 diff 淹没。
 */
export const diffConfig = (
  before: Readonly<OnlineConfig>,
  after: Readonly<OnlineConfig>,
  submitted?: Readonly<Partial<OnlineConfig>>
): ConfigDiffRow[] => {
  const rows: ConfigDiffRow[] = []
  for (const field of CONFIG_FIELDS) {
    const from = before[field.key]
    const to = after[field.key]
    if (sameValue(from, to)) continue
    const row: ConfigDiffRow = {
      key: String(field.key),
      label: field.label,
      group: field.group,
      before: from,
      after: to,
      impact: field.impact,
      affectsOnline: field.affectsOnline
    }
    if (submitted) {
      const wanted = submitted[field.key]
      if (wanted !== undefined && !sameValue(wanted, to)) row.clamped = to
    }
    rows.push(row)
  }
  return rows
}
