# 「声墨四六级 · Vox & Ink」v0.2.0 爆款宣传片设计规范（Design Spec）

> **制作模式**：自主自由创作（阶段 0–3 一次定案并放行）  
> **目标规格**：1920×1080 @ 30fps，总长 1200 帧（40.0s = 80 拍 @ 120.00 BPM，15f/beat）  
> **参考流水线**：`video-shotcraft/references/pipeline.md`、`aesthetic-rules.md`、`workbench.md`

---

## 0. 旧版复盘与爆款传播定位

### 0.1 旧版为何平淡（复盘结论）
1. **结构平均主义**：旧版 9 镜几乎等长（120f/150f/120f…），开场直接平铺品牌字卡，缺乏前 3 秒痛点抓手，观众滑走率高。
2. **节奏缺少反差与呼吸**：没有 BGM 能量段锚定，缺少「蓄力 → Drop 爆发 → 呼吸留白」的情绪过山车；字幕 `Caption.tsx` 默认仅 `22px`，手机端完全不可读（违反 Q11）。
3. **功能表达偏说明书**：未突出「纯本地 · 零广告 · 全开源」的破局立意，也未把 `86 套听力 / 79 套阅读双栏 / 140 套写译扫码 AI 批改 / 3.79 万离线词典 SM-2 / Ctrl+K + Alt+P 画笔 / 710 全真模考` 的硬核数据密度打穿。

### 0.2 新版产品简报 & 爆款叙事弧线
- **产品定位**：声墨四六级（Vox & Ink v0.2.0）—— 面向大学生四六级备考者的桌面端纸墨训练场。
- **核心传播句**：**「纯本地 · 零广告 · 全开源，把四六级备考还给纸墨与声音。」**
- **五幕情绪曲线**：
  1. **黄金 3 秒痛点钩子（Intro `B0–B8` / `0–4s`）**：满屏弹窗广告、VIP 收费套路、网页端割裂体验三连速剪 → 噪点条带撕裂反转 → 立意：**纯本地 · 零广告 · 全开源**。
  2. **纸墨立意 + Drop #1 进卷关灯（Build → Drop1 `B8–B28` / `4–14s`）**：Editorial 暖纸亮场聚光锁定 **86 套历年真题**，随后军鼓滚奏蓄势，在 **`B20 (f300)`** 踩中全鼓爆发斜扫关灯切入 **Studio 琥珀暗场**，声波胶囊与逐句精听炸场。
  3. **高密度全科爽点连击（Drop1 后半 `B28–B50` / `14–25s`）**：
     - **79 套双栏精读**：左侧真题常驻缓滚，右侧证据药丸逐条落位。
     - **140 套写译扫码 AI 批改**：先落总评摘要，再逐条流式汇入批注证据。
     - **3.79 万离线词典 + SM-2 翻卡**：三张词卡 3D 翻面揭示核心数据，接 Breakdown 抽空呼吸。
  4. **Drop #2：710 分全真模考与交互利器（Drop2 `B54–B68` / `27–34s`）**：
     - **`B54 (f810)`** 重鼓回归，机械滚轮滚出 **710 分** + 四维能力雷达展开。
     - 轻减鼓点让出交互空间：`Ctrl+K` 命令面板弹落收窄 + `Alt+P` 画笔高亮批注。
  5. **发布会合影 & ≥1.5s 呼吸感品牌定格（Outro `B68–B80` / `34–40s`）**：
     - `B68–B72` 全片 8 大代表功能元素四方飞入、`crane` 落机位；**`B72 (f1080)`** 终极 Drop 砸定品牌字标与开源召唤，随后 **≥3.0s 呼吸定格**（远超 ≥1.5s 要求）。

---

## 1. 视觉方向与双场真实 Tokens（提取自 `src/renderer/src/styles/index.css`）

本片采用「**Editorial 暖纸墨韵 × Studio 琥珀暗室**」双场反差视觉体系（直接复用主应用真实 CSS tokens，跳过抽象 styleframe 试验）：

### 1.1 色板 Tokens
| 场域 | Canvas | Surface | Sunken | Line | Ink / Ink2 | Accent | Accent Soft |
|---|---|---|---|---|---|---|---|
| **Editorial 暖纸亮场** | `#F8F5EE` | `#FDFBF7` | `#EFEAE0` | `#DFD9CC` | `#1F1C18` / `#4A463F` | `#1D4F7A`（深普鲁士蓝） | `#E8F0F8` |
| **Studio 琥珀暗场** | `#0B111C` | `#151D2B` | `#070C14` | `#263144` | `#F3EFE6` / `#9AA8BF` | `#F59E0B`（琥珀金） | `rgba(245,158,11,0.16)` |
| **Dark Ink 深墨场** | `#13110E` | `#1D1A16` | `#0E0C0A` | `#36312A` | `#EFEBE2` / `#A8A092` | `#6BA6E8`（柔钴蓝） | `rgba(107,166,232,0.14)` |

- **语义色**：`success: #1E6F4E`（soft `#E6F4ED`），`danger: #B33B2E`（soft `#FCECE9`），`amberInk: #B45309`。

### 1.2 字体栈（离线本地字体，已在 `src/fonts.css` 加载）
- `display`: `'Instrument Serif', 'Newsreader', Georgia, serif`
- `serif`: `'Newsreader', Georgia, serif`
- `sans`: `'Plus Jakarta Sans', 'Microsoft YaHei UI', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif`
- `mono`: `'JetBrains Mono', ui-monospace, Consolas, monospace`
- **可读性红线（Q11）**：1080p 成片下，主叙事字幕有效字高 **≥56px（推荐 56–64px）**，辅助标签/副标/URL **≥32px**。

### 1.3 动效性格 Tokens（对应主应用 `--ease-*` 与品牌「沉稳工程 + 利落爽感」）
- **能量轴 × 调性轴定位**：中高能量 × 专业工程（对应 `活力大胆` 与 `专业信赖` 交界，过冲克制但落地有质感）。
- **主入场缓动**：`EASE_SNAPPY = [0.23, 1, 0.32, 1]`（对应 `--ease-snappy`）
- **强调/运镜缓动**：`EASE_EMPHASIZED = [0.16, 1, 0.3, 1]`（对应 `--ease-emphasized`）
- **标准微动缓动**：`EASE_STANDARD = [0.22, 0.61, 0.36, 1]`（对应 `--ease-standard`）
- **过冲落地缓动**（仅用于卡片/面板落定，遵守 Q 判例 y1>1）：`EASE_OVERSHOOT = [0.34, 1.4, 0.44, 1]`
- **退场缓动**：`EASE_EXIT = [0.4, 0, 1, 1]`（对应 `--ease-exit`）
- **全局禁止**：禁用 handheld shake（Q3）；全画面级大 Slam 严格控制在 **3 处**（`B20/f300`、`B54/f810`、`B72/f1080`，相邻间隔 ≥18 拍，符合 R4）。

---

## 2. BGM 拍点与能量段结构（基于 `@audio` 实测 `beat_data.json`）

- **BGM**：`public/audio/bgm-vox-ink.mp3`（120.00 BPM，`15 frames/beat`，总长 80 拍 = 1200f @ 30fps）
- **能量段映射**：
  - `Intro (B0–B8 / f0–f120)`：低通 Pad + 16分脉冲，无 Kick → **S1 痛点钩子与撕裂反转**
  - `Build (B8–B20 / f120–f300)`：`B8` 轻 Kick 引入，`B16–B19` 高通收紧 + 军鼓滚奏 → **S2 真题聚光** + **S3 前半蓄势**
  - `Drop #1 (B20–B50 / f300–f750)`：**`B20 (f300)` 全鼓爆发（Slam #1）** → **S3 关灯暗室声波** → **S4 双栏精读** → **S5 写译 AI** → **S6 词卡翻面**
  - `Breakdown (B50–B54 / f750–f810)`：抽空 Kick + 高通扫频 → **S6 末段静置呼吸与蓄势**
  - `Drop #2 (B54–B68 / f810–f1020)`：**`B54 (f810)` 重鼓强回归（Slam #2）** → **S7 710 分模考雷达** → `B60–B67` 轻减鼓点 → **S8 Ctrl+K & Alt+P**
  - `Outro (B68–B80 / f1020–f1200)`：`B68–B71` Riser 推满 → **`B72 (f1080)` 终极 Drop（Slam #3）** → **S9 合影定格与 ≥1.5s 呼吸留白**

---

## 3. 功能到镜头映射表（P4 铁律：一种手法全片只当一次主角）

| 镜号 | 核心产品功能/卖点 | 镜头卡名称 | `style-key` | 配方卡路径（`video-shotcraft/references/shots/...`） | 准确 Demo TSX 路径（`video-shotcraft/demos/...`） |
|---|---|---|---|---|---|
| **S1** | 痛点钩子 → 纯本地·零广告·全开源反转 | `trailer-grammar-moves` + `tear-streak-transitions` | `trailer-bumper` + `glitch-displace` | `rhythm/trailer-grammar-moves.md` / `transition/tear-streak-transitions.md` | `rhythm/trailer-grammar-moves/TrailerBumper.tsx` & `transition/tear-streak-transitions/GlitchDisplace.tsx` |
| **S2** | 86 套历年真题库（Editorial 纸墨质感） | `spotlight-hero-card` | `spotlight-hero-card` | `opening/spotlight-hero-card.md` | `opening/spotlight-hero-card/SpotlightHeroCard.tsx` |
| **S3** | Drop #1 进卷关灯 · Studio 精听暗室与声波 | `theme-switch-moves` + `voice-waveform-live` | `theme-sweep-toggle` + `voice-waveform-live` | `interaction/theme-switch-moves.md` / `interaction/voice-waveform-live.md` | `interaction/theme-switch-moves/ThemeSweepToggle.tsx` & `interaction/voice-waveform-live/VoiceWaveformLive.tsx` |
| **S4** | 79 套阅读双栏 · 原文常驻与证据高亮 | `doc-park-left-pill-deal` | `doc-park-left-pill-deal` | `ui-entrance/doc-park-left-pill-deal.md` | `ui-entrance/doc-park-left-pill-deal/DocParkLeftPillDeal.tsx` |
| **S5** | 140 套写译 · 扫码传图与 AI 流式批改 | `ai-stream-response` | `ai-stream-response` | `interaction/ai-stream-response.md` | `interaction/ai-stream-response/StreamResponse.tsx` |
| **S6** | 3.79 万离线词典 · SM-2 记忆翻卡 | `card-flip-reveal` | `card-flip-reveal` | `transition/card-flip-reveal.md` | `transition/card-flip-reveal/CardFlipReveal.tsx` |
| **S7** | Drop #2：710 分全真模考与四维能力雷达 | `odometer-digit-roll` | `odometer-digit-roll` | `data/odometer-digit-roll.md` | `data/odometer-digit-roll/OdometerDigitRoll.tsx` |
| **S8** | Ctrl+K 全局命令面板 & Alt+P 画笔批注 | `command-palette-summon` | `command-palette-summon` | `interaction/command-palette-summon.md` | `interaction/command-palette-summon/CommandPaletteSummon.tsx` |
| **S9** | 发布会合影收束 & ≥1.5s 品牌呼吸定格 | `outro-group-photo-launch` | `outro-group-photo-launch` | `outro/outro-group-photo-launch.md` | `outro/outro-group-photo-launch/OutroGroupPhotoLaunch.tsx` |

---

## 4. 完整分镜表与帧级时间轴（唯一事实源：`promo-video/src/timeline.ts`）

### 4.1 创意分镜表
| # | 时间 | 镜头 | 关键动效 |
|---|---|---|---|
| **S1** | `0.0s–4.0s` (`B0–B8`) | 黄金 3 秒痛点钩子 → 撕裂反转 | 3 组痛点卡（弹窗广告/VIP 收费/网页割裂）各 15f 速剪微推 → `f45–f51` 6f 纯黑静默 → `f51–f75` 16 条带 `glitch-displace` 噪点撕裂，切出暖纸底「纯本地 · 零广告 · 全开源」定格 30f |
| **S2** | `4.0s–8.0s` (`B8–B16`) | 86 套历年真题库 · 纸墨单卡聚光 | PageCam 正视全页 → 游走聚光灯锁定核心真题卡 → 斜侧 34° 推进，卡身带过冲弹起悬浮 + 轮廓光束扫一圈 + 3D 悬空注记「86 套真题 · 零干扰排版」→ 归位真静止 18f |
| **S3** | `8.0s–14.0s` (`B16–B28`) | **Drop #1**：进卷关灯 · 琥珀暗室精听 | 前 60f 暖纸卷面蓄势 → **`f300 (B20)` Drop #1 全鼓爆发**：15° 斜向亮线扫场（`theme-sweep-toggle`）将暖纸就地切换为 Studio 琥珀暗场 + 64 条实时琥珀声纹（`voice-waveform-live`）起伏律动，末尾静止 25f |
| **S4** | `14.0s–18.5s` (`B28–B37`) | 79 套双栏精读 · 原文常驻与证据发牌 | 真实双栏阅读页向左驻留至 ~38% 宽（`translateX` + `scale 0.92`），左侧文章保持缓慢自动滚动，右侧按 `B30 / B32 / B34` 拍点错峰发牌 3 张「题干证据药丸」（`outBack` 过冲），末 20f 静止 |
| **S5** | `18.5s–23.0s` (`B37–B46`) | 140 套写译 · 扫码传图与 AI 批改 | 展示写译实拍与扫码传图面板 → 先落定总评摘要（hold 12f）→ 4 条带状态图标（语法/词汇/结构/润色）的批注证据行自下微模糊加速汇入，状态滞后 3f 转绿勾 → 面板完成脉冲后静止 20f |
| **S6** | `23.0s–27.0s` (`B46–B54`) | 3.79 万离线词典 · SM-2 间隔翻卡 | 3 张生词卡沿 Y 轴错峰 10f 逐张 3D 翻面 180°（含 12° 过冲与 90° 侧棱高光带），背面揭出大号结论：**`3.79万` 离线词库 / `SM-2` 记忆曲线 / `0ms` 离线响应**，随后进入 Breakdown 真静止 32f |
| **S7** | `27.0s–30.5s` (`B54–B61`) | **Drop #2**：710 分全真模考与四维雷达 | **`f810 (B54)` Drop #2 重鼓回归**：全屏机械滚轮（`odometer-digit-roll`）从左到右逐位过冲咔哒锁定 **`710`** + 脉冲加深，随后左移让位展开「听·读·写·译」四维能力雷达图，末 25f 真静止 |
| **S8** | `30.5s–34.0s` (`B61–B68`) | 全局效率 · Ctrl+K 面板与 Alt+P 画笔 | 背景压暗 45%+blur → `Ctrl+K` 面板过冲弹落，敲入关键词列表高度塌缩收窄 → 切入 `Alt+P` 荧光画笔在真题上划出高亮批注轨迹，末 22f 静止 |
| **S9** | `34.0s–40.0s` (`B68–B80`) | 发布会合影 & ≥1.5s 品牌呼吸定格 | `f1020–f1080` 全片 8 大功能元素从四方带残影飞入围拢，`crane` 4°→0 落机位 + 舞台光 + 确定性金尘 → **`f1080 (B72)` 终极 Drop** 砸定「声墨四六级 · Vox & Ink」+「纯本地 · 零广告 · 全开源」+ GitHub 开源召唤 → **`f1110–f1200` 整整 90 帧（3.0s）呼吸感真静止** |

### 4.2 帧级时间轴与验收帧表
| `shot` | `from` | `to` | `duration` | 拍号 | 主题场 | 分配组 | 验收帧号（绝对帧） | 源文件（`promo-video/src/scenes/`） |
|---|---|---|---|---|---|---|---|---|
| `S1_PainHook` | 0 | 120 | 120f (4.0s) | `B0–B8` | `darkInk` → `editorial` | **scenes-a** | `f22`（痛点速剪）, `f105`（反转定格） | `S1_PainHook.tsx` |
| `S2_LibraryHero` | 120 | 240 | 120f (4.0s) | `B8–B16` | `editorial` | **scenes-a** | `f175`（斜侧悬停）, `f228`（归位静止） | `S2_LibraryHero.tsx` |
| `S3_StudioDrop1` | 240 | 420 | 180f (6.0s) | `B16–B28` | `editorial` → `studio` | **scenes-a** | `f302`（斜扫关灯中）, `f365`（暗场声波） | `S3_StudioDrop1.tsx` |
| `S4_ReadingSplit` | 420 | 555 | 135f (4.5s) | `B28–B37` | `editorial` | **scenes-a** | `f495`（左停右发牌）, `f540`（三药丸落定） | `S4_ReadingSplit.tsx` |
| `S5_WritingAI` | 555 | 690 | 135f (4.5s) | `B37–B46` | `editorial` | **scenes-b** | `f610`（流式汇入中）, `f675`（完成脉冲后） | `S5_WritingAI.tsx` |
| `S6_VocabFlip` | 690 | 810 | 120f (4.0s) | `B46–B54` | `editorial` | **scenes-b** | `f728`（侧棱高光翻转）, `f790`（Breakdown 静止） | `S6_VocabFlip.tsx` |
| `S7_Mock710Drop2` | 810 | 915 | 105f (3.5s) | `B54–B61` | `studio` | **scenes-b** | `f848`（710 锁定脉冲）, `f895`（四维雷达定格） | `S7_Mock710Drop2.tsx` |
| `S8_CommandBrush` | 915 | 1020 | 105f (3.5s) | `B61–B68` | `darkInk` | **scenes-b** | `f950`（⌘K 面板收窄）, `f1000`（Alt+P 画笔定格） | `S8_CommandBrush.tsx` |
| `S9_KeynoteFinale` | 1020 | 1200 | 180f (6.0s) | `B68–B80` | `editorial` | **scenes-b** | `f1072`（四方飞入合影）, `f1150`（3s 呼吸定格） | `S9_KeynoteFinale.tsx` |

---

## 5. 分镜切分与 Props 接口规范（`scenes-a` / `scenes-b` & `workbench.ts`）

所有镜头组件均导出 `*_DEFAULTS` 对象与带默认值的 Props（遵守 `workbench.md §3`：**语境级文案/颜色/字号/位置/duration 作为 Props，节奏命门保持常量**）：

### 5.1 前半段（`scenes-a` 负责：`S1–S4`）
1. `S1_PainHook.tsx`：导出 `S1_DEFAULTS` & `S1_PainHook: React.FC<Partial<typeof S1_DEFAULTS> & { duration?: number }>`
   - Props：`pain1`（默认 `'满屏弹窗 · 买课推销'`）、`pain2`（默认 `'VIP 会员 · 逐套收费'`）、`pain3`（默认 `'网页割裂 · 断网即废'`）、`revealTitle`（默认 `'纯本地 · 零广告 · 全开源'`）、`revealSub`（默认 `'声墨四六级 · Vox & Ink v0.2.0'`）、`accentColor`、`duration`
2. `S2_LibraryHero.tsx`：导出 `S2_DEFAULTS` & `S2_LibraryHero: React.FC<Partial<typeof S2_DEFAULTS> & { duration?: number }>`
   - Props：`badgeText`（默认 `'86 套历年真题'`）、`noteLine1`（默认 `'86 套历年真题'`）、`noteLine2`（默认 `'纸墨排版 · 毫秒检索'`）、`captionText`（默认 `'86 套四六级真题 · 纸墨版式一触即达'`）、`accentColor`、`duration`
3. `S3_StudioDrop1.tsx`：导出 `S3_DEFAULTS` & `S3_StudioDrop1: React.FC<Partial<typeof S3_DEFAULTS> & { duration?: number }>`
   - Props：`lightLabel`（默认 `'点击进卷 · 切换精听暗室'`）、`studioTitle`（默认 `'进卷关灯 · 琥珀暗场精听'`）、`captionText`（默认 `'进卷即关灯 · 实时声纹与逐句盲听复盘'`）、`amberColor`、`duration`
4. `S4_ReadingSplit.tsx`：导出 `S4_DEFAULTS` & `S4_ReadingSplit: React.FC<Partial<typeof S4_DEFAULTS> & { duration?: number }>`
   - Props：`pill1`（默认 `'79 套阅读真题库'`）、`pill2`（默认 `'左文右题 · 同屏对照'`）、`pill3`（默认 `'段落证据 · 一键高亮定位'`）、`captionText`（默认 `'79 套双栏精读 · 原文证据一键联动'`）、`accentColor`、`duration`

### 5.2 后半段（`scenes-b` 负责：`S5–S9`）
5. `S5_WritingAI.tsx`：导出 `S5_DEFAULTS` & `S5_WritingAI: React.FC<Partial<typeof S5_DEFAULTS> & { duration?: number }>`
   - Props：`summaryText`（默认 `'140 套写作与翻译 · 手机扫码传图，AI 逐句批改'`）、`row1`..`row4`（4 条批改证据行文案）、`captionText`、`accentColor`、`duration`
6. `S6_VocabFlip.tsx`：导出 `S6_DEFAULTS` & `S6_VocabFlip: React.FC<Partial<typeof S6_DEFAULTS> & { duration?: number }>`
   - Props：`stat1Value`（`'3.79万'`）、`stat1Label`（`'离线权威词典'`）、`stat2Value`（`'SM-2'`）、`stat2Label`（`'间隔重复记忆'`）、`stat3Value`（`'0ms'`）、`stat3Label`（`'断网即时查词'`）、`captionText`、`duration`
7. `S7_Mock710Drop2.tsx`：导出 `S7_DEFAULTS` & `S7_Mock710Drop2: React.FC<Partial<typeof S7_DEFAULTS> & { duration?: number }>`
   - Props：`scoreValue`（`'710'`）、`scoreSub`（`'全真模考体系 · 四维能力实时雷达'`）、`radarLabels`（`['听力 249', '阅读 249', '翻译 106', '写作 106']`）、`captionText`、`amberColor`、`duration`
8. `S8_CommandBrush.tsx`：导出 `S8_DEFAULTS` & `S8_CommandBrush: React.FC<Partial<typeof S8_DEFAULTS> & { duration?: number }>`
   - Props：`queryText`（默认 `'mock'`）、`shortcut1`（`'Ctrl + K 全局指令面板'`）、`shortcut2`（`'Alt + P 真题荧光画笔'`）、`captionText`、`accentColor`、`duration`
9. `S9_KeynoteFinale.tsx`：导出 `S9_DEFAULTS` & `S9_KeynoteFinale: React.FC<Partial<typeof S9_DEFAULTS> & { duration?: number }>`
   - Props：`brandTitle`（`'声墨四六级'`）、`brandEn`（`'Vox & Ink'`）、`tagline`（`'纯本地 · 零广告 · 全开源'`）、`ctaUrl`（`'github.com/vox-ink/cet6-listening-trainer · v0.2.0'`）、`duration`

---

## 6. 最终素材采集清单（交付 `@capture` 执行阶段 B）

请 `@capture` 严格按 `1920×1080, deviceScaleFactor: 2`（3840×2160）输出以下纹理至 `promo-video/public/textures/`，并同步更新 `promo-video/public/layout.json`（含整页 `pageH` 与关键元素 `{x, y, w, h}`）：

1. **全页 2x 截图（Editorial 亮场 + Studio 暗场）**：
   - `library-light.png`（86 套听力题库首页 Editorial 亮场）
   - `player-studio.png`（Studio 琥珀暗场精听页，带声波条与听写区）
   - `reading-split.png`（79 套阅读双栏页，含段落高亮态）
   - `writing-translation.png`（140 套写作/翻译页面，含扫码传图与 AI 批改卡片）
   - `vocab-center.png`（3.79 万词典 & SM-2 词卡中心）
   - `mock-exam.png`（710 分全真模考界面）
   - `stats-radar.png`（四维能力雷达统计页，**使用干净示范数据**）
   - `command-palette.png`（`Ctrl+K` 命令面板开启态）
   - `brush-overlay.png`（`Alt+P` 画笔批注高亮态）
2. **元素级透明 Cutout（用于 2.5D 悬浮/飞入/翻面）**：
   - `library-hero-card.png`（4x 或 2x 高清真题主卡透明抠图，供 S2 聚光悬浮）
   - `writing-qr-card.png`（扫码传图浮窗/AI 批改摘要卡抠图，供 S5）
   - `command-palette-cutout.png`（`Ctrl+K` 弹窗纯面板透明抠图，供 S8 弹落）
   - `radar-chart-cutout.png`（四维雷达图透明抠图，供 S7 展开）
3. **安全红线**：严禁截取「设置 -> AI」中的任何 API Key 或私人敏感信息。
