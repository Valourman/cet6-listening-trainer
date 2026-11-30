# 修复执行提示词（按顺序使用）

> 用法：每个提示词**单独开一个会话**粘贴执行；每批完成、验收通过后提交一次 commit，再进下一批。
> **不要跳批**：PR-1 → PR-2 → PR-3 → PR-4 是硬依赖。PR-5 可穿插在任意两批之间。
> 每个提示词都是自包含的，不依赖上一轮对话。

---

## 提示词 1：PR-1 测试缝（含 `.gitignore` 快修）

```text
你在 D:/22588/Projects/cet6-listening-trainer 这个 Electron 项目里工作。技术栈：Electron 45 + electron-vite + TypeScript 5.9 + better-sqlite3 + Vitest 5（node 环境，无 DOM）。

背景：主进程的素材路径解析模块 src/main/utils/paths.ts 目前没有任何测试，而它决定「播放哪套音频」。本次任务只做可测性改造，**不改变任何运行时行为**。

任务：
1. 在 .gitignore 末尾追加：
   # 临时产物
   .tmp/

2. 修改 src/main/utils/paths.ts，只做三处签名改造：
   - 把 toLevelDir 改为 export。
   - getAssetRoots(level?: string | null, app = loadElectronApp())：新增 app 参数，函数体用参数 app 替代内部 loadElectronApp() 调用。
   - resolveAssetFile(relativePath: string, level?: string | null, roots = getAssetRoots(level))：新增 roots 参数，函数体遍历 roots 而不是内部调用 getAssetRoots(level)。

3. 新增 tests/paths.test.ts，只写这四类用例（用 vitest，用 mkdtempSync 造临时目录，测完 rmSync）：
   - toLevelDir 归一化：'CET4' / 'cet-4' / 'cet 4' / 'cet4' 都返回 'cet4'；'' / null / 'CET8' 返回 null。
   - resolveAssetFile 剥离前导斜杠：'/2023-06/set1.m4a' 与 '2023-06/set1.m4a' 命中同一文件。
   - resolveAssetFile 空路径返回 null：'' 与 '/' 都返回 null。
   - resolveAssetFile 注入 roots 生效：临时目录里造一个文件能命中；不存在的文件返回 null。

严格约束：
- 不要改任何分支逻辑，包括已知的「CET-4 会回退到 CET-6」这个缺陷——下一批才修。
- 不要新增「跨级返回 null」「../ 越界返回 null」这类用例：当前实现会失败，必须留到修复批次同批提交。
- 不要改调用方（repository / ipc），不要改 electron-builder.yml，不要装新依赖。
- 不要提交 git。

验收：
- npm run typecheck 通过。
- npm run test 全绿，用例数从 121 增加到 125。
- git diff --stat 显示：paths.ts 只有签名变化、新增 tests/paths.test.ts、.gitignore 一行。

交付：列出改动文件、测试输出最后 5 行、以及一句话确认「运行时行为未变」的依据。
```

---

## 提示词 2：PR-2 级别隔离（核心，T0）

```text
你在 D:/22588/Projects/cet6-listening-trainer 这个 Electron 项目里工作。

已知缺陷（P0，已实测）：CET-4 试卷在 cet4 目录找不到音频时，会静默回退到 CET-6 的同名文件，用户听到另一套题且没有任何提示。根因在 src/main/utils/paths.ts 的 getAssetRoots：**有两处**无条件把 cet6 目录加进候选根——一处在 if (app) 块内（push(join(appPath,'assets','raw','cet6'))，打包态也生效），一处在 dev 块（cwd 与 resolve(cwd,'../../..') 的 cet6 根）。另外 <userData>/assets 是级别无关目录且排第一，用户目录下同名文件会被两个级别共用。

任务（同一批完成，不要拆）：
1. paths.ts 的 getAssetRoots：
   - 用户覆盖层改为：lv 存在时先 push(join(userData,'assets',lv))，再 push(join(userData,'assets'))；lv 为 null 时只 push 无级别目录。
   - if (app) 块内：lv 存在时只 push appPath/assets/raw/<lv>，**删除**无条件的 cet6 push；lv 为 null 时保留 cet6 兜底。
   - dev 块：lv 存在时只 push cet4/cet6 对应级别目录，**删除**两处 cet6 根；lv 为 null 时保留。
   - 不要动 D:/22588/... 两行硬编码（下一批处理）。

2. resolveAssetFile：剥离前导斜杠后，若相对路径含 '..' 段（按 / 或 \ 切分），直接返回 null。

3. src/main/db/repositories/paper.repository.ts 的 findDetail：
   - 现在是 resolveAssetFile(...) ?? join(getAssetsRoot(), audioRow.file_path)，删掉 ?? 兜底。
   - 注意 AudioAssetInfo.absolutePath 在 src/shared/types/domain.ts 是 string（非空），不能直接赋值 null。改成两段式：先算 const resolved = audioRow ? resolveAssetFile(audioRow.file_path, paperRow.level) : null；再 const audio = audioRow && resolved ? { id, absolutePath: resolved, durationMs, peaks } : null。
   - 删除本文件里已无引用的 join 与 getAssetsRoot import。

4. src/main/db/repositories/drill.repository.ts：
   - 删除 let assetsRoot = '' 与其后的 try { getAssetsRoot() } catch {} 整块（删兜底后无消费者）。
   - 音频分支改为：const resolved = resolveAssetFile(row.audio_file_path, row.paper_level); if (resolved) audioUrl = buildAudioUrl(resolved)。
   - 删除 import { join } from 'node:path'（本文件仅那一处用过；注意第 172/243 行的 .join(',') 是 Array 方法，不要误删）。

5. src/main/ipc/app.ipc.ts 的 APP_OPEN_ASSETS_FOLDER：
   - 当前是 guard(async () => {...})，而 guard 是同步 try/catch，抓不到 Promise 拒绝。
   - 改为 async handler 内自行 try/catch，catch 里调用 ipcFail('UNKNOWN', `打开素材目录失败：${...}`)。

6. 在 tests/paths.test.ts 追加 4 条用例：
   - CET-4 在只有 CET-6 同名文件时返回 null（注入仅含 cet6 目录的 roots）。
   - CET-6 在只有 CET-4 同名文件时返回 null（锁死不对称性）。
   - 用户目录下 cet4/ 与 cet6/ 各放同名文件，两个级别各自命中、路径不同。
   - resolveAssetFile 拒绝 '../secret.mp3' 与 'a/../../b.mp3'，都返回 null。

严格约束：
- 不要改 electron-builder.yml、不要改 shared/types、不要改渲染层。
- 不要加 try/catch 把解析失败吞成 null 或默认值——失败必须原样冒泡。
- 不要引入新依赖。
- 不要提交 git。

验收：
- npm run typecheck 通过（特别注意 paper.repository 的类型推导）。
- npm run test 全绿。
- 手工验证（dev）：把 assets/raw/cet4 下某套音频临时改名，打开该 CET-4 卷 → 页面显示「音频缺失」降级提示，**不得**播放 CET-6 同名文件。

交付：改动文件清单、关键 diff（getAssetRoots 与 paper.repository 两处）、测试结果、手工验证结论。
```

---

## 提示词 3：PR-3 打包态隔离 + 根目录缓存（T0）

```text
你在 D:/22588/Projects/cet6-listening-trainer 这个 Electron 项目里工作。上一批已完成：素材解析按 CET-4/CET-6 级别隔离，调用方不再用 ?? 兜底拼路径。

本批解决两件事：打包态仍会命中开发机目录（导致冒烟假绿灯），以及协议层每个请求重算根目录。

任务：
1. src/main/utils/paths.ts 的 getAssetRoots：
   - 把整个 dev 分支（process.cwd()、resolve(cwd,'../../..')、D:/22588/... 两类根）整体包进 if (!app || !app.isPackaged) 里。
   - 删除两行硬编码 D:/22588/Projects/cet6-listening-trainer/...。
   - 在 dev 分支内支持 process.env.CET6_DEV_ASSETS：若设置则 push 该目录，且排在候选根末位。
   - 注意 loadElectronApp() 的返回类型里早已声明 isPackaged，但此前从未被读取——本批要真正用上。

2. src/main/index.ts 的 app.whenReady() 内、registerAudioProtocolHandler() 之前，加：
   mkdirSync(join(app.getPath('userData'), 'assets'), { recursive: true })
   目的：保证任何一次 getAssetRoots() 之前用户目录已存在，为下一步的根目录缓存提供「根集合在进程内不变」的前提。

3. paths.ts 增加根目录缓存与失效：
   - 模块级 Map 按 level 缓存 getAssetRoots 结果；export function invalidateAssetRoots() 清空缓存。
   - resolveAssetFile 未命中时：若距上次 rescan 超过 1000ms，则 invalidate + console.info('[assets] rescan reason=miss') 后重试一次；1s 内重复 miss 直接返回 null。
   - **只缓存根目录列表，不缓存 existsSync 结果，也不缓存 resolveAssetFile 的返回值。**
   - 不要加 403 重试。

4. src/main/ipc/app.ipc.ts：
   - 打开素材目录后调用 invalidateAssetRoots()。
   - APP_HEALTH.assetsRoot 不再用 getAssetsRoot()，改为现算 getAssetRoots().find(existsSync) ?? getUserAssetsRoot()。
   - AppHealth 增加 assetsRootRealPath: string | null，用 realpathSync 包 try/catch 实现（同步改 shared/types/domain.ts 与 preload 类型如需要）。
   - 删除 paths.ts 里的 cached 变量与 getAssetsRoot() 函数，以及 getAllowedAssetsRoots() 里冗余的 roots.add(getAssetsRoot())。

5. 测试（tests/paths.test.ts 追加）：
   - 注入 { isPackaged: true, getAppPath: () => 'C:/app/resources/app.asar', getPath: () => 'C:/userData' }，断言 getAssetRoots('CET4') 的精确数组（用 toEqual），且不含任何 dev/源码树目录、不含 cet6 根。
   - 未打包态：断言不含盘符绝对路径（CET6_DEV_ASSETS 未设置时）。
   - 设置 CET6_DEV_ASSETS 时，断言它排在候选根末位。

严格约束：
- 不要改渲染层组件；不要改打包配置。
- 不要在请求路径里做批量同步 FS 扫描。
- 不要用 fs.watch 做失效（Windows 下 asar 内不可 watch）。
- 不要提交 git。

验收：
- npm run typecheck 通过；npm run test 全绿。
- grep -rn "D:/22588" src/ 无结果。
- 手工（dev）：仍能正常播放；改 assets/raw 下文件名后重开该卷，能出现降级提示。

交付：改动文件清单、getAssetRoots 最终形态、缓存与失效逻辑说明（3 行以内）、测试结果。
```

---

## 提示词 4：PR-4 打包前置校验 + 文档（T0）

```text
你在 D:/22588/Projects/cet6-listening-trainer 这个 Electron 项目里工作。上一批已完成：打包态只允许 userData / resourcesPath / exeDir / appPath(asar) 四类根。

本批只动构建与文档，不改运行时代码逻辑。

任务：
1. 新增 scripts/check-assets.mjs：
   - 统计 assets/raw/cet4 与 assets/raw/cet6 下 .m4a / .mp3 文件数量（递归）。
   - 任一目录不存在或数量为 0 → 打印缺失目录与期望，process.exit(1)。
   - 都正常 → 打印「cet4: N 个 / cet6: M 个」，exit 0。

2. package.json 的 dist:win 改为：
   "dist:win": "node scripts/check-assets.mjs && npm run build && electron-builder --win"

3. CLAUDE.md 更新：
   - 打包一节补：素材按级别分目录、file_path 只存级别内相对路径、取路径必须走 resolveAssetFile(file_path, level)、打包态只允许四类根、开发目录需通过 CET6_DEV_ASSETS 显式开启。
   - 补一节「评审与合并规则」：风险分档 T0/T1/T2、评论标记 [阻塞]/[建议]/[提问]/[赞]、main 禁止直推。
   - 补一条：验证打包前必须确认 <userData>/assets 不是软链。

4. 文档同步：
   - docs/01-技术架构.md 里仍写「音频走 file://」与「素材不打进安装包」的段落，改为 cet6-audio:// 自定义协议 + 音频打进 app.asar。
   - docs/05-开发路线图.md 的验收标准「安装包 < 150MB（不含音频素材）」改为「不含音频 < 150MB，含音频另设上限并实测」。
   - docs/00-README.md 删除不存在的 08-多Agent协同分工.md 与 使用手册.md 两行索引。

5. 新增 docs/adr/0001-custom-audio-protocol.md 与 0002-audio-in-asar.md，用 5 字段模板：状态 / 背景 / 决策 / 后果 / 失效条件。

严格约束：
- 不要改 src/ 下任何逻辑代码。
- 不要真的执行 dist:win（耗时且会产出大文件）。
- 不要提交 git。

验收：
- node scripts/check-assets.mjs 在素材存在时 exit 0 并打印数量；临时改名 assets/raw/cet4 后应 exit 1（验证完改回）。
- npm run typecheck 通过。
- grep -rn "file://" docs/01-技术架构.md 无结果。

交付：新增/修改文件清单、check-assets 两种情形的输出、文档改动摘要。
```

---

## 提示词 5：PR-5 清理与安全加固（可穿插）

```text
你在 D:/22588/Projects/cet6-listening-trainer 这个 Electron 项目里工作。这是一批独立的小修，每条单独一个 commit，按顺序做。

1. 设置项白名单（安全，P2）
   src/main/ipc/settings.ipc.ts 的 SETTINGS_SET 目前接受任意 key/value，渲染层可写入 ai.apiKey 明文，绕过 setAiConfig 的加密路径。加 key 白名单（ai.baseUrl / ai.model / ai.temperature / ui.*），ai.apiKey 拒绝并抛 [VALIDATION]。同时把 src/main/utils/secure-storage.ts 的 decryptSecret 改为：无 enc:/b64: 前缀时返回 ''（现在原样返回）。

2. AI 通道错误分类（P2）
   src/main/ipc/ai.ipc.ts 的 4 个 handler 都没有 guard，异常到渲染层只有 UNKNOWN。逐个包 try/catch，用 ipcFail 分类（未配置 Key → VALIDATION，网络/上游 → 新错误码或 UNKNOWN，取消 → 忽略）。

3. 组卷行膨胀（P2）
   src/main/db/repositories/drill.repository.ts 的 LEFT JOIN audio_assets 未去重，一套卷多段音频时同一题出现多行。改为相关子查询，与 paper.repository.ts 里已有的写法保持一致。

4. 软链越界（P2）
   src/main/protocol/audio.protocol.ts 的 isInside 只做字符串前缀比较。命中白名单后再对 target 做 realpathSync（包 try/catch，失败按拒绝处理）并重新校验前缀。

5. preload 冗余（P3）
   src/preload/index.ts 同时暴露顶层 health 与 app.health。删除顶层 health，确认 index.d.ts 仍由 PreloadApi 自动派生（不要手写第二份接口），并检查渲染层是否有调用点。

6. 脚本级别（P1 工具链）
   scripts/audio/paths.ts 的 RAW_ROOT 写死 assets/raw/cet6，PROCESSED_ROOT 不分级别。加 --level 参数（默认 cet6），RAW_ROOT 与 PROCESSED_ROOT 按级别拼；产物路径加 <level> 段。同步检查 backfill-peaks.ts 的调用点。

7. 架构债登记
   新增 docs/架构债.md，登记两条：AD-002 路径解析下沉到 repository（应上移到 service）、AD-003 absolutePath 与 audioUrl 两种契约并存。字段：ID / 位置 / 类型 / 为什么不现在还 / 风险 / 到期条件 / 兜底 / 负责人。

严格约束：
- 每条独立、可单独回滚；不要顺手重构。
- 不要改测试断言来迁就实现。
- 不要提交 git。

验收：npm run typecheck 通过；npm run test 全绿；grep -rn "settingsRepo.set(" src/main/ipc 只剩白名单内 key。

交付：7 条各自的改动摘要 + 一条「哪条风险最高」的判断。
```

---

## 提示词 6：打包冒烟与发布验收

```text
你在 D:/22588/Projects/cet6-listening-trainer 这个 Electron 项目里工作。代码修复已完成，本批只做打包与冒烟验证，不改代码（除非发现阻断性问题）。

前置（必须严格执行，否则结论无效）：
1. 确认 %APPDATA%/cet6-listening-trainer/assets 不是软链。若存在软链，删除链接本身（不是清空内容）。本机曾出现该目录指向仓库 assets/raw/cet6 的软链，会让冒烟假绿灯。
2. 用 --user-data-dir=<临时目录> 启动，避免污染真实用户数据。

执行：
1. npm run dist:win（脚本内含素材前置校验）。
2. 启动产物，用环境变量 CET6_SMOKE=1，抓 stdout 的 [smoke] resolved= 日志。
3. 按顺序完成七项并留证：
   ① resources/ 下无散落 assets 目录（贴 dir 输出）；
   ② CET-6 卷播放 + 拖动进度条到 50%；
   ③ CET-4 卷播放，且与 CET-6 同月同套时长不同；
   ④ 删掉第 ②/③ 步之外某个 CET-4 音频后重开该卷 → 显示「音频缺失」，不得播放 CET-6 同名文件；
   ⑤ 往 <userData>/assets/cet6/<月份>/ 放同名文件，不重启重开该卷 → 命中自定义文件；再删掉该文件 → 恢复内置音频（验证不缓存解析结果）；
   ⑥ 点「打开素材目录」→ 打开的是 userData 下目录，不是 asar；
   ⑦ 全程主进程 console 无「拒绝越权访问」，音频请求为 200/206 无 403。

断言写法（关键）：
- 不要用 includes('app.asar')，会被 app.asar.bak 之类路径骗过。
- 用 path.relative(realpathSync(root), realpathSync(resolved))，结果不以 '..' 开头即视为在根内；两侧都要 realpath，只解一侧会假失败。
- realpathSync 对不存在路径会抛，先 existsSync 再解。

交付：把七项结果填成 markdown 清单，附 [smoke] resolved= 的原始日志行，并给结论：可发布 / 不可发布（附阻断项）。
```
