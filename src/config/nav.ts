import type { Component } from 'vue'
import {
  BookOpen,
  Boxes,
  Factory,
  FlaskConical,
  Globe2,
  Layers,
  LayoutDashboard,
  ListChecks,
  MessageCircle,
  Rocket,
  Store,
  Swords,
  Trophy
} from 'lucide-vue-next'

export interface ShellNavItem {
  path: string
  label: string
  icon: Component
  /** 目标基地子页；未设置时按普通路由处理 */
  tab?: string
}

export interface BaseTabItem {
  key: string
  label: string
  icon: Component
}

export const SHELL_NAV: ShellNavItem[] = [
  { path: '/overview', label: '总览', icon: LayoutDashboard },
  { path: '/base', tab: 'factory', label: '进入生产', icon: Factory },
  { path: '/base', tab: 'tech', label: '继续研究', icon: FlaskConical },
  { path: '/base', tab: 'combat', label: '前线', icon: Swords },
  { path: '/base', tab: 'market', label: '市场', icon: Store },
  { path: '/galaxy', label: '星图', icon: Globe2 },
  { path: '/templates', label: '模板库', icon: Layers }
]

export const BASE_TABS: BaseTabItem[] = [
  { key: 'factory', label: '生产', icon: Factory },
  { key: 'tech', label: '科技', icon: FlaskConical },
  { key: 'combat', label: '前线', icon: Swords },
  { key: 'outpost', label: '前哨', icon: Globe2 },
  { key: 'market', label: '市场', icon: Store },
  { key: 'launch', label: '发射', icon: Rocket }
]

export const TOOL_ITEMS: Array<{
  id: 'statistics' | 'equipment' | 'progress' | 'recipes' | 'chat'
  label: string
  icon: Component
  shortcut?: string
}> = [
  { id: 'statistics', label: '生产统计', icon: Boxes, shortcut: 'T' },
  { id: 'equipment', label: '工程服装备', icon: BookOpen },
  { id: 'progress', label: '进度', icon: ListChecks, shortcut: 'L' },
  { id: 'recipes', label: '配方图鉴', icon: Trophy, shortcut: 'R' },
  { id: 'chat', label: '星际通讯', icon: MessageCircle }
]

const ROUTE_TITLES: Record<string, string> = {
  '/': '启动台',
  '/overview': '总览',
  '/base': '基地',
  '/galaxy': '星图',
  '/templates': '模板库'
}

export function routeTitle(path: string): string {
  return ROUTE_TITLES[path] || '指挥终端'
}

export function baseTabLabel(tab: string | null): string {
  return BASE_TABS.find(item => item.key === tab)?.label || '生产'
}
