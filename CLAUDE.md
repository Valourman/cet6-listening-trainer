# CLAUDE.md

声墨四六级（Vox & Ink）—— CET-4/6 英语四六级全科真题精研桌面应用（包名保持 `cet6-listening-trainer` 以兼容本地 `userData` 数据库路径）。
本文件写给在此仓库里改代码的 AI/人，只收录「动手前必须知道的事」。深度设计见 `docs/`。

## 技术栈

| 层 | 选型 |
|---|---|
| 运行时 | Electron 45.2.3 + electron-vite 6（main / preload / renderer 三段构建） |
| 前端 | React 19 + TypeScript 5.9 + Tailwind v4 + Zustand 5 + react-router |
| 数据 | better-sqlite3 13（N-API 预编译）+ Drizzle ORM 0.45 |
| 媒体 | wavesurfer.js 8（波形）、ECharts 6（统计） |
| 测试 | Vitest 5（node 环境，无 DOM） |

## 常用命令

```bash
npm run dev          # 开发（electron-vite，主/渲染热更新）
npm run test         # vitest run，提交前必跑
npm run typecheck    # tsc 检查 node + web 两份 tsconfig，提交前必跑
npm run build        # typecheck + electron-vite build（产物在 out/）
npm run dist:win     # build + electron-builder 打 Windows 包
npm run db:generate  # 改完 schema.ts 后生成迁移 SQL
npm run format       # prettier 格式化 src 与 scripts
```

`npm run lint` 目前没有 eslint 配置文件，实际门禁是 **`npm run test` + `npm run typecheck`**。

## 分层边界（违反会打包失败或架构失控）

```
renderer ──► shared ◄── main ──► (better-sqlite3 / node:fs / electron)
```

| 禁令 | 原因 |
|---|---|
| `src/shared/**` 不得 `import electron` | shared 被渲染进程引用，引入即构建失败 |
| `src/renderer/**` 不得 `import better-sqlite3` / `node:fs` | 渲染进程无 Node 能力，DB 必须单进程 |
| `src/main/services/**` 不得直接写 SQL | 必须经 `db/repositories/*`，否则索引与迁移策略失控 |

路径别名：`@main/*` `@renderer/*` `@shared/*`，禁止跨别名（渲染进程不许用 `@main`）。
改别名需同步 4 处：`electron.vite.config.ts`、`tsconfig.node.json`、`tsconfig.web.json`、`vitest.config.mts`。

## 目录速查

```
src/main/           主进程
  ipc/              每领域一个 *.ipc.ts，由 ipc/index.ts 的 registerAllIpc() 统一注册
  db/               schema.ts（唯一 schema 源）→ migrations/*.sql → repositories/*
  services/         scoring（纯函数）/ llm（provider）/ agent（prompt + 解析）/ srs / vocab
  protocol/         audio.protocol.ts：音频走自定义协议，不用 file://
  utils/paths.ts    资源路径统一入口（已处理 dev 与 process.resourcesPath 双环境）
src/preload/        index.ts 暴露 window.api，index.d.ts 必须同步类型
src/renderer/src/   pages / components / stores / lib/ipc.ts（IPC 调用与错误解包）/ assets/fonts/（本地 OFL .woff2 字体）
src/shared/         ipc-channels.ts、types/、key-sanitizer.ts —— 主/渲染共用
scripts/            ingest（素材→DB）、audio（探测/归一化/切片），不参与打包
tests/              *.test.ts，node 环境
docs/design/        前端视觉规范（tokens.md / components.md / motion.md / 99-final-report.md）
```

## 编码约定

- **命名**：组件 `PascalCase.tsx`；其他文件 `kebab-case.ts` + 后缀（`.repository` / `.service` / `.ipc`）；目录 kebab-case；常量 SCREAMING_SNAKE；store 用 `useXxxStore`。
- **时间**：一律 `integer` 毫秒，字段名带 `Ms`（`startMs` / `audioStartMs`）。日期用 ISO 8601 UTC 字符串。禁止秒级 float。
- **布尔**：SQLite 存 `integer` 0/1，TS 层转 `boolean`。
- **DB 列映射**：Drizzle schema 里显式写 camelCase 属性名映射 snake_case 列名，业务层不出现 snake_case。
- **IPC 通道**：`domain:action`（如 `attempt:submit`）。主进程抛错编码成 `[CODE] message`，渲染侧用 `lib/ipc.ts` 的 `toIpcError` 解包，不要在调用点自己 parse 字符串。

## 新增一条 IPC 的固定链路

1. `src/shared/ipc-channels.ts` 加通道常量
2. `src/shared/types/` 加请求/响应类型
3. `src/main/ipc/xxx.ipc.ts` 实现 handler，并在 `ipc/index.ts` 的 `registerAllIpc()` 注册
4. `src/preload/index.ts` 暴露方法，**同步改 `src/preload/index.d.ts`**
5. 渲染进程用 `lib/ipc.ts` 的 `call()` 调用

## 数据库改动

1. 改 `src/main/db/schema.ts`
2. `npm run db:generate` → 生成 `src/main/db/migrations/000N_*.sql` 与 meta 快照，**一起提交**
3. 运行时由 `db/migrator.ts` 按文件名顺序执行（不读 drizzle journal），每个文件一个事务，执行前自动备份 db 到 `backups/`（保留 5 份）
4. 已发布迁移不得手改，只能新增

## 打包

- `files` 收 `out/`、`package.json` 与**听力音频**（`assets/raw/{cet4,cet6}/**/*.{m4a,mp3}`，直接进 app.asar，安装后看不到散落音频）；`extraResources` 只留 `migrations/` 与 `resources/`（词库 json）。新增静态资源要同时改 `electron-builder.yml` 与 `utils/paths.ts`。
- `npm run dist:win` 会先跑 `scripts/check-assets.mjs`：`assets/raw/{cet4,cet6}` 任一目录缺失或递归找不到 `.m4a/.mp3` 就 exit 1，避免 electron-builder 静默产出「没有音频」的安装包。素材未就位先跑 `npm run ingest`。
- **素材按级别分目录**：`assets/raw/cet4`、`assets/raw/cet6`，DB 的 `audio_assets.file_path` 只存级别内相对路径（`2026-06/set1.m4a`）。**取音频路径必须走 `resolveAssetFile(file_path, level)`**，否则 CET-4/CET-6 同月同套会串音。
- **打包态只允许四类素材根**：`<userData>/assets`、`process.resourcesPath/assets`、`<exeDir>/{resources/,}assets`、`<appPath>/assets/raw/<level>`（即 app.asar 内）。开发目录（cwd 及其上溯三级）**只在非打包态**参与，且外部目录必须通过 `CET6_DEV_ASSETS` 显式开启——否则安装包会命中开发机素材，冒烟测试假绿灯。
- asar 内的音频靠 `resolveAssetFile()` 多根目录探测命中（Electron 的 asar 补丁支持 `statSync` 与 `createReadStream({start,end})`，Range 播放正常）；`<userData>/assets` 优先级最高，可覆盖内置素材。
- **验证打包前必须确认 `<userData>/assets` 不是软链**：根目录探测会跟随软链，它若指向开发机目录，打包态会读到外部素材、把「素材没打进去」测成通过。Windows 用 `fsutil reparsepoint query "<userData>\assets"`（或 PowerShell `(Get-Item "<userData>\assets").LinkType`）确认无 reparse point，有就先删掉再测。
- `npmRebuild: false` 是有意为之：better-sqlite3 13 是 N-API 包，自带 `prebuilds/win32-x64.node`，打开会要求本机装 Visual Studio。
- 打 portable 包前先 `npm run build` 生成 `out/`，否则打进去的是旧代码。
- 若环境拦截 electron-builder 清空输出目录，用 `npx electron-builder --win --config.directories.output=release/<新目录>` 换目录输出。
- **每次修改后必须重建程序并更新桌面快捷方式**：完成修改后执行 `node scripts/check-assets.mjs && npm run build && npx electron-builder --win --dir --config.directories.output=release/<目录>`，并将桌面快捷方式 `声墨四六级.lnk` 的目标与工作目录更新指向最新的 `win-unpacked/声墨四六级.exe`。

## 已知坑

- **API Key**：写入前过 `shared/key-sanitizer.ts`（去空白/引号/前缀污染），落库走 `utils/secure-storage.ts`（safeStorage，不可用时退化 base64），明文不落盘。
- **资源路径**：不要自己拼 `__dirname` 或 `process.resourcesPath`，统一走 `utils/paths.ts`。
- **性能**：`TranscriptPanel` 刻意不订阅 `currentTimeMs`，只订阅「当前句 id」，避免每秒重渲染；改播放相关组件时别破坏这个订阅粒度。
- **测试库**：repository 测试用独立临时 db 文件，不要碰 `data/` 下的真实库。

## 评审与合并规则

**风险分档**（决定几个人看、要不要贴实测）

| 档 | 范围 | 门禁 |
|---|---|---|
| T0 | 文档、注释、脚本工具、测试、格式化，不动运行时行为 | 自审 + `npm run typecheck` 绿 |
| T1 | 单点行为变更：一个页面 / service / repository，对外契约不变 | 1 名 reviewer approve + typecheck/test 绿 |
| T2 | 跨层或不可逆：`schema.ts` 与迁移、IPC 契约、`utils/paths.ts`、`protocol/`、`electron-builder.yml`、依赖升级、打包脚本 | 2 名 reviewer（或 owner + 1 名）+ 贴实测命令与输出 |

判不准就往高一档报。

**评论标记**（写在行首，便于筛选）

| 标记 | 含义 | 处理 |
|---|---|---|
| `[阻塞]` | 不改不能合 | 必须解决，或作者给出反证 |
| `[建议]` | 可选改进 | 作者决定，可不改但需回一句 |
| `[提问]` | 需作者澄清 | 必须回复 |
| `[赞]` | 明确认可 | 无需回复 |

不写「这里可能有点问题」这类模糊评论——要么 `[阻塞]`，要么 `[建议]`，选一个。

**main 禁止直推**：所有改动走 PR，开启分支保护，至少 1 个 approve + CI（typecheck/test）绿才可合并；合并用 squash，标题按 Conventional Commits。

## 提交规范

Conventional Commits：`<type>(<scope>): <subject>`
- type：`feat | fix | refactor | docs | test | chore | perf`
- scope：`main | renderer | db | player | scoring | ai | ingest`

禁止提交 `node_modules/`、`out/`、`release/`、`data/`、`assets/raw/`（已在 `.gitignore` 拦截）。
