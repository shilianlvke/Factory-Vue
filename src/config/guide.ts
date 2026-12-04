/**
 * 新手聚焦引导的步骤定义（唯一事实来源）。
 *
 * 约定：
 * - `route` 按 pathname 匹配；基地页签用 `tab` 描述，由 useGuide 负责切换。
 * - `target` / `mobileTarget` 使用 `data-tutorial` 锚点，避免依赖脆弱的 DOM 结构。
 * - 文案只放 i18n key，中文在 `locales/zh-CN.ts` 的 `guide.*` 下维护。
 */
export type GuidePlacement = 'top' | 'bottom' | 'left' | 'right' | 'dock' | 'center'

export type GuideTab = 'factory' | 'tech' | 'combat' | 'outpost' | 'market' | 'launch'

export interface GuideStep {
  id: string
  /** 需要停留的路由（pathname） */
  route?: string
  /** 基地页签（仅 /base 使用） */
  tab?: GuideTab
  /** 目标选择器；缺省表示居中卡片 */
  target?: string
  /** 移动端替代目标 */
  mobileTarget?: string
  placement?: GuidePlacement
  /** 高亮内边距，默认 8 */
  padding?: number
  /** 高亮圆角，默认 12 */
  radius?: number
  /** 是否允许点击高亮区（居中卡片恒为 false） */
  interactive?: boolean
  /** 进入该步前展开桌面侧栏（导航步骤用） */
  expandSidebar?: boolean
  titleKey: string
  contentKey: string
  tipKey?: string
  /** 最后一步的主按钮文案 key */
  primaryKey?: string
}

export const GUIDE_STEPS: GuideStep[] = [
  {
    id: 'welcome',
    placement: 'center',
    interactive: false,
    titleKey: 'guide.welcome.title',
    contentKey: 'guide.welcome.content'
  },
  {
    id: 'quest',
    route: '/overview',
    target: '[data-tutorial="overview-quest"]',
    placement: 'bottom',
    interactive: true,
    titleKey: 'guide.quest.title',
    contentKey: 'guide.quest.content',
    tipKey: 'guide.quest.tip'
  },
  {
    id: 'nav',
    route: '/overview',
    target: '[data-tutorial="navigation"]',
    mobileTarget: '[data-tutorial="mobile-menu"]',
    placement: 'right',
    interactive: true,
    expandSidebar: true,
    titleKey: 'guide.nav.title',
    contentKey: 'guide.nav.content'
  },
  {
    id: 'base-tabs',
    route: '/base',
    tab: 'factory',
    target: '[data-tutorial="base-tabs"]',
    placement: 'right',
    interactive: true,
    expandSidebar: true,
    titleKey: 'guide.baseTabs.title',
    contentKey: 'guide.baseTabs.content'
  },
  {
    id: 'canvas',
    route: '/base',
    tab: 'factory',
    target: '[data-tutorial="factory-canvas"]',
    placement: 'dock',
    padding: 0,
    radius: 8,
    interactive: true,
    titleKey: 'guide.canvas.title',
    contentKey: 'guide.canvas.content',
    tipKey: 'guide.canvas.tip'
  },
  {
    id: 'tools',
    route: '/base',
    tab: 'factory',
    target: '[data-tutorial="floating-tools"]',
    placement: 'left',
    interactive: true,
    titleKey: 'guide.tools.title',
    contentKey: 'guide.tools.content'
  },
  {
    id: 'finish',
    route: '/base',
    tab: 'factory',
    placement: 'center',
    interactive: false,
    titleKey: 'guide.finish.title',
    contentKey: 'guide.finish.content',
    primaryKey: 'guide.finish.primary'
  }
]
