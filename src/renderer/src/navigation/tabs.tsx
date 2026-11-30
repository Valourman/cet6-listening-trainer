import type { CommandPaletteTabItem, ContentWidth } from '../components/layout'
import {
  BarChartIcon,
  BookOpenIcon,
  BookmarkIcon,
  ClockIcon,
  CompassIcon,
  FileTextIcon,
  HeadphonesIcon,
  PenLineIcon,
  TargetIcon
} from '../components/ui'

export type Tab =
  | 'library'
  | 'topic'
  | 'reading'
  | 'writing-translation'
  | 'mock-exam'
  | 'vocab'
  | 'wrongbook'
  | 'stats'
  | 'resources'

export const TABS: (CommandPaletteTabItem & { id: Tab })[] = [
  {
    id: 'library',
    label: '听力真题',
    group: '真题备考',
    shortcut: '1',
    keywords: 'library papers zhentiku tingli 真题库 真题 试卷 听力',
    icon: <HeadphonesIcon size="sm" />
  },
  {
    id: 'topic',
    label: '听力专项',
    group: '真题备考',
    shortcut: '2',
    keywords: 'topic drill zhuanxiang tingli 专项训练 主题 专项 听力',
    icon: <TargetIcon size="sm" />
  },
  {
    id: 'reading',
    label: '阅读理解',
    group: '真题备考',
    shortcut: '3',
    keywords: 'reading yuedu 阅读 选词 长篇匹配 仔细阅读',
    icon: <FileTextIcon size="sm" />
  },
  {
    id: 'writing-translation',
    label: '写作翻译',
    group: '真题备考',
    shortcut: '4',
    keywords: 'writing translation xiezuo fanyi 写作与翻译 写作 翻译',
    icon: <PenLineIcon size="sm" />
  },
  {
    id: 'mock-exam',
    label: '全真模考',
    group: '真题备考',
    shortcut: '5',
    keywords: 'mock exam mokao 全真 模考 710 整卷',
    icon: <ClockIcon size="sm" />
  },
  {
    id: 'vocab',
    label: '词汇中心',
    group: '巩固复盘',
    shortcut: '6',
    keywords: 'vocab vocabulary shengciben 生词 单词 词书 背诵 词汇',
    icon: <BookOpenIcon size="sm" />
  },
  {
    id: 'wrongbook',
    label: '错题本',
    group: '巩固复盘',
    shortcut: '7',
    keywords: 'wrongbook cuotiben 错题 错题本 复习 复盘',
    icon: <BookmarkIcon size="sm" />
  },
  {
    id: 'stats',
    label: '学习统计',
    group: '数据与工具',
    shortcut: '8',
    keywords: 'stats statistics tongji 统计 学习统计 图表 数据',
    icon: <BarChartIcon size="sm" />
  },
  {
    id: 'resources',
    label: '学习资源',
    group: '数据与工具',
    shortcut: '9',
    keywords: 'resources ziyuan 资源 学习',
    icon: <CompassIcon size="sm" />
  }
]

export const TAB_WIDTH: Record<Tab, ContentWidth> = {
  library: 'default',
  topic: 'default',
  reading: 'default',
  'writing-translation': 'narrow',
  'mock-exam': 'default',
  vocab: 'default',
  wrongbook: 'default',
  stats: 'default',
  resources: 'default'
}

export function isTabId(value: string): value is Tab {
  return TABS.some((t) => t.id === value)
}
