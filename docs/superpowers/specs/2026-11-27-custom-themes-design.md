# 自定义主题与预设主题库设计规格

> 日期：2026-11-27  
> 状态：待审阅  
> 关联代码：`src/renderer/src/styles/index.css`、`src/renderer/src/lib/theme.ts`、`src/renderer/src/lib/css-color.ts`、`src/renderer/src/stores/settings.store.ts`、`src/renderer/src/components/layout/AppShell.tsx`、`src/renderer/src/components/settings/SettingsModal.tsx`

---

## 1. 目标与核心约束

### 1.1 目标

1. **丰富高质感内置主题库**：在保留现有「纸墨编辑部（Paper）」与「夜墨编辑部（Ink）」零视觉漂移的基础上，新增多套适合长时间英语精听、真题阅读与背词场景的精选预设主题（共 8 套：4 浅 + 4 深）。
2. **安全可控的轻度自定义**：支持用户按「明暗基调、主强调色、画布色调倾向、阅读对比度」4 项语义参数定制主题，由 OKLCH 色彩引擎自动派生全套协调语义 Token 并保证 WCAG 对比度底线。
3. **多套自定义方案管理**：支持新建、编辑、基于现有预设微调另存、重命名与删除多套自定义主题（上限 12 套）。
4. **顶栏速选 + 亮/暗双轨跟随系统**：将顶栏主题按钮升级为轻量速选 Popover；启用「跟随系统」时分别记忆用户偏好的浅色主题与深色主题，随系统明暗自动切换。

### 1.2 既定约束

- **遵守分层边界**：主题系统属于纯渲染层视觉配置（持久化至 `settings.store.ts` 的 `localStorage`），不引入 `src/main` / `src/shared` 或数据库 schema 变更。
- **不破坏局部作用域隔离**：
  - 播放器页（`PlayerPage.tsx`）的 `[data-surface="studio"]` 精听暗场保持独立，不受全局自定义主题覆写；切回「跟随主题」后立即无缝使用当前激活主题与声波色。
  - 开发画廊（`DesignGalleryPage.tsx`）中的局部 `[data-theme="light"]` / `[data-theme="dark"]` / `[data-surface="studio"]` 并排对比列必须保持各自作用域独立求值。
- **Canvas 库实时联动**：WaveSurfer（`Waveform.tsx`）与 ECharts（`Chart.tsx`、`StatsPage.tsx`）依赖 `observeThemeScope()` 刷新调色板，同明暗基调下切换主题或微调自定义色相时必须触发作用域刷新通知。
- **默认主题零漂移**：选中 `editorial-paper` 或 `editorial-ink` 时，清除 `:root` 内联主题变量，完全回退至 `styles/index.css` 静态定义的 OKLCH Token。

---

## 2. 数据模型与状态设计

### 2.1 类型定义（导出自 `src/renderer/src/lib/theme-engine.ts` 与 `theme-presets.ts`）

```ts
export type ThemeMode = 'light' | 'dark' | 'system'
export type ThemeBase = 'light' | 'dark'
export type ThemeTint = 'paper' | 'neutral' | 'sage' | 'cool' | 'warm'
export type ThemeContrast = 'soft' | 'standard' | 'high'

export interface ThemeRecipe {
  base: ThemeBase
  /** 强调色色相（0 ~ 360°） */
  accentHue: number
  /** 强调色色度（可选，缺省时按 base 与 contrast 自动选择安全值，范围 0.02 ~ 0.19） */
  accentChroma?: number
  /** 画布与表面色调倾向 */
  tint: ThemeTint
  /** 阅读对比度档位 */
  contrast: ThemeContrast
}

export interface ThemePreset {
  id: string
  name: string
  shortName: string
  description: string
  /** 是否直接复用 styles/index.css 静态定义（仅 editorial-paper / editorial-ink 为 true） */
  useStaticCssTokens?: boolean
  recipe: ThemeRecipe
}

export interface CustomThemeItem {
  id: string
  name: string
  recipe: ThemeRecipe
  createdAt: string
  updatedAt: string
}
```

### 2.2 `useSettingsStore` 扩展与兼容迁移

在 `src/renderer/src/stores/settings.store.ts` 中扩展状态（保留原有训练偏好与折叠状态）：

| 字段 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `themeMode` | `'light' \| 'dark' \| 'system'` | `'system'` | 外观模式；替代旧 `theme` 字段 |
| `preferredLightThemeId` | `string` | `'editorial-paper'` | 浅色模式及「跟随系统 → 浅色」时激活的主题 ID |
| `preferredDarkThemeId` | `string` | `'editorial-ink'` | 深色模式及「跟随系统 → 深色」时激活的主题 ID |
| `customThemes` | `CustomThemeItem[]` | `[]` | 用户保存的自定义主题列表（最多 12 套） |

**兼容性迁移与校验规则（`persist.merge`）**：
1. 若旧持久化数据中存在 `raw.theme`（`'light' | 'dark' | 'system'`）且无 `raw.themeMode`，自动迁移为 `themeMode = raw.theme`。
2. 逐条校验 `raw.customThemes`：
   - `id` 需为非空字符串且不与内置预设 ID 冲突，不重复；
   - `name` 裁剪首尾空白后长度 `1..24`，非法项丢弃；
   - `recipe` 的 `base`、`tint`、`contrast`、`accentHue`（钳位至 `0..360`）、`accentChroma`（钳位至 `0.02..0.19`）必须合法；
   - 最多保留前 12 套。
3. 校验 `preferredLightThemeId` 与 `preferredDarkThemeId`：
   - 必须能匹配到某个内置预设或已通过校验的 `customThemes` 项，**且该主题的 `recipe.base` 必须与槽位明暗一致**（`preferredLightThemeId` 只能指向 `base === 'light'`，`preferredDarkThemeId` 只能指向 `base === 'dark'`）。
   - 不一致或找不到（例如指向已删除的自定义主题）时，分别安全回退到 `'editorial-paper'` 与 `'editorial-ink'`。

**核心 Store Actions**：
- `setThemeMode(mode: ThemeMode)`：仅切换模式，保留双轨记忆。
- `selectTheme(themeId: string)`：根据 `themeId` 查出对应主题的 `base`；若 `base === 'light'`，同时更新 `themeMode = 'light'` 与 `preferredLightThemeId = themeId`；若 `base === 'dark'`，同时更新 `themeMode = 'dark'` 与 `preferredDarkThemeId = themeId`。
- `createCustomTheme(input: { name: string; recipe: ThemeRecipe; activate?: boolean }): CustomThemeItem | null`：达到 12 套上限时返回 `null`。
- `updateCustomTheme(id: string, patch: { name?: string; recipe?: ThemeRecipe })`：更新自定义主题；若该主题处于某个轨（light/dark）的首选槽位且 `base` 发生反转（浅改深或深改浅），自动将原槽位恢复为默认预设，并将新 `base` 对应的首选槽位与 `themeMode`（若当前正激活该主题）同步切换为 `id`。
- `deleteCustomTheme(id: string)`：删除指定自定义主题；若 `preferredLightThemeId === id` 或 `preferredDarkThemeId === id`，同步回退至 `'editorial-paper'` / `'editorial-ink'`。

---

## 3. 内置预设主题库（8 套）

所有预设均通过 `deriveThemeTokens(recipe)` 验证可读性与对比度（`editorial-paper` 与 `editorial-ink` 标记 `useStaticCssTokens: true` 直接使用 `styles/index.css` 原值，其 `recipe` 用于「基于当前预设微调」与预览缩略卡片派生）：

### 浅色系（4 套）

| ID | 名称 | 短名 | `tint` | `accentHue` | `contrast` | 适用场景 |
|---|---|---|---|---|---|---|
| `editorial-paper` | 纸墨编辑部 | 纸墨 | `paper` | `248`（普鲁士蓝） | `standard` | 默认暖米纸感，日常均衡 |
| `sage-eye-care` | 护眼豆沙 | 豆沙 | `sage` | `150`（森林绿） | `soft` | 低眩光草本浅绿，长时间精听与背词 |
| `warm-parchment` | 暖杏羊皮 | 羊皮 | `warm` | `18`（勃艮第棕红） | `standard` | 仿试卷纸暖调，专注阅读题干 |
| `exam-crisp` | 考场高对比 | 考场 | `neutral` | `252`（锐利钴蓝） | `high` | 纯净高对比白底墨字，强光环境 |

### 深色系（4 套）

| ID | 名称 | 短名 | `tint` | `accentHue` | `contrast` | 适用场景 |
|---|---|---|---|---|---|---|
| `editorial-ink` | 夜墨编辑部 | 夜墨 | `paper` | `245`（亮天青） | `standard` | 默认暖碳暗场，夜间均衡 |
| `midnight-indigo` | 午夜靛蓝 | 靛蓝 | `cool` | `235`（冰川蓝） | `standard` | 冷静深海蓝调，专注刷题 |
| `espresso-amber` | 焦糖咖啡 | 咖啡 | `warm` | `72`（琥珀金） | `soft` | 暖棕低蓝光底，深夜柔和护眼 |
| `forest-slate` | 松烟护眼 | 松烟 | `sage` | `168`（薄荷青） | `high` | 深青石板高对比，清晰声波辨识 |

---

## 4. OKLCH 语义 Token 派生引擎

位于 `src/renderer/src/lib/theme-engine.ts`（纯 TypeScript，无 DOM 依赖）：

### 4.1 色调与对比度基参数

1. **画布色调倾向（`tint` → `[hue, chromaScale]`）**：
   - `paper`：暖纸感微调（Light: `H=85, C=0.008`；Dark: `H=75, C=0.009`）
   - `neutral`：纯净中性灰（`H=250, C=0.002`）
   - `sage`：护眼豆沙青绿（Light: `H=142, C=0.022`；Dark: `H=158, C=0.014`）
   - `cool`：冷静靛蓝冷调（Light: `H=245, C=0.014`；Dark: `H=248, C=0.018`）
   - `warm`：暖杏羊皮/深棕（Light: `H=72, C=0.024`；Dark: `H=55, C=0.016`）

2. **对比度档位（`contrast`）**：
   - `soft`（柔和护眼）：
     - Light：`canvas L=0.955`, `surface L=0.976`, `surface-sunken L=0.922`, `ink L=0.255`, `line L=0.868`, `line-strong L=0.635`
     - Dark：`canvas L=0.185`, `surface L=0.228`, `surface-sunken L=0.158`, `ink L=0.895`, `line L=0.318`, `line-strong L=0.505`
   - `standard`（标准编辑部）：
     - Light：`canvas L=0.975`, `surface L=0.992`, `surface-sunken L=0.945`, `ink L=0.205`, `line L=0.885`, `line-strong L=0.615`
     - Dark：`canvas L=0.165`, `surface L=0.210`, `surface-sunken L=0.140`, `ink L=0.935`, `line L=0.310`, `line-strong L=0.515`
   - `high`（高对比考场）：
     - Light：`canvas L=0.990`, `surface L=1.000`, `surface-sunken L=0.952`, `ink L=0.145`, `line L=0.840`, `line-strong L=0.495`
     - Dark：`canvas L=0.125`, `surface L=0.175`, `surface-sunken L=0.100`, `ink L=0.968`, `line L=0.340`, `line-strong L=0.580`

### 4.2 WCAG 对比度安全护栏

派生引擎内置精确的 `oklch -> linear sRGB -> relative luminance -> contrastRatio` 算法（含 sRGB gamut 二分压缩，确保与 Chromium 渲染一致）：

1. **正文主墨色校验**：检查 `--color-ink` 与 `--color-canvas`、`--color-surface` 的对比度。`soft` / `standard` 保障 **≥ 7.0:1（AAA）**，`high` 保障 **≥ 10.0:1**；`--color-ink-3`（辅助元数据）在 `canvas` 与 `surface` 上保障 **≥ 4.5:1（AA）**，若不够则自动收紧 `ink-3` 的 `L` 值。
2. **强调色与反白字校验（核心安全机制）**：
   - 在浅色基调下，先依色相与对比度取初始 `--color-accent` 亮度（一般 `L ≈ 0.43`），并自动微调 `L` 确保 `--color-accent` 在 `--color-surface` 上的非文本/文本可读对比度 ≥ 4.5:1。
   - 计算 `--color-accent-ink`（按钮主字色）：优先用浅色反白 `oklch(0.990 0.004 H)`；若在高亮色相区间（如黄绿 `H ∈ [60, 145]`）浅色反白无法满足 ≥ 4.5:1，先尝试微降 `accent` 亮度至 `0.36`；仍不满足时（极少数高饱和亮黄情景）自动切换 `--color-accent-ink` 为深墨色 `oklch(0.155 0.015 H)`，保证按钮文字永远清晰。
   - 深色基调下同理：优先用高明度 `--color-accent`（`L ≈ 0.71..0.77`）搭配深墨反字 `oklch(0.150 0.015 H)`，并通过对比度检查保证 ≥ 4.5:1（在 `surface` 上及 `accent-ink` 在 `accent` 上双达标）。
3. **声波三态色与状态色联动**：
   - `--color-wave-played` 跟随 `--color-accent`，`--color-wave-active` 跟随 `--color-accent-hover`，`--color-wave-unplayed` 跟随画布色调中性色（保持与背景 ≥ 3:1 辨识度）。
   - `--color-ok`（绿 H≈155）、`--color-warn`（琥珀 H≈75）、`--color-bad`（红 H≈22）根据 `base` 与 `contrast` 调整明度与柔底 `--color-*-soft`，保持语义状态清晰且底色与全局画布谐调。
4. **阴影与遮罩**：按 `base` 与 `tint` 派生 `--shadow-sm` / `--shadow-md` / `--shadow-lg` / `--shadow-card` / `--shadow-float` 及 `--color-backdrop`（Dark 叠加 1px 微弱边框高光，保持与现有 `[data-theme="dark"]` 一致的质感）。

### 4.3 DOM 同步与作用域隔离机制

`src/renderer/src/lib/theme.ts` 与 `src/renderer/src/lib/css-color.ts`：

1. **主题解析 `resolveActiveTheme(state, systemIsDark)`**：
   - `resolvedBase = state.themeMode === 'system' ? (systemIsDark ? 'dark' : 'light') : state.themeMode`
   - `activeThemeId = resolvedBase === 'dark' ? state.preferredDarkThemeId : state.preferredLightThemeId`
   - 查找对应 `ThemePreset | CustomThemeItem`（找不到时回退到 `editorial-paper` / `editorial-ink`）。
2. **DOM 应用 `applyThemeToDocument(theme, previewOverride?)`**：
   - 支持传入临时编辑器预览配方 `previewOverride`（用于设置页拖拽滑块时实时预览而不落盘）。
   - 更新 `document.documentElement`：
     - `dataset.theme = resolvedBase`（保持 `'light' | 'dark'`，让 Tailwind 与既有深浅规则无缝工作）
     - `dataset.themeId = theme.id`
     - `dataset.themeRev = String(++themeRevCounter)`
     - `style.colorScheme = resolvedBase`
   - Token 写入策略：
     - 若是静态预设（`useStaticCssTokens === true` 且无 `previewOverride`），遍历已知自定义 Token 列表调用 `document.documentElement.style.removeProperty(key)`，回归 `styles/index.css` 原生值。
     - 否则调用 `deriveThemeTokens(recipe)` 并将结果逐一 `document.documentElement.style.setProperty(key, value)` 到 `:root`。
3. **局部作用域保护（重要）**：
   - 核查 `src/renderer/src/styles/index.css` 中 `[data-theme='light']`、`[data-theme='dark']` 与 `[data-surface='studio']` 三个选择器，确保三者均显式声明了全部 25 个 `--color-*` 与 5 个 `--shadow-*` 变量。如此在 CSS 层叠规则下，局部容器上的显式属性规则永远屏蔽来自 `:root` 内联 `style` 的继承，确保 `PlayerPage` 的 Studio 暗场与 `DesignGalleryPage` 三列对比卡片零串色。
4. **Canvas 订阅升级**：
   - `css-color.ts` 的 `observeThemeScope` 将 `attributeFilter` 扩展为 `['data-theme', 'data-surface', 'data-theme-rev']`，确保同为浅色或同为深色的主题切换与实时色相滑块拖动都能触发 ECharts 与 WaveSurfer 在下一动画帧自动重绘。

---

## 5. UI 交互与组件设计

### 5.1 顶栏主题速选 Popover（`ThemeQuickSwitcher`）

替换 [AppShell.tsx](src/renderer/src/components/layout/AppShell.tsx#L183-L202) 中原有的单点循环按钮，使用仓库内置 `Popover`（[overlays.tsx](src/renderer/src/components/ui/overlays.tsx#L254)）：

- **触发按钮**：保留原有顶栏高度（`min-h-8`），左侧显示当前生效模式图标（`SunIcon` / `MoonIcon` / `MonitorIcon`），宽屏显示当前生效主题短名（如 `豆沙`、`系统 · 夜墨`），`aria-label` 完整播报模式与当前主题名。
- **Popover 浮层（`w-72` / 288px，`placement="bottom-end"`）**：
  1. **外观模式切换栏**：`Segmented` 三段式 `浅色` / `深色` / `跟随系统`；点击触发 `runCircularThemeTransition`。
  2. **双轨提示微条**（当处于 `system` 模式时显示）：`浅色用：{浅色首选名} · 深色用：{深色首选名}`。
  3. **主题网格（分「浅色主题」「深色主题」两组，每组包含对应基调的内置预设与自定义主题）**：
     - 每个选项为一个可键盘焦点可达的紧凑色卡按钮：左侧展示 3 色圆点预览（`canvas` / `surface` / `accent`），中间显示名称（自定义主题带微标），右侧显示当前激活打钩图标（或「系统浅/深首选」小点标记）。
     - 点击任意主题卡：调用 `selectTheme(id)` 并触发 `runCircularThemeTransition`（以点击坐标为圆心平滑扩散切换）。
  4. **底部分隔操作**：`自定义与管理主题…` 按钮，点击后调用 `close()` 关闭 Popover，并打开 `SettingsModal` 自动定位到「02 外观与主题」分组。

### 5.2 设置弹窗「02 外观与主题」分组（`ThemeSettingsSection` + `SettingsModal`）

调整 [SettingsModal.tsx](src/renderer/src/components/settings/SettingsModal.tsx) 左侧导航与内容区（从 2 组扩展为 3 组）：

- `01 训练偏好`（受模考锁控制）
- `02 外观与主题`（**不受模考锁控制**，模考期间仍可舒适调暗护眼）
- `03 AI 模型与密钥`

新增 `SettingsModalProps.initialGroup?: 'preferences' | 'appearance' | 'ai'`，打开时若传入 `'appearance'` 则自动高亮并滚动到「02 外观与主题」。

**`ThemeSettingsSection` 内部结构**：

1. **顶部模式与双轨首选条**：
   - `Segmented` 控制 `浅色 / 深色 / 跟随系统`。
   - 并排展示「浅色首选」与「深色首选」两枚当前绑定的主题徽标（直观解释「跟随系统」时会分别切换成哪两套主题）。
2. **主题方案网格（内置 8 套 + 我的自定义 N/12）**：
   - 每张主题卡片内部绘制一个**微型 UI 缩略预览图**（顶部窄标题条 + 左侧模拟卡片 + 2 行模拟文字 + 主强调色按钮块 + 3 段波形条），直接将 `deriveThemeTokens(recipe)` 的色值作为内联 CSS 变量作用域应用在该缩略块上，**用户无需切换整页即可一目了然看到每套主题质感**。
   - 卡片底部展示主题名、激活态标签（当前启用 / 系统浅色首选 / 系统深色首选）；自定义卡片右上角悬停/聚焦显示**编辑**与**删除**图标按钮，非自定义预设卡片提供**基于此微调**（复制配方进编辑器）快捷入口。
   - 网格末尾提供 `+ 新建自定义主题` 虚线卡片按钮（未达 12 套上限时可用）。
3. **轻度自定义编辑器（点击「新建自定义主题」、「编辑」或「基于此微调」时展开）**：
   - **实时整页预览**：编辑器打开期间，任意调整参数即通过 `previewOverride` 实时作用到整个应用界面；弹窗顶部/编辑器内清晰标识「实时预览中 · 未保存」。点击「保存方案」或「保存修改」写入 store；点击「放弃」或在未保存时关闭设置弹窗，自动清除预览并恢复编辑前的主题。
   - **控制项**：
     - **方案名称**：`Input`（1~24 字，自动去首尾空白，重名不阻塞但给出默认序号名称如 `我的主题 1`）。
     - **明暗基调**：`Segmented`（`浅色` / `深色`）。
     - **画布色调倾向**：5 枚单选风格胶囊（`纸感暖调`、`中性纯净`、`护眼豆沙`、`冷调靛蓝`、`暖棕羊皮`），各自带有背景色圆点提示。
     - **主强调色**：8 枚精选色珠按钮（普鲁士蓝 `248°`、松石青 `182°`、森林绿 `150°`、琥珀金 `72°`、珊瑚橙 `35°`、勃艮第红 `18°`、紫罗兰 `292°`、石墨中性 `250°`）+ `0°–360°` 自由色相 `Slider`（带彩虹色相渐变轨道背景，显示当前角度值）。
     - **阅读对比度**：`Segmented`（`柔和护眼` / `标准` / `高对比`）。
   - **实时可读性指标**：底部显示当前配方计算出的「正文对比度（如 `10.8:1 · AAA`）」与「按钮反字对比度（如 `6.4:1 · AA+`）」胶囊徽标。

### 5.3 全局命令面板（`CommandPalette.tsx`）

- 将原本单一的 `action-theme` 更新为：
  - `切换浅色 / 深色 / 跟随系统`（按当前 `themeMode` 循环切换，沿用你偏好的浅/深主题）。
  - `打开外观与主题设置`（直接打开设置弹窗并跳转 `appearance` 分组）。
  - 为全部预设及已保存的自定义主题生成动作条目（分组 `actions` 或归入检索关键字，如 `切换主题：护眼豆沙`、`切换主题：焦糖咖啡`），支持中英文名称与关键字即时搜索切换。

### 5.4 开发画廊兼容同步（`DesignGalleryPage.tsx`）

[DesignGalleryPage.tsx](src/renderer/src/pages/DesignGalleryPage.tsx#L277-L341) 当前绑定了 `useSettingsStore` 的 `theme` / `setTheme`。重构 Store 后同步更新其绑定至 `themeMode` / `setThemeMode`，保留右上角 `Light / Dark / System` 三态切换调试，三列并排对比区（`[data-theme="light"]` / `[data-theme="dark"]` / `[data-surface="studio"]`）逻辑保持不变。

---

## 6. 测试与验证计划

1. **主题引擎单元测试（`tests/theme-engine.test.ts`）**：
   - 验证全部 8 套内置预设以及边界组合矩阵（`base ∈ {light, dark}` × `tint ∈ 5` × `contrast ∈ 3` × `accentHue ∈ [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]`，共 360 组配方）：
     - 所有生成的 CSS 变量均为合法 `oklch(...)` / `rgba(...)` / 阴影格式，无 `NaN` 或越界值；
     - 正文 `--color-ink` 对 `--color-canvas` 与 `--color-surface` 对比度始终 `>= 7.0`（`soft`/`standard`）或 `>= 10.0`（`high`）；
     - 元数据 `--color-ink-3` 对 `--color-canvas` 与 `--color-surface` 对比度始终 `>= 4.5`；
     - `--color-accent-ink` 对 `--color-accent` 对比度始终 `>= 4.5`；
     - `--color-accent` 对 `--color-surface` 对比度始终 `>= 4.5`。
2. **Store 与迁移单元测试（`tests/settings-theme-store.test.ts`）**：
   - 将 `settings.store.ts` 的主题持久化合并/校验与 Store 动作在 Node Vitest 环境下独立验证（无 DOM 依赖，测试纯迁移函数 `mergeSettingsState` 与内存态 Store actions）：
   - 验证旧版 `{ theme: 'dark' }` 持久化数据的向后兼容迁移；
   - 验证双轨记忆：`selectTheme` 更新对应轨道且不污染另一轨道；
   - 验证非法自定义主题数据清洗与 12 套上限控制；
   - 验证删除当前正在使用的自定义主题时，`preferredLightThemeId` / `preferredDarkThemeId` 安全回退至内置默认主题，且修改 `base` 时轨道同步正确。
3. **工程门禁验证**：
   - `npm run typecheck`（`tsconfig.node.json` 与 `tsconfig.web.json` 双检通过）
   - `npm run test`（全量测试通过）
   - `npm run build`（主进程、preload、渲染进程构建零错误）
