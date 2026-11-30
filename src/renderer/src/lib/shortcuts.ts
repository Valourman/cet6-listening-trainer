/**
 * 全局与播放器统一快捷键守卫及权威清单。
 * 确保原生 <dialog> (dialog[open]) 与历史自定义模态 ([role="dialog"][aria-modal="true"])
 * 打开时，底层页面/播放器快捷键不穿透触发。
 */

export const MODAL_SELECTOR = 'dialog[open], [role="dialog"][aria-modal="true"]'
export const POPOVER_OPEN_SELECTOR = '[popover="auto"]:popover-open, [popover="auto"].\\:popover-open'

export function isTextInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export function isImeComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229
}

export function hasOpenModal(): boolean {
  if (typeof document === 'undefined') return false
  return Boolean(document.querySelector(MODAL_SELECTOR))
}

export function hasOpenPopover(): boolean {
  if (typeof document === 'undefined') return false
  try {
    return Boolean(document.querySelector(POPOVER_OPEN_SELECTOR))
  } catch {
    return Boolean(document.querySelector('[popover="auto"].\\:popover-open'))
  }
}

export function hasOtherOpenModal(ownDialog: HTMLDialogElement | null): boolean {
  if (typeof document === 'undefined') return false
  const openModals = document.querySelectorAll(MODAL_SELECTOR)
  for (const el of openModals) {
    if (ownDialog && el === ownDialog) continue
    return true
  }
  return false
}

export interface ShortcutEntry {
  keys: readonly string[]
  label: string
  note?: string
}

export interface ShortcutGroup {
  id: 'global' | 'player' | 'answering' | 'reading' | 'vocab' | 'dictation'
  title: string
  items: readonly ShortcutEntry[]
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    id: 'global',
    title: '全局导航',
    items: [
      { keys: ['Ctrl', 'K'], label: '打开 / 关闭全局命令面板' },
      {
        keys: ['Ctrl', '1–9'],
        label: '切换主导航页面',
        note: '1 听力真题 · 2 听力专项 · 3 阅读理解 · 4 写作翻译 · 5 全真模考 · 6 词汇中心 · 7 错题本 · 8 学习统计 · 9 学习资源（模考进行中屏蔽）'
      },
      { keys: ['?'], label: '打开 / 关闭快捷键帮助' },
      { keys: ['Esc'], label: '关闭当前弹窗或面板' }
    ]
  },
  {
    id: 'player',
    title: '精听播放器',
    items: [
      { keys: ['Space'], label: '播放 / 暂停音频', note: '模考中禁用' },
      { keys: ['←', '→'], label: '跳至上一句 / 下一句', note: '浏览态可用' },
      { keys: ['[', ']'], label: '标记 A / B 复读点', note: '练习态可用' },
      { keys: ['Esc'], label: '清除 A-B 复读区间', note: '无弹窗打开时' }
    ]
  },
  {
    id: 'answering',
    title: '答题与专项',
    items: [
      { keys: ['←', 'J'], label: '切换至上一题' },
      { keys: ['→', 'K'], label: '切换至下一题' },
      { keys: ['A', 'B', 'C', 'D'], label: '直接选择对应选项' }
    ]
  },
  {
    id: 'reading',
    title: '阅读双栏作答',
    items: [
      { keys: ['J', '↓'], label: '切换至下一题卡', note: '左文右题作答区' },
      { keys: ['K', '↑'], label: '切换至上一题卡' },
      { keys: ['A', 'B', 'C', 'D'], label: '为当前高亮题直接选答', note: 'Section C 仔细阅读' }
    ]
  },
  {
    id: 'vocab',
    title: '词汇背诵与错题复习',
    items: [
      { keys: ['Space', 'Enter'], label: '翻面查看释义 / 揭示后进入下一题' },
      { keys: ['1', '2', '3', '4'], label: '词书四选一快捷作答' },
      { keys: ['0–5'], label: '生词本 SM-2 记忆熟练度评分' },
      { keys: ['R'], label: '重播单词美式发音' },
      { keys: ['F'], label: '词书背诵直接标熟跳过' }
    ]
  },
  {
    id: 'dictation',
    title: '逐句听写',
    items: [
      { keys: ['Enter'], label: '提交判分并跳至下一句', note: '听写输入框聚焦时' },
      { keys: ['Shift', 'Enter'], label: '重听当前句子', note: '听写输入框聚焦时' }
    ]
  }
] as const
