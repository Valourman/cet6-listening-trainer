# 声墨四六级 · Vox & Ink

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg) ![Electron](https://img.shields.io/badge/Electron-45-191970.svg) ![Platform](https://img.shields.io/badge/Platform-Windows%20x64-0078D6.svg) ![CET-4/6](https://img.shields.io/badge/CET-4%20%2F%206-amber.svg)

**声墨四六级（Vox & Ink）** —— CET-4/6 英语四六级全科真题精研桌面应用（原「CET4/6听力训练」）。「声」承接真题音频逐句精听与 Studio 暗场声波，「墨」承载阅读理解、写作翻译与 Editorial 纸墨排版。支持全真模考、自主练习、主题专项训练、自适应组卷、真题播放、逐句同步高亮、男女声角色标签、逐句听写精听、A-B 复读、自动评分、错题本、学习资源导航、**CET-4/6 写作与翻译精练（双级别共 140 套真题 + 黄金提分词库 + AI 名师指导）**、**选项读懂全链路辅助（离线通用词典 + 全域选项点词/划词查词 + 听前生词扫盲卡 + 差异焦点词高亮 + AI 选项速通）**与 AI 解析。

> 当前阶段：**全科扩展计划 Phase 1–4 已全面落地交付（见 [`docs/09-全科扩展执行计划.md`](./docs/09-全科扩展执行计划.md)）**：完整覆盖 **CET-4/6 真题听力**（86 套 2,150 题）、**710 分全真整卷模考中心**（两张答题卡分段硬限时 + 强制收卡 + 15s 断点续考 + AI/离线五档合分 + 四维雷达图）、**四六级阅读理解专项**（79 套完整真题 2,370 题：CET-4 46 套 + CET-6 33 套，选词填空 / 长篇匹配 / 仔细阅读桌面双栏 + 248.5 分制判分 + AI 长难句与同义替换解析）、**CET-4/6 写作与翻译**（140 套真题 + 四级应用文模板 + 粘贴/拖拽/手机局域网扫码手写答题纸忠实转录与卷面诊断）、**词汇与背诵中心**（CET-4/CET-6/高频短语考纲词书 + 真题原句语境 + 极速翻卡/四选一/听音拼写三模式 + 美式自动发音开关）、**全科错题本**（听/读/写译三科复盘 + 词汇待复习联动）、自适应组卷与**全科 6 Tab 多维学习统计**（含 710 分四维雷达）。

## 下载安装与使用说明

1. **下载安装包**：前往本仓库 [Releases 页面](https://github.com/Valourman/cet6-listening-trainer/releases) 下载最新 Windows 安装包 `声墨四六级-<version>-x64-setup.exe`（内置离线词库、题库与历年听力音频，安装即可离线刷题）。
2. **Windows 安全提示处理**：个人开源软件未购买商业数字签名，首次运行安装程序时若弹出「Windows 已保护你的电脑（SmartScreen）」，点击 **「更多信息」→「仍要运行」** 即可正常安装。
3. **AI 能力按需配置**：应用核心刷题（听力精听、阅读双栏、考纲背词、客观题模考、离线划词查词）**完全免费且离线可用**。如需使用 AI 选项解析、写译批改或手写答题纸 OCR 转录，可在右上角「设置 → AI」填入自己的 OpenAI 兼容 API Key（DeepSeek / 通义千问 / OpenAI 等），密钥由 Electron `safeStorage` 加密后仅保存在本地。

## 快速开始（源码开发）

```bash
npm install          # 首次安装依赖（better-sqlite3 复用 N-API 预编译包）
npm run dev          # 开发模式，带 HMR
npm run typecheck    # 双端类型检查
npm run test         # 运行单元测试
npm run tag:topics   # 为题库生成 10 大主题标签（支持 --dry-run）
npm run ingest:wt    # 清洗并导入 CET-6 写作与翻译真题/词库至 resources/
npm run build        # 产出 out/ 三端产物
npm run dist:win     # 校验素材并构建 Windows 安装包
```

## 技术栈

Electron 45 + React 19 + TypeScript 5.9 + electron-vite 6 + SQLite(better-sqlite3) + Drizzle ORM + Tailwind CSS 4 + wavesurfer.js 8 + Zustand 5 + ECharts 6

## 文档

全部设计文档在 [`docs/`](./docs/)，建议按顺序阅读：

| 文档                                                     | 内容                                                |
| -------------------------------------------------------- | --------------------------------------------------- |
| [00 文档索引](./docs/00-README.md)                       | 文档地图与阅读顺序                                  |
| [01 技术架构](./docs/01-技术架构.md)                     | 选型理由、进程模型、数据流、密钥安全                |
| [02 数据模型](./docs/02-数据模型.md)                     | E-R 关系、12 张表 DDL、索引与迁移                   |
| [03 接口契约](./docs/03-接口契约.md)                     | IPC 通道全表、核心类型、Repository 契约             |
| [04 目录规范](./docs/04-目录规范.md)                     | 目录树、分层依赖、命名与 Git 约定                   |
| [05 开发路线图](./docs/05-开发路线图.md)                 | M0–M6 里程碑与验收标准                              |
| [06 数据导入与清洗规范](./docs/06-数据导入与清洗规范.md) | 素材格式、音频预处理、**时间戳对齐方案**            |
| [07 环境搭建与排错](./docs/07-环境搭建与排错.md)         | 环境基线、三个必踩的坑、诊断命令                    |
| [08 前端视觉重构提示词](./docs/08-前端视觉重构提示词.md) | Awwwards 级前端重构的分阶段 AI 提示词与验收标准     |
| [09 全科扩展执行计划](./docs/09-全科扩展执行计划.md)     | 四级写译收口、词汇中心、阅读理解与 710 分全卷模考实施计划 |
| [设计系统与视觉交付](./docs/design/99-final-report.md)   | 视觉方向、OKLCH Token、组件/动效规范与 Phase 9 终验报告 |
| [架构债登记](./docs/架构债.md)                           | 已知且暂缓处理的技术债与到期条件                    |
| [架构决策记录 (ADR)](./docs/adr/)                        | 自定义音频协议与 asar 打包等关键决策                |

## 目录速览

```
src/main/       主进程：窗口、IPC 路由、SQLite、LLM 调用
src/preload/    contextBridge，只暴露具名方法
src/renderer/   React 界面
src/shared/     主/渲染共用类型与通道常量（禁止 import electron）
scripts/        素材导入与音频处理脚本，不参与打包
assets/raw/     原始素材，不入 Git
docs/           设计文档
promo-video/    软件宣传片独立工程（Remotion 4 + 1920×1080 @ 30fps）
```

## 重要约定

1. **数据库只在主进程**。渲染进程不 import `better-sqlite3`，一切走 IPC。
2. **API Key 只在主进程**。`safeStorage` 加密后存 `settings` 表，渲染进程拿不到明文或密文。
3. **音频走自定义协议 `cet6-audio://`**（支持 Range 流式播放与路径穿越校验），不走 `file://`，不经 IPC 搬运。
4. **作答过程不落库**，交卷时单事务写入。
5. **估算分必须标注「估算」**，不等于官方成绩。
6. **每次修改后必须重建程序并更新桌面快捷方式**：完成代码修改并通过 `npm run typecheck`、`npm run test` 后，必须重新执行打包构建（如 `node scripts/check-assets.mjs && npm run build && npx electron-builder --win --dir --config.directories.output=release/latest`，若 `release/latest` 被占用则输出到新的 `release/<目录>`），并通过 `[Environment]::GetFolderPath('Desktop')` 获取系统真实桌面路径，将桌面快捷方式 `声墨四六级.lnk` 指向最新产出的 `win-unpacked/声墨四六级.exe`（工作目录同步指向该 `win-unpacked` 目录；应用图标位于 `resources/icon.{svg,png,ico}`）。

## 素材说明

本仓库支持 CET-4 与 CET-6 双级别真题：
- **CET-6**：按 `docs/06-数据导入与清洗规范.md` 的目录约定放入 `assets/raw/cet6/` 后执行 `npm run ingest` 解析，再执行 `npx tsx scripts/ingest/to-db.ts` 入库。
- **CET-4**：可直接执行 `npm run fetch:cet4` 自动抓取近年四级听力真题（音频、题干、选项、答案与原文），执行 `npm run ingest:cet4` 解析后，通过 `npx tsx scripts/ingest/to-db.ts --level cet4` 入库。
- **无原文真题（ASR 转写 + LLM 精修）**：对缺失原文的真题，可执行 `npm run asr:batch -- --refine`（自动使用考试域引导词运行 `faster-whisper` 产出时间骨架，并结合同卷题目选项调用大模型校对错词、标定 `M`/`W` 说话人角色与生成中文翻译后入库）；已有 `aligned.json` 也可单独执行 `npm run asr:refine -- --paper <YYYY-MM-setN> --write-db`。纯本地批量标定对话男声/女声（基于音频基频 F0）可执行 `npm run asr:speakers`。
- **CET-4/6 写作与翻译（真题精析 + 提分词库 + 手写拍照导入 + AI 指导）**：已清洗收录 2016–2026 年 6 月 CET-4 与 CET-6 各 70 套（共 140 套）写作与翻译真题至 `resources/cet6-writing-translation.json`（可通过 `npm run ingest:wt -- --source <目录>` 无损合并更新）。支持四级书信/通知/告示/图表等应用文模板与分级词库，内置剪贴板粘贴、本地拖拽与手机局域网扫码秒拍三通道导入手写答题纸，结合多模态视觉模型执行「逐字母原样忠实转录 + 卷面书写诊断」。
- **离线词典与考纲词书中心**：内置 `resources/dict-core.json`（~3.79 万词条）与 `resources/wordbooks.json`（`npx tsx scripts/build-wordbooks.ts` 生成，含 CET-4 核心词 3,999 词、CET-6 核心词 3,871 词、真题高频短语 1,500 条），按近 10 年真题考频排序并绑定真实真题原句，支持 SM-2 极速翻卡、四选一快刷与听音盲打拼写，并支持切词自动播放美式发音（en-US 优选与离线降级，一键开关）与快捷键重播。
- **四六级阅读理解真题库**：内置 `resources/reading-bank.json`（79 套严格校验完整真题、2,370 题：CET-4 46 套 + CET-6 33 套，含 Section A 选词填空、Section B 长篇匹配、Section C 仔细阅读），启动时原位无损同步至本地 SQLite 并支持 248.5 分制判分与 AI 长难句拆解。

## 软件宣传片 (`promo-video/`)

独立于主应用的 40 秒产品宣传片工程（`1920×1080` @ `30fps`，`1200 frames`，`120 BPM`），基于真机高清截图与 2.5D 摄像机运动合成：

```bash
cd promo-video
npm install              # 首次安装 Remotion 依赖
npm run dev              # 打开 Remotion Studio 实时预览与逐帧调试
npm run render           # 渲染带 BGM 主成片 -> promo-video/out/vox-ink-promo.mp4
npm run render:nobgm     # 渲染纯 SFX 无 BGM 版 -> promo-video/out/vox-ink-promo-nobgm.mp4
```

- **主要成片产物**：`promo-video/out/vox-ink-promo.mp4`（含 120 BPM BGM + Foley SFX）与 `promo-video/out/vox-ink-promo-nobgm.mp4`（纯净拟音无 BGM 版），质检抽帧拼图与审核报告位于 `promo-video/out/qa/`。

## 开源协议与免责声明

- **开源协议**：本项目源代码基于 [MIT License](./LICENSE) 开源。
- **数据与使用声明**：内置的四六级历年真题语料、词书与音频资源仅用于个人英语备考学习与前端/桌面端工程技术交流，**严禁用于任何商业用途或付费分发**；相关试题版权归原命题机构或权利方所有，如有侵权请联系仓库作者移除。
