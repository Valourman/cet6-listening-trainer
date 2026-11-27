# 设计 Token 规范（Phase 2）

> 对应源码：`src/renderer/src/styles/index.css`、`src/renderer/src/lib/css-color.ts`、`src/renderer/src/lib/theme.ts`  
> 设计语言：**A「声学编辑部 Editorial Listening」+ B「录音棚控制台 Studio Console」** 混合方向（依据 `docs/design/01-directions.md`）。

---

## 1. 本地离线字体资产（SIL OFL-1.1，零 CDN）

全部 `.woff2` 字体存放于 `src/renderer/src/assets/fonts/`，附带合并授权文本 `LICENSE.txt`（`18,705 B`），通过 `styles/index.css` 顶部 `@font-face`（`font-display: swap`，`latin` `unicode-range`）本地加载；中文字符回退至系统原生栈。

| 字体包与版本 | 文件名 | 授权 | 实测字节数 | `@theme` 角色 |
|---|---|---|---|---|
| `@fontsource/instrument-serif@5.3.0` | `instrument-serif-latin-400-normal.woff2` | OFL-1.1 | `21,032 B` | `--font-display`（400 normal） |
| `@fontsource/instrument-serif@5.3.0` | `instrument-serif-latin-400-italic.woff2` | OFL-1.1 | `22,128 B` | `--font-display`（400 italic） |
| `@fontsource/newsreader@5.3.0` | `newsreader-latin-400-normal.woff2` | OFL-1.1 | `22,480 B` | `--font-serif`（400 normal） |
| `@fontsource/newsreader@5.3.0` | `newsreader-latin-400-italic.woff2` | OFL-1.1 | `24,340 B` | `--font-serif`（400 italic） |
| `@fontsource/newsreader@5.3.0` | `newsreader-latin-600-normal.woff2` | OFL-1.1 | `23,876 B` | `--font-serif`（600 normal） |
| `@fontsource-variable/plus-jakarta-sans@5.3.0` | `plus-jakarta-sans-latin-wght-normal.woff2` | OFL-1.1 | `27,348 B` | `--font-sans`（200–800 normal） |
| `@fontsource-variable/plus-jakarta-sans@5.3.0` | `plus-jakarta-sans-latin-wght-italic.woff2` | OFL-1.1 | `29,600 B` | `--font-sans`（200–800 italic） |
| `@fontsource-variable/jetbrains-mono@5.3.0` | `jetbrains-mono-latin-wght-normal.woff2` | OFL-1.1 | `40,404 B` | `--font-mono`（100–800 normal） |
| **字体总计（8 个 `.woff2`）** | — | — | **`211,208 B` (`206.26 KiB`)** | 仅随 CSS 资产发射至 `out/renderer/assets/` |

### 字体栈定义

- `--font-display`: `'Instrument Serif', 'Newsreader', Georgia, 'Times New Roman', serif`
- `--font-serif`: `'Newsreader', 'Instrument Serif', Georgia, 'Times New Roman', serif`
- `--font-sans`: `'Plus Jakarta Sans', 'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif`
- `--font-mono`: `'JetBrains Mono', ui-monospace, 'Cascadia Mono', Consolas, monospace`

---

## 2. OKLCH 三重作用域色彩 Token

> 工程约束：禁止以 `@property` 注册 `<color>` 设计 Token，禁止对低色度中性色使用 `color-mix(in oklch, ...)`（混色统一使用 `in oklab`）。Canvas 第三方库（ECharts 6 / WaveSurfer 8）通过 `src/renderer/src/lib/css-color.ts` 在作用域内实时求值并转为标准 `rgb()`/`rgba()`。

| 语义 Token | Light (`:root` / `[data-theme="light"]`) | Dark (`[data-theme="dark"]`) | Studio (`[data-surface="studio"]`) | 用途 |
|---|---|---|---|---|
| `--color-canvas` | `oklch(0.975 0.008 85)` | `oklch(0.165 0.009 75)` | `oklch(0.135 0.008 250)` | 应用主画布 |
| `--color-surface` | `oklch(0.992 0.004 85)` | `oklch(0.210 0.010 75)` | `oklch(0.180 0.010 250)` | 面板 / 卡片 / 顶栏 / 侧栏 |
| `--color-surface-sunken` | `oklch(0.945 0.010 82)` | `oklch(0.140 0.008 75)` | `oklch(0.115 0.007 250)` | 凹槽底 / 波形槽 / 次级底 |
| `--color-line` | `oklch(0.885 0.012 82)` | `oklch(0.310 0.012 75)` | `oklch(0.295 0.012 250)` | 1px 装饰细线分隔 |
| `--color-line-strong` | `oklch(0.615 0.015 80)` | `oklch(0.515 0.014 75)` | `oklch(0.505 0.016 250)` | 控件描边 / 滑轨 / 滚动条（≥ 3:1） |
| `--color-ink` | `oklch(0.205 0.014 70)` | `oklch(0.935 0.008 82)` | `oklch(0.945 0.008 82)` | 主文字 / 标题 |
| `--color-ink-2` | `oklch(0.365 0.014 72)` | `oklch(0.805 0.010 80)` | `oklch(0.820 0.010 82)` | 正文次级文字 |
| `--color-ink-3` | `oklch(0.495 0.012 75)` | `oklch(0.680 0.010 78)` | `oklch(0.695 0.010 80)` | 辅助元数据（≥ 4.5:1） |
| `--color-ink-4` | `oklch(0.585 0.010 78)` | `oklch(0.560 0.010 78)` | `oklch(0.570 0.010 78)` | 占位符 / 非信息装饰 |
| `--color-accent` | `oklch(0.430 0.105 248)` | `oklch(0.710 0.130 245)` | `oklch(0.770 0.155 72)` | 主强调色（普鲁士蓝 / 琥珀 LED） |
| `--color-accent-hover` | `oklch(0.370 0.092 248)` | `oklch(0.760 0.125 245)` | `oklch(0.815 0.145 74)` | 强调态悬停 |
| `--color-accent-soft` | `oklch(0.945 0.022 248)` | `oklch(0.270 0.045 245)` | `oklch(0.255 0.045 72)` | 选中浅底 |
| `--color-accent-ink` | `oklch(0.990 0.004 85)` | `oklch(0.155 0.015 245)` | `oklch(0.145 0.015 72)` | 强调底反白字 |
| `--color-focus` | `oklch(0.465 0.118 248)` | `oklch(0.740 0.135 245)` | `oklch(0.785 0.158 72)` | `:focus-visible` 高对比焦环 |
| `--color-ok` / `soft` / `ink` | `0.455 0.105 155` / `0.950 0.024 155` / `0.990 0.004 85` | `0.745 0.135 155` / `0.255 0.045 155` / `0.140 0.015 155` | `0.755 0.145 155` / `0.240 0.045 155` / `0.140 0.015 155` | 正确 / 达标状态 |
| `--color-warn` / `soft` / `ink` | `0.485 0.105 65` / `0.955 0.030 78` / `0.990 0.004 85` | `0.785 0.135 75` / `0.270 0.045 75` / `0.150 0.015 75` | `0.795 0.145 75` / `0.255 0.045 75` / `0.145 0.015 72` | 提醒 / 盲听 / 估算标记 |
| `--color-bad` / `soft` / `ink` | `0.485 0.165 22` / `0.952 0.022 22` / `0.990 0.004 85` | `0.710 0.165 22` / `0.260 0.055 22` / `0.150 0.015 22` | `0.715 0.175 22` / `0.245 0.055 22` / `0.145 0.015 22` | 错误 / 告警 |
| `--color-wave-unplayed` | `oklch(0.555 0.016 80)` | `oklch(0.525 0.014 75)` | `oklch(0.515 0.018 250)` | 波形未播区段 |
| `--color-wave-played` | `oklch(0.430 0.105 248)` | `oklch(0.710 0.130 245)` | `oklch(0.770 0.155 72)` | 波形已播区段 |
| `--color-wave-active` | `oklch(0.370 0.092 248)` | `oklch(0.760 0.125 245)` | `oklch(0.835 0.140 78)` | 波形播放头与当前句高亮 |
| `--color-backdrop` | `oklch(0.160 0.010 75 / 0.44)` | `oklch(0.060 0.006 75 / 0.64)` | `oklch(0.040 0.006 250 / 0.72)` | `<dialog>::backdrop` 遮罩色 |

---

## 3. 字号阶梯、间距、圆角、阴影、层级与动效 Token

### 字号阶梯
| Token | 值 | 等效像素 | 用途 |
|---|---|---|---|
| `--text-micro` | `0.6875rem` | `11px` | 极紧凑角标 / 键帽 `Kbd` |
| `--text-caption` | `0.75rem` | `12px` | 次要元数据 / 时间戳 / 刻度 |
| `--text-fine` | `0.8125rem` | `13px` | 紧凑工具条标签 / 小号按钮 |
| `--text-body` | `0.875rem` | `14px` | 桌面标准 UI 正文 |
| `--text-reading` | `clamp(1rem, 0.95rem + 0.22vw, 1.0625rem)` | `16px–17px` | 英文听力原文 / 题干 / 阅读区 |
| `--text-title` | `1rem` | `16px` | 区块小标题 |
| `--text-heading` | `1.25rem` | `20px` | 卡片主标题 / 区域标题 |
| `--text-display` | `1.75rem` | `28px` | `PageHeader` 主标题 |
| `--text-display-xl` | `clamp(2.5rem, 2rem + 1.8vw, 3.75rem)` | `40px–60px` | 成绩单总分证书主数字 |

### 间距、圆角、阴影与 z-index
- **4pt 间距**：Tailwind 默认 `--spacing: 0.25rem` (`4px`) + `--space-{1,2,3,4,5,6,8,12,16}`（`4px–64px`）。
- **圆角**：`--radius-xs: 4px`、`--radius-sm: 6px`、`--radius-md: 10px`、`--radius-lg: 14px`、`--radius-pill: 9999px`（兼容别名：`--radius-ctl: 8px`、`--radius-card: 12px`）。
- **阴影**：`--shadow-sm`、`--shadow-md`、`--shadow-lg`（Dark / Studio 自动叠加 1px 微弱边框高光）；兼容别名 `--shadow-card`、`--shadow-float`。
- **层级**：`--z-base: 0`、`--z-sticky: 20`、`--z-overlay: 40`、`--z-modal: 60`、`--z-toast: 80`、`--z-tooltip: 90`。

### 动效时长、缓动与 `prefers-reduced-motion`
- 时长：`--dur-instant: 80ms`、`--dur-fast: 150ms`、`--dur-base: 240ms`、`--dur-slow: 380ms`、`--dur-cinematic: 520ms`
- 缓动：`--ease-standard: cubic-bezier(0.22, 0.61, 0.36, 1)`、`--ease-emphasized: cubic-bezier(0.16, 1, 0.3, 1)`、`--ease-exit: cubic-bezier(0.4, 0, 1, 1)`
- 降级原则：不使用全局 `animation-duration: 0.01ms` 一刀切；逐类通过 `@media (prefers-reduced-motion: no-preference)` 启用位移动画、通过 `@media (prefers-reduced-motion: reduce)` 保留纯淡入或慢速提示（如 `.ui-spinner`）。

---

## 4. 过渡别名清理记录（Phase 7 末已完成）
- `--color-brand-{50,100,200,300,400,500,600,700,800}` 与 `--color-sec-{a,b,c}{,-soft,-border}` 已于 Phase 7 末从 `src/renderer/src/styles/index.css` 中完全移除，全仓渲染层 100% 消费语义 Token。
- 保留工具类与圆角/阴影语义别名：`--radius-ctl`、`--radius-card`、`--shadow-card`、`--shadow-float`、`--animate-fade-in` / `--animate-rise`、`.rise`、`.tnum`、`.selectable`、`.visually-hidden`。
