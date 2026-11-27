# 基础 UI 组件与图标规范（Phase 2）

> 对应源码：`src/renderer/src/components/ui/`（统一经 `index.tsx` 导出）  
> 硬性规范：**零裸色值**、**零任意值魔法数字**、**零 emoji**、所有交互控件最小热区 `≥ 24×24px`、全键盘可达。

---

## 1. 向后兼容导出（11 个符号，100% 兼容现有 35 个调用文件）

| 导出符号 | 关键 Props | 兼容与升级要点 |
|---|---|---|
| `Button` | `variant?: 'primary' \| 'subtle' \| 'ghost' \| 'danger' \| 'outline'`<br>`size?: 'xs' \| 'sm' \| 'md' \| 'lg'`<br>`loading?: boolean`, `leftIcon?`, `rightIcon?` | 内置轻量类名冲突消解，保证既有的 `h-6 px-2 text-caption gap-1`、`h-10 w-full` 覆写 100% 生效；主按钮使用 `bg-accent text-accent-ink`（修复原 `text-white`）。 |
| `IconButton` | `label: string`（必传）, `active?: boolean`, `variant?`, `size?: 'sm' \| 'md'` | 强制 `title` 与 `aria-label`、`aria-pressed`；`sm` (`28×28px`) / `md` (`36×36px`) 均满足 `≥ 24×24px`。 |
| `Surface` / `Card` | `Surface`: `elevation?: 'flat' \| 'raised' \| 'sunken'`, `padding?: 'none' \| 'sm' \| 'md' \| 'lg'`, `as?`<br>`Card`: 保留 `flush?: boolean` 与 `<section>` | `Card` 为 `Surface` 兼容薄包装；严禁嵌套使用（禁止卡中卡）。 |
| `Badge` | `tone?: 'neutral' \| 'brand' \| 'ok' \| 'warn' \| 'bad' \| 'sectionA' \| 'sectionB' \| 'sectionC'` | 保留 `sectionA/B/C` 类型兼容，视觉升级为出版物 1px 细线编号徽章。 |
| `SectionLabel` | `children`, `aside?`, `index?`, `ruled?: boolean` | 新增编号前缀 `index`（如 `01`）与可选底部分隔线 `ruled`。 |
| `EmptyState` | `title`, `hint?`, `action?`, `icon?`, `compact?: boolean` | 默认内置线性 SVG 图标，`compact` 适配窄侧栏。 |
| `Spinner` | `className?`, `size?: 'sm' \| 'md' \| 'lg'`, `label?` | 保留 `role="status"` 与 `aria-label`，reduced-motion 下减速至 4s 避免骤停。 |
| `Kbd` | `children`, `className?` | 消费 `--font-mono`（`JetBrains Mono`），浅凹键帽边框。 |
| `Segmented` / `SegmentedOption<T>` | `<T extends string \| number>`、`options`, `value`, `onChange`, `disabled?`, `fullWidth?`, `size?` | 同步支持 `components/wrongbook/Segmented.tsx` 重导出。 |
| `InlineAlert` | `tone?: 'bad' \| 'warn' \| 'ok' \| 'info'`, `action?`, `onDismiss?` | 自动附带语义 SVG 图标（WCAG 1.4.1），关闭按钮使用 `CloseIcon`（28×28px 热区）。 |

---

## 2. 新增组件与原生 Web Platform 原语

| 组件 | 底层机制 | 无障碍与交互特性 |
|---|---|---|
| `Input` / `Textarea` / `Select` | 原生 `<input>` / `<textarea>` / `<select>` | `useId()` 自动关联 `<label>`、`aria-invalid` 与 `aria-describedby` 错误/提示文案；`border-line-strong` 满足 ≥ 3:1 非文本对比度。 |
| `Switch` | `<button type="button" role="switch">` | 完整支持 `Space`/`Enter` 切换与 `aria-checked`，轨道 `24×44px`。 |
| `Slider` | 原生 `<input type="range" className="ui-slider">` | 实时同步 `--slider-progress`，附带 `aria-valuetext`，最小可点击高度 `24px`。 |
| `Tabs` | `role="tablist"` / `role="tab"` / `role="tabpanel"` | 方向键 `ArrowLeft`/`ArrowRight`/`Home`/`End` roving tabindex 切换；选中指示使用 `border-block-end` 伪元素，不引起尺寸抖动且兼容 Forced Colors Mode。 |
| `Dialog` | 原生 `<dialog>` + `showModal()` + `@starting-style` | 不重复写 `role="dialog"` / `aria-modal`；使用 `overscroll-behavior: contain`（含 `::backdrop`）阻断背景滚动穿透；`closedby="any"` + 坐标指针回退；`cancel` 事件路由至退场动画。 |
| `Popover` | `popover="auto"` + CSS Anchor Positioning | 触发器同时绑定 `popoverTarget` 与唯一 `anchorName`；在 `@supports (position-area: block-end)` 下启用 `position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline`。 |
| `Tooltip` | `popover="hint"`（降级 `'auto'`）+ `role="tooltip"` | 满足 WCAG 1.4.13：支持 `Esc` 取消、指针移入 tooltip 不消失、绝不抢占焦点。 |
| `ToastProvider` / `toast` | `popover="manual"` + `aria-live="polite"` | 独立通知容器 `role="region"`，悬停或聚焦 toast 内关闭按钮时暂停自动倒计时。 |
| `Skeleton` | CSS `transform: scaleY` + `opacity` | 新增 `variant="waveform"` 声波律动骨架屏；`reduced-motion` 下保持静态呈现。 |
| `ProgressRing` | 隐藏语义 `<progress>` + 矢量 `<svg>` | `aria-valuetext` 单源播报（中心数字 `aria-hidden="true"` 防双读）。 |
| `Divider` | `<hr>` / `role="separator"` | 支持横/纵方向、可选中间文本标签与细线强度切换。 |

---

## 3. 统一本地 SVG 图标（`src/renderer/src/components/ui/icons.tsx`）

- **统一规格**：`viewBox="0 0 24 24"`；线性图标统一 `strokeWidth={1.75}`、`strokeLinecap="round"`、`strokeLinejoin="round"`；实心媒体键（`PlayIcon` / `PauseIcon` / `SkipPrevIcon` / `SkipNextIcon`）使用 `fill="currentColor"`。
- **4 档尺寸**：`xs` (`12px`)、`sm` (`16px`，默认)、`md` (`20px`)、`lg` (`24px`)，亦支持传数值像素。
- **导出总数**：49 个规范图标组件（含别名 `EditIcon`、`ReplayIcon`、`SkipBackSecondsIcon`、`SkipForwardSecondsIcon`、`WarningIcon` 共 54 个导出符号），覆盖全仓 28 处旧 inline `<svg>`、11 处符号/emoji 替换及后续导航/主题需求。
