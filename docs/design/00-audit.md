# Phase 0：前端现状审计与基线报告（只读）

> **审计声明**：本阶段严格遵守只读边界，未修改 `src/`、`scripts/`、`package.json` 或任何数据库 schema/IPC/preload 文件。全部截图在隔离临时目录（复制 `resources/seed.db` 并注入模拟练习/错题/生词记录）通过 Electron 45 CDP 实机采集；性能与体积数据均来自本机实测。

---

## 1. 基线截图索引与实测性能/体积表

### 1.1 `docs/design/screens/phase-0/` 全量基线截图索引（20 场景 × 2 视口 = 40 张）

| # | 页面 / 状态 | `1280×800` 截图路径 | `1920×1080` 截图路径 | 采集说明 |
|---|---|---|---|---|
| 1 | `PaperLibraryPage`（真题库） | `docs/design/screens/phase-0/01-library-1280x800.png` | `docs/design/screens/phase-0/01-library-1920x1080.png` | 含 41 套 CET-6/CET-4 真题与最近得分 |
| 2 | `PlayerPage` 练习态 | `docs/design/screens/phase-0/02-player-practice-1280x800.png` | `docs/design/screens/phase-0/02-player-practice-1920x1080.png` | 波形已就绪 + 原文同步高亮 + 右侧题目预览 |
| 3 | `PlayerPage` 模考态 | `docs/design/screens/phase-0/03-player-mock-1280x800.png` | `docs/design/screens/phase-0/03-player-mock-1920x1080.png` | 模考倒计时 + 隐藏原文锁定 + 答题卡 + 倍速锁定 |
| 4 | `PlayerPage` 听写模式 | `docs/design/screens/phase-0/04-player-dictation-1280x800.png` | `docs/design/screens/phase-0/04-player-dictation-1920x1080.png` | 逐句听写输入框 + 判分按钮 |
| 5 | `PlayerPage` AI 解析展开 | `docs/design/screens/phase-0/05-player-ai-analysis-1280x800.png` | `docs/design/screens/phase-0/05-player-ai-analysis-1920x1080.png` | Section A AI 全文精讲展开态 |
| 6 | `ResultPage`（成绩结果页） | `docs/design/screens/phase-0/06-result-1280x800.png` | `docs/design/screens/phase-0/06-result-1920x1080.png` | 含 `0.0 / 248.5`、`估算分` Badge、Section A/B/C 三色圆标 |
| 7 | `TopicDrillPage`（专项训练） | `docs/design/screens/phase-0/07-topic-drill-1280x800.png` | `docs/design/screens/phase-0/07-topic-drill-1920x1080.png` | 10 大主题卡片 + 底部 sticky 组卷条 |
| 8 | `DrillConfigModal`（自适应组卷弹窗） | `docs/design/screens/phase-0/08-drill-config-modal-1280x800.png` | `docs/design/screens/phase-0/08-drill-config-modal-1920x1080.png` | 题量 Segmented + Section 多选 + 标签筛选 |
| 9 | `DrillPage`（专项/组卷作答页） | `docs/design/screens/phase-0/09-drill-1280x800.png` | `docs/design/screens/phase-0/09-drill-1920x1080.png` | 单栏 `max-w-3xl` 居中作答与题号条 |
| 10 | `WritingTranslationPage`（写作翻译列表） | `docs/design/screens/phase-0/10-writing-translation-1280x800.png` | `docs/design/screens/phase-0/10-writing-translation-1920x1080.png` | 破题总纲 + 年份/原生 `<select>` 专题筛选 + 30 套卡片 |
| 11 | `WtWorkspace`（写作翻译工作台） | `docs/design/screens/phase-0/11-wt-workspace-1280x800.png` | `docs/design/screens/phase-0/11-wt-workspace-1920x1080.png` | 双栏编辑区 + 30:00 计时胶囊 + AI 名师指导栏 |
| 12 | `WrongBookPage`（错题本） | `docs/design/screens/phase-0/12-wrongbook-1280x800.png` | `docs/design/screens/phase-0/12-wrongbook-1920x1080.png` | 含真实错题卡片、标签、笔记框与 AI 解析按钮 |
| 13 | `VocabPage` 列表态 | `docs/design/screens/phase-0/13-vocab-list-1280x800.png` | `docs/design/screens/phase-0/13-vocab-list-1920x1080.png` | 4 个实装词条 + 音标 + 释义 |
| 14 | `VocabPage` 复习卡片态 | `docs/design/screens/phase-0/13b-vocab-review-1280x800.png` | `docs/design/screens/phase-0/13b-vocab-review-1920x1080.png` | SuperMemo 记忆卡片正面态 |
| 15 | `StatsPage`（学习统计） | `docs/design/screens/phase-0/14-stats-1280x800.png` | `docs/design/screens/phase-0/14-stats-1920x1080.png` | 3 指标卡 + 4 个 ECharts `<canvas>` 图表 |
| 16 | `ResourcesPage`（学习资源导航） | `docs/design/screens/phase-0/15-resources-1280x800.png` | `docs/design/screens/phase-0/15-resources-1920x1080.png` | 一键搜课卡 + 16 张彩条资源卡 |
| 17 | `SettingsModal`（模型与设置弹窗） | `docs/design/screens/phase-0/16-settings-modal-1280x800.png` | `docs/design/screens/phase-0/16-settings-modal-1920x1080.png` | 偏好开关 + API 配置 + 滚动面板 |
| 18 | 空状态（`EmptyState`） | `docs/design/screens/phase-0/17a-empty-state-1280x800.png` | `docs/design/screens/phase-0/17a-empty-state-1920x1080.png` | 生词本空状态虚线框 |
| 19 | 加载态（`Spinner` / 波形解析） | `docs/design/screens/phase-0/17b-loading-state-1280x800.png` | `docs/design/screens/phase-0/17b-loading-state-1920x1080.png` | `PlayerPage` 真实载入波形中状态 |
| 20 | 错误态（`Card` 错误提示） | `docs/design/screens/phase-0/17c-error-state-1280x800.png` | `docs/design/screens/phase-0/17c-error-state-1920x1080.png` | 损坏库触发 `加载失败：file is not a database` |

### 1.2 播放期性能实测基线（Electron 45 CDP · `PlayerPage` 练习态真实播放）

在 `1280×800` 视口下加载真实 `.m4a` 音频（`readyState === 4`，`paused === false`，测试结束时推进至 `currentTime = 5.94s`），波形、原文自动滚动与 `TimeCode`（10Hz）同时运行，分段采样结果如下：

| 采样阶段 | `frames` | `avgFps` | `avgDeltaMs` | `p95DeltaMs` | `maxDeltaMs` | `jankFrames (>20ms)` | `longTaskCount (>50ms)` | `longTasks` 详情 |
|---|---|---|---|---|---|---|---|---|
| **点击播放 0–1s 瞬态** | `60` | **`60.0`** | `16.67 ms` | `16.90 ms` | `16.90 ms` | `0` | `0` | — |
| **稳态播放 1–6s 区间** | `294` | **`59.0`** | `16.95 ms` | `16.90 ms` | **`100.00 ms`** | `1` | **`1`** | `[{ start: 5815, duration: 120, name: "self" }]` |

> **性能观察结论**：`TranscriptPanel` 仅订阅 `activeId`、`TimeCode` 单独订阅 `currentTimeMs` 的架构使稳态绝大部分帧维持 `p95 = 16.90ms`（≈60fps）；但在 `5.8s` 处因首段换句滚动或波形解码/绘制峰值出现 **1 次 `120ms` longtask**（最大帧间隔 `100ms`），Phase 5 重构时需重点排查并压降稳态 `longtask` 至 `0`。

### 1.3 构建产物基线体积核验（`out/`）

| 产物文件 | 精确字节数 | 换算体积 | +15% 警戒上限 | 备注 |
|---|---|---|---|---|
| `out/renderer/assets/index-D6pbGlUU.js` | **`3,693,153 B`** | `3,693.15 kB` | **`4,247,125 B` (`4,247.12 kB`)** | Phase 9 体积核对唯一基准 |
| `out/renderer/assets/index-CfjuzIi4.css` | **`82,862 B`** | `82.86 kB` | — | 含 Tailwind v4 产出的全部样式 |
| `out/renderer/index.html` | `721 B` | `0.72 kB` | — | CSP 严格限制 `default-src 'self'` |
| `out/main/index.js` | `153,000 B` | `153.00 kB` | — | 主进程入口 |
| `out/preload/index.js` | `6,231 B` | `6.23 kB` | — | Preload 脚本 |

---

## 2. `styles/index.css` Token 审计与对比度实测表

### 2.1 `src/renderer/src/styles/index.css`（1–144 行）结构性问题
1. **单色调声明与实现矛盾**：第 7 行注释声明「只用一套中性色阶（ink）+ 一个强调色（brand），不引入第二种彩色」，但第 36–50 行即定义 `--color-sec-a`（天蓝 `#0284c7`）、`--color-sec-b`（紫罗兰 `#7c3aed`）、`--color-sec-c`（琥珀金 `#d97706`）三套高饱和彩色，且在 `ResultPage`/`Badge`/`QuestionCard` 大面积使用。
2. **主题机制与色彩空间落后**：全部采用静态 Hex/RGB 值，无 OKLCH 感知均匀色阶、无 `[data-theme="dark"]` 暗色模式、无精听「Studio Console」暗场作用域。
3. **字体资产缺失**：第 12–13 行声明 `'Inter'` 与 `'JetBrains Mono'`，但 `src/renderer/` 内无任何 `.woff2`/`.ttf` 本地字体文件或 `@font-face`，Windows 下全部回落为微软雅黑与 Consolas；`VocabPage.tsx:215, 399` 使用未定义 Token 的 `font-serif`。
4. **字号阶梯偏小**：`--text-body: 13px` 低于桌面 14px 基线，`--text-fine: 12px` / `--text-caption: 11px` / `--text-micro: 10px` 过密，导致组件内散落 9 种魔法字号覆盖。
5. **系统 Token 残缺**：完全缺失 4pt 间距阶梯、描边宽度、z-index 层级、动效时长与缓动曲线 Token；全局仅定义 1 个 `.rise` 动画，而组件内引用了 8 处未定义的 `animate-fade-in` 导致静默失效；第 110/114 行滚动条硬编码 `#dcdfe6` / `#c4c8d0`。

### 2.2 现有 Token WCAG 2.2 相对亮度对比度实测表

| 前景色 Token（Hex） | 背景色 Token（Hex） | 实测对比度 | WCAG 2.2 AA 阈值 | 达标情况 | 典型使用位置 |
|---|---|---|---|---|---|
| `--color-ink-4` (`#94a3b8`) | `--color-surface` (`#ffffff`) | **`2.56 : 1`** | ≥ 4.5 : 1 | ❌ 严重不达标 | `SettingsModal.tsx:33`、`PaperLibraryPage.tsx:92` |
| `--color-ink-4` (`#94a3b8`) | `--color-canvas` (`#edf1f7`) | **`2.26 : 1`** | ≥ 4.5 : 1 | ❌ 严重不达标 | `LoopControls.tsx:67`、页脚/提示文字 |
| `--color-ink-4` (`#94a3b8`) | `--color-surface-sunken` (`#e2e8f0`) | **`2.08 : 1`** | ≥ 4.5 : 1 | ❌ 极低对比 | `PaperLibraryPage.tsx:87`（「未作答」徽章） |
| `--color-ink-3` (`#64748b`) | `--color-canvas` (`#edf1f7`) | **`4.20 : 1`** | ≥ 4.5 : 1 | ❌ 正文不达标 | `PaperLibraryPage.tsx:237` 年份栏、`PageHeader` 副标题 |
| `--color-ink-3` (`#64748b`) | `--color-surface-sunken` (`#e2e8f0`) | **`3.86 : 1`** | ≥ 4.5 : 1 | ❌ 正文不达标 | `WrongBookPage.tsx` 灰色胶囊标签 |
| `--color-ink-3` (`#64748b`) | `--color-surface` (`#ffffff`) | **`4.76 : 1`** | ≥ 4.5 : 1 | ⚠️ 勉强擦边 | `TranscriptPanel` 元数据、卡片次要文字 |
| `#ffffff`（硬编码 `text-white`） | `--color-brand-500` (`#3b82f6`) | **`3.68 : 1`** | ≥ 4.5 : 1 | ❌ 小字不达标 | `ui/index.tsx:13` 主按钮 `Button variant="primary"` |
| `--color-warn` (`#d97706`) | `--color-warn-soft` (`#fffbeb`) | **`3.07 : 1`** | ≥ 4.5 : 1 | ❌ 不达标 | `InlineAlert tone="warn"`、`Badge tone="warn"` |
| `--color-ok` (`#059669`) | `--color-ok-soft` (`#ecfdf5`) | **`3.58 : 1`** | ≥ 4.5 : 1 | ❌ 不达标 | `InlineAlert tone="ok"`、`Badge tone="ok"` |
| `--color-bad` (`#e11d48`) | `--color-bad-soft` (`#fff1f2`) | **`4.28 : 1`** | ≥ 4.5 : 1 | ❌ 不达标 | `InlineAlert tone="bad"`、`Error` 卡片 |

---

## 3. 五维分组问题清单（共 42 条，全部含代码与截图证据）

> 严重度定义：**P0**（违反红线 / WCAG 硬伤 / 无障碍阻塞，共 13 条）；**P1**（显著影响一致性、可读性与桌面体验，共 19 条）；**P2**（细节打磨与规范统一，共 10 条）。

### 一、Design（视觉语言、排版、色彩、栅格细节）— 11 条

| ID | 标题 | 严重度 | 现象描述 | 精确 `文件:行号` 证据 | 关联 `phase-0` 截图路径 | 影响 | 建议整改方向 |
|---|---|---|---|---|---|---|---|
| **D-01** | 多处紫蓝渐变违背设计红线 | **P0** | 播放主按钮及真题库/播放器/结果页/写作翻译/资源页卡片顶部大面积使用 `from-brand-* via-indigo-* to-sky-*` 等紫蓝多色渐变 | `PlayerControls.tsx:106`; `PaperLibraryPage.tsx:55`; `PlayerPage.tsx:406`; `ResultPage.tsx:51`; `WritingTranslationPage.tsx:260`; `ResourcesPage.tsx:62-227` | `01-library-1280x800.png`<br>`02-player-practice-1280x800.png`<br>`06-result-1280x800.png`<br>`15-resources-1280x800.png` | 典型「AI 模板味」，破坏长期精听工具的克制沉静感 | 全部移除顶部彩色渐变条与紫蓝圆形渐变按钮，改为 1px 细线分隔与单一语义强调色 |
| **D-02** | Section A/B/C 三色割裂违背单强调色原则 | **P1** | `styles/index.css` 注释声称「单一强调色」，实际定义天蓝/紫罗兰/琥珀金三色，并与平台品牌色混战 | `styles/index.css:7, 36-50`; `ui/index.tsx:115-120`; `QuestionCard.tsx:27-30`; `ResultPage.tsx:94-100`; `DrillPage.tsx:24-31` | `06-result-1280x800.png`<br>`02-player-practice-1280x800.png` | 同一页面出现 5–6 种高饱和色相，分散阅读焦点 | 收敛为单一主强调色 + 中性层级，Section A/B/C 改用排版编号（`01 · SECTION A`）与细线区分 |
| **D-03** | 裸色值与 Tailwind 调色盘硬编码泛滥 | **P0** | 存在 5 处裸色（`#xxx`/`rgba`）及 48+ 处 `slate-*`/`amber-*`/`sky-*`/`rose-*`/`emerald-*`/`zinc-*`/`white` 硬编码 | `Waveform.tsx:9-10, 285`; `SpeakerBadge.tsx:22-25`; `styles/index.css:110, 114`; `SettingsModal.tsx:51, 364, 390`; `VocabPage.tsx:38`; `ResourcesPage.tsx:44-48, 271-286` | `02-player-practice-1280x800.png`<br>`15-resources-1280x800.png`<br>`17b-loading-state-1920x1080.png` | 无法响应双主题与精听暗场切换，违反零裸色硬约束 | 全部迁移至 OKLCH `@theme` 语义 Token，Waveform 与 ECharts 动态读取 CSS 变量 |
| **D-04** | 缺失暗色主题与精听「Studio Console」暗场 | **P0** | `styles/index.css` 仅有一套浅灰蓝亮色色板，无 `[data-theme="dark"]` 与精听播放器暗场作用域 | `styles/index.css:16-57`; `PlayerPage.tsx:457` | `02-player-practice-1280x800.png`<br>`03-player-mock-1280x800.png` | 夜间与 30–120 分钟长时间精听眩光刺眼，缺少沉浸切换仪式 | 建立 `[data-theme="light"/"dark"]` 与 `[data-surface="studio"]` 双层作用域 |
| **D-05** | 离线字体缺失且英文排版未达出版物标准 | **P0** | `index.css` 引用 `'Inter'`/`'JetBrains Mono'` 但无任何本地 `.woff2` 字体文件；英文正文仅 13–14px，无英文展示衬线体 token | `styles/index.css:12-13, 66-71`; `TranscriptPanel.tsx:580`; `QuestionCard.tsx:134, 172`; `VocabPage.tsx:215, 399` | `02-player-practice-1280x800.png`<br>`13b-vocab-review-1280x800.png` | Windows 下全部回落微软雅黑/Consolas，英文长段拥挤缺张力 | 打包 OFL `.woff2`（`Instrument Serif` + `Plus Jakarta Sans` + `JetBrains Mono`），英文升至 16–17px / 1.68 行高 / 68ch |
| **D-06** | 字号阶梯偏小与 9 种魔法字号绕过 Token | **P1** | `--text-body` 仅 `13px`，且页面散布 `text-[8px]`/`14px`/`16px`/`17px`/`18px`/`24px`/`32px`/`44px`/`52px` 任意值 | `styles/index.css:66-71`; `PlayerControls.tsx:84, 121`; `ResultPage.tsx:53, 56, 109`; `StatsPage.tsx:52`; `QuestionCard.tsx:97` | `06-result-1280x800.png`<br>`14-stats-1280x800.png` | 各页面标题与数字体量不统一 | 建立 `14px` 桌面正文基线及 `micro → display-xl` 完整语义阶梯 |
| **D-07** | 多处「卡中卡」嵌套违背扁平层级约束 | **P1** | `Card` 内再套 `Card` 或带边框阴影的圆角内卡，出现 3 层以上嵌套框 | `DictationSectionSummary.tsx:34`; `SettingsModal.tsx:444, 462`; `AiExplanation.tsx:189`; `AiTranscriptAnalysis.tsx:183`; `WtAiCoachPanel.tsx:481-512` | `06-result-1280x800.png`<br>`11-wt-workspace-1280x800.png`<br>`16-settings-modal-1280x800.png` | 边框噪音过多、挤压阅读区有效宽度 | 推行 `Surface` 单层约定，内嵌分区改为 1px 细分隔线或微弱底色差 |
| **D-08** | 28 处手写 inline `<svg>` 尺寸线宽不统一 | **P1** | 28 处内联 `<svg>` 混用 8 种尺寸（10–28px）、4 种线宽（1.6/1.8/2/2.5）与 2 套 `viewBox` | `AppShell.tsx:59`; `PlayerControls.tsx:177-244`; `TranscriptPanel.tsx:333, 383, 459, 495`; `PlayerPage.tsx:466`; `VocabPage.tsx:183, 224, 314, 411` | `01-library-1280x800.png`<br>`02-player-practice-1280x800.png` | 图标视觉重量参差不齐且代码重复 | 抽离 `components/ui/icons.tsx`，统一 `16/20/24px` 尺寸与 `1.75px` 线宽 |
| **D-09** | 全局禁用 Emoji 红线违规及文本符号混用 | **P0** | 使用 `⚠️` emoji 与文本 `✓`/`✕`/`×`/`＋`/`←` 替代矢量图标 | `SettingsModal.tsx:359, 391`; `DrillConfigModal.tsx:165`; `WordLookupPopover.tsx:134`; `WrongItemCard.tsx:233, 259`; `WtWorkspace.tsx:259` | `16-settings-modal-1280x800.png`<br>`12-wrongbook-1280x800.png`<br>`11-wt-workspace-1280x800.png` | 跨系统字形渲染割裂，违背禁止 emoji 红线 | 全部替换为统一本地 SVG 图标 |
| **D-10** | 局部控件与计时器视觉风格多套分裂 | **P1** | 倍速条、题量选择、生词筛选与 `Segmented` 样式各异；3 处计时器外观完全不同 | `PlayerControls.tsx:151-169`; `DrillConfigModal.tsx:113-135`; `VocabPage.tsx:334-355`; `CountdownTimer.tsx:37`; `ElapsedTimer.tsx:25`; `WtWorkspace.tsx:276` | `02-player-practice-1280x800.png`<br>`08-drill-config-modal-1280x800.png`<br>`11-wt-workspace-1280x800.png` | 跨页面出现拼凑感 | 统一复用 `ui/Segmented`、`Tabs` 与标准化等宽计时胶囊 |
| **D-11** | 局部毛玻璃滥用与透明穿透 | **P2** | 吸顶条/模态遮罩/底部栏使用 `backdrop-blur`（8 处），滚动时文字透出浑浊 | `TranscriptPanel.tsx:441`; `PaperLibraryPage.tsx:237`; `TopicDrillPage.tsx:247`; `WrongBookPage.tsx:244`; `SettingsModal.tsx:239` | `16-settings-modal-1280x800.png`<br>`08-drill-config-modal-1280x800.png` | 降低桌面工具锐利度并增加合成层开销 | 吸顶与底栏改为实底 + 1px 细线分隔，保留轻量原生 `::backdrop` |

---

### 二、Usability（易用性、键盘、A11y、反馈、桌面适配）— 13 条

| ID | 标题 | 严重度 | 现象描述 | 精确 `文件:行号` 证据 | 关联 `phase-0` 截图路径 | 影响 | 建议整改方向 |
|---|---|---|---|---|---|---|---|
| **U-01** | `--color-ink-4` 等对比度严重不达标 | **P0** | 实测 `ink-4` (`#94a3b8`) 在白底 **`2.56:1`**、画布底 **`2.26:1`**、凹槽底 **`2.08:1`**（用于 65+ 处标签/提示/未作答徽章）；`brand-500`+白字 **`3.68:1`**；`warn` 软底 **`3.07:1`** | `styles/index.css:25-26, 32, 52-55`; `PaperLibraryPage.tsx:87, 92`; `LoopControls.tsx:67`; `SettingsModal.tsx:33, 370`; `ui/index.tsx:13, 259` | `01-library-1280x800.png`<br>`02-player-practice-1280x800.png`<br>`16-settings-modal-1280x800.png` | 长时读屏极易视觉疲劳，违反 WCAG 2.2 AA | 使用 OKLCH 严格校准：全部信息文字 ≥ 4.5:1，非文本 UI ≥ 3:1，消除低对比灰字 |
| **U-02** | 4 套弹窗非原生 `<dialog>`，无焦点陷阱与 Esc 关闭 | **P0** | 设置、组卷、交卷确认、查词均为手工 `div[role="dialog"]` 或绝对定位层，Tab 穿透背景、无法 Esc 关闭、关闭不归还焦点 | `SettingsModal.tsx:235`; `DrillConfigModal.tsx:71`; `AnswerSheet.tsx:157`; `WordLookupPopover.tsx:95` | `16-settings-modal-1280x800.png`<br>`08-drill-config-modal-1280x800.png` | 键盘用户无法用 Esc 关闭且焦点失控 | 迁移至原生 `<dialog>.showModal()` 与 Popover API |
| **U-03** | 原生 `alert()`/`confirm()` 阻塞窗口且缺 Toast | **P0** | 删词、退出确认、报错提示直接调用阻塞式 `window.alert` / `window.confirm`；保存/复制缺少 Toast 队列 | `SettingsModal.tsx:228`; `WordLookupPopover.tsx:88`; `DrillPage.tsx:163`; `VocabPage.tsx:106, 111, 150` | `13-vocab-list-1280x800.png`<br>`09-drill-1280x800.png` | 阻塞渲染线程并打断桌面沉浸流 | 建立非阻塞命令式 `Toast` 队列与确认 `<dialog>` |
| **U-04** | 多处纯图标按钮与表单控件缺少可访问名称 | **P0** | 8 处图标按钮无 `aria-label`（部分无 `title`）；设置弹窗 `<label>` 未用 `htmlFor` 绑定 `id`，开关无语义标签 | `SettingsModal.tsx:35, 255, 307-424`; `DrillConfigModal.tsx:91, 112`; `WordLookupPopover.tsx:109, 129`; `VocabPage.tsx:218, 405`; `DrillPage.tsx:329`; `DictationRow.tsx:119`; `AiTranscriptAnalysis.tsx:219` | `16-settings-modal-1280x800.png`<br>`08-drill-config-modal-1280x800.png`<br>`13b-vocab-review-1280x800.png` | 屏幕阅读器无法播报按钮功能与控件名称 | 全量补齐 `aria-label` 与 `<label htmlFor>` 关联 |
| **U-05** | 11 处输入控件清除焦点轮廓（`focus:outline-none`） | **P1** | `<input>`/`<textarea>`/`<select>` 普遍移除轮廓，仅靠 1px 边框变色提示焦点 | `SettingsModal.tsx:313, 345, 386`; `DictationRow.tsx:180`; `WtWorkspace.tsx:375`; `WrongItemCard.tsx:251, 276`; `ResourcesPage.tsx:335`; `VocabPage.tsx:363`; `WritingTranslationPage.tsx:210, 227` | `04-player-dictation-1280x800.png`<br>`10-writing-translation-1280x800.png` | 键盘 Tab 定位模糊、高对比度模式下不可见 | 统一 `Input`/`Textarea`/`Select` 继承高对比 `:focus-visible` 环 |
| **U-06** | 多处可点击热区小于 `24×24px` | **P1** | 题号条高 8px、开关高 20px、小图标按钮 `p-0.5`/`p-1` 热区约 17–22px | `DrillPage.tsx:334`; `SettingsModal.tsx:44`; `WordLookupPopover.tsx:112, 132`; `VocabPage.tsx:408`; `DictationRow.tsx:126`; `WtWorkspace.tsx:288, 298` | `09-drill-1280x800.png`<br>`16-settings-modal-1280x800.png` | 不满足 WCAG 2.2 AA 2.5.8 最小点击目标要求 | 保证交互目标 ≥ 24×24px |
| **U-07** | 学习语料 `.selectable` 遗漏导致无法复制 | **P1** | 全局禁止选择，但生词释义、组卷作答、听写纠错及译文漏加 `.selectable` | `styles/index.css:87`; `VocabPage.tsx:215, 254, 400, 434`; `DrillPage.tsx:230, 277, 454`; `DictationRow.tsx:150, 157`; `DictationSectionSummary.tsx:86` | `13-vocab-list-1280x800.png`<br>`04-player-dictation-1280x800.png` | 无法划选生词释义或听写标准句作笔记 | 为全部语料、译文、解析及词义补全 `.selectable` |
| **U-08** | 缺失全局命令面板与快速导航快捷键 | **P1** | 缺 `Ctrl/Cmd+K` 全局检索、缺 `Ctrl+1..7` 导航热键、缺 `?` 快捷键总览浮层 | `App.tsx:109-140`; `AppShell.tsx:42-112` | `01-library-1280x800.png` | 41 套听力 + 30 套写作只能手动滚动翻找 | 实现 `CommandPalette`（支持搜页/真题/动作）与 `?` 快捷键帮助 |
| **U-09** | 侧边栏不可折叠且未集成原生桌面标题栏 | **P1** | `AppShell` 固定占去 `w-40`/`w-52` 与 56px 顶栏，且未启用 `titleBarOverlay` | `AppShell.tsx:52-75`; `src/main/index.ts:15-30` | `01-library-1280x800.png` | 1024×700 小屏工作面积受限，双层顶栏冗余 | 侧边栏可折叠持久化 + 按 T2 规范实现自定义标题栏 |
| **U-10** | 听写差异编码过度依赖红/绿颜色 | **P1** | 漏词/错词对比主要依赖红/绿字色区分，缺显式图例与形状强化 | `DictationRow.tsx:23-54` | `04-player-dictation-1280x800.png` | 红绿色盲学习者不易第一时间区分错词与漏词 | 增加虚线/波浪下划线、双删线及图标前缀（WCAG 1.4.1） |
| **U-11** | 手动滚动后缺乏「回到当前句」显式恢复入口 | **P1** | 手动滚动仅静默暂停 3000ms，无状态反馈与主动回位按钮；采用 50% 居中而非 35%–40% 黄金高度 | `TranscriptPanel.tsx:18, 254-299` | `02-player-practice-1280x800.png` | 回看上文后被迫干等 3 秒或被突然拉走 | 悬浮「暂停跟随 · 回到当前句」胶囊并对齐 35%–40% 黄金高度 |
| **U-12** | 查词弹层靠屏幕像素硬算，纯键盘不可用 | **P1** | 查词仅绑定 `onMouseUp`，弹窗坐标用 `window.innerHeight - 200` 等魔法数字硬算 | `TranscriptPanel.tsx:301-318, 377`; `WordLookupPopover.tsx:98-101` | `02-player-practice-1280x800.png` | 键盘选中无法查词，缩放或边缘处易裁切遮挡 | 迁移至 Popover API + CSS Anchor Positioning 并支持键盘触发 |
| **U-13** | 原生 `<select>` 与默认滚动条样式粗糙 | **P2** | `WritingTranslationPage` 使用未定制原生 `<select>`；全局滚动条硬编码浅灰 | `WritingTranslationPage.tsx:206`; `styles/index.css:102-115` | `10-writing-translation-1280x800.png` | 在暗色与编辑风格下视觉突兀 | 封装 `Select` 组件并让滚动条消费 `--color-line-strong` |

---

### 三、Creativity（招牌时刻、空间叙事、学习仪式感）— 5 条

| ID | 标题 | 严重度 | 现象描述 | 精确 `文件:行号` 证据 | 关联 `phase-0` 截图路径 | 影响 | 建议整改方向 |
|---|---|---|---|---|---|---|---|
| **C-01** | 页面与进卷切换生硬，缺乏空间转场与「关灯」仪式 | **P1** | 点击「练习/模考」或切换 Tab 为条件渲染瞬切，无 View Transitions 与氛围转换 | `App.tsx:84-105, 119-140`; `PaperLibraryPage.tsx:103-117` | `01-library-1280x800.png` → `02-player-practice-1280x800.png` | 从找题进入长时间精听缺乏心理锚点与记忆点 | 实现招牌时刻 #1：套卷标题 morph + 关灯转入 Studio Console 暗场 |
| **C-02** | 波形与听力原文双向联动视觉割裂 | **P1** | 波形仅渲染单调蓝灰条纹，无当前句高亮区段与精密播放头质感 | `Waveform.tsx:99-118`; `TranscriptPanel.tsx:565-596` | `02-player-practice-1280x800.png` | 波形沦为普通进度条，难辅助「看声波找句群」 | 实现招牌时刻 #2：三态琥珀波形 + 当前句区段高亮 + 双向平滑定位 |
| **C-03** | 成绩单流于普通白卡表单，缺少成就仪式感 | **P1** | `ResultPage` 仅白卡 + 渐变条 + 静态数字 + 3 条横条，无证书版面与编排入场 | `ResultPage.tsx:50-122` | `06-result-1280x800.png` | 交卷后缺少正反馈仪式与复盘驱动力 | 实现招牌时刻 #3「成绩单」：证书排版 + rAF count-up + 估算徽标 |
| **C-04** | 加载态与空状态缺乏声学隐喻与温度 | **P2** | 全仓加载态为灰色框/转圈 `Spinner`；`EmptyState` 仅虚线框纯文本 | `PaperLibraryPage.tsx:188`; `PlayerPage.tsx:542`; `Waveform.tsx:247`; `ui/index.tsx:161-177` | `17a-empty-state-1280x800.png`<br>`17b-loading-state-1280x800.png` | 加载产生跳动（CLS）且空状态引导感弱 | 构建声波风格 `Skeleton` 骨架屏与带线性插画的 `EmptyState` |
| **C-05** | 统计页缺乏数据叙事结论 | **P2** | `StatsPage` 只平铺 4 个 ECharts 容器，没有基于现有统计数据计算出的诊断结论 | `StatsPage.tsx:204-241`; `chart-options.ts:23-174` | `14-stats-1280x800.png` | 学生看图后仍不明确下一阶段优先练什么 | 每个图表下方增加纯前端统计计算得出的诊断一句话结论 |

---

### 四、Content（文案、术语、排版可读性、引导）— 5 条

| ID | 标题 | 严重度 | 现象描述 | 精确 `文件:行号` 证据 | 关联 `phase-0` 截图路径 | 影响 | 建议整改方向 |
|---|---|---|---|---|---|---|---|
| **N-01** | 核心学习语料字号过小且缺版心行宽控制 | **P0** | 听力原文 14px 无行宽约束（1920px 下超长行）；题干/选项仅 12–13px | `TranscriptPanel.tsx:580`; `QuestionCard.tsx:134, 172`; `QuestionList.tsx:59, 67`; `PlayerPage.tsx:563` | `02-player-practice-1920x1080.png`<br>`05-player-ai-analysis-1280x800.png` | 长行扫视易串行，连续精听 1 小时易疲劳 | 英文正文 16–17px、行高 `1.68`、限定 `max-w-[68ch]` |
| **N-02** | 同一功能按钮与模式术语命名分裂 | **P2** | 设置称「模型与设置」/「AI 模型设置」；返回称「返回」/「← 返回套卷库」/「← 退出复习」；模考提示文案多处不一致 | `AppShell.tsx:70`; `WtWorkspace.tsx:259, 306`; `PlayerPage.tsx:478`; `VocabPage.tsx:175`; `QuestionCard.tsx:130-131` | `01-library-1280x800.png`<br>`11-wt-workspace-1280x800.png`<br>`13b-vocab-review-1280x800.png` | 跨页面操作心智模型不够统一 | 建立全局交互文案词表（「设置」「返回」「全真模考」「自主练习」） |
| **N-03** | 模考与自主练习视觉隔离与考场感不足 | **P1** | 模考仅顶栏多一枚小蓝徽章和灰框提示，整体仍停留在与练习几乎一致的亮白卡片页 | `PlayerPage.tsx:502-514`; `QuestionCard.tsx:128-132`; `TranscriptPanel.tsx:381-416` | `03-player-mock-1280x800.png` | 难以营造真实考场紧张感与专注隔离 | 模考态收起非考场辅助栏，强化倒计时与考场状态栏权重 |
| **N-04** | 专项训练 10 大主题仅靠纯文字网格平铺 | **P2** | 10 个主题卡片仅显示标题 + 题数 + 正确率，视觉同质化高 | `TopicDrillPage.tsx:188-244` | `07-topic-drill-1280x800.png` | 快速扫描定位目标主题效率低 | 为 10 大主题配专属单色线性 SVG 标识与薄弱度细条 |
| **N-05** | 错误边界与加载失败缺乏恢复指引 | **P2** | `PaperLibraryPage` 错误态仅显示一行红色报错（如 `file is not a database`），无重试或返回/诊断复制入口 | `ErrorBoundary.tsx:30-42`; `WritingTranslationPage.tsx:113-118`; `PaperLibraryPage.tsx:181-185` | `17c-error-state-1280x800.png` | 异常发生时用户无从操作排查 | 统一错误组件提供「重试 + 返回首页 + 复制错误详情」 |

---

### 五、技术（架构、动效性能、代码可维护性、适配）— 8 条

| ID | 标题 | 严重度 | 现象描述 | 精确 `文件:行号` 证据 | 关联 `phase-0` 截图路径 | 影响 | 建议整改方向 |
|---|---|---|---|---|---|---|---|
| **T-01** | `animate-fade-in` 在全仓 8 处引用但从未定义 | **P0** | 多个弹窗与页面使用 `animate-fade-in`，但 `styles/index.css` 中无定义导致动效静默失效 | `styles/index.css:125-144`; `SettingsModal.tsx:239, 358`; `DrillConfigModal.tsx:75`; `WordLookupPopover.tsx:97`; `DrillPage.tsx:174, 305`; `VocabPage.tsx:162, 250` | `08-drill-config-modal-1280x800.png`<br>`16-settings-modal-1280x800.png` | 弹层与页面切换生硬闪现 | 建立完整动效 Token 与 `@starting-style` / View Transition 体系 |
| **T-02** | 3 套重复的简易 Markdown 解析器各自为政 | **P1** | `AiExplanation`、`AiTranscriptAnalysis`、`MarkdownView` 各自写按行 split 的正则渲染，能力参差 | `AiExplanation.tsx:13-66`; `AiTranscriptAnalysis.tsx:16-75`; `MarkdownView.tsx:3-172` | `05-player-ai-analysis-1280x800.png`<br>`11-wt-workspace-1280x800.png` | 同一套 AI 输出跨页样式分裂、重复维护 | 统一收口为共享 `MarkdownView` 组件并适配明暗主题 |
| **T-03** | ECharts 配色仅在挂载时读一次，未监听主题切换 | **P1** | `StatsPage` 用 `useMemo(() => chartPalette(), [])` 空依赖缓存，切换主题图表不会更新 | `StatsPage.tsx:120`; `chart-theme.ts:18-32`; `hooks/useEcharts.ts:18-37` | `14-stats-1280x800.png` | 切换暗色模式时图表底色与网格线撕裂 | 主题变化时重新读取 CSS 变量并刷新 `chart.setOption` |
| **T-04** | `Waveform` 颜色常量写死且未随主题动态更新 | **P1** | `WAVE_COLOR`/`PROGRESS_COLOR`/`regionParams.color` 为静态常量，未接入 CSS 变量 | `Waveform.tsx:9-10, 103-105, 285` | `02-player-practice-1280x800.png` | 无法自动适配暗场与明暗主题切换 | 动态读取 `--color-wave-*` Token 并在主题变更时调用 `ws.setOptions` |
| **T-05** | 播放器大屏布局依赖媒体查询而非容器查询 | **P1** | `PlayerPage` 仅在 `xl`（1280px）以上分两列；1024px–1279px 期间堆叠且原文压在 `max-h-[40vh]` 小窗 | `PlayerPage.tsx:563, 570, 599` | `02-player-practice-1280x800.png` | 1024×700 最小窗口或 125%/150% 缩放时布局挤压 | 改用 CSS Container Queries（`@container`）实现三区自适应与窄窗分栏 |
| **T-06** | `WtWorkspace` 30 分钟倒计时驱动工作台每秒整页重渲染 | **P1** | `remainingSec` 状态直接位于 `WtWorkspace` 顶层，每秒触发左/右双栏全量重渲染 | `WtWorkspace.tsx:86, 119-125` | `11-wt-workspace-1280x800.png` | 违背「计时器隔离于叶子组件」性能规范，长文本输入时增加主线程负担 | 抽离独立 `WtCountdownTimer` 叶子组件 |
| **T-07** | 卡片 hover 动画未覆盖 `prefers-reduced-motion` | **P2** | `PaperCard`、`TopicCard` 等 `hover:-translate-y-1` 位移未随系统减少动效降级 | `styles/index.css:140-144`; `PaperLibraryPage.tsx:51`; `TopicDrillPage.tsx:205` | `01-library-1280x800.png`<br>`07-topic-drill-1280x800.png` | 开启「减少动态效果」时仍触发位移 | 通过 `@media (prefers-reduced-motion: no-preference)` 保护全部位移交互 |
| **T-08** | 18 处写死 `text-white` 与半透明叠加未适配双主题反转 | **P2** | 直接假定强调色永远深色、遮罩永远浅底深墨 | `ui/index.tsx:13, 16`; `PlayerControls.tsx:103`; `AnswerSheet.tsx:104`; `SettingsModal.tsx:239` | `03-player-mock-1280x800.png`<br>`16-settings-modal-1280x800.png` | 暗色高亮底切换浅色强调时会导致白字隐身 | 全部替换为语义 `--color-accent-ink` 等前景色 Token |

---

## 4. Awwwards 改前评分表（依据 `docs/08` 第 5 节）

| 维度 | 权重 | 改前评分 | 核验依据（源码与 `phase-0/` 截图） |
|---|---|---|---|
| **Design** | 40% | **4.5 / 10** | 优点：基础网格规整、普遍使用 `tnum`；致命失分：紫蓝渐变条充斥 6 个页面（`01-library`, `02-player-practice`, `06-result`, `15-resources`）、无离线字体与暗色/精听暗场、48+ 处调色盘硬编码、28 处不统一 inline SVG + `⚠️` emoji、存在卡中卡。 |
| **Usability** | 30% | **5.0 / 10** | 优点：播放器快捷键完整、`mock-rules` 严格、`TranscriptPanel` 隔离 `activeId`；致命失分：`--color-ink-4` 对比度低至 `2.08:1`（`01-library`, `16-settings-modal`）、4 套弹窗缺 `<dialog>` 与焦点陷阱、原生 `alert/confirm` 阻塞、11 处 `outline-none`、缺 `Ctrl+K` 与可折叠侧栏。 |
| **Creativity** | 20% | **3.0 / 10** | 缺三大招牌时刻：进卷瞬切无空间联系、波形为单调条纹进度条（`02-player-practice`）、成绩单呈常规灰框报表（`06-result`）、加载/空状态缺声学温度（`17a`, `17b`）、统计缺数据叙事（`14-stats`）。 |
| **Content** | 10% | **5.5 / 10** | 优点：模考免责提示与「估算分」标注严谨（`06-result`）；失分：英文原文仅 14px 且 1920px 下超宽无 `ch` 约束（`02-player-practice-1920x1080`）、跨页术语分裂、错态缺引导（`17c-error-state`）。 |
| **加权总分** | **100%** | **4.45 / 10** | `4.5×0.4 + 5.0×0.3 + 3.0×0.2 + 5.5×0.1 = 4.45`（目标 ≥ 8.0） |

### Developer Award 技术维度改前子分
- **技术·动效**：**3.5 / 10** — 全仓 8 处 `animate-fade-in` 失效，缺 View Transitions 与 `@starting-style`。
- **技术·性能**：**7.5 / 10** — `TranscriptPanel` 与 `TimeCode` 订阅隔离良好，实测 0–1s 瞬态 `60.0 fps`（0 longtask），但稳态 1–6s 存在 1 次 `120ms` longtask（`maxDeltaMs = 100ms`），且 `WtWorkspace` 倒计时每秒整页重渲染。
- **技术·可访问性**：**4.0 / 10** — 8 处图标按钮缺 `aria-label`、表单 `label` 未关联 `id`、对比度最低 `2.08:1`、热区 `<24×24px`、非原生 `<dialog>`。
- **技术·可维护性**：**5.0 / 10** — 状态分层清晰，但 73 处魔法任意值、3 套 Markdown 解析器、缺少 `Dialog/Input/Select/Toast/Skeleton` 基础组件。

---

## 5. 功能零回退基线表（M2–M6 回归唯一标尺）

### 5.1 全量快捷键绑定清单（9 个作用域）

| 作用域 | 文件位置 | 按键 | 触发行为 | 冲突 / 让位规则 |
|---|---|---|---|---|
| 真题播放器 | `PlayerPage.tsx:290-350` | `Space` | 播放 / 暂停 | 模考模式（`!rules.canTogglePlay`）禁止暂停；输入控件及弹窗中屏蔽 |
| 真题播放器 | `PlayerPage.tsx:309-323` | `ArrowLeft` / `ArrowRight` | 上一句 / 下一句 | **`answering=true` 时让位给 `QuestionCard` 切题**；模考禁 seek |
| 真题播放器 | `PlayerPage.tsx:324-343` | `[` / `]` / `Escape` | 设 A 点 / 设 B 点 / 清除 A-B | 模考模式隐藏并禁用；弹窗打开时不触发清除 A-B |
| 答题卡片 | `QuestionCard.tsx:58-90` | `ArrowLeft` / `J`、`ArrowRight` / `K` | 上一题 / 下一题 | 仅 `answering` 态挂载生效 |
| 答题卡片 | `QuestionCard.tsx:81-85` | `A` / `B` / `C` / `D` | 选中对应选项 | 不区分大小写 |
| 听写输入框 | `DictationRow.tsx:76-90` | `Enter` / `Shift+Enter` | 判分并跳下一句 / 重听本句 | 输入法组合态（`isComposing`）拦截不触发 |
| 组卷练习页 | `DrillPage.tsx:87-127` | `ArrowLeft` / `ArrowRight` / `Space` / `A`-`D` | 切题 / 播放暂停 / 选选项 | 结果态禁用 |
| 错题卡片编辑 | `WrongItemCard.tsx:243, 271` | `Enter` / `Escape` | 提交 / 取消自定义标签与笔记编辑 | 仅局部输入控件聚焦时生效 |
| 写作 AI 追问 | `WtAiCoachPanel.tsx:535-540` | `Enter` / `Shift+Enter` | 发送追问 / 换行 | 局部 textarea |

> **新增全局快捷键兼容红线**：Phase 3 新增的 `Ctrl/Cmd+K`（命令面板）、`Ctrl+1..7`（主导航切换）、`?`（快捷键帮助）在 `INPUT`/`TEXTAREA`/`SELECT`/`contentEditable` 中均须让位（`?` 仅非输入态生效），且不得干扰上述 9 组现有快捷键。

### 5.2 模考锁定（`lockPreferences`）、估算标注与事务逻辑基线

1. **模考偏好锁定（`lib/mock-rules.ts` + `App.tsx:101` + `SettingsModal.tsx:277-301`）**：
   - `mode === 'mock'` 时，强制 `canTogglePlay=false`、`canSeek=false`、`canChangeRate=false`、`showLoopControls=false`、`interactWaveform=false`、`forceHideTranscript=true`、`forceHideStem=true`、`lockSettingsPreferences=true`、`useCountdown=true`；
   - 传入 `<SettingsModal lockPreferences={activeSession.mode === 'mock'} />`，设置弹窗内禁用「隐藏听力原文」与「隐藏题目题干」开关变更并展示锁定说明。
2. **「估算」分标注位置（严禁删改）**：
   - `ResultPage.tsx:59-62`：总分下方明确呈现 `Badge`「估算分」与提示「官方采用常模转换，此分数仅供趋势参考」；
   - `PaperLibraryPage.tsx`：套卷卡片最近分若为估算，在 Phase 4 改造中须显式标注「估算」；
   - `WritingTranslationPage.tsx:293, 301` & `WtAiCoachPanel.tsx`：作文/翻译得分标注「估算」。
3. **作答暂存与单事务落库逻辑（`stores/attempt.store.ts` + `PlayerPage.tsx:238-273`）**：
   - 作答过程中所有选项与标记仅存内存 Zustand `useAttemptStore`，**交卷前绝不落库**；
   - 仅当用户确认交卷时调用 `window.api.attempt.submit()` 单事务落库并返回 `AttemptResult`；未交卷退出时通过 `abandonIfNeeded()` 调用 `window.api.attempt.abandon()`。

### 5.3 核心任务路径步数基线（重构后不可增加）

| 核心任务路径 | 改前路径拆解 | 改前步数 | 重构约束 |
|---|---|---|---|
| **启动 → 真题练习** | 启动落地 `library` → 点击卡片「练习」进入 `PlayerPage`（自动载入音频并可播放）→（可选点击「开始作答」） | **1 次点击**（开练）/ **2 次点击**（含作答） | ≤ 1 次点击开练，首页「继续上次练习」≤ 1 次点击 |
| **启动 → 全真模考** | 启动落地 `library` → 点击卡片「模考」（自动 `attempt.start()` 并连播音频） | **1 次点击** | ≤ 1 次点击 |
| **交卷 → 错题重练** | 交卷确认到达 `ResultPage` → 点击「查看错题本」（1 步）→ 点击「快速复习」或「自适应组卷」（2 步） | **2 次点击** | 严格 ≤ 2 次点击 |
