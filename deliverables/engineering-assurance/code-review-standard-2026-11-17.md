# 代码审查标准与流程

> 适用仓库：`cet6-listening-trainer`（Electron 45 + React 19 + better-sqlite3 13 + Drizzle 0.45）
> 版本：v1.0 ｜ 生效日期：2026-11-17 ｜ 复审周期：每季度末
> 本文替代「靠自觉 + 事后补救」的现状，目标是让**质量判定可复现、可追溯、可度量**。

---

## 0. 为什么需要这份文档（基于实测，不是推测）

| 项 | 实测结果 | 说明 |
|---|---|---|
| 测试门禁 | `npm run test` → 13 文件 / 121 用例全绿，约 2–6s | 门禁本身健康，但覆盖有洞 |
| 类型门禁 | `npm run typecheck` → exit 0（node + web 双 tsconfig，约 13s） | 能拦住别名与 Node API 误用，但拦不住运行期语义错误 |
| lint | `npm run lint` → **直接失败**：无 eslint 配置文件，`eslint` 不在 devDependencies | 「存在但必红」比「不存在」更坏，会训练团队忽略红色 |
| CI | 无 `.github/`，无 PR 模板，无分支保护 | 所有门禁都靠本地自觉执行 |
| 评审记录 | 33 次提交中仅 1 次在 commit message 里提到「代码审查」，无可追溯的评审内容 | 评审不可复盘，等于没有 |
| 当前工作区 | 6 文件 +99/−60，跨 4 层（打包配置 / 资源解析 / 数据访问 / IPC），**0 个测试文件被改** | 高风险变更零评审、零测试 |
| 工作区卫生 | `.tmp/audio.asar`（9.8MB）未被 `.gitignore` 覆盖 | `git add -A` 会把二进制临时产物提交入库 |

**核心判断**：这个仓库的问题不是「没有规范」（`CLAUDE.md` 写得相当好），而是**规范没有执行载体**——没有 PR、没有 CI、没有检查器，所有约定都依赖写代码那一刻的记忆。因此本文的重点不是再写一遍原则，而是给每条约定配一个**发现机制**。

三条设计原则贯穿全文：

1. **能自动化的绝不靠人记**：分层边界、通道同步、迁移完整性，全部用测试或脚本拦截。
2. **不能自动化的必须留证据**：打包、asar、音频播放这类只能在真机验证的，用手工验证记录替代，记录缺失即视为未验证。
3. **规则数量与团队带宽匹配**：1–2 人维护的项目，稳态成本控制在每个 PR 约 10 分钟、每月约 45 分钟。做不到时按 §9 的降级方案砍到三件套，而不是留一堆没人执行的规则。

### 术语约定（全文统一，避免两套编号打架）

| 记号 | 含义 | 用在哪 |
|---|---|---|
| **P0–P3** | 代码问题的**严重度**（P0 阻断 → P3 建议） | 评论标记、缺陷清单（§2、附录 A） |
| **T0–T2** | 变更的**风险档**（决定评审强度与手工验证） | PR 分档（§5.1） |
| **S0–S3** | 待办事项的**优先级**（决定 SLA 时限） | 缺陷修复排期（§5.3） |
| `[阻塞]`/`[建议]`/`[提问]`/`[赞]` | 评论类型标记 | 评审评论（§4） |
| `[ArchReview]` | 需架构评审的 PR 标记 | 架构门禁（§6） |
| `Debt: AD-xxx` | 关联架构债条目 | PR 描述（§6.6） |

> 同一个问题可以同时是「P0 严重度 + T0 档位 + S0 优先级」，但三者不可混用：**P 说有多严重，T 说要多严的评审，S 说多快修**。

---

## 1. 范围与角色

### 1.1 适用对象

| 变更对象 | 是否适用 | 说明 |
|---|---|---|
| `src/main/**`、`src/preload/**`、`src/shared/**` | 是 | 主进程、桥接层、共享契约 |
| `src/renderer/**` | 是 | 渲染层，检查项按 §3.7 |
| `scripts/**` | 是（轻量） | 只查「是否产出脏数据」「是否有临时硬编码」 |
| `tests/**`、`docs/**` | 是（轻量） | 只查断言有效性与文档与代码一致性 |
| `electron-builder.yml`、`package.json`、迁移 SQL | 是（T0） | 见 §5.1 风险分档 |

### 1.2 角色

| 角色 | 职责 | 当前对应人 |
|---|---|---|
| 作者 | 自查、写 PR 描述、响应评论、执行合并 | 提交者 |
| 评审人 | 按 §3 清单逐项判定，给 `[阻塞]`/`[建议]` | 作者本人（T1/T2）或第二人（T0） |
| 架构负责人 | 裁定 §6 的架构评审项、维护 ADR | 作者兼任（T0 走冷却自审兜底） |
| 流程负责人 | 每周巡检、月度复盘、维护度量 | 作者兼任，固定每周 15 分钟 |

> 小团队现实：允许「自审 + 异步补审」，但**不允许零记录合并**。T0 变更若确实找不到第二人，走 12 小时冷却自审（见 §5.1）。

---

## 2. 严重度分级（唯一判定标尺）

分级的目的是**把「我觉得不好」和「这会出问题」分开**，避免评审退化成风格争论。判定顺序：从上往下，命中即定级，不叠加。

| 级别 | 定义 | 判定问句 | 处置 | 典型场景（本仓库） |
|---|---|---|---|---|
| **P0 阻断** | 会导致数据损坏、安全越权、应用不可用、用户听到错误内容 | 「这个改动上线后，有没有用户数据或安全边界会被破坏？」 | **必须修，不修不合** | 路径穿越未校验导致任意文件读取；明文 API Key 落盘；迁移手改导致旧库升级失败；CET-4 播放 CET-6 音频（串音） |
| **P1 严重** | 主流程功能错误、错误被静默吞掉、性能在主路径上明显退化 | 「用户会不会遇到『点了没反应』或『结果不对』，且无法自行绕过？」 | 必须修，或书面说明为何可延后并登记架构债 | `resolveAssetFile` 返回 `null` 后仍拼出一个必然 404 的 URL；每个音频 Range 请求重算 18 个根目录（主线程同步 I/O）；IPC 错误码被二次包装导致渲染层判断失效 |
| **P2 一般** | 边界情况处理不当、可维护性缺陷、缺测试、文档与实现不一致 | 「半年后的人（或你自己）会不会因此改错？」 | 可协商，需在 PR 内明确「本次不修 + 理由 + 何时修」 | repository 里做路径解析；`docs/01` 仍写音频走 `file://`；新增公开函数无测试 |
| **P3 建议** | 命名、可读性、更优写法、纯风格 | 「改了更好，不改也不会错？」 | 不阻断，作者可一行回复「采纳/不采纳 + 原因」 | 变量名 `lv` 改为 `levelDir`；注释补充单位 |

### 2.1 三条硬规则

1. **同一问题第二次出现，自动升一级**。上次被忽略说明流程失效，不能继续按 P3 处理。
2. **涉及 T0 路径（见 §5.1）的问题，最低按 P1 起评**。打包、资源解析、迁移、安全相关没有「小问题」。
3. **「CI 全绿」不构成放行理由**。当前 diff 就是反例：121 个测试全过、typecheck 通过，但 CET-4 会静默播放 CET-6 的音频（详见附录 A 的 A-01 / A-03）。

### 2.2 定级示例（完整清单见附录 A）

| 代码 | 级别 | 理由 |
|---|---|---|
| `paths.ts:63/71-72/75` 在有 level 时仍无条件追加 `cet6` 兜底 | P0 | CET-4 在 cet4 目录未命中时静默回退到 CET-6 同名文件，用户听到另一套题且无任何提示 |
| `paper.repository.ts:229` 的 `?? join(getAssetsRoot(), ...)` 兜底 | P1 | 让 `resolveAssetFile` 的 `null` 语义失效，必然下发 404 URL，表现为「点了没反应」 |
| `drill.repository.ts:196-206` 在数据层拼 `audioUrl` | P2 | 职责越界，导致 repository 测试依赖真实素材与 Electron |

---

## 3. 分层检查清单

用法：评审人按变更涉及的层逐组勾选，**不适用的组写「N/A」，不允许留空**。每条都是可判定问句，答「否」即按 §2 定级。

**先按风险档决定必查范围**（档位定义见 §5.1）：

| 档 | 必查组 | 可跳过 |
|---|---|---|
| T0 | §3.0 + 3.1–3.9 全查 + §6.4 架构九维 + 附录 B.3 冒烟 | 无 |
| T1 | §3.0 + 变更涉及的层 + §7.1 对应行的测试证据 | 与变更无关的层 |
| T2 | §3.0 + 文档与代码一致性 | 3.1–3.9 全部 |

### 3.0 跨层通用红线（先看这 14 条）

- [ ] **资源解析不得由调用方猜测兜底**：查找类函数返回「未找到」时，调用方不得用 `??` / `||` 自行拼一个兜底路径。兜底只能出现在解析函数内部，且必须经 `existsSync` 验证；失败必须原样冒泡成可见状态。
- [ ] **静默降级有三种语法，同一个病**：`?? join(...)`（拼猜测路径）、`catch { return null }`（把异常变空值）、`catch { /* ignore */ }`（吞掉）。凡是包裹路径解析调用的，一律按 `[阻塞]` 处理。
- [ ] **失败不得静默**：`catch` 为空、`return null` 让上层猜、`Promise` 拒绝未处理，三者都算静默。要么给出可见降级，要么抛出可分类错误。
- [ ] **请求路径内不得重算配置或批量同步 I/O**：被高频调用的函数（协议 handler、渲染热路径、滚动/拖动回调）里不做目录探测、不做 `existsSync` 循环、不读配置。这类计算在启动时算一次并缓存，变更走显式刷新。
- [ ] **白名单是安全边界，不是解析策略**：`getAllowedAssetsRoots()` 这类放行名单只允许出现「必须可读」的目录，禁止为了「顺手能跑」把 `cwd`、盘符根、开发目录加进去。每加一个根都要单独说明理由。
- [ ] **缓存边界：缓存根目录，不缓存存在性，也不缓存解析结果**。可缓存 `getAssetRoots()` / `getAllowedAssetsRoots()`；不可缓存 `existsSync(candidate)`，也不缓存 `resolveAssetFile` 的返回值（否则引入第二条失效链，删文件后仍返回旧路径）。三者要缓存就一起缓存，是性能优化里最典型的连锁错误。
- [ ] **缓存 allowlist 的前置条件：先加启动不变量**。若打算把 roots / allowlist 缓存成启动快照，必须先 `app.whenReady()` 里 `mkdirSync(<userData>/assets, { recursive: true })`——否则「目录晚建」会从「下一请求自愈」变成「永久 403，且不触发 miss 重试」。**要么加这个不变量，要么别缓存 allowlist。**
- [ ] **诊断字段必须与真实解析同源**：health / 自检里报的路径要走与真实解析同一条代码路径，不得用简化版或缓存版。排障入口给出与实际行为不一致的信息，比没有诊断更糟。
- [ ] **用户可写目录不得指向源码树**：`getUserAssetsRoot()` 若因软链/junction 指向仓库目录，用户在应用内删素材会删到源码。dev 环境至少在日志里打 `realpath`；正式产物中该目录必须是真实目录。
- [ ] **失效只有两个触发口**：① open-folder / 导入完成显式失效；② miss 后失效并重试一次（覆盖「手动把音频丢进 `userData/assets`」这条无事件路径），失效限流 ≥1s。**不要用 403 重试兜底**——allowlist 每请求重算且恒含已存在的根，403 只可能来自真正的越权访问，重试只会掩盖它。日志统一 `[assets] rescan reason=<open-folder|import|miss>`。
- [ ] **没有跨层的隐式契约**：类型、常量、通道名只在一处定义，另一侧引用它，不复制。
- [ ] **没有只在特定机器成立的代码**：绝对路径、`process.cwd()` 假设、依赖本机已存在的目录或软链，一律视为缺陷。
- [ ] **没有绕过门禁的改动**：删测试、放宽断言、`as unknown as` 绕过类型、注释掉 typecheck，均按 P0 处理。
- [ ] **新增字段/参数必须有读取点**：diff 里只在类型声明或参数列表出现、全仓库无任何消费方，视为未完成——本仓库已有先例：`paths.ts` 的 `loadElectronApp()` 返回类型里声明了 `isPackaged`，但从未被读取，导致「本该按打包态门控」的逻辑一直没接上。

### 3.1 `main/ipc`（IPC 通道）

- [ ] 五步链路齐全：`shared/ipc-channels.ts` 常量 → `shared/types` 类型 → `main/ipc/*.ipc.ts` handler 且已在 `ipc/index.ts` 的 `registerAllIpc()` 注册 → `preload/index.ts` 暴露 → 渲染侧用 `lib/ipc.ts` 的 `call()`
- [ ] handler 主体被 `guard()` 包裹（含 async：`guard` 是同步 try/catch，`guard(async () => ...)` 抓不到 Promise 拒绝，async handler 必须 `try/catch` 或改成 `guard` 内不返回 Promise）
- [ ] 抛错走 `ipcFail(CODE, msg)`，未在调用点手工拼 `[CODE]` 字符串
- [ ] 入参做了类型与范围校验（id 为正整数、分页 limit 有上限），非法入参返回 `[VALIDATION]`
- [ ] 没有把 `event.sender` 或 Electron 对象透传给业务层
- [ ] 新增通道已同步 `docs/03-接口契约.md`

### 3.2 `main/db`（schema / repository / migration）

- [ ] SQL 全部参数化，无字符串拼接用户输入；`IN (...)` 的占位符按数组长度生成
- [ ] 查询命中索引（`WHERE` / `ORDER BY` 字段有索引或主键），无 `LIKE '%x%'` 全表扫
- [ ] 无 N+1：循环里没有 `prepare().get()`；批量用一条 `IN` 或事务
- [ ] 多表 `JOIN` 不会放大行数（一对多表 join 后未去重，会让上层拿到重复项）
- [ ] 写操作有事务边界；跨表写入要么全成要么全败
- [ ] 布尔列读出后经 `=== 1` 转 boolean，未把 0/1 直接当 boolean 用
- [ ] 时间字段是 `INTEGER` 毫秒（`*Ms`）或 ISO 8601 字符串，无秒级 float
- [ ] 迁移只新增、未手改已发布文件；`schema.ts` 与迁移产物一致（`npm run db:generate` 已跑且 meta 快照一并提交）
- [ ] 迁移内无破坏性 DDL / 大表 `UPDATE` 回填，或已给出备份与回滚方案
- [ ] repository 只做数据存取，不含业务规则、不拼 URL、不做路径探测

### 3.3 `main/services`（业务逻辑）

- [ ] 未直接 `prepare` / `exec` / `getDb()`，DB 能力通过 repository 注入
- [ ] 纯计算与 IO 分离：算法函数是纯函数，可脱离 Electron 单测
- [ ] 失败路径有明确返回值或抛出可分类错误，未静默 `return null` 让上层猜
- [ ] 外部调用（LLM / 网络）有超时与中止机制，`AbortController` 在请求结束时清理
- [ ] 缓存键包含所有影响结果的维度（模型、prompt 版本、参数），否则会串结果

### 3.4 `main/protocol`（自定义协议）

- [ ] scheme 在 `app.ready` 之前 `registerSchemesAsPrivileged`，handler 在 ready 之后注册
- [ ] 路径经 `resolve()` 后做前缀校验，且校验对大小写不敏感（Windows）
- [ ] 白名单是显式枚举，不含 `cwd`、盘符根、用户可控的任意目录
- [ ] `..`、URL 编码、软链接三种穿越方式都被拦（`path.resolve` 只处理前两种）
- [ ] Range 解析覆盖 `bytes=0-`、`bytes=-N`、`bytes=0-0`、`start>=size`、`start>end`、非法串
- [ ] 越界请求返回 416 且带 `Content-Range: bytes */size`
- [ ] 流在请求中止时被 `destroy()`，无句柄泄漏
- [ ] 白名单/根目录不在每个请求里重算（热路径，拖动进度条会高频触发）

### 3.5 `preload`

- [ ] 只暴露具名方法，没有 `invoke: (channel) => ...` 这类透传
- [ ] 不返回绝对路径、不返回 `Buffer` / `Stream` / Electron 对象
- [ ] 事件订阅返回取消函数，且 `removeListener` 用的是同一个 handler 引用
- [ ] `index.d.ts` 由 `PreloadApi` 推导（无需手改），但新增方法必须加进 `api` 对象，否则类型缺失
- [ ] 无重复语义的方法（同一能力两个入口会让契约漂移）

### 3.6 `shared`

- [ ] 未 import `electron`、`node:*`、`better-sqlite3`
- [ ] 只放类型、常量、纯函数；不含状态与副作用
- [ ] 类型变更已同步 main 与 renderer 两侧的消费点

### 3.7 `renderer`（组件 / store / 性能）

- [ ] 高频状态（`currentTimeMs`）只被叶子组件订阅，父级不订阅（参考 `PlayerControls` 的 `TimeCode`）
- [ ] Zustand 选择器返回最小切片，未返回新对象/新数组（会导致每次 render 都重渲染）
- [ ] 列表 `key` 用稳定业务 id，不用数组下标
- [ ] `useEffect` 依赖完整，订阅在 cleanup 中释放（尤其是 IPC 事件监听）
- [ ] 异步调用的错误被 `toIpcError` 解包并展示，未 `.catch(() => {})` 静默吞掉用户可感知的失败
- [ ] 未直接 import `better-sqlite3` / `node:*` / `@main/*`
- [ ] 时间/分数格式化走 `lib/format.ts`，未在组件里各写一份

### 3.8 `scripts`（ingest / audio）

- [ ] 路径常量未硬编码级别（`cet6`），CET-4 素材能被正确处理
- [ ] 解析类脚本有真实脏样本用例；写盘类用临时目录
- [ ] 失败时非零退出码，未 `process.exit(0)` 掩盖错误
- [ ] 不写入 `data/` 真实库（除非显式 `--db` 参数）

### 3.9 `electron-builder.yml` 与资源

- [ ] `files` / `extraResources` 的源路径在**干净 clone** 中存在（被 `.gitignore` 排除的目录不能作为唯一来源）
- [ ] 新增静态资源同时改了 `electron-builder.yml` 与 `utils/paths.ts` 的探测根
- [ ] asar 内的文件读取方式被验证（`statSync` / `createReadStream` 带 `start/end`）
- [ ] 安装包体积变化已实测并记录
- [ ] 改动后跑过 `npm run dist:win` 并完成附录 B.3 的手工验证
- [ ] 资源解析失败时**没有**用 `?? join(某根目录, 相对路径)` 拼一个「看起来能用」的路径——这会把「文件缺失」伪装成「可播放」，最终表现为 404 或点了没反应

---

## 4. 评论语言规范

评审的价值取决于**作者能否照着改**。因此每条评论必须包含「位置 + 判定 + 原因 + 改法」四要素，缺一不可。

### 4.1 四类标记（写在评论开头，便于检索与统计）

| 标记 | 含义 | 对合并的影响 | 作者义务 |
|---|---|---|---|
| `[阻塞]` | 正确性、数据、安全、打包、可观测性缺陷 | 阻断，必须修复或书面反驳并由评审人 resolve 线程 | 修复，或给出可核验的反驳理由 |
| `[建议]` | 更优实现、可读性、命名、性能优化 | 不阻断 | 必须回一行：采纳 / 不采纳 + 一句原因 |
| `[提问]` | 我不理解，或需确认边界 | 涉及行为时阻断（回答后才可合并） | 必须回答 |
| `[赞]` | 值得保留的做法 | 无 | 无 |

### 4.2 句式模板

```
[阻塞] <文件>:<行> — <问题一句话>。会导致 <具体后果>。建议改为 <具体做法>。
[建议] <文件>:<行> — 现在 <现状>，改成 <做法> 可 <收益>。若坚持现状请说明原因。
[提问] <文件>:<行> — <我不确定的点>？我担心 <具体风险>。
[赞]   <文件>:<行> — <做法> 解决了 <问题>，后续同类改动可以照这个写。
```

### 4.3 正反例对照

| 差评论 | 为什么差 | 好评论 |
|---|---|---|
| 「这里路径写死了，不好」 | 无位置、无后果、无改法 | `[阻塞] paths.ts:74-75 — 硬编码 D:/22588/... 会进生产候选根。开发机跑打包产物会命中开发目录，用户机则 404。建议用 if (!app?.isPackaged) 包裹，生产只由 userData / resourcesPath / getAppPath() 推导。` |
| 「建议加个测试」 | 加什么测试？测哪个行为？ | `[阻塞] paths.ts:116 — resolveAssetFile 目前零覆盖，而它决定播放哪套音频。建议加一条用例：只有 cet6 存在 2026-06/set1.m4a 时，resolveAssetFile(该路径, 'CET4') 必须返回 null。` |
| 「命名不太规范」 | 纯偏好，无法执行 | `[建议] paths.ts:43 — lv 改为 levelDir，与 toLevelDir 的返回值语义一致，读代码时不用回头查定义。` |
| 「你这个写法有问题」（无下文） | 作者无法行动 | `[提问] audio.protocol.ts:131 — 这个函数在每次 Range 请求都会重算约 18 个根目录并做 existsSync，拖动进度条时可能每秒触发几十次。是否考虑在 app ready 后算一次并缓存？` |
| 「整体不错，可以合」 | 无信息量，无法复盘 | `[赞] audio.protocol.ts:84-107 — parseRange 把 bytes=-N、start>=size、start>end 三种边界都处理了，且返回 null 让上层统一走 416，比在各分支里 return 更清晰。` |

### 4.4 争议处理

作者与评审人对某条 `[阻塞]` 意见不一致时，**不辩论超过 2 轮**。第 3 轮直接落成 issue 标注「待定」，PR 按「不含该条」合并，issue 在月度复盘定论。小团队陷入评论拉锯的代价远高于一条未决意见。

---

## 5. 风险分档与 PR 流程

### 5.1 风险分档（决定评审强度，命中即升级）

| 档 | 触发路径（命中任一） | 评审要求 | 合并前额外动作 |
|---|---|---|---|
| **T0 高危** | `electron-builder.yml`、`src/main/utils/paths.ts`、`src/main/protocol/**`、`src/main/db/schema.ts`、`src/main/db/migrations/**`、`src/main/utils/secure-storage.ts`、`src/shared/key-sanitizer.ts`、`src/preload/index.d.ts`、`package.json` 依赖增删 | 第二评审人；找不到人则 12h 冷却自审 | 按附录 B.3 全项手工冒烟（装包 → 包内命中 → CET-6 → CET-4 → 反向缺失态 → 自定义覆盖 → 打开目录 → 无 403） |
| **T1 常规** | `src/main/services/**`、`src/main/ipc/**`、`src/main/db/repositories/**`、`src/renderer/**`、`src/shared/**` | 自审记录 + CI 绿 | 无 |
| **T2 低危** | 仅 `docs/**`、`tests/**`、注释、格式、`CLAUDE.md` | 一句话自审 | 无 |
| **兜底** | 无法判断属于哪档 | **按 T1 处理** | 按 T1 |

> 分档表必须写进 `CLAUDE.md`，不能只放在本文档里——改代码的人未必会翻到这里。
>
> **T0 冒烟的前置条件**：验证机不得存在 `D:/22588/...` 这类开发路径，且**打包态候选根里不得含源码树目录**（PR-3 修复项）。否则 A-02 的硬编码与 `cwd` 分支会命中仓库文件，即使 asar 里没有音频也照样「播放正常」——这是**假绿灯**，比测试假红严重得多：假红会被修，假绿会被发布。**PR-3 未合入前，任何 asar 冒烟结论不可信，不得据此放行发布。**

### 5.2 PR 生命周期

| 状态 | 进入条件 | 失败/退回 |
|---|---|---|
| `draft` | 分支已推送，PR 已开；允许半成品 | 30 天无活动 → `abandoned`，关闭并删分支 |
| `ready` | ① 本地 test + typecheck 通过 ② PR 描述按模板填完 ③ 自审清单勾完（贴在 PR 评论，不写正文） | CI 红 → 退回 `draft`；缺自审记录 → 不得进 `in-review` |
| `in-review` | T0 已有第二评审人或进入 12h 冷却计时；T1/T2 自审记录即满足 | — |
| `changes-requested` | 存在未解决的 `[阻塞]`，或 CI 红 | 修复后重推自动回 `in-review`，不重置 SLA |
| `approved` | 所有 `[阻塞]` 已 resolve、`[提问]` 已答复、CI 绿、T0 冒烟记录已附 | — |
| `merged` | squash merge 到 `main`，标题保留 Conventional Commits + `(#PR号)` | 合并后 CI 红 → 立即 revert，不在 main 上修 |
| `watching` | 合并后 7 天观察窗，用于缺陷逃逸归因 | 7 天内出 fix → `reopened`，记为逃逸 |
| `abandoned` | 30 天无活动 | 分支删除；有价值的改动转 issue |

**三条不可协商的底线**

1. `main` 分支禁止直推。这是整套机制的**唯一硬开关**，配了它，其余规则才有意义。
2. 允许自审，但自审必须留记录（勾选清单 + 一句「我重点看了 X，风险在 Y」）。零记录合并 = 流程失效。
3. 一个 PR 只产生一个 squash 提交，保证 `main` 历史可逐条回溯。

**新人第一次走 T1 PR 的完整路径**（照做即可，不必读完全文）：

1. 建分支 → 改代码 → 本地 `npm run test` + `npm run typecheck`。
2. 按 §5.1 查档位（T1）→ 按 §3 的表勾选对应层 → 按 §7.1 补该类型的测试证据。
3. 开 PR，按附录 B.1 填描述；把附录 B.2 的自审记录贴成第一条评论。
4. 等 CI 绿 → 自己按 §3 清单逐项过一遍 diff，写 `[阻塞]`/`[建议]` 评论（哪怕作者是自己）。
5. 解决全部 `[阻塞]` → 按 §4 要求回复每条 `[建议]` → squash merge。
6. 合并后 7 天内保持 `watching`，出问题按 §5.5 判断是否 hotfix。

### 5.3 SLA（按业余项目真实作息设定）

时段定义：工作日 20:00–24:00、周末 10:00–22:00 计为工作时段；其余不计入 SLA（S0 例外）。**这组时间按实际作息调整后写进 `CLAUDE.md`，否则规则会自然失效。**

| 优先级 | 判定 | 首次响应 | 解决 |
|---|---|---|---|
| **S0** | 应用起不来 / 音频全哑 / 数据损坏 / 装不上 | 工作时段 2h，否则 12h | 24h（可走 hotfix） |
| **S1** | 主流程受损但有绕过 | 1 工作日 | 3 工作日 |
| **S2** | 一般缺陷 | 3 工作日 | 10 工作日或进 backlog |
| **S3** | 改进、重构 | 不承诺 | 月度 triage |

计时口径：响应 = 首次人工反馈（哪怕只是一个 `[提问]`）；解决 = 合并或明确关闭。从 `ready` 起算，`draft` 不计时。

超时升级：达 50% 打 `at-risk`，下一个工作时段必须给出「继续 / 降级 / 关闭」；达 100% 打 `overdue`，连续两周 overdue 强制降级或关闭。S0 超时期间冻结所有非 fix 类 PR。

### 5.4 体量控制

| 维度 | 上限 | 超限处理 |
|---|---|---|
| 文件数 | ≤ 8 | 必须拆 |
| 净变更 | ≤ 300 行（增删合计 ≤ 400） | 必须拆 |
| 涉及层数 | ≤ 2（层 = renderer / main / shared / build-config / db-migration） | 必须拆或书面说明 |
| 主题数 | 1（一个动词：加功能 / 修 bug / 重构 / 改打包） | 必须拆 |

拆分策略按优先级：① **按层拆**（底层加能力 → 上层接消费者，下游 PR 以 base = 上游分支堆叠）；② **按行为拆**（加新路径 → 切消费者 → 删旧路径）；③ **先重构后功能**（重构 PR 禁止带行为变化）。

**例外：原子性规则**。当一处缺陷的「修法」必须与「调用点」同时生效才能避免更坏结果时，允许超过层数限制，但必须同时满足三条：① 拆开后中间状态会产生**新增的 P0/P1**，或直接导致 typecheck 失败；② PR 描述里写出「为什么不能拆」的具体链路；③ 回滚单元仍然完整（一个 PR 可以整体 revert）。

两个真实例子：

- **类型契约约束**：`AudioAssetInfo.absolutePath` 在 `shared/types/domain.ts` 是 `string`（非 nullable）。要让它表达「未找到」，必须同时改类型定义与 `findDetail` 的构造逻辑，否则 typecheck 直接红。这类「类型 + 调用点」不可拆。
- **语义约束**：修 `resolveAssetFile` 的跨级别回退时，若不同时删掉调用方的 `??` 兜底，串音会换个路径继续存在——`?? join(getAssetsRoot(), ...)` 里的 `getAssetsRoot()` 在本机就是指向 `assets/raw/cet6` 的软链。分开合并会让测试误判「已修复」。

### 5.5 hotfix 与例外

允许跳过评审需**同时**满足：S0 级；≤ 1 文件、≤ 20 行；不触及 migrations / schema / `electron-builder.yml`；可单 commit 回滚；本地已跑 test + typecheck。

流程：分支 `hotfix/<一句话>` → 直接合并（分支保护临时放宽需在 commit 里写明原因与时间）→ **24h 内补 PR 记录**（现象 / 根因 / 为何不能等 / 影响面 / 回滚方式）→ **7 天内补测试**或写不补的理由。

**绝对不允许跳过**：迁移与 schema、打包配置、密钥相关、依赖升级。这些即使 S0 也走 T0 冷却自审。

滥用判定信号（任一命中即暂停 hotfix 通道一个月）：平均体量 > 50 行；commit type 出现 `feat`/`refactor`；同一文件 7 天内两次 hotfix；补审记录缺失率 > 30%；月度 hotfix > 2 次。

---

## 6. 架构专项门禁

### 6.1 必须过架构评审的变更（按路径判定）

评审在 PR 描述里打 `[ArchReview]` 标记，未标记但命中路径由评审人退回。

| # | 变更类型 | 判定信号 | 必须产出 |
|---|---|---|---|
| 1 | 新增/修改 IPC 通道 | `shared/ipc-channels.ts`、`main/ipc/*.ipc.ts`、`preload/index.ts` 任一 diff | 更新 `docs/03` 通道表；确认入参校验 + `[CODE] message` 编码 |
| 2 | 改 schema 或迁移 | `db/schema.ts`、`db/migrations/**` | 旧库能否原地升级、索引变化、备份与回滚路径 |
| 3 | 改资源根或路径解析 | `utils/paths.ts`、`protocol/**`、`assets/` 结构调整 | 环境矩阵（dev / asar / userData / 安装目录）+ 越权用例 |
| 4 | 改打包结构 | `electron-builder.yml` 任意 diff | 干净机器冒烟结论 + 安装包体积实测 |
| 5 | 引入/替换运行时依赖 | `package.json` dependencies、`electronVersion`、`asarUnpack` | 体积、原生模块 ABI、许可证、离线可用性四项结论 |
| 6 | 跨层调用或别名变更 | 四处配置之一被改 | 四处同步的 diff 证据，缺一处打回 |
| 7 | 改协议 handler | `protocol/**`、`shared/audio-url.ts` | 白名单变更前后可读文件集合对比 |
| 8 | 新增长驻任务/监听 | 新增 `setInterval`、循环 `setTimeout`、`protocol.handle`、`ipcMain.on`、`app.on('before-quit')` | 生命周期与释放点 |
| 9 | 改启动顺序 | `main/index.ts` ready 前后注册顺序 | 失败降级路径（DB 挂 / 协议挂 / 素材缺失） |
| 10 | 改公开契约类型 | `shared/types/domain.ts` 字段增删改 | 渲染侧与 preload 同步证据 |
| 11 | 兜底 | 单 PR 命中 ≥ 2 个上表目录，或 `src/main/**` 净增 > 200 行 | 强制评审，不接受「小改动」豁免 |

不触发：`src/renderer/**` 的组件与样式、`tests/**`、`docs/**`、`scripts/**`（但 scripts 改动 `assets/raw` 结构时按 #3 触发）。

**记录存放位置（没有落盘 = 没评审）**：评审结论写在 PR 描述 + `[ArchReview]` 评论；ADR 落 `docs/adr/NNNN-*.md`；架构债落 `docs/架构债.md`；月度复盘落 `docs/retro-YYYY-MM.md`。四处都不在 PR 里，PR 只留链接。

### 6.2 分层边界的机械判定（首选：零依赖的边界测试）

`npm run typecheck` **不是**分层门禁：`tsconfig.web` 靠「没有 node types、没有 `@main` paths」顺带拦住 `node:fs` 与 `@main/*`，但 `better-sqlite3` 自带类型声明，可能静默通过。必须显式写检查。

成本最低的做法是复用已有门禁：新增 `tests/boundaries.test.ts`，读文件 + 正则断言，不引入任何新依赖。

```ts
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : []
  })

const RULES = [
  {
    name: 'shared 不得依赖 electron',
    dirs: ['src/shared'],
    deny: /from\s+['"]electron['"]/,
    hint: 'shared 会被 renderer 打包，引入即构建失败'
  },
  {
    name: 'renderer 不得碰 DB / Node',
    dirs: ['src/renderer'],
    deny: /from\s+['"](better-sqlite3|node:[a-z/]+|fs|path|os|child_process)['"]/,
    hint: '渲染进程无 Node 能力，数据必须走 IPC'
  },
  {
    name: 'renderer 不得跨别名引用主进程',
    dirs: ['src/renderer'],
    deny: /from\s+['"]@main\//,
    hint: '跨别名会打破三段构建'
  },
  {
    name: 'services 不得直连 DB',
    dirs: ['src/main/services'],
    deny: /from\s+['"][^'"]*\/db(\/index)?['"]|from\s+['"]better-sqlite3['"]/,
    hint: '必须经 repositories 注入'
  }
]

describe('分层边界', () => {
  for (const rule of RULES) {
    it(rule.name, () => {
      const bad = rule.dirs.flatMap(walk).filter((f) => rule.deny.test(readFileSync(f, 'utf8')))
      expect(bad, `${rule.hint}\n${bad.join('\n')}`).toEqual([])
    })
  }
})
```

**存量豁免**：`services` 规则会立刻命中 `agent/analyze.service.ts` 与 `llm/ai.service.ts`（共 13 处 `prepare/exec`、9 处 `getDb()`）。不要为此放宽正则，改为在 `RULES` 里加 `allowlist` 并在 `docs/架构债.md` 登记 AD-001，带到期条件。

**兜底检查**：CI 里加一步 `git diff --name-only origin/main...HEAD`，对照 6.1 的路径表，命中但 PR 无 `[ArchReview]` 则失败。

### 6.3 静态检查覆盖不到的盲区（必须人工复核）

| 盲区 | 本仓库实例 | 复核问法 |
|---|---|---|
| services 通过 helper 间接写 SQL | 把 `db.prepare` 包成 `queryOne(sql)` 即绕过正则 | 这个 service 的入参里有没有 `db` / `Database` 类型？ |
| repository 里塞业务规则 | `drill.repository.ts:196-206` 在数据层拼 `audioUrl` | repository 里出现 `buildAudioUrl` / `resolve*` / 业务分支了吗？ |
| preload 暴露过宽 | 现状合格；风险是有人加 `invoke: (ch) => ipcRenderer.invoke(ch)` | diff 里有没有把 `ipcRenderer` 直接透传或返回绝对路径？ |
| 协议白名单被动扩大 | `getAllowedAssetsRoots()` 现含 `cwd` 与 `D:/...` | 贴出白名单前后集合，逐个根回答「为什么必须可读」 |
| 主进程热路径同步 I/O | `audio.protocol.ts:131` 每请求重算根目录 | 这段代码每秒执行几次？拖动进度条时呢？ |
| 迁移里写 DML / 破坏性 DDL | `DROP COLUMN`、大表 `UPDATE` 回填 | 逐个 `.sql` 找 `DROP`/`UPDATE`/`DELETE`，有则要求备份方案 |
| 测试依赖仓库外文件 | repository 测试经 `resolveAssetFile` 命中本机真实 `assets/` | 新测试是否依赖仓库外文件？`git stash` 后还能过吗？ |

### 6.4 架构评审清单（9 维，逐项必答）

> 适用范围：仅 `[ArchReview]` PR 必答。与 §3 分层清单重叠的项以 §3 为准，本节只补架构特有维度（依赖方向、职责归属、资源生命周期、可测试性、数据量增长）。

| 维度 | 必答问题 | 不通过信号 |
|---|---|---|
| 边界合规 | 新增 import 是否越层？ | 用 `as unknown as` / `require()` 绕过 |
| 依赖方向 | 有无反向依赖（repository → service、shared → main）？ | 为省事把 main 专用工具塞进 shared |
| 职责归属 | 路径解析 / URL 拼接 / 业务判断各落在哪层？同一件事是否只有一处实现？ | 同一逻辑在 repository 与 ipc 各写一遍 |
| 失败模式 | DB 未就绪、素材缺失、协议 403、LLM 超时分别返回什么？UI 能否解释？ | 静默 `return null` 让上层拼出不存在的路径 |
| 资源生命周期 | 新增监听/流/缓存谁释放？退出时会不会泄漏？ | `setInterval` 无清理、流无 abort 处理 |
| 可测试性 | 能否不启动 Electron 就单测？ | 新逻辑必须 `require('electron')` 才能跑 |
| 迁移与兼容 | 旧库能否原地升级？失败能否回滚？ | 直接改已发布的 `000N_*.sql` |
| 打包影响 | `files` / `extraResources` / asar 是否变化？体积与启动时间？ | 只改 yml 不跑 `dist:win` 验证 |
| 数据量增长 | 数据 10 倍后哪条 SQL 先崩？ | 新查询无索引、`LIKE '%x%'`、N+1 |

### 6.5 ADR（架构决策记录）

**触发条件**（满足其一即写）：① 推翻 `docs/01`–`07` 既有结论；② 引入或替换运行时依赖 / 原生模块 / 构建器；③ 改变分层、别名或进程职责；④ 改变持久化格式或迁移策略；⑤ 做出有代价的取舍且未来大概率有人想改回去。

**模板（5 字段，硬上限）**

```markdown
# ADR-0003 迁移执行器不读 drizzle journal

- 状态：已接受｜2026-11-17｜取代：无
- 背景：drizzle-kit 产物格式随版本变动，运行时只依赖纯 SQL 文件更稳。
- 决策：按文件名排序执行 *.sql，每文件一事务，执行前备份 db 保留 5 份；不读 meta/_journal.json。
- 后果：+ 不受 drizzle-kit 升级影响，脚本与主进程共用同一执行器；− 文件名顺序即执行顺序，重命名等于改历史。被否决方案：读 journal（格式不稳定）。
- 失效条件：需要「迁移前检查点 / 分步回滚」时重审。
```

存放：`docs/adr/NNNN-kebab-case.md`，并在 `docs/00-README.md` 加一节索引。已接受的 ADR 不改正文，只改状态并链到取代者。

**存量一次性回填（6 条）**

| 编号 | 主题 |
|---|---|
| ADR-0001 | 音频走 `cet6-audio://` 自定义协议（否决 `file://`，Range 在主进程实现，路径放 query） |
| ADR-0002 | 音频打进 `app.asar`（否决 `extraResources` 散装；代价是安装包变大、用户不可见） |
| ADR-0003 | 迁移按文件名执行 + 备份 5 份（不读 drizzle journal） |
| ADR-0004 | better-sqlite3 N-API + `npmRebuild: false` + `asarUnpack`（避免要求 VS Build Tools） |
| ADR-0005 | 作答过程不落库，交卷单事务（避免写放大与半成品数据） |
| ADR-0006 | 素材按 `level` 分目录，`file_path` 只存级别内相对路径 |

### 6.6 架构债接受规则

允许「先合并后还债」需**同时**成立：① 影响面封闭在单一模块；② 有回归测试或明确降级表现；③ 有可判定的到期条件（事件或版本，禁止「以后再说」）。

`docs/架构债.md` 每行一条，字段：`ID / 位置 / 类型（边界·耦合·性能·兼容·安全）/ 为什么不现在还 / 风险 / 到期条件 / 兜底 / 负责人`。PR 描述写 `Debt: AD-001`，评审人核对表格已存在该行。到期未还的债在里程碑评审上必须给出结论（还 / 重新登记并说明原因）。

**永远不能接受的红线（5 条）**

1. 渲染进程获得 Node 能力（`nodeIntegration`、透传 `ipcRenderer`、暴露任意 `invoke`）。
2. 手改已发布迁移，或让 `schema.ts` 与迁移产物不一致。
3. 明文密钥落盘或离开主进程。
4. 协议白名单为「顺手能跑」而无边界扩大（含硬编码本机路径、`cwd`、盘符根）。
5. 删除或绕过边界测试 / typecheck 来让 PR 变绿。

---

## 7. 测试专项门禁

### 7.1 按变更类型的测试证据要求

| 变更类型 | 必须新增/更新的测试 | 允许豁免 |
|---|---|---|
| 纯函数/算法（scoring、sm2、compose、dictation） | 同 PR 内扩展单测；含 1 条边界（空/0/上限）+ 1 条手算对照；改阈值必须改断言并说明新口径来源 | 仅注释/类型/重命名（`git diff -w` 无非空行改动） |
| repository / SQL / 迁移 | `mkdtempSync` 独立临时库跑迁移后断言；聚合/排序/JSON 字段必加脏数据用例（NULL/空串/坏 JSON）；新迁移断言**约束**（唯一索引、FK、默认值）而不只是可插 | 纯 SELECT 字段顺序调整且无 JOIN 语义变化，需评审人批准 |
| IPC handler | 1 条 happy path + 1 条非法入参 `[VALIDATION]` + 1 条业务错误码透传；用 `vi.doMock('electron')` 收集 handler 后真实调用 | 仅改通道名常量且 channels 与 preload 同步改 |
| 自定义协议（Range / 穿越） | `parseRange` 六类输入（`bytes=0-`、`bytes=-500`、`bytes=0-0`、`start>=size`、`start>end`、非法串）+ `isInside` 穿越用例（`..`、大小写、`assets-evil` 同前缀） | **无豁免**，安全边界 |
| 路径解析与打包资源 | `toLevelDir` 归一化；`resolveAssetFile` 命中/未命中/前导斜杠/级别隔离/越界。**测试必须注入 `app` 与 `roots`，不要 `vi.mock('electron')`**——`paths.ts` 是函数体内 `require('electron')`，ESM 下 mock 不可靠，会随机红。断言分两态：**打包态**（注入 `isPackaged: true`）用 `toEqual` 精确数组，同时锁住顺序、去重与「没混进源码树根」；**未打包态**（`cwd` 参与）用属性断言（后缀匹配 + `indexOf(cet4) < indexOf(cet6)`），禁止精确数组 | **无豁免** |
| React 组件/交互 | node 环境无 DOM，不强制自动化；纯逻辑抽到 `lib/` 后必须测；纯 JSX 改动要求手工验证记录 | 纯样式/文案；交互逻辑不可豁免，但可用手工记录替代自动化 |
| store 状态机 | 至少 1 条「非法转移被拒」用例（Zustand 可在 node 直接 `create()` 测） | 仅新增 selector |
| scripts（ingest/audio） | 解析类必须给真实脏样本；写盘类用临时目录 | 一次性排障脚本可不入库 |

### 7.2 覆盖率政策（反对一刀切 80%）

全局单阈值会同时造成两种坏结果：逼人给 `paths.ts` 写「跑通即过」的空壳测试刷行数，同时放过 `audio.protocol.ts` 这种行数少但安全关键的文件。

| 层 | 行覆盖 | 分支覆盖 | 说明 |
|---|---|---|---|
| `main/services/**` | ≥85% | ≥80% | 无 IO，没理由低 |
| `main/protocol/**` + `main/utils/**` | ≥80% | ≥75% | 安全与路径边界，行数少但必须全打 |
| `main/db/repositories/**` | ≥75% | ≥65% | SQL 分支多，靠关键路径用例补 |
| `renderer/src/lib/**` | ≥70% | ≥65% | 纯函数可测 |
| `*.tsx`、`main/index.ts`、`preload/**` | 不计入分母 | — | 计入只会诱导写垃圾测试 |
| `scripts/**` | 不设阈值 | — | 按 7.1 要求脏样本用例 |

**指标选择**：行覆盖是准入线，分支覆盖是审查重点，关键路径用例才是真正证据。评审优先问「这条 `if` 的 false 分支被谁走过」，而不是问百分比。

**实施节奏**：`@vitest/coverage-v8` 当前**未安装**（跑 `--coverage` 报 `MISSING DEPENDENCY`）。统一按以下节奏，本文其余章节以此为准：第 1 月不出现覆盖率（避免写进 CI 后必红）→ 第 2 月装依赖，`continue-on-error: true` 只出报告 → 第 3 月转告警 → 第 4 月用 4 周基线定阈值，再决定是否硬门禁。

### 7.3 bugfix 的回归测试（三条，缺一不合并）

1. **先红后绿**：修复前先写一条能复现缺陷的失败用例，PR 里贴「修复前失败」的输出或两次跑测截图。评审人核对「这条用例是否真的会在这个 bug 上失败」。
2. **命名带缺陷语义**：`it('CET-4 试卷在 CET-6 有同名文件时不串音')`，而不是 `it('resolveAssetFile 正常')`。
3. **不许改断言来「修」测试**：若必须改既有断言，单独说明「旧断言错在哪」。
4. **测试只能断言当前真实行为，不得把已知缺陷写成期望值**。若必须锁定缺陷作为修复基线，用例标题必须以 `[characterization]` 开头，并在修复 PR 中删除或翻转，PR 描述写明「旧断言锁定的是缺陷」。

> 第 4 条的理由：把缺陷固化成测试比不写测试更糟——下一个人会照着它写新调用。前缀放**标题**而不是注释，因为 vitest 失败输出只显示标题；带前缀后可用 `grep -rn "\[characterization\]" tests/` 确认修复时已清零。

缺陷类型 → 该补哪层：算错分/间隔/组卷顺序 → 纯函数单测；数据没落库/聚合口径错 → repository 集成测试；渲染层收到 `[UNKNOWN]` → IPC handler + `toIpcError` 两层；音频不响/拖动失败 → `parseRange` + `resolveAssetFile` + 手工记录；界面点了没反应 → store 单测或手工记录；导入串题 → `parse-questions` 脏样本。

**无法自动化时（打包 / asar / Range 播放）用附录 B.3 的手工验证记录替代**，缺项按「证据不足」打回。

### 7.4 测试审查清单

**A. 断言是否真的验证行为**
- [ ] 每条 `it` 至少有一个会因实现错误而变化的断言（不是只有 `toBeDefined()` / `not.toThrow()`）
- [ ] 断言契约值（具体分数、具体顺序、具体错误码），不是「长度大于 0」
- [ ] 涉及顺序的用 `toEqual([...])` 精确序列，不用 `toContain`（例外：断言绝对路径数组时用属性断言，见 §7.1）
- [ ] 新增用例断言的是**契约**而非**当前实现**：若断言的是「现在恰好如此」而非「应该如此」，标 `[characterization]` 并注明谁在哪个 PR 移除
- [ ] 金额/分数/精度用 `toBe` 精确值或 `toBeCloseTo`，不用 `toBeGreaterThan`

**B. 边界与失败路径**
- [ ] 空输入 / 0 / 上限各一条
- [ ] 非法入参断言**错误码**，不只断言「抛错」
- [ ] 新增的每个 `if` 的 false 分支有对应用例（按 diff 里的 `if` 数量核对）

**C. 隔离性（最高频问题）**
- [ ] repository 测试用 `mkdtempSync` + `rmSync`，绝不连 `data/` 或 `%APPDATA%` 真实库
- [ ] 时间相关用注入时钟（照 `m4.repository.test.ts` 的 `clock()` 写法），不依赖 `new Date()`
- [ ] 不依赖执行顺序；用例间不共享可变状态
- [ ] 不依赖真实文件系统里「恰好存在」的文件；`paths` 类测试必须注入根目录
- [ ] 不依赖 `process.cwd()`

**D. flaky 风险**
- [ ] 无计时断言进主门禁（`toBeLessThan(ms)` 移出阻塞集，仅作基准日志）
- [ ] 无 `Math.random()` 直接参与断言
- [ ] 无网络、无 Electron 真实运行时依赖
- [ ] 模块级缓存（如 `paths.ts` 的 `cached`）覆盖前先 `vi.resetModules()`

**E. 命名与结构**
- [ ] 文件名 = 被测模块名，不用 `m4.` / `m5.` 里程碑前缀
- [ ] `it` 描述可当需求读
- [ ] 一个 `it` 只验证一个行为

**F. 假测试排查（红线）**
- [ ] 没有 mock 掉被测逻辑本身（如测 `resolveAssetFile` 却 mock `existsSync` 全返 true）
- [ ] 没有把实现复制到测试里再对比
- [ ] 没有 `expect(f(x)).toBe(f(x))`
- [ ] 没有用 `try { 依赖() } catch {}` 把「依赖未注入」吞成默认值来让测试变绿——那只是把不可测性藏起来
- [ ] 路径解析调用未被 `catch` 静默降级。**判据不是「有没有 catch」，而是「这个 catch 会不会产出一个看起来正常但错误的结果」**：会（`catch { return null }` 包住解析、`??` 拼兜底路径、`catch {}` 后继续用未初始化变量）→ `[阻塞]`；不会（仅记录并走可见降级）→ 允许，但必须 `console.error`，且不得返回伪造的成功值
- [ ] 涉及打包资源的验证，判据是「资源来自包内」而非「功能可用」
- [ ] 覆盖率上涨但新增用例全在 trivial 分支 → 视为未通过

### 7.5 门禁执行顺序

| 步骤 | 命令 | 耗时 | 失败处理 |
|---|---|---|---|
| 1 install | `npm ci` | 30s–2min | 阻断 |
| 2 typecheck | `npm run typecheck` | ~13s | 阻断 |
| 3 test | `npx vitest run` | 2–4s | 阻断 |
| 4 build | `npm run build` | ~30s | 阻断 |
| 5 coverage | `npx vitest run --coverage` | — | 第 3 月起告警，第 4 月定阈值（见 §7.2） |
| 6 lint | `npm run lint` | — | **暂不接入**（必红），补齐配置后再加 |

**环境基线（写进 CI 与本地说明，避免「在我机器上是绿的」）**：Windows 10/11 x64；Node 20.19+（`package.json` 的 engines 下限）；npm 10+；better-sqlite3 13 走 N-API 预编译，**不要**打开 `npmRebuild`；首次 `npm ci` 需能访问 npm 源下载预编译二进制。

**本地 pre-commit（必须 ≤10s，否则会被 `--no-verify` 绕过）**：`npm run typecheck && npx vitest run --changed`。不跑 build、不跑 coverage。

**对 `npm run lint` 的立场**：要么补齐 eslint 配置并在 CI 阻断，要么把 `lint` 脚本从 `package.json` 删掉。现在这种「存在但必红」的状态最坏——它会训练团队忽略红色，直接摧毁门禁可信度。

---

## 8. 度量与复盘

### 8.1 指标

| 指标 | 定义 | 数据来源 | 健康区间 |
|---|---|---|---|
| 评审时延 | `首次人工评论 − ready 时间`，中位数 | GitHub API / 手工 | ≤ 1 工作日 |
| 合并时延 | `merged_at − ready_at`，中位数 | PR 时间戳 | ≤ 3 工作日 |
| PR 体量中位数 | `additions + deletions` 中位数，同时记文件数 | `gh pr list --json additions,deletions,changedFiles` | 上限见 §5.4；健康中位数 ≤ 200 行 / ≤ 6 文件 |
| 首次通过率 | 首次推送即 CI 绿且无 `[阻塞]` 的 PR / 总数 | CI + 评论聚合 | ≥ 60% |
| 缺陷逃逸率 | 合并后 7 天内产生归因 fix 的 PR / 合并总数 | `git log` + 人工归因 | ≤ 10% |
| 返工率 | 同一 PR 内 `changes-requested` ≥ 2 次的比例 | PR timeline | ≤ 25% |
| 门禁失败率 | CI 失败 run / 总 run | Actions 统计 | 20%–35% |
| hotfix 占比 | hotfix 合并数 / 总合并数 | `git log --grep` | ≤ 15% |

### 8.2 反指标（防止指标被刷）

- **评论数 / PR**：持续 > 15 条说明体量失控或过度挑刺，不代表质量高。
- **评审时长过短**：> 200 行的 PR 在 3 分钟内批准，视为假评审。
- **PR 数量**：与体量中位数一起看；数量↑且体量↑是坏信号。
- **自审打勾率 100%**：配合逃逸率看；全勾 + 高逃逸 = 清单在走过场，应删条目而不是加条目。
- **覆盖率**：不作为考核目标（会诱导写无断言测试），只作趋势观察。

### 8.3 月度复盘（30 分钟，5 问）

1. 本月逃逸的缺陷，本该由哪道门禁拦下？加门禁还是加测试？
2. PR 体量中位数与最大 PR 各是多少？最大的那个当时为什么没拆？
3. 本月有 hotfix 吗？触发原因在合并前有没有可见信号？
4. 哪个模块反复出问题？缺测试、缺文档，还是缺人懂（单点）？
5. 哪条流程本月没被执行？二选一：删掉它，或给它加自动检查。**不允许「下月注意」。**

---

## 9. 落地路线图

### 第 1 周（全是「开关型」动作，一次性成本约 2–3 小时）

1. 配分支保护：Require PR + Require status check + Require conversation resolution + 只允许 squash。**这一条比其余所有文档加起来更重要。**
2. 加 `.github/workflows/ci.yml`（附录 B.4），只跑 typecheck + test + build。
3. 加 PR 模板（附录 B.1）。
4. `CLAUDE.md` 补一节「评审与合并规则」：风险分档表 + 时段定义 + 评论标记。
5. 演练：把当前 6 文件 diff 按 5.4 与附录 A.1 切成 PR-1 ~ PR-4，各走一遍完整状态机。

### 第 1 月（让流程有牙，约 4–6 小时）

1. **按顺序走完四个 PR**（附录 A.1）：`refactor` 加测试缝 → `fix` 修级别隔离并删兜底 → `fix` 清硬编码并缓存根目录 → `chore` 改打包。**不要先改打包**，否则会在干净机器上把串音换成 404。
2. 补 `tests/paths.test.ts`、抽 `audio-range.ts` 补 `tests/audio-range.test.ts`、补 `tests/ipc-error.test.ts`（合计约 120 行用例，把当前 diff 的核心风险从零覆盖拉到边界全打）。
3. 加 `tests/boundaries.test.ts`（§6.2），存量违规登记 AD-001。
4. 每周 15 分钟巡检：stale PR、overdue、unresolved 线程、hotfix 对账。
5. 清理 6 个残留 `claude/*`、`workbuddy/*` 分支；`.tmp/` 加入 `.gitignore`。

### 第 3 月（锦上添花，约 3 小时 + 每月 30 分钟）

1. 补 eslint 配置，`npm run lint` 恢复可用，再接入 CI（届时门禁按 §7.5 全部生效）。
2. 回填 6 条 ADR，修 `docs/01` §2.3/§6、`docs/00` 索引、`CLAUDE.md` 的过时描述。
3. 覆盖率转告警（阈值留到第 4 月，见 §7.2）；做一次季度影子演练（干净 clone 按 `CLAUDE.md` 跑通 `dist:win`）。
4. 月度复盘固定化，产出写进 `docs/retro-YYYY-MM.md`。

**带宽诚实评估**：稳态成本 ≈ 每个 PR 多 10 分钟 + 每月 45 分钟。若某个月连这个都做不到，正确做法是**只保留「分支保护 + CI + 自审记录」三件套**，其余全部暂停。留一堆没人执行的规则比没有规则更糟。

---

## 附录 A：当前未提交变更的实测发现

> 这份清单是「标准怎么用」的样例，也是本次审查的实际产出。基线：`git diff` 6 文件 +99/−60；`npm run test` 121 用例全绿；`npm run typecheck` 通过。**注意：以下问题全部在 CI 全绿的情况下存在。**

| ID | 级别 | 位置 | 问题 | 后果 | 修法 |
|---|---|---|---|---|---|
| A-01 | **P0** | `utils/paths.ts:63`（`if (app)` 块内）、`:71-72,75`（dev 块） | **两处**无条件追加 `cet6` 根目录作为兜底：一处打包态也生效，一处属 dev 块 | CET-4 在 cet4 目录未命中时，静默播放 CET-6 的同名文件。用户听到另一套题且无任何提示——比「找不到」更坏 | 两处都要改：有 level 时禁止跨级别回退，未命中返回 `null`。**只给 dev 块加 `isPackaged` 门控无效**，`if (app)` 块那处仍会在打包态回退 |
| A-02 | **P0** | `utils/paths.ts:74-75` | 硬编码 `D:/22588/Projects/...` 无条件进入候选根，且被 `getAllowedAssetsRoots()` 并入协议白名单 | 开发机跑打包产物会命中开发目录（本机通过、用户机 404）；同时把开发者目录结构纳入可读范围，安全边界被扩大 | 用 `if (!app?.isPackaged)` 包裹；生产分支只由 `userData` / `resourcesPath` / `getAppPath()` 推导 |
| A-03 | **P0** | `utils/paths.ts:50` | `<userData>/assets` 级别无关且优先级最高 | 用户目录存在 `2026-06/set1.m4a` 时，CET-4 与 CET-6 命中同一文件，分级隔离在这一层完全失效 | 先推 `<userData>/assets/<level>`，再推 `<userData>/assets` |
| A-04 | **P2** | `protocol/audio.protocol.ts:131` | 每个 Range 请求调用 `getAllowedAssetsRoots()`，展开 3 组候选根并逐个 `existsSync`（约 15 次同步 stat / 请求，主线程） | 拖动进度条会连发 Range 请求，高负载下可能掉帧 | `app.whenReady()` 后算一次并缓存根目录；`resolveAssetFile` 未命中时失效重试一次（限流 ≥1s）。**升级判据**：在**打包产物**上测 `serve()` 同步段 P95 > 16ms（一帧预算）→ 升 P1；dev 环境数字不作数 |
| A-05 | **P1** | `paper.repository.ts:229`、`drill.repository.ts:203` | `resolveAssetFile(...) ?? join(getAssetsRoot(), ...)` 兜底 | 让 `resolveAssetFile` 的 `null` 语义失效：文件不存在时仍下发必然 404 的 URL，表现为「点了没反应」 | 未命中就返回 `null` / 空 `audioUrl`，由 UI 显示「音频缺失」 |
| A-06 | **P1** | `tests/` | `paths.ts` 零覆盖；本次 diff 未改任何测试文件 | 决定「播放哪套音频」的核心逻辑无任何回归防线 | 先加测试缝 `resolveAssetFile(rel, level, roots = getAssetRoots(level))`，再补 `tests/paths.test.ts` |
| A-07 | **P2** | `paper.repository.ts:229`、`drill.repository.ts:200` | 路径解析下沉到数据层，引入 `utils/paths`（其内部 `require('electron')`） | repository 测试在 node 环境跑，会命中本机真实 `assets/`，不可复现 | repository 只返回 `{ filePath, level }`，解析统一放 `services/audio` 或 ipc 层 |
| A-08 | **P2** | `paper.repository` vs `drill.repository` | 两种契约并存：一个返回 `absolutePath`，一个返回 `audioUrl` | 白名单与 URL 格式存在两处定义，必然漂移 | 二选一写进 `docs/03`；推荐主进程统一返回 `audioUrl` |
| A-09 | **P2** | `ipc/app.ipc.ts:32` 与 `:53` | health 报 `getAssetsRoot()`（可能是 asar 内只读路径），打开目录用 `getUserAssetsRoot()` | 自检显示「素材目录存在」但用户打开的是另一个空目录，排查时误导 | `AppHealth` 拆成 `assetsRoot`（内置只读）+ `userAssetsRoot`（可写） |
| A-10 | **P2** | `utils/paths.ts:116-124` | `resolveAssetFile` 只剥前导斜杠，不拦 `..` | 若 DB 里 `file_path` 被污染可越出根目录；当前靠协议层前缀校验兜底，但 repository 返回的 `absolutePath` 已越界 | 解析后做 `isInside(root, candidate)` 校验，或统一 `normalize` + 前缀比对 |
| A-11 | **P2** | `electron-builder.yml:15-23` | 音频从 `extraResources` 改为打进 asar，与 `docs/01` §2.3/§6、`docs/05` 验收标准冲突，且无 ADR | 验收标准失效（「安装包 < 150MB 不含音频」）；后续维护者不知道为何这么改 | 补 ADR-0002；验收改为「不含音频 < 150MB，含音频实测上限」；补干净机器冒烟 |
| A-12 | **P2** | `docs/01-技术架构.md:61,178` | 仍写音频走 `file://`、素材不打进安装包 | 文档与实现相反，新人按文档改会直接改坏 | 按 6.5 回填 ADR 后同步修文档 |
| A-13 | **P3** | `preload/index.ts:40` | `health` 与 `app.health` 两个等价方法 | API 面冗余 | 保留一个，删另一个并同步 `index.d.ts` |
| A-14 | **P3** | 仓库根 | `.tmp/audio.asar`（9.8MB）未被 `.gitignore` 覆盖 | `git add -A` 会把二进制临时产物提交入库 | `.gitignore` 加 `.tmp/` |
| A-15 | **P1** | `electron-builder.yml:18-22` | 音频源目录 `assets/raw/` 被 `.gitignore` 排除，`files` 是唯一来源 | 干净 clone（或换机器）打包会**静默产出无音频的包**——旧配置用绝对路径至少会直接报错，失败可见性反而下降 | 打包脚本加前置检查：目录不存在或文件数为 0 时中止；CI 只做 typecheck/test/build，不做打包验收 |
| A-16 | **P1** | `scripts/audio/paths.ts:15,16,48` | `RAW_ROOT` 硬编码 `assets/raw/cet6`，`PROCESSED_ROOT` 也不分级别 | CET-4 音频处理脚本找不到素材，或产物落到 CET-6 目录 → 入库后 `file_path` 与级别不匹配 | 加 `--level` 参数，`RAW_ROOT`/`PROCESSED_ROOT` 按级别拼 |
| A-17 | **P2** | `ipc/app.ipc.ts:52` | `guard(async () => ...)`：`guard` 是同步 try/catch，抓不到 Promise 拒绝 | `openAssetsFolder` 失败时渲染层收到无 `[CODE]` 的通用错误，无法分类提示 | async handler 内自行 `try/catch` 并 `ipcFail`，或让 `guard` 支持 Promise |
| A-18 | **P2** | `ipc/settings.ipc.ts:12`、`utils/secure-storage.ts:40` | `SETTINGS_SET` 无 key 白名单；`decryptSecret` 对无 `enc:`/`b64:` 前缀的值**原样返回** | 渲染层可用 `settings:set('ai.apiKey', 明文)` 绕过 `setAiConfig` 的加密路径，明文落库，违反「明文不落盘」 | key 白名单 + 值校验；`decryptSecret` 对未知前缀返回 `''` 而非原值 |
| A-19 | **P2** | `ipc/ai.ipc.ts` 全部 4 个 handler | 均未包 `guard`，无 `ipcFail` 分类 | 异常只有 Electron 通用包装，渲染层只能得到 `UNKNOWN`，AI 故障无法区分「未配置 Key / 网络 / 限流」 | 按 `errors.ts` 约定包装 |
| A-20 | **P2** | `db/repositories/drill.repository.ts:139` | `LEFT JOIN audio_assets` 未去重；`audioStmt` 用 `LIMIT 1` 说明一套卷可能有多个音频资产 | 一题多音频时 `candidateRows` 膨胀，`rowMap` 去重掩盖了问题，但 `candidateItems` 会带重复项进入组卷算法，影响加权与配额 | 子查询取 `MIN(id)` 或 `GROUP BY q.id` |
| A-21 | **P2** | `protocol/audio.protocol.ts:71-76` | `isInside` 只做字符串前缀比较，不解析软链；本机 `<userData>/assets` 正是指向 `assets/raw/cet6` 的软链 | 白名单实际覆盖了整棵 cet6 目录树（含未显式放行的文件），边界比预期宽 | 白名单命中后用 `realpathSync` 再校验一次 |
| A-22 | **P3** | `docs/00-README.md:33-34` | 索引了不存在的 `08-多Agent协同分工.md`、`使用手册.md` | 文档索引腐烂，后续 ADR 索引也会跟着失效 | 删除或补文件 |
| A-23 | **P3** | `utils/paths.ts:81-84,129`、`ipc/app.ipc.ts:32` | `getAssetsRoot()` 的模块级单值缓存命中后不再比较优先级；它只有两个消费者：health，以及 `getAllowedAssetsRoots()` 里一行 `roots.add(getAssetsRoot())`（后者冗余——`getAssetRoots('CET4') ∪ ('CET6')` 已包含其可能返回的任何值） | **播放不受影响**（`resolveAssetFile` 走未缓存的 `getAssetRoots()`）。真正的问题是**排障入口失真**：health 报的根与实际解析根可能不一致 | 整块删掉 `cached` 与 `getAssetsRoot()` 本身，health 改为每次现算 `getAssetRoots().find(existsSync) ?? getUserAssetsRoot()`（调用频率极低，`AppHealth.assetsRoot: string` 类型不变），同时删 `paths.ts:129` 那行冗余 add。比改成 `Map<level, root>` 更彻底：少一条失效链、少一个假导出。**不要写「health 返回 resolveAssetFile 命中根」——health 没有 `file_path` 可传，实现不了**；`assetsRoots: string[]` 方案要动 shared + renderer，列 P3 独立 PR |
| A-24 | **P3（仅 dev）** | `ipc/app.ipc.ts:53` + 本机软链 | dev 下 `<userData>/assets` 是软链，「打开素材目录」实际打开的是仓库 `assets/raw/cet6` | 在应用里删素材 = 删仓库素材；生产包无软链，故仅影响开发机 | 不改逻辑，只让它可见：`APP_HEALTH` 增加 `assetsRootRealPath`（`realpathSync` 包 try/catch），dev 下一眼看出指向仓库 |

### A.1 本次变更的整体判定

- **架构方向正确**：把「素材按级别分目录」落到解析层，解决了 CET-4/CET-6 同月同套的串音根因，比原先单根 `getAssetsRoot()` 更合理。
- **但实现把防护又拆掉了**：A-01 的跨级兜底与 A-03 的级别无关用户目录，让「分级隔离」在两层上失效。**这是一次典型的「意图正确、验证缺失」——121 个测试全绿，没有任何一条覆盖这个意图。**
- **串音不是理论风险，本机已具备触发条件**：实测 `<userData>/assets` 就是指向 `assets/raw/cet6` 的软链（见 A-21），而它排在候选根第一位。也就是说，**当前这台机器上，任何 CET-4 试卷只要 `file_path` 与某套 CET-6 相同，就一定会播到 CET-6 的音频**。
- **合并建议**：不按现状合并。按 §5.4 拆成四个 PR，**顺序不可颠倒**（PR-4 依赖 PR-3 清掉硬编码与源码树候选根，否则冒烟拿到的是假绿灯；PR-4 又依赖 PR-2 的 `null` 语义，否则会在干净机器上把串音换成 404）：

| 顺序 | 标题 | 范围 | 档 | 关键约束 |
|---|---|---|---|---|
| **1** | `refactor(main): 导出素材路径纯函数并加测试缝` | `paths.ts` 拆出 `toLevelDir` / `getAssetRoots` / `resolveAssetFile`，加 `roots` 与 `app` 参数（生产行为不变） | T1 | 只加 API 与**不随修复变化**的测试；禁止用测试锁死当前错误行为（确需锁定则标 `[characterization]`） |
| **2** | `fix(main): 素材解析按级别隔离，调用方不再兜底` | `paths.ts` **两处**跨级回退（`if (app)` 块内 + dev 块）+ `paper.repository.ts` / `drill.repository.ts` 删 `??` + `absolutePath` 类型放宽 + `app.ipc.ts` | **T0** | 原子性例外（§5.4）；必须含「只有 cet6 存在同名文件时 CET-4 返回 null」用例；**打包态与未打包态用例分开写**，否则红了分不清哪条修复没生效 |
| **3** | `fix(main): 打包态只允许包内根目录，移除源码树候选根` | `paths.ts` 删 `D:/22588/...`；**所有源码树类候选根（`process.cwd()`、`resolve(cwd,'../../..')`、开发目录）整体门控在 `!app.isPackaged` 下**；需要开发目录时走环境变量 opt-in；根目录缓存 + rescan 失效 | **T0** | **必须先于 PR-4**：只删盘符杀不掉假绿灯，`cwd` 分支仍在，从仓库根启动冒烟照样假绿。`loadElectronApp()` 已声明但从未读取 `isPackaged`，本次必须真正接上（否则就是「声明了没消费」） |
| **4** | `chore(build): 音频改打进 asar 并同步文档` | `electron-builder.yml` + `CLAUDE.md` + `docs/01` + ADR-0002 | **T0** | 附附录 B.3 七步冒烟；干净 clone 打包前置检查（A-15） |

这样 PR-1 合入后行为不变且多了测试缝；PR-2 是唯一有行为变化的一步，可整体 revert；PR-3 只清路径与加缓存；PR-4 才改打包——它会让「解析失败」第一次真正暴露在用户面前，所以放最后并用手工冒烟兜底。

### A.2 证据与复核方式

本附录的判定不是静态阅读推断，逐条做了验证：

| 结论 | 复核方式 |
|---|---|
| 测试与类型门禁现状 | 实跑 `npx vitest run`（13 文件 / 121 用例全绿）、`npm run typecheck`（exit 0） |
| A-03 / A-21 用户目录为软链 | `ls -la %APPDATA%/cet6-listening-trainer/assets` → `assets -> /d/22588/Projects/cet6-listening-trainer/assets/raw/cet6` |
| A-05 兜底使 `null` 失效 | 读 `getAssetsRoot()`：始终返回字符串（fallback 分支保证非空），故 `??` 右侧永远生效 |
| A-16 脚本级别硬编码 | 读 `scripts/audio/paths.ts:15` |
| A-18 明文绕过 | 读 `settings.repository.ts:32`（通用 `set` 无校验）+ `secure-storage.ts:40`（未知前缀原样返回） |
| A-19 AI 通道无 `guard` | `grep -c guard src/main/ipc/ai.ipc.ts` → 0 |
| A-22 文档索引失效 | `grep -n "08-\|使用手册" docs/00-README.md` → 命中，但 `docs/` 下无对应文件 |

**已排除的误报**（静态阅读容易误判，实测不成立）：`PlayerControls` 订阅 `currentTimeMs` 是有意为之——只有叶子组件 `TimeCode` 订阅，父级控制条不订阅，符合 `CLAUDE.md` 的性能约定；`App.tsx` 与 AI 中止逻辑里的 `.catch(() => {})` 属 fire-and-forget，失败无可展示信息，可接受。

---

## 附录 B：模板

### B.1 PR 模板（`.github/pull_request_template.md`）

```markdown
## 改动内容
<!-- 一句话：做了什么、为什么 -->

## 风险档
- [ ] T0（打包 / 资源路径 / 迁移 / schema / 密钥 / preload 类型 / 依赖增删）
- [ ] T1（main services / ipc / repository / renderer / shared）
- [ ] T2（docs / tests / 注释 / 格式）

## 体量
- 文件数：__ ｜ 净变更：__ 行 ｜ 涉及层：__ ｜ 主题数：__

## 自查（逐条打勾后贴到 PR 评论）
- [ ] `npm run test` 与 `npm run typecheck` 通过（贴输出行数）
- [ ] 改动跨层了？说明为什么不能拆
- [ ] 新增/修改的公开函数有测试（T0 路径不接受「暂不测」）
- [ ] 没有引入绝对路径、硬编码机器目录、明文密钥
- [ ] 动了打包配置？已同步核对 `utils/paths.ts` 的探测根目录
- [ ] 改了 schema/迁移？已 `npm run db:generate` 并提交 migrations + meta
- [ ] 本次改动是否让某处从「有值」变成「未找到」？可见降级路径在（文件:行）：____
- [ ] 回滚方式：____

## 手工验证（仅 T0 必填，见模板 B.3）

## 关联
- Debt: AD-___ ｜ ArchReview: 是/否
```

### B.2 作者自审记录（贴 PR 评论）

```markdown
### 自审记录
- 我重点看了：<模块/函数>
- 我最不确定的是：<风险点>，依据是 <测试/手工验证/文档>
- 已确认未命中 T0 路径 / 已走 T0 冷却自审（12h）
- 逐条自查：1 ✅ 2 ✅ 3 ✅ 4 ✅ 5 ✅ 6 ✅ 7 ✅
```

### B.3 手工验证记录（T0 必填）

```markdown
### 手工验证记录
- 构建：`npm run dist:win`（内部先 build；如输出目录被拦截，用 `npx electron-builder --win --config.directories.output=release/verify-<日期>`）
- 产物：release/<version>/win-unpacked/resources/app.asar（__ MB）
- 环境：Windows __ / 版本 __ ｜ **已确认该机不存在开发机专属路径（D:/22588/...）**
- [ ] 0. **删除 `<userData>/assets` 软链**（不是清空内容），并在 `CLAUDE.md` 记一条：验证打包前必须确认该目录不是链接。自检：`existsSync(<userData>/assets)` 为 false，或 `realpathSync` 返回值等于自身路径。链接存在时 `resolveAssetFile` 永远先命中它，**asar 内资源永不被读取**，「用户覆盖内置素材」也从未在真实 userData 下被验证过（属未验证，不是已知 bug）。更彻底的做法：`--user-data-dir=<临时目录>` 启动
- [ ] 1. 安装后 resources/ 下无散落 assets 目录（贴 `dir resources` 输出）
- [ ] 2. CET-6 试卷：音频可播放，拖动进度条到 50% 后继续播放（截图）
- [ ] 2b. **两步断言，缺一不可**（用 `CET6_SMOKE=1` 启动，抓 stdout 的 `[smoke] resolved=`）：
  - ① 干净 userData：`!path.relative(realpath(appPath), realpath(resolved)).startsWith('..')`，且播放正常；
  - ② 往 `userData/assets/cet6/` 放同名文件后重开该卷：`!path.relative(realpath(userDataDir), realpath(resolved)).startsWith('..')` **且** 播放正常（只验路径会漏掉「路径对但协议层 403」）。
  - 两条日志路径必须不同，才算通过。**判据用 `path.relative` 而不是 `startsWith`**：win32 大小写与软链都能骗过字符串前缀。两侧都要 `realpath`（只解 `resolved`、拿字面 `root` 去比会得到假失败）；`realpathSync` 对不存在路径会抛，先 `existsSync` 再解，抛错要给明确失败信息，不能被 `catch` 吞掉。
- [ ] 2c. 启动目录不在仓库根（如 `cd release/<version>/win-unpacked && ./CET6*.exe`），记录启动目录：____
- [ ] 3. CET-4 试卷：音频可播放，且与 CET-6 同月同套**时长不同**（两套标题 + 时长对比截图）
- [ ] 4. **删掉第 2b② 放进去的那个文件**（不重启）再打开该卷 → 必须出现「音频缺失」降级态。这一步专门验证「不缓存解析结果」；只做 2b 的 ①② 发现不了解析结果被缓存。再补一条跨级别反向验证：删掉/改名 CET-4 某套音频后重开该卷 → 显示缺失态，而不是播放 CET-6 同名文件（截图）
- [ ] 5. 自定义覆盖：往 `<userData>/assets/cet6/<月份>/` 放一个同名文件，**不重启应用**重开该卷 → 命中自定义文件（验证缓存失效逻辑）
- [ ] 6. 「打开素材目录」→ 打开 %APPDATA%/<app>/assets 而非 asar（截图路径）
- [ ] 7. 全程主进程 console 无 `[audio] 拒绝越权访问`（有则说明白名单与解析不一致）
- 已知未覆盖：asar 内 `statSync` 行为无法在 CI 复现，依赖上述手工项
```

第 3、4 步是唯一能抓到「串音」的检查——单测只能验证函数返回值，验证不了打包后 asar 内的实际命中。第 5 步验证的是缓存正确性：只缓存根目录、不缓存文件存在性，且未命中时失效重试（见 §3.0）。

### B.4 CI（`.github/workflows/ci.yml`）

```yaml
name: ci

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  gate:
    name: typecheck + test + build
    runs-on: windows-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '20.19.5'
          cache: npm

      - name: Install
        run: npm ci --no-audit --no-fund

      - name: Typecheck
        run: npm run typecheck

      - name: Test
        run: npm run test

      - name: Build
        run: npm run build
```

**明确先不上的步骤**：`npm run lint`（无配置，必红）、`npm run dist:win`（3–5 分钟且 CI 无音频素材，打出来的包无法验收，只会产生假绿灯）、覆盖率阈值（无历史基线）。打包验收保留为 T0 的本地手工冒烟。

### B.5 评审记录表（可选，用于月度复盘）

| 日期 | PR | 档 | 文件/行 | 首响 | 合并 | `[阻塞]` 数 | 逃逸？ | 备注 |
|---|---|---|---|---|---|---|---|---|

---

## 附录 C：与现有文档的冲突清单

评审标准以**代码现状 + `CLAUDE.md`** 为准，`docs/` 中以下 6 处需同步修正，否则新人按文档改会改坏：

| # | 冲突 | 位置 | 处理 |
|---|---|---|---|
| 1 | 仍写音频返回 `file://`、素材不打进安装包 | `docs/01-技术架构.md:61,178` | 补 ADR-0001/0002 后改文档 |
| 2 | 验收标准「安装包 < 150MB（不含音频素材）」已失效 | `docs/05-开发路线图.md` §6.4 | 改为「不含音频 < 150MB，含音频另设上限并实测」 |
| 3 | 「同步改 `index.d.ts`」已过时（现由 `PreloadApi` 推导） | `CLAUDE.md:74` | 改为「新增方法必须加进 `preload/index.ts` 的 `api` 对象」 |
| 4 | 「lint 只是没配置文件」——实际 eslint 未安装 | `CLAUDE.md:28` | 二选一：装 eslint，或删 lint 脚本 |
| 5 | services 已有存量直连 DB 违规（13 处 `prepare/exec`） | `agent/analyze.service.ts`、`llm/ai.service.ts` | 不追溯重写，登记 AD-001，新代码由门禁拦截 |
| 6 | `docs/00` 索引列了不存在的文档 | `docs/00-README.md` | 索引与文件对齐 |
