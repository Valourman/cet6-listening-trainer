# 自定义主题与预设主题库实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 在保留现有 Paper 浅色 / Ink 深色 / Studio 精听暗场零视觉漂移的基础上，构建基于 OKLCH 对比度安全派生引擎的 8 套内置主题库、支持多套保存的轻度自定义主题工作台，以及顶栏速选 Popover 与亮/暗双轨跟随系统交互。

**架构：** 在渲染层建立纯 TypeScript 的 OKLCH 语义派生引擎（`theme-engine.ts`）与 8 套内置预设注册表（`theme-presets.ts`），作为所有预设预览缩略图与自定义方案的唯一色板数据源；`settings.store.ts` 扩展 `themeMode`、亮/暗双轨首选 ID 与 `customThemes`（含向后兼容迁移）；`theme.ts` 与 `css-color.ts` 通过 `:root` 内联 Token（静态预设清零回归 CSS）+ `data-theme-rev` 驱动 WaveSurfer 与 ECharts 实时重绘，同时保证 `[data-surface="studio"]` 与 `[data-theme]` 局部容器隔离不被污染。

**技术栈：** React 19、TypeScript 5.9、Tailwind CSS v4（OKLCH 语义 Token）、Zustand 5（persist）、Vitest 5（Node 环境）。

**规格：** `docs/superpowers/specs/2026-11-27-custom-themes-design.md`

## 全局约束

- 纯渲染层视觉配置，不修改 `src/main/**`、`src/shared/**` 或 SQLite schema（不新增 IPC）。
- 仅在 `src/renderer/src/**` 内部调用渲染层模块，严禁违反 `CLAUDE.md` 分层边界。
- 不破坏播放器 `[data-surface="studio"]` 精听暗场与 `DesignGalleryPage` 局部 `[data-theme="light"]` / `[data-theme="dark"]` 作用域隔离。
- 选中 `editorial-paper` 或 `editorial-ink` 时清除 `:root` 内联 `--color-*` / `--shadow-*` 变量，完全回退至 `src/renderer/src/styles/index.css` 静态定义。
- 全部派生主题必须通过 WCAG 对比度底线：`--color-ink` 对 `canvas`/`surface` ≥ 7.0:1（`high` 档 ≥ 10.0:1），`--color-ink-3` ≥ 4.5:1，`--color-accent` 对 `surface` ≥ 4.5:1，`--color-accent-ink` 对 `accent` ≥ 4.5:1。
- 自定义主题上限 12 套，名称去首尾空白后长度 `1..24`。
- `theme-engine.ts`、`theme-presets.ts` 与 `settings.store.ts` 的纯迁移/校验函数不得直接依赖 `window`/`document`，以保证在 Vitest Node 环境下直接运行测试。
- 每次提交前须确保对应测试、类型检查（`npm run typecheck`）通过；严禁 `git add -A` 误提工作区中既有未暂存改动。

## 审查重点（Review Focus）

- **高亮黄/荧光绿强调色下按钮白字看不清**：当用户把色相滑块拖到 `H ∈ [60, 145]` 且色度较高时，浅色反白字会低于 4.5:1；引擎必须先压低浅色模式下 `accent` 的 `L` 或切换 `accent-ink` 为深墨色，并通过 360° 全色相矩阵测试钉死。
- **自定义主题编辑器实时预览未保存时关闭弹窗/取消**：若用户拖动滑块触发 `:root` 实时预览后直接按 ESC、点遮罩或“取消”关闭 `SettingsModal`，界面若不恢复原主题会导致视觉与持久化状态分裂；需在 `SettingsModal` 关闭/放弃编辑时清除 `previewOverride` 并还原激活主题。
- **同明暗基调下切换预设不刷新 ECharts / WaveSurfer**：从 Paper（light）切到护眼豆沙（light）或拖动自定义滑块时，`data-theme` 始终为 `'light'`，`MutationObserver` 原先仅监听 `['data-theme', 'data-surface']` 会漏触发；必须监听 `data-theme-rev` 并在每次 `applyThemeToDocument` 递增。
- **删除正在使用的自定义主题或反转 `base`（浅改深）**：删除 `preferredLightThemeId` 正在引用的自定义方案，或将它从 `light` 改为 `dark` 后，该轨道若仍指向失效 ID 会导致跟随系统切回失效主题；Store 必须自动将其回退到 `'editorial-paper'` / `'editorial-ink'`。
- **旧版 `localStorage` 迁移与损坏 JSON 容错**：老用户本地仅有 `{ theme: 'dark' }`，或手工篡改 `customThemes` 含非法 `accentHue: NaN` / 超长名称 / 与预设重名 ID 时，启动不能白屏崩溃，必须安全清洗并保留有效字段。

---

### 文件结构

| 操作 | 文件路径 | 职责 |
|---|---|---|
| 创建 | `src/renderer/src/lib/theme-engine.ts` | OKLCH ↔ linear sRGB ↔ WCAG 对比度纯数学计算、`ThemeRecipe` 语义 Token 全量派生与可读性指标输出 |
| 创建 | `src/renderer/src/lib/theme-presets.ts` | 8 套精选预设 `THEME_PRESETS`、5 种画布色调 `THEME_TINTS`、3 档对比度 `THEME_CONTRASTS`、8 枚色珠 `ACCENT_SWATCHES`、主题查询工具 |
| 创建 | `tests/theme-engine.test.ts` | 验证 8 套预设 + 360 组边界配方的 Token 格式与全量 WCAG 对比度约束 |
| 修改 | `src/renderer/src/stores/settings.store.ts` | 扩展 `themeMode` / 双轨首选 ID / `customThemes`，导出纯合并函数 `mergeSettingsState` 与自定义 CRUD actions |
| 创建 | `tests/settings-theme-store.test.ts` | 验证旧版 `theme` 迁移、双轨记忆、恶意/损坏数据清洗、12 套上限及删除/反转基调回退 |
| 修改 | `src/renderer/src/lib/css-color.ts` | `observeThemeScope` 的 `attributeFilter` 增加 `'data-theme-rev'` |
| 修改 | `src/renderer/src/lib/theme.ts` | 升级 `resolveActiveTheme`、`applyThemeToDocument`（含静态清除、内联写入与临时 `previewOverride`）及 `initThemeSync` |
| 创建 | `src/renderer/src/components/layout/ThemeQuickSwitcher.tsx` | 顶栏主题速选 Popover（模式切换 + 双轨提示 + 浅/深预设与自定义网格 + 直达设置入口） |
| 修改 | `src/renderer/src/components/layout/AppShell.tsx` | 替换顶栏循环按钮，接收并渲染主题速选插槽/回调 props |
| 修改 | `src/renderer/src/components/layout/index.ts` | 导出 `ThemeQuickSwitcher`（按原有导出方式同步） |
| 创建 | `src/renderer/src/components/settings/ThemeSettingsSection.tsx` | 「02 外观与主题」设置区：模式与双轨状态、微型预览主题网格、实时预览轻度自定义编辑器（含色相滑块与对比度徽标） |
| 修改 | `src/renderer/src/components/settings/SettingsModal.tsx` | 升级为 3 分组导航（新增 `appearance` 组并支持 `initialGroup` 定位），关闭时保障清除临时预览 |
| 修改 | `src/renderer/src/components/layout/CommandPalette.tsx` | 更新主题循环描述、新增「打开外观与主题设置」及全量主题快速切换搜索条目 |
| 修改 | `src/renderer/src/pages/DesignGalleryPage.tsx` | 同步 `settings.store` 从 `theme` / `setTheme` 到 `themeMode` / `setThemeMode` |
| 修改 | `src/renderer/src/App.tsx` | 串联 `ThemeQuickSwitcher`、双轨 `cycleThemeMode`、`SettingsModal` 初始分组与 `CommandPalette` |

---

### 任务 1：OKLCH 对比度引擎与 8 套内置预设注册表

**文件：**
- 创建：`src/renderer/src/lib/theme-engine.ts`
- 创建：`src/renderer/src/lib/theme-presets.ts`
- 测试：`tests/theme-engine.test.ts`

- [ ] **步骤 1：编写失败的测试 `tests/theme-engine.test.ts`**

覆盖以下断言：
1. 导出 `THEME_TOKEN_KEYS`（32 个精确 CSS 变量名，含 27 个 `--color-*` 与 5 个 `--shadow-*`：`--color-canvas`、`--color-surface`、`--color-surface-sunken`、`--color-line`、`--color-line-strong`、`--color-ink`、`--color-ink-2`、`--color-ink-3`、`--color-ink-4`、`--color-accent`、`--color-accent-hover`、`--color-accent-soft`、`--color-accent-ink`、`--color-focus`、`--color-ok`、`--color-ok-soft`、`--color-ok-ink`、`--color-warn`、`--color-warn-soft`、`--color-warn-ink`、`--color-bad`、`--color-bad-soft`、`--color-bad-ink`、`--color-wave-unplayed`、`--color-wave-played`、`--color-wave-active`、`--color-backdrop`、`--shadow-sm`、`--shadow-md`、`--shadow-lg`、`--shadow-card`、`--shadow-float`，测试断言精确键集合）。
2. 验证 `THEME_PRESETS` 恰好包含 8 套预设（4 浅 + 4 深），ID 唯一，且 `editorial-paper` 与 `editorial-ink` 标记 `useStaticCssTokens: true`。
3. 遍历 `THEME_PRESETS` 全部 8 套及全量边界矩阵（`base` × 5 `tint` × 3 `contrast` × 12 步进色相 `0, 30, ..., 330`，共 360 组）：
   - 每个颜色 Token 匹配合法 `oklch(...)` 且不含 `NaN`/`Infinity`；
   - `contrastRatio(ink, canvas) >= 7.0`、`contrastRatio(ink, surface) >= 7.0`（当 `contrast === 'high'` 时 `>= 10.0`）；
   - `contrastRatio(ink3, canvas) >= 4.5`、`contrastRatio(ink3, surface) >= 4.5`；
   - `contrastRatio(accent, surface) >= 4.5`；
   - `contrastRatio(accentInk, accent) >= 4.5`；
   - 专门针对高亮黄绿区间 `accentHue ∈ [65, 95, 115, 135]`（`base: 'light'`, `accentChroma: 0.18`）断言 `contrastRatio(accentInk, accent) >= 4.5`；
   - 验证 `evaluateRecipeReadability(recipe)` 返回 `inkOnSurfaceRatio`、`accentInkRatio`、`wcagLevel`（`'AA' | 'AAA'`）。

```ts
import { describe, expect, it } from 'vitest'
import {
  THEME_TOKEN_KEYS,
  computeOklchContrastRatio,
  deriveThemeTokens,
  evaluateRecipeReadability,
  parseOklchString,
  type ThemeBase,
  type ThemeContrast,
  type ThemeTint
} from '../src/renderer/src/lib/theme-engine'
import { THEME_PRESETS } from '../src/renderer/src/lib/theme-presets'

const TINTS: ThemeTint[] = ['paper', 'neutral', 'sage', 'cool', 'warm']
const CONTRASTS: ThemeContrast[] = ['soft', 'standard', 'high']
const BASES: ThemeBase[] = ['light', 'dark']
const HUES = [0, 30, 60, 65, 90, 95, 120, 150, 180, 210, 240, 270, 300, 330]

describe('theme-engine OKLCH 派生与对比度校验', () => {
  it('THEME_PRESETS 包含 4 浅 + 4 深共 8 套唯一预设', () => {
    expect(THEME_PRESETS).toHaveLength(8)
    const ids = new Set(THEME_PRESETS.map((p) => p.id))
    expect(ids.size).toBe(8)
    expect(THEME_PRESETS.filter((p) => p.recipe.base === 'light')).toHaveLength(4)
    expect(THEME_PRESETS.filter((p) => p.recipe.base === 'dark')).toHaveLength(4)
    expect(THEME_PRESETS.find((p) => p.id === 'editorial-paper')?.useStaticCssTokens).toBe(true)
    expect(THEME_PRESETS.find((p) => p.id === 'editorial-ink')?.useStaticCssTokens).toBe(true)
  })

  it('全部 8 套预设均生成完整 Token 且满足 WCAG 对比度底线', () => {
    for (const preset of THEME_PRESETS) {
      const tokens = deriveThemeTokens(preset.recipe)
      for (const key of THEME_TOKEN_KEYS) {
        expect(tokens[key]).toBeTruthy()
        expect(tokens[key]).not.toContain('NaN')
      }
      const minInk = preset.recipe.contrast === 'high' ? 10.0 : 7.0
      expect(computeOklchContrastRatio(tokens['--color-ink'], tokens['--color-canvas'])).toBeGreaterThanOrEqual(minInk)
      expect(computeOklchContrastRatio(tokens['--color-ink'], tokens['--color-surface'])).toBeGreaterThanOrEqual(minInk)
      expect(computeOklchContrastRatio(tokens['--color-ink-3'], tokens['--color-canvas'])).toBeGreaterThanOrEqual(4.5)
      expect(computeOklchContrastRatio(tokens['--color-ink-3'], tokens['--color-surface'])).toBeGreaterThanOrEqual(4.5)
      expect(computeOklchContrastRatio(tokens['--color-accent'], tokens['--color-surface'])).toBeGreaterThanOrEqual(4.5)
      expect(computeOklchContrastRatio(tokens['--color-accent-ink'], tokens['--color-accent'])).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('全矩阵配方（含高亮黄/绿强调色）均自动钳位并达标 WCAG AA/AAA', () => {
    for (const base of BASES) {
      for (const tint of TINTS) {
        for (const contrast of CONTRASTS) {
          for (const accentHue of HUES) {
            const tokens = deriveThemeTokens({ base, tint, contrast, accentHue, accentChroma: 0.16 })
            expect(parseOklchString(tokens['--color-canvas'])).not.toBeNull()
            expect(parseOklchString(tokens['--color-accent'])).not.toBeNull()
            const minInk = contrast === 'high' ? 10.0 : 7.0
            expect(computeOklchContrastRatio(tokens['--color-ink'], tokens['--color-surface'])).toBeGreaterThanOrEqual(minInk)
            expect(computeOklchContrastRatio(tokens['--color-ink-3'], tokens['--color-surface'])).toBeGreaterThanOrEqual(4.5)
            expect(computeOklchContrastRatio(tokens['--color-accent'], tokens['--color-surface'])).toBeGreaterThanOrEqual(4.5)
            expect(computeOklchContrastRatio(tokens['--color-accent-ink'], tokens['--color-accent'])).toBeGreaterThanOrEqual(4.5)
          }
        }
      }
    }
  })

  it('evaluateRecipeReadability 返回准确的对比度与等级', () => {
    const report = evaluateRecipeReadability({
      base: 'light',
      tint: 'paper',
      contrast: 'standard',
      accentHue: 248
    })
    expect(report.inkOnSurfaceRatio).toBeGreaterThanOrEqual(7.0)
    expect(report.accentInkRatio).toBeGreaterThanOrEqual(4.5)
    expect(report.wcagLevel).toBe('AAA')
  })
})
```

- [ ] **步骤 2：运行测试验证失败**

运行：`npx vitest run tests/theme-engine.test.ts`
预期：FAIL，报错找不到 `../src/renderer/src/lib/theme-engine`。

- [ ] **步骤 3：实现 `src/renderer/src/lib/theme-engine.ts` 与 `src/renderer/src/lib/theme-presets.ts`**

在 `src/renderer/src/lib/theme-engine.ts` 中实现：
- 类型导出：`ThemeMode`, `ThemeBase`, `ThemeTint`, `ThemeContrast`, `ThemeRecipe`, `ThemeTokenKey`, `ThemeTokens`, `ReadabilityReport`
- 常量导出：`THEME_TOKEN_KEYS`（共 32 个精确 Token 键）
- 纯色彩数学函数：
  - `oklchToLinearSrgb(l, c, h)`（OKLCH → OKLab → LMS → linear sRGB，带二分 `c` 降阶至 `[0, 1]` sRGB gamut 安全边界，保证对比度计算准确）
  - `relativeLuminance(l, c, h)`（W3C WCAG 2.1 `0.2126*R + 0.7152*G + 0.0722*B`）
  - `parseOklchString(str)` / `formatOklch(l, c, h, alpha?)`
  - `computeOklchContrastRatio(fgOklch, bgOklch)`
- 核心派生函数：
  - `normalizeRecipe(raw: ThemeRecipe): Required<ThemeRecipe>`（色相归一化 `[0, 360)`，默认 `accentChroma` 为 light `0.115` / dark `0.135`，钳位 `0.02..0.19`）
  - `deriveThemeTokens(recipe: ThemeRecipe): ThemeTokens`：
    1. 按规格 4.1 生成 `canvas`、`surface`、`surface-sunken`、`line`、`line-strong`、`ink`、`ink-2`、`ink-3`、`ink-4`；并对 `ink`（对 `canvas`/`surface` 达 `7.0` 或 `10.0`）与 `ink-3`（对 `canvas`/`surface` 达 `4.5`）执行确定性亮度步进微调循环（最多 40 步，每次 `ΔL = 0.012`）。
    2. 按规格 4.2 生成 `accent`、`accent-hover`、`accent-soft`、`accent-ink`、`focus`：
       - 先迭代 `accent` 亮度保证 `contrastRatio(accent, surface) >= 4.5`（light 向暗压 `L` 最小到 `0.26`，dark 向亮提 `L` 最大到 `0.86`）。
       - 用浅反白 `oklch(0.990 0.004 H)` 与深反墨 `oklch(0.150 0.015 H)` 在当前 `accent` 上比对：若浅色基调下浅反白不够 `4.5:1`，先尝试压暗 `accent` 至最多 `L=0.34`；若浅反白与深反墨谁更高且能达标则选谁，确保 `contrastRatio(accentInk, accent) >= 4.5` 100% 成立。
    3. 派生 `ok` / `warn` / `bad` 及其 `-soft` / `-ink`、`wave-unplayed` / `wave-played` / `wave-active`、`backdrop` 与 5 个 `--shadow-*`。
  - `evaluateRecipeReadability(recipe: ThemeRecipe): ReadabilityReport`（返回 `{ inkOnSurfaceRatio, accentInkRatio, wcagLevel: inkOnSurfaceRatio >= 7 ? 'AAA' : 'AA' }`）。

在 `src/renderer/src/lib/theme-presets.ts` 中实现：
- 类型导出：`ThemePreset`, `CustomThemeItem`, `ResolvedThemeEntry`
- 常量导出：
  - `THEME_PRESETS: readonly ThemePreset[]`（规格第 3 节全部 8 套，精确 ID/name/shortName/recipe，`editorial-paper` 与 `editorial-ink` 含 `useStaticCssTokens: true`）
  - `THEME_TINTS: readonly { id: ThemeTint; label: string; description: string; swatchOklch: string }[]`
  - `THEME_CONTRASTS: readonly { id: ThemeContrast; label: string; description: string }[]`
  - `ACCENT_SWATCHES: readonly { id: string; label: string; hue: number; chroma: number }[]`（8 枚精选色珠）
- 查找工具：`findThemeById(id: string, customThemes: readonly CustomThemeItem[]): ResolvedThemeEntry | undefined`、`getAllThemes(customThemes: readonly CustomThemeItem[]): ResolvedThemeEntry[]`、`isBuiltinThemeId(id: string): boolean`。

- [ ] **步骤 4：运行测试验证通过**

运行：`npx vitest run tests/theme-engine.test.ts`
预期：PASS（4 passed）。

- [ ] **步骤 5：Commit**

```bash
git add -- src/renderer/src/lib/theme-engine.ts src/renderer/src/lib/theme-presets.ts tests/theme-engine.test.ts
git commit -m "feat(renderer): add OKLCH theme derivation engine and 8 preset themes"
```

---

### 任务 2：Settings Store 双轨主题状态、自定义 CRUD 与兼容迁移

**文件：**
- 修改：`src/renderer/src/stores/settings.store.ts`
- 创建：`tests/settings-theme-store.test.ts`

- [ ] **步骤 1：编写失败的测试 `tests/settings-theme-store.test.ts`**

测试纯迁移函数 `mergeSettingsState(persistedState, currentState)` 与 `useSettingsStore` 的 actions（在 Node 下直接运行，无需 DOM）：
1. 旧版持久化 `{ theme: 'dark', hideTranscript: true }` 迁移为 `themeMode: 'dark'`、`preferredDarkThemeId: 'editorial-ink'`、`preferredLightThemeId: 'editorial-paper'`，且保留 `hideTranscript: true`。
2. `selectTheme('sage-eye-care')` 设 `themeMode = 'light'`、`preferredLightThemeId = 'sage-eye-care'`，且不改动 `preferredDarkThemeId`；随后 `selectTheme('midnight-indigo')` 设 `themeMode = 'dark'`、`preferredDarkThemeId = 'midnight-indigo'`，且 `preferredLightThemeId` 保持 `'sage-eye-care'`。
3. `setThemeMode('system')` 切换模式为 `'system'` 同时保留双轨首选不变。
4. `createCustomTheme` 正常创建并可激活；创建第 13 套时返回 `null` 且保持列表长度 `12`（`MAX_CUSTOM_THEMES`）。
5. `updateCustomTheme` 将一个正处于 `preferredLightThemeId` 的自定义主题从 `base: 'light'` 改为 `base: 'dark'` 时，自动将 `preferredLightThemeId` 回退为 `'editorial-paper'`，将 `preferredDarkThemeId` 更新为该主题 ID，若原本在 `'light'` 模式则同步切到 `'dark'`。
6. `deleteCustomTheme` 删除正激活的自定义主题时，自动将对应轨道（`preferredLightThemeId` / `preferredDarkThemeId`）回退至 `'editorial-paper'` / `'editorial-ink'`。
7. 损坏的持久化输入（`customThemes` 含重复 ID、与预设冲突 ID `editorial-paper`、空名称、`accentHue: NaN`、或 `preferredLightThemeId` 被篡改为深色预设 `'editorial-ink'`）经 `mergeSettingsState` 清洗后，不崩溃且安全回退。

- [ ] **步骤 2：运行测试验证失败**

运行：`npx vitest run tests/settings-theme-store.test.ts`
预期：FAIL，报错找不到 `mergeSettingsState` / 新方法。

- [ ] **步骤 3：修改 `src/renderer/src/stores/settings.store.ts`**

按规格 2.2 实现并导出：
- `MAX_CUSTOM_THEMES = 12`、`DEFAULT_LIGHT_THEME_ID = 'editorial-paper'`、`DEFAULT_DARK_THEME_ID = 'editorial-ink'`
- 保留兼容类型别名 `export type ThemePreference = ThemeMode` 与 `export type ResolvedTheme = ThemeBase`（或明确更新所有引用点）
- 纯函数 `sanitizeCustomTheme(raw, existingIds)` 与 `mergeSettingsState(persistedState, currentState)`
- Store 字段：`themeMode`、`preferredLightThemeId`、`preferredDarkThemeId`、`customThemes`
- Store actions：`setThemeMode`、`selectTheme`、`createCustomTheme`、`updateCustomTheme`、`deleteCustomTheme`、`duplicateThemeAsCustom`

- [ ] **步骤 4：运行测试验证通过**

运行：`npx vitest run tests/settings-theme-store.test.ts`
预期：PASS。

- [ ] **步骤 5：Commit**

```bash
git add -- src/renderer/src/stores/settings.store.ts tests/settings-theme-store.test.ts
git commit -m "feat(renderer): add dual-track theme preferences and custom theme store CRUD"
```

---

### 任务 3：DOM 应用同步层与 Canvas 作用域监听升级

**文件：**
- 修改：`src/renderer/src/lib/css-color.ts`（`observeThemeScope` 的 `attributeFilter`）
- 修改：`src/renderer/src/lib/theme.ts`
- 修改：`src/renderer/src/pages/DesignGalleryPage.tsx`（同步 `themeMode` / `setThemeMode` 避免类型中断）

- [ ] **步骤 1：更新 `src/renderer/src/lib/css-color.ts` 的 `observeThemeScope`**

在 `observeThemeScope`（第 98 行）将 `attributeFilter` 由 `['data-theme', 'data-surface']` 更新为 `['data-theme', 'data-surface', 'data-theme-rev']`，并在注释中说明 `data-theme-rev` 用于同基调预设切换或自定义调色时通知 WaveSurfer 与 ECharts 重采样。

- [ ] **步骤 2：重写 `src/renderer/src/lib/theme.ts` 主题解析与 DOM 下发**

实现并导出：
- `getSystemDarkMode(): boolean`
- `resolveThemeBase(mode: ThemeMode, systemIsDark?: boolean): ThemeBase`
- `resolveActiveTheme(state: Pick<SettingsState, 'themeMode' | 'preferredLightThemeId' | 'preferredDarkThemeId' | 'customThemes'>, systemIsDark?: boolean): ResolvedThemeEntry`
- `applyThemeToDocument(target: ResolvedThemeEntry, previewRecipe?: ThemeRecipe | null): ThemeBase`：
  - 若传入 `previewRecipe`（编辑器实时预览）或 `!target.useStaticCssTokens`：计算 `deriveThemeTokens(recipe)` 并将 `THEME_TOKEN_KEYS` 逐一 `setProperty` 到 `document.documentElement.style`；
  - 若 `target.useStaticCssTokens && !previewRecipe`：对 `THEME_TOKEN_KEYS` 逐一调用 `document.documentElement.style.removeProperty(key)`，回归 `styles/index.css` 静态规则；
  - 设置 `document.documentElement.dataset.theme = activeBase`、`dataset.themeId = target.id`、`dataset.themeRev = String(++themeRev)`、`style.colorScheme = activeBase`。
- `applyCurrentStoreTheme(previewRecipe?: ThemeRecipe | null): ResolvedThemeEntry`
- `setThemePreview(previewRecipe: ThemeRecipe | null): void`（供设置页自定义编辑器实时驱动预览与退出还原）
- `initThemeSync(): () => void`（监听 `useSettingsStore` 主题相关字段与 `prefers-color-scheme` `change` 事件）。

- [ ] **步骤 3：同步 `src/renderer/src/pages/DesignGalleryPage.tsx` 中的 Store 引用**

将第 81、87、277–278、339–340 行的 `ThemePreference` / `theme` / `setTheme` 改为 `ThemeMode` / `themeMode` / `setThemeMode`（其余预览对比逻辑不动）。

- [ ] **步骤 4：运行 `npm run typecheck` 验证（注：需先确认 `App.tsx` 等调用方在任务 6 前是否暂有依赖，若 `AppShell` / `App.tsx` 仍引用旧 `theme` 可先查看报错并在任务 3 保留或一并验证）**

注意：若 `App.tsx` 在本任务尚未修改时仍引 `s.theme` 与 `resolveTheme`，可在 `theme.ts` / `settings.store.ts` 暂不删除兼容导出直到任务 6，或者按计划先检查 `npm run typecheck` 仅 `theme.ts` / `css-color.ts` / `DesignGalleryPage.tsx` 自身无问题，到任务 6 完成后执行全量 `typecheck` 并清理临时兼容导出（推荐：任务 3 保留向后兼容函数或明确标注到任务 6 收口，保证每步可独立编译通过！）。
因此，在任务 2/3 中暂时保留 `settings.store.ts` 的只读兼容 getter 或在任务 6 之前保持 `theme.ts` 导出 `resolveTheme` / `applyThemeToDocument` 不中断现有 `App.tsx`，并在任务 6 完成全量接入后移除旧签名，确保每个 commit 都是绿色的 `npm run typecheck`！

- [ ] **步骤 5：验证 `npm run typecheck && npm run test` 并 Commit**

运行：`npm run typecheck && npm run test`
预期：全部通过，零错误。

```bash
git add -- src/renderer/src/lib/css-color.ts src/renderer/src/lib/theme.ts src/renderer/src/pages/DesignGalleryPage.tsx
git commit -m "feat(renderer): update theme DOM applicator and Canvas scope observer"
```

---

### 任务 4：顶栏主题速选 Popover（`ThemeQuickSwitcher`）与 `AppShell` 集成

**文件：**
- 创建：`src/renderer/src/components/layout/ThemeQuickSwitcher.tsx`
- 修改：`src/renderer/src/components/layout/AppShell.tsx`
- 修改：`src/renderer/src/components/layout/index.ts`

- [ ] **步骤 1：创建 `src/renderer/src/components/layout/ThemeQuickSwitcher.tsx`**

实现组件 `ThemeQuickSwitcher`：
- Props：`themeMode: ThemeMode`、`activeTheme: ResolvedThemeEntry`、`preferredLightThemeId: string`、`preferredDarkThemeId: string`、`customThemes: readonly CustomThemeItem[]`、`onSelectMode: (mode: ThemeMode, event?: MouseEvent<HTMLElement>) => void`、`onSelectTheme: (themeId: string, event?: MouseEvent<HTMLElement>) => void`、`onOpenAppearanceSettings: () => void`
- 使用仓库内置 `Popover`（`placement="bottom-end"`，`className="w-72 p-3"`）与 `Segmented`（`size="sm"`，三项 `浅色` / `深色` / `跟随系统`）。
- 触发器按钮显示当前模式图标（`SunIcon` / `MoonIcon` / `MonitorIcon`）+ 宽屏短标签（`themeMode === 'system' ? \`系统 · ${activeTheme.shortName}\` : activeTheme.shortName`）。
- 浮层内部按「浅色系」与「深色系」两组展示全部预设 + `customThemes`，每张色卡以 `deriveThemeTokens(item.recipe)` 的 `['--color-canvas']` / `['--color-surface']` / `['--color-accent']` 绘制 3 色圆点，高亮当前激活项并标注「系统浅/深首选」小标，底部提供「自定义与管理主题…」按钮（点击 `close()` 后调用 `onOpenAppearanceSettings()`）。

- [ ] **步骤 2：修改 `src/renderer/src/components/layout/AppShell.tsx` 与 `index.ts`**

- 在 `AppShellProps` 中新增可选 `themeSwitcher?: ReactNode`（取代原本单一的 `theme` + `onCycleTheme` 按钮，或在未传 `themeSwitcher` 时保留兼容），在顶栏右区渲染 `{themeSwitcher}`。
- 在 `src/renderer/src/components/layout/index.ts` 导出 `ThemeQuickSwitcher`。

- [ ] **步骤 3：运行 `npm run typecheck` 验证通过并 Commit**

运行：`npm run typecheck && npm run test`
预期：通过。

```bash
git add -- src/renderer/src/components/layout/ThemeQuickSwitcher.tsx src/renderer/src/components/layout/AppShell.tsx src/renderer/src/components/layout/index.ts
git commit -m "feat(renderer): add header ThemeQuickSwitcher popover component"
```

---

### 任务 5：设置弹窗「02 外观与主题」工作台与轻度自定义编辑器

**文件：**
- 创建：`src/renderer/src/components/settings/ThemeSettingsSection.tsx`
- 修改：`src/renderer/src/components/settings/SettingsModal.tsx`

- [ ] **步骤 1：创建 `src/renderer/src/components/settings/ThemeSettingsSection.tsx`**

实现组件 `ThemeSettingsSection`，严格覆盖规格第 5.2 节全部要求：
- **模式与双轨首选状态条**：`Segmented` 选择 `浅色 / 深色 / 跟随系统`，并排展示当前绑定的「系统浅色首选」与「系统深色首选」主题名称胶囊。
- **主题库缩略预览网格（内置 8 套 + 我的自定义 N/12）**：
  - 使用 `deriveThemeTokens(item.recipe)` 为每个卡片内部的微缩 UI 骨架（标题栏、卡片文本行、主强调按钮、3 段波形条）赋予独立 CSS 变量，无需切换全局即可预览真实质感；
  - 非自定义预设右下角提供「基于此微调」（`CopyIcon` / 文字按钮），点击后以该预设配方初始化新草稿打开编辑器；
  - 自定义主题卡片右上角提供「编辑」（`PenLineIcon`）与「删除」（`TrashIcon`）图标按钮（带确认态或直接安全删除并可再新建，删除当前激活主题时自动回退）；
  - 网格末尾提供 `+ 新建自定义主题` 按钮（达 12 套上限时禁用并提示已达上限）。
- **轻度自定义编辑器（创建 / 编辑草稿状态机）**：
  - 打开编辑器时保存草稿 `{ mode: 'create' | 'edit', editingId?: string, name: string, recipe: ThemeRecipe }`，并通过 `useEffect` 调用 `setThemePreview(draft.recipe)` 实时预览整页效果；
  - 提供「方案名称」`Input`（1~24 字校验提示）、「明暗基调」`Segmented`、「画布色调倾向」5 枚风格胶囊、「主强调色」8 枚精选色珠 + `0°–360°` 彩虹轨道色相 `Slider`、「阅读对比度」3 档 `Segmented`；
  - 实时渲染 `evaluateRecipeReadability(draft.recipe)` 的对比度胶囊（如 `正文 11.2:1 · AAA` / `按钮 6.4:1 · AA+`）；
  - 点击「保存方案」调用 `createCustomTheme` 或 `updateCustomTheme`（新建时自动激活）并关闭编辑器；点击「放弃」时调用 `setThemePreview(null)` 还原并关闭编辑器；
  - 组件卸载或外部弹窗关闭（`isOpen === false`）时，确保 `useEffect` cleanup 调用 `setThemePreview(null)` 恢复原本主题。

- [ ] **步骤 2：修改 `src/renderer/src/components/settings/SettingsModal.tsx`**

- 扩展 `SettingsGroup = 'preferences' | 'appearance' | 'ai'`，新增 `initialGroup?: SettingsGroup` prop。
- 每次 `isOpen` 变为 `true` 时，根据 `initialGroup ?? 'preferences'` 初始化 `activeGroup` 并滚动定位至对应分组（当 `initialGroup === 'appearance'` 时定位到 `appearanceSectionRef`）。
- 左侧导航与窄屏快跳栏更新为 3 组：`01 训练偏好`、`02 外观与主题`、`03 AI 模型与密钥`。
- 在 `01 训练偏好` 与 `03 AI 模型与密钥` 之间插入 `ThemeSettingsSection`（`isModalOpen={isOpen}`），明确不传 `lockPreferences`（模考期间仍可自由切换护眼主题）。

- [ ] **步骤 3：运行 `npm run typecheck` 验证通过并 Commit**

运行：`npm run typecheck && npm run test`
预期：通过。

```bash
git add -- src/renderer/src/components/settings/ThemeSettingsSection.tsx src/renderer/src/components/settings/SettingsModal.tsx
git commit -m "feat(renderer): add appearance and custom theme editor to SettingsModal"
```

---

### 任务 6：全应用串联、`CommandPalette` 升级与清理旧兼容代码

**文件：**
- 修改：`src/renderer/src/App.tsx`
- 修改：`src/renderer/src/components/layout/CommandPalette.tsx`
- 修改：`src/renderer/src/stores/settings.store.ts`（清理任务 3 保留的临时兼容别名）
- 修改：`src/renderer/src/lib/theme.ts`（清理旧单轨兼容导出）

- [ ] **步骤 1：升级 `src/renderer/src/components/layout/CommandPalette.tsx`**

- 更新主题动作 Props：`onCycleThemeMode: () => void`、`themeModeLabel: string`、`themes: readonly ResolvedThemeEntry[]`、`activeThemeId: string`、`onSelectTheme: (id: string) => void`、`onOpenAppearanceSettings: () => void`。
- 保留 `action-theme`（在 `浅色 / 深色 / 跟随系统` 间循环切换，自动应用对应轨道首选主题）。
- 新增 `action-appearance-settings`（「打开外观与主题设置」）。
- 为所有预设及自定义主题生成搜索条目（`id: \`theme-${t.id}\``，`title: \`切换主题：${t.name}\``，支持按中文名、短名、浅色/深色/自定义关键字搜索，当前激活项附 `当前启用` badge）。

- [ ] **步骤 2：串联 `src/renderer/src/App.tsx`**

- 订阅 `useSettingsStore` 的 `themeMode`、`preferredLightThemeId`、`preferredDarkThemeId`、`customThemes`、`setThemeMode`、`selectTheme`。
- 维护 `settingsInitialGroup: 'preferences' | 'appearance' | 'ai'` 状态：点击顶栏「模型与设置」打开 `'preferences'`，点击 `ThemeQuickSwitcher` 或命令面板「外观与主题」时打开 `'appearance'`。
- 实现 `handleSelectThemeMode` 与 `handleSelectTheme`，在视觉基调或主题 ID 变化时通过 `runCircularThemeTransition` 包裹状态更新与 `applyCurrentStoreTheme()`。
- 向 `AppShell` 传入 `<ThemeQuickSwitcher ... />`，向 `CommandPalette` 传入全量主题与模式切换回调。

- [ ] **步骤 3：清理 `settings.store.ts` 与 `theme.ts` 中的临时旧兼容接口**

确认仓库中已无 `s.theme`、`setTheme`、`ThemePreference`、`applyThemeToDocument(pref)` 的残留引用（通过 `grep` 核实）。

- [ ] **步骤 4：运行完整工程门禁验证并 Commit**

运行：`npm run typecheck && npm run test && npm run build`
预期：类型检查零错误、全部单元测试通过（含原有测试 + `theme-engine.test.ts` + `settings-theme-store.test.ts`）、Electron 三段构建（main/preload/renderer）成功产出 `out/`。

```bash
git add -- src/renderer/src/App.tsx src/renderer/src/components/layout/CommandPalette.tsx src/renderer/src/stores/settings.store.ts src/renderer/src/lib/theme.ts
git commit -m "feat(renderer): wire custom themes into AppShell, CommandPalette, and App"
```
