# CLAUDE.md

CET-6 英语六级真题听力精听训练器 —— Electron 桌面应用。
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
src/renderer/src/   pages / components / stores / lib/ipc.ts（IPC 调用与错误解包）
src/shared/         ipc-channels.ts、types/、key-sanitizer.ts —— 主/渲染共用
scripts/            ingest（素材→DB）、audio（探测/归一化/切片），不参与打包
tests/              *.test.ts，node 环境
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

- `extraResources`：`migrations/`、`assets/`（只收 m4a/mp3）、`resources/`（词库 json）。新增静态资源要同时改 `electron-builder.yml` 与 `utils/paths.ts`。
- `npmRebuild: false` 是有意为之：better-sqlite3 13 是 N-API 包，自带 `prebuilds/win32-x64.node`，打开会要求本机装 Visual Studio。
- 打 portable 包前先 `npm run build` 生成 `out/`，否则打进去的是旧代码。
- 若环境拦截 electron-builder 清空输出目录，用 `npx electron-builder --win --config.directories.output=release/<新目录>` 换目录输出。

## 已知坑

- **API Key**：写入前过 `shared/key-sanitizer.ts`（去空白/引号/前缀污染），落库走 `utils/secure-storage.ts`（safeStorage，不可用时退化 base64），明文不落盘。
- **资源路径**：不要自己拼 `__dirname` 或 `process.resourcesPath`，统一走 `utils/paths.ts`。
- **性能**：`TranscriptPanel` 刻意不订阅 `currentTimeMs`，只订阅「当前句 id」，避免每秒重渲染；改播放相关组件时别破坏这个订阅粒度。
- **测试库**：repository 测试用独立临时 db 文件，不要碰 `data/` 下的真实库。

## 提交规范

Conventional Commits：`<type>(<scope>): <subject>`
- type：`feat | fix | refactor | docs | test | chore | perf`
- scope：`main | renderer | db | player | scoring | ai | ingest`

禁止提交 `node_modules/`、`out/`、`release/`、`data/`、`assets/raw/`（已在 `.gitignore` 拦截）。
