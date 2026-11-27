# CET4/6听力训练

CET4/6 听力训练桌面应用。全真模考、自主练习、主题专项训练、自适应组卷、真题播放、逐句同步高亮、男女声角色标签、逐句听写精听、A-B 复读、自动评分、错题本、学习资源导航、**CET-6 写作与翻译精练（30 套真题 + 黄金提分词库 + AI 名师指导）**、**选项读懂全链路辅助（离线通用词典 + 全域选项点词/划词查词 + 听前生词扫盲卡 + 差异焦点词高亮 + AI 选项速通）**与 AI 解析。

> 当前阶段：**M0~M6 全里程碑开发完成并交付，已支持自适应组卷（P2）、主题专项训练、CET-6 写作翻译专项模块与「选项读懂」全链路辅助**。真题库（自主练习 / 全真模考双模式）、主题专项训练（10 大主题全题库抽题）、写作与翻译（2022–2026 年 6 月 30 套真题精练、30 分钟考场倒计时、范文/逐句精析、黄金提分词库、AI 审题提纲/逐句精批打分/表达升格/多轮追问）、离线通用词典与全域选项点词/划词查词、听前生词扫盲卡、同题差异焦点词高亮、按 Section AI 选项速通（零剧透）、成绩单完整选项复盘、自适应组卷重练、听力波形、逐句听写、自动判分、错题本、SM-2 生词本、学习统计分析、学习资源导航（Bilibili / 抖音 / 小红书 / 权威外刊与工具）、AI 深度解析与打包配置全链路闭环。

## 快速开始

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
```

## 重要约定

1. **数据库只在主进程**。渲染进程不 import `better-sqlite3`，一切走 IPC。
2. **API Key 只在主进程**。`safeStorage` 加密后存 `settings` 表，渲染进程拿不到明文或密文。
3. **音频走自定义协议 `cet6-audio://`**（支持 Range 流式播放与路径穿越校验），不走 `file://`，不经 IPC 搬运。
4. **作答过程不落库**，交卷时单事务写入。
5. **估算分必须标注「估算」**，不等于官方成绩。
6. **每次修改后必须重建程序并更新桌面快捷方式**：完成代码修改并通过 `npm run typecheck`、`npm run test` 后，必须重新执行打包构建（如 `node scripts/check-assets.mjs && npm run build && npx electron-builder --win --dir --config.directories.output=release/latest`，若 `release/latest` 被占用则输出到新的 `release/<目录>`），并将桌面快捷方式 `CET4-6听力训练.lnk` 指向最新产出的 `win-unpacked/CET4-6听力训练.exe`（工作目录同步指向该 `win-unpacked` 目录）。

## 素材说明

本仓库支持 CET-4 与 CET-6 双级别真题：
- **CET-6**：按 `docs/06-数据导入与清洗规范.md` 的目录约定放入 `assets/raw/cet6/` 后执行 `npm run ingest` 解析，再执行 `npx tsx scripts/ingest/to-db.ts` 入库。
- **CET-4**：可直接执行 `npm run fetch:cet4` 自动抓取近年四级听力真题（音频、题干、选项、答案与原文），执行 `npm run ingest:cet4` 解析后，通过 `npx tsx scripts/ingest/to-db.ts --level cet4` 入库。
- **无原文真题（ASR 转写 + LLM 精修）**：对缺失原文的真题，可执行 `npm run asr:batch -- --refine`（自动使用考试域引导词运行 `faster-whisper` 产出时间骨架，并结合同卷题目选项调用大模型校对错词、标定 `M`/`W` 说话人角色与生成中文翻译后入库）；已有 `aligned.json` 也可单独执行 `npm run asr:refine -- --paper <YYYY-MM-setN> --write-db`。纯本地批量标定对话男声/女声（基于音频基频 F0）可执行 `npm run asr:speakers`。
- **离线词典**：内置 `resources/dict-core.json`（基于开源 ECDICT 构建的 ~3.7 万词条与 2.3 万屈折映射，含音标、考纲分级、常用义与高频短语，支持 `npx tsx scripts/build-dict.ts` 重建）。
- **CET-6 写作与翻译（真题精析 + 提分词库 + AI 指导）**：已清洗收录 2022–2026 年 6 月全部 30 套六级写作与翻译真题至 `resources/cet6-writing-translation.json`（可通过 `npm run ingest:wt -- --source <目录>` 重新生成）。应用内提供独立工作台（30 分钟计时、词数与给定首句照抄校验、草稿与批改历史持久化、防剧透范文/逐句精析、可一键加入生词本的黄金替换词库，以及基于现有 LLM 设置的审题提纲、逐句精批打分、表达升格与多轮自由追问）。
