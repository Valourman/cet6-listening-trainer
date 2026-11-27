# Phase 1：创意方向与设计语言定稿（A + B 混合方向）

> **状态**：已锁定 **A「声学编辑部 Editorial Listening」+ B「录音棚控制台 Studio Console」混合方向**，将作为 Phase 2–9 全应用设计系统与交互实现的唯一视觉与工程基准。
> **规范依据**：`docs/08-前端视觉重构提示词.md`、`PROJECT.md` 契约，并结合 `modern-web-guidance`（`component-specific-light-dark-theme` / `dark-mode-toggle` / `color` / `size-aware-styling` / `viewport-aware-dropdowns` / `motion` / `accessibility`）核验落地约束。

---

## 1. 三方向对比与锁定 A + B 混合方向

### 1.1 四维方案对比表

| 对比维度 | 方向 A：声学编辑部<br>Editorial Listening | 方向 B：录音棚控制台<br>Studio Console | 方向 C：静谧专注<br>Calm Focus | **锁定方案：A + B 混合方向**<br>Editorial Browse × Studio Listen |
|---|---|---|---|---|
| **一句话概念** | 把四六级真题库与精听阅读做成一份可聆听的学术期刊 | 把精听训练变成一台精密、冷静、高掌控感的声学监听台 | 以极简留白消除一切干扰的冥想式轻学习空间 | **浏览即翻阅期刊（Editorial），进卷即关灯监听（Studio）** |
| **字体方案** | Display 衬线（Instrument Serif）+ 人文无衬线（Plus Jakarta Sans）+ 等宽 Mono | 几何无衬线工程字 + 等宽时间码（JetBrains Mono）+ `tabular-nums` | 温和无衬线 + 宽松行距 + 弱对比标题 | **A 的编辑排版语言主导航与英文阅读；B 的等宽刻度主导时间码、分数与听写** |
| **色彩策略** | 暖白纸张底 `#f9f6f1` + 墨黑文字 `#1b1610` + 深普鲁士蓝 `#125386` + 1px 细线 | 深炭黑 console 底 `#06080b` + 微暖高对比字 `#efece7` + 声学琥珀 LED `#f0a226` | 柔灰白 `#f6f7f6` + 低饱和鼠尾草绿 | **全站支持暖白 Editorial（Light）/ 暖炭（Dark）；进入 `PlayerPage` 激活 `[data-surface="studio"]` 精听暗场** |
| **构图与分隔** | 严整多栏编辑栅格、1px 细线框、零多余阴影盒子、编号分隔 Section | 容器查询三区精密面板、精密刻度线、状态点与紧凑控制条 | 单栏居中大留白、极少边框与弱结构边界 | **浏览页去卡中卡、细线分栏；播放器采用 `@container` 三区自适应 Console 布局** |
| **动效气质** | 报刊翻页与版面揭示（`240ms`） | 硬件推子阻尼与精准瞬间状态切换（`80ms–150ms`） | 极慢呼吸式淡入淡出 | **进卷/交卷拥有电影感仪式（`520ms`）；答题/计时/听写期间保持绝对静止** |
| **对专注学习的帮助** | 暖纸张大幅降低长时读屏炫光；出版级 16–17px 英文排版提高扫读吞吐 | 关灯暗场压缩周边亮度噪声，把视觉锚点锁定在声波与当前句 | 极低刺激度，适合轻量复习，但不利于高密度题库检索 | **用物理场景切换分隔「找题/复盘」与「沉浸精听」两种心智模式，建立 30–120 分钟专注学习仪式感** |
| **主要风险与缓解** | 过度复古易显静态博客 → 用现代精密操作条、等宽数据列与命令面板平衡 | 全站纯黑易使白天题库/统计检索压抑 → 仅精听场域默认关灯，且全站提供一键明/暗双主题 | 信息密度过低、52 套真题与 10 大主题需要频繁滚屏 → 不采纳为主基调，仅吸收其「克制与留白」 | **明→暗瞬间切换可能闪屏 → 结合 View Transitions 与 `[data-surface="studio"]` 背景/颜色作用域同步切换；`reduced-motion` 降级为纯淡切** |

---

### 1.2 指导全应用取舍的 5 条设计原则

1. **心智分区（Browse in Paper, Listen in Studio）**：真题库、错题本、统计、写作翻译列表、生词本等「检索 / 规划 / 复盘」态默认使用 Editorial Listening 纸张语言；点击进入 `PlayerPage` 后通过「关灯」转场切换至 `[data-surface="studio"]` 暗场，形成专注屏障，减少环境视觉干扰。
2. **结构靠版式与 1px 细线，拒绝卡中卡**：同一视野内最多一层 `surface`，Section A / B / C 统一使用排版编号（`01 · SECTION A` / `02 · SECTION B` / `03 · SECTION C`）与 1px 细线分隔，严禁紫蓝多色渐变、多层嵌套边框卡片与滥用毛玻璃。
3. **可读性压倒一切装饰（Content First）**：英文原文、题干与选项正文固定 `16px–17px`、行高 `1.68`、单行宽度限制 `68ch`（60–75 字符黄金区间）；所有语义文本严格满足 WCAG 2.2 AA（≥ 4.5:1）。
4. **数字即刻度（Tabular Telemetry）**：全部得分、时间码、音频时长、倒计时、正确率、词数强制使用等宽字体与 `font-variant-numeric: tabular-nums`，确保实时计数零水平抖动。
5. **静默于作答，生动于转场**：进卷、交卷成绩单、面板弹出拥有克制而有记忆点的动态反馈；一旦进入听音、答题、倒计时或听写输入态，除当前句推进与播放头外，周边界面保持绝对静止。

---

## 2. OKLCH 色彩体系与 WCAG 2.2 AA 精确对比度表

> 以下全部 Token 均通过 CSS Color 4 OKLCH → OKLab → Linear sRGB → 8-bit sRGB 转换脚本精确验证：**100% 落入 sRGB 色域（`inGamut === true`）**，无色域裁切失真。
> **CSS 工程约束（遵循 `modern-web-guidance`）**：
> - 严禁使用 `color-mix(in oklch, ...)` 混合低色度中性色（规避 Chromium 低色度 `< 0.02` 偏品红问题），混色场景统一使用 `color-mix(in oklab, ...)` 或直接消费预定义 Token。
> - 设置 `color-scheme` 的容器（如 `[data-surface="studio"]`）必须同时显式声明 `background-color` 与 `color` / `accent-color`，且不可把设计 Token 用 `@property` 注册为 `<color>`，确保子树的 `light-dark()` / 语义 Token 能正确重新解析。

### 2.1 三套完整语义色表（Light / Dark / Studio Console）

#### A. Editorial Listening 亮色主题（`[data-theme="light"]`，默认浏览态）

| 语义 Token | OKLCH 值 | sRGB Hex | 用途规范 |
|---|---|---|---|
| `--color-canvas` | `oklch(0.975 0.008 85)` | `#f9f6f1` | 暖白纸张主画布（无炫光） |
| `--color-surface` | `oklch(0.992 0.004 85)` | `#fefcf9` | 内容表面 / 卡片 / 顶栏 / 侧栏 |
| `--color-surface-sunken` | `oklch(0.945 0.010 82)` | `#f0ece5` | 凹槽底 / 表格斑马 / 次级输入框底 |
| `--color-line` | `oklch(0.885 0.012 82)` | `#ddd8d0` | 1px 编辑纯装饰细线分隔 |
| `--color-line-strong` | `oklch(0.615 0.015 80)` | `#89847b` | 控件描边 / 刻度主线 / 滚动条滑块（`surface` 与 `surface-sunken` 均 ≥ 3.0:1） |
| `--color-ink` | `oklch(0.205 0.014 70)` | `#1b1610` | 暖墨黑主文字 / 刊头标题 |
| `--color-ink-2` | `oklch(0.365 0.014 72)` | `#433d37` | 正文次级文字 / 题干说明 |
| `--color-ink-3` | `oklch(0.495 0.012 75)` | `#66615a` | 辅助标签 / 年份元数据（≥ 4.5:1） |
| `--color-ink-4` | `oklch(0.585 0.010 78)` | `#7f7b75` | **仅限非信息装饰/禁用占位符**（禁止用于信息正文） |
| `--color-accent` | `oklch(0.430 0.105 248)` | `#125386` | 深普鲁士蓝主强调色 |
| `--color-accent-hover` | `oklch(0.370 0.092 248)` | `#0b426d` | 主按钮悬停态 |
| `--color-accent-soft` | `oklch(0.945 0.022 248)` | `#e2effb` | 选中浅底 / 激活导航背景 |
| `--color-accent-ink` | `oklch(0.990 0.004 85)` | `#fdfcf9` | 主强调底反白文字 |
| `--color-focus` | `oklch(0.465 0.118 248)` | `#0f5d97` | `:focus-visible` 高对比焦环 |
| `--color-ok` / `--color-ok-soft` | `oklch(0.455 0.105 155)` / `oklch(0.950 0.024 155)` | `#12673c` / `#e3f4e8` | 答对 / 已掌握 / 校验通过 |
| `--color-warn` / `--color-warn-soft` | `oklch(0.485 0.105 65)` / `oklch(0.955 0.030 78)` | `#875009` / `#fceeda` | 提醒 / 盲听 / 延考 / 标记题 |
| `--color-bad` / `--color-bad-soft` | `oklch(0.485 0.165 22)` / `oklch(0.952 0.022 22)` | `#a82731` / `#feeae8` | 答错 / 异常告警 |
| `--color-wave-unplayed` / `played` / `active` | `oklch(0.555 0.016 80)` / `oklch(0.430 0.105 248)` / `oklch(0.370 0.092 248)` | `#787269` / `#125386` / `#0b426d` | 明亮模式精听切换时波形配色（全态在 `surface` / `surface-sunken` 均 ≥ 3.0:1） |

#### B. 全应用深色主题（`[data-theme="dark"]`）

| 语义 Token | OKLCH 值 | sRGB Hex | 用途规范 |
|---|---|---|---|
| `--color-canvas` | `oklch(0.165 0.009 75)` | `#110e0a` | 暖炭黑主画布 |
| `--color-surface` | `oklch(0.210 0.010 75)` | `#1b1813` | 抬升表面 / 面板 / 侧栏 |
| `--color-surface-sunken` | `oklch(0.140 0.008 75)` | `#0b0906` | 深凹槽 / 输入底 |
| `--color-line` / `--color-line-strong` | `oklch(0.310 0.012 75)` / `oklch(0.515 0.014 75)` | `#34302a` / `#6c665f` | 暗色 1px 装饰细线 / 控件强描边与滑块（≥ 3.0:1） |
| `--color-ink` / `--color-ink-2` / `--color-ink-3` | `oklch(0.935 0.008 82)` / `oklch(0.805 0.010 80)` / `oklch(0.680 0.010 78)` | `#ece9e4` / `#c3bfb8` / `#9c9892` | 三级暖白文字（全员 ≥ 6.1:1） |
| `--color-accent` / `hover` / `soft` / `ink` | `oklch(0.710 0.130 245)` / `oklch(0.760 0.125 245)` / `oklch(0.270 0.045 245)` / `oklch(0.155 0.015 245)` | `#53a9ed` / `#67b9fb` / `#12283b` / `#070d12` | 暗色高明度普鲁士蓝强调 |
| `--color-focus` | `oklch(0.740 0.135 245)` | `#58b3fa` | 暗色清晰焦环 |
| `--color-ok` / `--color-ok-soft` | `oklch(0.745 0.135 155)` / `oklch(0.255 0.045 155)` | `#5bc586` / `#0e2919` | 暗色正确状态 |
| `--color-warn` / `--color-warn-soft` | `oklch(0.785 0.135 75)` / `oklch(0.270 0.045 75)` | `#ebab49` / `#33230a` | 暗色提醒状态 |
| `--color-bad` / `--color-bad-soft` | `oklch(0.710 0.165 22)` / `oklch(0.260 0.055 22)` | `#f77172` / `#3b1818` | 暗色错误状态 |
| `--color-wave-unplayed` / `played` / `active` | `oklch(0.525 0.014 75)` / `oklch(0.710 0.130 245)` / `oklch(0.760 0.125 245)` | `#6f6962` / `#53a9ed` / `#67b9fb` | 暗色主题精听波形配色（全态 ≥ 3.0:1） |

#### C. Studio Console 精听暗场作用域（`[data-surface="studio"]`，`PlayerPage` 默认）

| 语义 Token | OKLCH 值 | sRGB Hex | 用途规范 |
|---|---|---|---|
| `--color-canvas` | `oklch(0.135 0.008 250)` | `#06080b` | 精密录音棚炭黑底 |
| `--color-surface` | `oklch(0.180 0.010 250)` | `#0e1216` | 控制台面板 / 原文区 / 答题卡 |
| `--color-surface-sunken` | `oklch(0.115 0.007 250)` | `#040507` | 波形槽底 / 时间刻度凹槽 |
| `--color-line` / `--color-line-strong` | `oklch(0.295 0.012 250)` / `oklch(0.505 0.016 250)` | `#282d32` / `#5e666e` | 1px 装饰分栏细线 / 控件强描边与精密刻度线（≥ 3.0:1） |
| `--color-ink` / `--color-ink-2` / `--color-ink-3` | `oklch(0.945 0.008 82)` / `oklch(0.820 0.010 82)` / `oklch(0.695 0.010 80)` | `#efece7` / `#c7c4bd` / `#a09c96` | 微暖高可读文字（降低长时精听刺眼度） |
| `--color-accent` / `hover` / `soft` / `ink` | `oklch(0.770 0.155 72)` / `oklch(0.815 0.145 74)` / `oklch(0.255 0.045 72)` / `oklch(0.145 0.015 72)` | `#f0a226` / `#fab348` / `#301f07` / `#0e0904` | **声学琥珀 LED 强调色**（模拟监听台峰值电平） |
| `--color-focus` | `oklch(0.785 0.158 72)` | `#f6a627` | 暗场琥珀焦环 |
| `--color-wave-unplayed` | `oklch(0.515 0.018 250)` | `#606972` | 波形未播区段 |
| `--color-wave-played` | `oklch(0.770 0.155 72)` | `#f0a226` | 波形已播区段 |
| `--color-wave-active` | `oklch(0.835 0.140 78)` | `#fbbd53` | 当前句高亮区段 / 2px 精密播放头 |
| `--color-ok` / `--color-ok-soft` | `oklch(0.755 0.145 155)` / `oklch(0.240 0.045 155)` | `#55ca86` / `#0b2516` | LED 绿（正确 / 达标） |
| `--color-warn` / `--color-warn-soft` | `oklch(0.795 0.145 75)` / `oklch(0.255 0.045 75)` | `#f2ad3f` / `#2f1f07` | LED 琥珀（提示 / 标记） |
| `--color-bad` / `--color-bad-soft` | `oklch(0.715 0.175 22)` / `oklch(0.245 0.055 22)` | `#fd6f70` / `#361414` | LED 红（错题 / 听写错误） |

> **Section A / B / C 排版编号分化策略**：彻底废除原有 `--color-sec-a/b/c` 三套高饱和霓虹色块；改为统一中性细线徽章 + 出版物结构编号：`01 · SECTION A`、`02 · SECTION B`、`03 · SECTION C`（必要时仅通过 `font-weight` 与极微弱边框明度区分）；仅在 ECharts 多序列图表内从主强调色与中性色衍生明度差，并强制辅以点形/线型标注（满足 WCAG 1.4.1）。

### 2.2 WCAG 2.2 AA 精确对比度核算表

| 前景 / 背景组合 | Light 比值 | Dark 比值 | Studio 比值 | WCAG 2.2 AA 最低要求 | 结论 |
|---|---|---|---|---|---|
| `ink` on `canvas` | **16.67 : 1** | **15.90 : 1** | **17.02 : 1** | ≥ 4.5 : 1 | 远超 AAA |
| `ink` on `surface` | **17.54 : 1** | **14.61 : 1** | **15.96 : 1** | ≥ 4.5 : 1 | 远超 AAA |
| `ink-2` on `surface` | **10.46 : 1** | **9.66 : 1** | **10.80 : 1** | ≥ 4.5 : 1 | 远超 AAA |
| `ink-3` on `surface` | **5.99 : 1** | **6.17 : 1** | **6.89 : 1** | ≥ 4.5 : 1 | 全部达标 AA |
| `ink-3` on `canvas` | **5.69 : 1** | **6.71 : 1** | **7.34 : 1** | ≥ 4.5 : 1 | 全部达标 AA |
| `accent-ink` on `accent` | **7.85 : 1** | **7.69 : 1** | **9.35 : 1** | ≥ 4.5 : 1 | 全部达标 AAA |
| `accent` on `surface` | **7.87 : 1** | **6.97 : 1** | **8.87 : 1** | ≥ 4.5 : 1 | 全部达标 AA+ |
| `accent` on `accent-soft` | **6.89 : 1** | **5.94 : 1** | **7.47 : 1** | ≥ 4.5 : 1 | 全部达标 AA |
| `ok` on `surface` / `ok-soft` | **6.77 / 6.06 : 1** | **8.24 / 7.24 : 1** | **9.11 / 7.89 : 1** | ≥ 4.5 : 1 | 全部达标 AA |
| `warn` on `surface` / `warn-soft` | **6.45 / 5.78 : 1** | **8.81 / 7.54 : 1** | **9.69 / 8.20 : 1** | ≥ 4.5 : 1 | 全部达标 AA |
| `bad` on `surface` / `bad-soft` | **6.84 / 6.05 : 1** | **6.37 / 5.68 : 1** | **6.88 / 6.06 : 1** | ≥ 4.5 : 1 | 全部达标 AA |
| `focus` on `surface` | **6.76 : 1** | **7.79 : 1** | **9.31 : 1** | ≥ 3.0 : 1 | 焦点环高可见 |
| `line-strong` on `surface` / `surface-sunken` | **3.63 / 3.16 : 1** | **3.15 / 3.53 : 1** | **3.21 / 3.48 : 1** | ≥ 3.0 : 1 | 控件描边/滑块全达标 |
| `wave-unplayed` on `surface-sunken` | **4.05 : 1** | **3.69 : 1** | **3.63 : 1** | ≥ 3.0 : 1 | 非文本 UI 全达标（在 `surface` 上为 `4.65 / 3.28 / 3.35 : 1`） |
| `wave-played` on `surface-sunken` | **6.88 : 1** | **7.82 : 1** | **9.58 : 1** | ≥ 3.0 : 1 | 远超阈值 |
| `wave-active` on `surface-sunken` | **8.85 : 1** | **9.38 : 1** | **12.09 : 1** | ≥ 3.0 : 1 | 远超阈值 |

---

## 3. 商用开源离线 `.woff2` 字体选型与零 CDN 方案

### 3.1 字体栈与资产体积清单（Phase 2 落地方案）

全部字体均采用 **SIL Open Font License 1.1 (`OFL-1.1`)** 商用开源授权，Phase 2 从 `@fontsource` 提取纯 `latin` `.woff2` 子集置入 `src/renderer/src/assets/fonts/`（并附带 `LICENSE.txt`），通过本地 `@font-face`（`font-display: swap`）加载，**零网络请求、零运行时 CDN、不装重型全量字体包**。

| 角色 | 选型字体包 | 文件子集 | 授权 | 精确字节体积 | 适用场景 |
|---|---|---|---|---|---|
| **Display 展示衬线体** | `@fontsource/instrument-serif@5.3.0` | `latin-400-normal.woff2` (21,032 B)<br>`latin-400-italic.woff2` (22,128 B) | `OFL-1.1` | **`43,160 B` (`42.1 KB`)** | 真题刊头年份 `2026.06`、成绩单总分证书标题、期刊式页眉展示文字 |
| **Editorial 衬线体（可选）** | `@fontsource/newsreader@5.3.0` | `latin-400-normal.woff2` (22,480 B)<br>`latin-400-italic.woff2` (24,340 B)<br>`latin-600-normal.woff2` (23,876 B) | `OFL-1.1` | **`70,696 B` (`69.0 KB`)** | 生词本词条主词头、引用句、可选阅读模式切换 |
| **UI 与英文正文无衬线体** | `@fontsource-variable/plus-jakarta-sans@5.3.0` | `latin-wght-normal.woff2` (27,348 B)<br>（可选 `wght-italic.woff2` 29,600 B） | `OFL-1.1` | **`27,348 B` (`26.7 KB`)**<br>（含斜体 `56,948 B`） | 全站 UI 导航/按钮 + 英文听力原文/题干/选项（连续字重 200–800） |
| **等宽刻度体** | `@fontsource-variable/jetbrains-mono@5.3.0` | `latin-wght-normal.woff2` (40,404 B) | `OFL-1.1` | **`40,404 B` (`39.5 KB`)** | 时间码 `03:42 / 26:15`、波形刻度、`Kbd`、听写序号、API Key 遮罩 |
| **中文系统字体栈** | 系统原生栈（不内嵌中文字库） | `'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif` | 系统内置 | **`0 B`** | 避免内嵌数 MB 中文字库导致安装包和 renderer 体积失控 |

- **字体总增量**：核心 3 族（`Instrument Serif` 2 档 + `Plus Jakarta Sans Variable` normal + `JetBrains Mono Variable`）仅 **`110,912 B`（`108.3 KB`）**；若含 `Newsreader` 3 档 + `Plus Jakarta Sans italic`，也仅 **`211,208 B`（`206.3 KB`）**，对 3.69 MB 基线几乎无压力。

> **注**：版本号与字节数为 M1 阶段经 npm tarball 预估参考值，M2 实际安装后以 `node_modules` 实际版本与落盘 `.woff2` 文件字节数为准。

### 3.2 Phase 1 静态原型（`docs/design/prototypes/*.html`）离线字体回退策略

Phase 1 静态 HTML 原型严禁任何 `http://` / `https://` 外链，CSS 中通过栈式声明优先匹配本机已装或通用系统优质字体：
- `--font-display`: `'Instrument Serif', 'Georgia', 'Cambria', 'Times New Roman', serif`
- `--font-sans`: `'Plus Jakarta Sans', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', system-ui, sans-serif`
- `--font-mono`: `'JetBrains Mono', 'JetBrainsMono Nerd Font', 'Cascadia Mono', 'Consolas', monospace`

---

## 4. 栅格、间距、字号与动效原则

### 4.1 间距、版心与出版物级排版阶梯

1. **4pt 空间网格**：基准单元 `4px`（`0.25rem`），全应用统一消费间距 Token：`4 / 8 / 12 / 16 / 20 / 24 / 32 / 48 / 64px`（`--space-1` 至 `--space-16`）。
2. **4 档版心宽度**：
   - `wide = 1600px`：`PlayerPage`、`WtWorkspace`
   - `default = 1360px`：`PaperLibraryPage`、`StatsPage`、`WrongBookPage`、`TopicDrillPage`、`ResourcesPage`
   - `narrow = 960px`：`ResultPage`、`VocabPage`、`WritingTranslationPage`
   - `read = 68ch`：纯阅读区、英文原文段落、AI 解析长文
3. **语义字号阶梯**（彻底淘汰 `13px` 偏小正文与 `8px`–`52px` 魔法任意值）：
   - `--text-micro`: `11px`（极紧凑角标/键盘键帽，确保可读底线）
   - `--text-caption`: `12px`（次要元数据/时间戳/刻度）
   - `--text-fine`: `13px`（紧凑工具条标签/按钮小号）
   - `--text-body`: `14px`（桌面 UI 标准正文基线，行高 `1.55`）
   - `--text-reading`: `clamp(1rem, 0.95rem + 0.22vw, 1.0625rem)`（`16px–17px`，**英文原文/题干/选项专属**，行高 **`1.68`**，版心 **`max-w-[68ch]`**）
   - `--text-title`: `16px`（区块小标题，字重 `600`）
   - `--text-heading`: `20px`（页面子标题/卡片主标题）
   - `--text-display`: `28px`（`PageHeader` 主标题，搭配 `Instrument Serif` 或紧凑中文无衬线）
   - `--text-display-xl`: `clamp(2.5rem, 2rem + 1.8vw, 3.75rem)`（成绩单总分证书主数字）

### 4.2 动效时长、缓动曲线与静止边界

所有动画**仅允许动画 `transform` 与 `opacity`**（合成器线程驱动，60fps），并遵循 `modern-web-guidance` `motion` 规范：**禁止全局 `animation-duration: 0.01ms` 一刀切**，而是逐类使用 `@media (prefers-reduced-motion: reduce)` 或 `@media (prefers-reduced-motion: no-preference)` 降级并保留颜色/焦点即时反馈。

| 动效 Token | 值 | 适用场景 | `prefers-reduced-motion: reduce` 降级 |
|---|---|---|---|
| `--dur-instant` | `80ms` | 按钮按压 (`scale(0.98)`)、开关拨片 | 取消位移/缩放，保留背景与边框色过渡 |
| `--dur-fast` | `150ms` | hover 高亮、选项选中、Popover/Tooltip 浮现、当前句指示条切换 | 取消位移，保留瞬时或 `80ms` 淡入 |
| `--dur-base` | `240ms` | 页面 Tab View Transition、`<dialog>` `@starting-style` 进场退场、浮动胶囊显现 | `transform` 归零，改为纯粹微淡入或瞬切 |
| `--dur-slow` | `380ms` | 列表筛选重排、折叠侧栏宽度提示、展开解析区 | 直接切换最终布局状态 |
| `--dur-cinematic` | `520ms` | 招牌时刻 #1「进卷关灯转场」、#3「成绩单总分 count-up」 | 跳过 morph 位移与 count-up，直接呈现终值与暗场 |
| `--ease-standard` | `cubic-bezier(0.22, 0.61, 0.36, 1)` | 通用进场/微交互 | — |
| `--ease-emphasized` | `cubic-bezier(0.16, 1, 0.3, 1)` | View Transition 共享元素 morph、证书分项编排 | — |
| `--ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` | 弹层退出、Toast 消失 | — |

**必须保持绝对静止的场景清单**：
1. 答题进行中未交互的题目选项、答题卡格子（禁止呼吸灯/脉冲/浮动）。
2. 模考倒计时 `CountdownTimer`、自主计时 `ElapsedTimer` 与写作 `30:00` 倒计时数字本身（仅 `tabular-nums` 数字变化，禁止跳动或每秒触发父组件重渲染）。
3. 听写模式 `<input>` 获得焦点输入期间（周边卡片与非当前句绝对静止）。
4. 音频播放期间的页面背景与非播放控件（禁止视差、禁止背景光晕脉动）。

---

## 5. 三大招牌时刻详细技术规格

### 招牌时刻 #1：进卷与关灯转场（Editorial → Studio Console）

- **触发条件**：用户在 `PaperLibraryPage` 点击任意套卷的「练习」或「模考」按钮（或顶栏「继续上次练习」入口）。
- **视觉表现**：
  1. 被点击套卷的刊头文字（如 `2026.06 · 第 1 套`）与级别徽章绑定动态 `view-transition-name: paper-title-${paper.id}`，卡片外框绑定 `paper-card-${paper.id}`；
  2. 执行 `document.startViewTransition(() => flushSync(() => setActiveSession({ paperId, mode })))`，让套卷标题与容器从真题库网格位置流畅 morph 至 `PlayerPage` 顶栏标题区；
  3. 同步激活播放器容器的 `[data-surface="studio"]`（显式声明 `color-scheme: only dark;`、`background-color: var(--color-canvas)` 与全套继承色），整页底色从暖纸张 `#f9f6f1` 交叉淡入录音棚炭黑 `#06080b`，波形槽顶部 `1px` 琥珀刻度基准线从中心向两侧展开（`transform: scaleX(0 → 1)`）。
- **时长与缓动**：`--dur-cinematic`（`520ms`），`--ease-emphasized`（`cubic-bezier(0.16, 1, 0.3, 1)`）。
- **`prefers-reduced-motion` 降级**：CSS 中包裹 `@media (prefers-reduced-motion: reduce)` 关闭 `::view-transition-group(*)` 几何位移与 `scaleX` 展开，仅保留 `120ms` 纯 `opacity` 交叉切换，或直接无动画切入暗场。
- **零重渲染实现**：完全由 Chromium 合成器对快照层做 GPU `transform` + `opacity` 插值；React 仅执行一次 `flushSync` 状态切换，无任何 rAF 逐帧计算。

### 招牌时刻 #2：声波与原文双向联动（Transcript ↔ Waveform）

- **触发条件**：音频播放推进跨越句界时自动联动；或用户点击原文任意一句跳转到该句时间戳；或用户在波形上拖拽/点击定位。
- **视觉表现**：
  1. **三态精密波形**：未播放段 `wave-unplayed`（`#606972`）、已播放段 `wave-played`（`#f0a226`）、**当前句高亮区段**（通过 WaveSurfer `RegionsPlugin` 维护唯一只读高亮区段，柔和琥珀半透明底 + 顶部 `2px` `wave-active` `#fbbd53` 指示线）与 `2px` 精密垂直播放头，A-B 复读区间带垂直起止刻度线；
  2. **低打扰当前句高亮**：原文每句预留 `border-l-2 border-transparent`（零布局位移），当前句切换为左侧 `2px` 琥珀亮条 + 极轻微表面提亮 + 字重升至 `500`；
  3. **黄金阅读位置与回弹胶囊**：自动滚动将当前句稳定置于原文容器可视高度 **35%–40%** 处（替代原有 50% 居中）；用户手动滚轮或拖动滚动条后立即暂停自动跟随 3 秒，并在原文视口右下角通过 `@starting-style` 浮出「暂停跟随 · 回到当前句」胶囊按钮（点击即平滑回位并恢复跟随）。
- **时长与缓动**：当前句高亮过渡 `--dur-fast`（`150ms`）`--ease-standard`；滚动定位使用原生 `container.scrollTo({ top, behavior: 'smooth' })`；浮动胶囊进出 `180ms` `--ease-standard`。
- **`prefers-reduced-motion` 降级**：`scrollTo` 自动降级为 `behavior: 'auto'` 瞬时定位；高亮边框与浮动胶囊跳过位移仅切透明度。
- **性能红线保障（严格零每帧重渲染）**：
  - `TranscriptPanel` **仅订阅** `usePlayerStore((s) => pickActiveSentenceId(s.currentTimeMs, sorted))` 返回的 `number | null`（约每 3–6 秒换句时重渲染一次）；
  - 波形当前句 Region 由独立 `useEffect([activeId])` 直接调用 `regionsPlugin` 命令更新，不触发 `Waveform` 或 `PlayerPage` 重渲染；
  - 波形进度与播放头由 WaveSurfer 8 内部 Canvas 渲染，时间码隔离在末端 `TimeCode` 叶子组件。

### 招牌时刻 #3：成绩单（Certificate Reveal + 估算醒目标注）

- **触发条件**：在 `PlayerPage` 点击「交卷」并确认提交成功后进入 `ResultPage`。
- **视觉表现**：
  1. **出版物成绩证书版面**：顶部发行栏（年份 · 套次 + 练习/模考模式徽章 + 实际用时）与双层 `1px` 编辑线框（double-rule），中央大字号 `Instrument Serif` + `tabular-nums` 呈现总分 `xxx.x / 248.5`；
  2. **估算分强制规范**：总分正下方紧邻高对比度 `Badge` **「估算分」** 与清晰说明「按题数线性折算，官方采用常模转换，仅供趋势参考」；
  3. **编排入场**：总分从 `0.0` 执行 `count-up` 跳升至目标分，随后正确/答错/未作答指标与 Section A/B/C 分项正确率条按 `60ms` 步长依次 `translateY(8px → 0) + opacity(0 → 1)` 揭示。
- **时长与缓动**：总分 `count-up` `520ms`（`easeOutExpo`: `1 - Math.pow(2, -10 * t)`）；分项编排 `--dur-base`（`240ms`）`--ease-emphasized`。
- **`prefers-reduced-motion` 降级**：跳过 `count-up` 与 `60ms` stagger 位移，首帧即直接渲染最终精确分数与完整证书静态布局。
- **性能实现**：`count-up` 通过 `requestAnimationFrame` 直接写 `scoreRef.current.textContent = val.toFixed(1)`，**全程 0 次 React `setState` 重渲染**；分项揭示完全使用纯 CSS `animation-delay` + `transform`/`opacity`。
