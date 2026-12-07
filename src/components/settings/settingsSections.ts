import type { Component } from 'vue'
import {
  Bell,
  Database,
  Gamepad2,
  Boxes,
  Image as ImageIcon,
  Info,
  Keyboard,
  Lightbulb,
  Monitor,
  Palette,
  Plug,
  ShieldCheck,
  UserRound
} from 'lucide-vue-next'

export type SettingsSectionId =
  | 'profile'
  | 'account'
  | 'appearance'
  | 'background'
  | 'display'
  | 'shortcuts'
  | 'notifications'
  | 'hints'
  | 'game'
  | 'mods'
  | 'data'
  | 'online'
  | 'about'

export interface SettingsSection {
  id: SettingsSectionId
  label: string
  hint: string
  group: string
  icon: Component
  keywords?: string
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    id: 'profile',
    label: '个人资料',
    hint: '本机身份、昵称、头像与简介；联机时保存到账号。',
    group: '账户',
    icon: UserRound,
    keywords: '个人 资料 账户 本机 身份 昵称 头像 简介 用户 id 创建时间'
  },
  {
    id: 'account',
    label: '账号管理',
    hint: '联机账号、设备绑定、密码与注销。',
    group: '账户',
    icon: ShieldCheck,
    keywords: '账号 账号管理 设备 绑定 解绑 密码 注销 安全 令牌 登录 换设备'
  },
  {
    id: 'appearance',
    label: '外观',
    hint: '主题、平台、强调色、材质与动效。',
    group: '个性化',
    icon: Palette,
    keywords:
      '主题 浅色 深色 自动 跟随系统 平台 windows macos 强调色 蓝色 青色 绿色 橙色 粉色 材质 不透明度 虚化 背景模糊 动效 动画'
  },
  {
    id: 'background',
    label: '背景',
    hint: '图片、纯色或幻灯片壁纸，以及背景模糊。',
    group: '个性化',
    icon: ImageIcon,
    keywords: '壁纸 背景 图片 照片 纯色 颜色 幻灯片 相册 适应模式 填充 平铺 模糊 最近使用'
  },
  {
    id: 'display',
    label: '显示',
    hint: '背景与材质的快捷入口。',
    group: '个性化',
    icon: Monitor,
    keywords: '显示 背景 材质 快捷入口 当前外观'
  },
  {
    id: 'shortcuts',
    label: '快捷键',
    hint: '生产操作与右下角工具的按键绑定。',
    group: '交互',
    icon: Keyboard,
    keywords: '快捷键 按键 绑定 生产 操作 面板 配方 进度 统计 居中 粘贴 清除'
  },
  {
    id: 'notifications',
    label: '通知',
    hint: '浏览器通知、页面内提示与通知类型。',
    group: '交互',
    icon: Bell,
    keywords: '通知 浏览器 权限 页面内 提示 类型 建筑 研究 解锁 聚焦'
  },
  {
    id: 'hints',
    label: '提示与引导',
    hint: '页面帮助提示与新手引导。',
    group: '交互',
    icon: Lightbulb,
    keywords: '提示 引导 新手 教程 重置 重播 帮助'
  },
  {
    id: 'game',
    label: '游戏设置',
    hint: '倍率、暂停、锈群袭击与供电优先级。',
    group: '游戏',
    icon: Gamepad2,
    keywords: '游戏 倍率 速度 暂停 恢复 锈群 袭击 间隔 供电 电力 优先级'
  },
  {
    id: 'mods',
    label: '内容包',
    hint: '导入、启停和删除数据型模组，查看内容哈希与加载顺序。',
    group: '游戏',
    icon: Boxes,
    keywords: '模组 内容包 mod 导入 zip json 启用 禁用 删除 物品 配方 建筑 科技 哈希 hash'
  },
  {
    id: 'data',
    label: '数据管理',
    hint: '导出、导入、云同步与清除存档。',
    group: '游戏',
    icon: Database,
    keywords: '数据 导出 导入 备份 json webdav 云同步 上传 下载 清除 存档'
  },
  {
    id: 'online',
    label: '联机',
    hint: '连接服务器，查看联机状态。',
    group: '游戏',
    icon: Plug,
    keywords: '联机 服务器 地址 名称 密码 连接 玩家 状态'
  },
  {
    id: 'about',
    label: '关于',
    hint: '版本信息、社区与隐私协议。',
    group: '关于',
    icon: Info,
    keywords: '关于 版本 技术栈 隐私 协议 github 仓库 qq 群'
  }
]

export function findSettingsSection(id: string): SettingsSection {
  return SETTINGS_SECTIONS.find(section => section.id === id) ?? SETTINGS_SECTIONS[0]!
}
