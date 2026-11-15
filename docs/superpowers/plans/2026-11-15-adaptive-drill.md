# 自适应组卷（P2）实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 实现跨卷按错误标签抽题重练的「自适应组卷」功能，包含新数据库表迁移、确定性加权重排纯函数组卷算法、全套 IPC 链路与 DrillPage 独立听力作答页面。

**架构：** 
- 主进程通过迁移 0003 新增独立的 `drill_sessions` 与 `drill_answers` 表，不改变已有 `attempts` 表结构；
- 组卷逻辑采用纯函数算法与种子随机洗牌（保证可复现），通过 `DrillRepository` 聚合候选错题、题库数据与音频路径；
- 渲染层新增 `DrillConfigModal` 与独立 `DrillPage`，换题 remount Waveform 组件并按题音频起止时间控制播放，交卷后事务内更新 `wrong_book` 掌握度与错次。

**技术栈：** Electron 45 + React 19 + TypeScript 5.9 + better-sqlite3 13 + Drizzle ORM 0.45 + Tailwind CSS v4 + wavesurfer.js 8 + Vitest 5

**规格：** 严格按照用户需求说明、`CLAUDE.md` 分层规范及已有的数据库与音频协议设计执行。

---

## 全局约束

- 跨卷组卷不能复用 attempt，不改动 `attempts` 表，交卷后不触发整卷评分；
- 数据库操作严格在主进程执行，渲染进程一切走 IPC；音频走 `cet6-audio://` 自定义协议直读；
- 组卷下发的 `DrillItem` 铁律禁止包含 `answerLabel`；
- 组卷核心算法必须为纯函数，与数据库解耦，便于独立单测；
- 代码风格：无分号、单引号、printWidth 100，改动后通过 prettier 格式化；
- 门禁指标：`npm run typecheck` 零错误，`npm test` 全部通过。

## 审查重点（Review Focus）

1. **种子洗牌的确定性与复现性**：同一 `sessionId` 和相同输入候选列表必须产生严格一致的重排顺序，避免刷新后顺序跳变。
2. **掌握度条件自动放宽**：当指定掌握度（例如未掌握 `mastered: [0]`）的错题数少于请求的 `count` 时，必须安全自动放宽条件吸收其他已掌握错题，不得报错或返回空。
3. **标签空值与异常容错**：错题本中 `tags` 可能为 NULL、空字符串或非法 JSON，算法展开过滤与候选提取必须安全退化为空数组，绝不崩溃。
4. **音频起止毫秒与音频缺失降级**：题目可能没有 `audio_start_ms` 或试卷缺失音频资产，此时 `audioUrl` 为 null，卡片必须平滑降级为纯文本作答并展示明确标注，不得白屏。
5. **交卷事务原子性**：答对升 `mastered = min(2, mastered + 1)`，答错 `wrong_count + 1`、`mastered = 0`、`last_wrong_at = now`，必须与 `drill_sessions` 和 `drill_answers` 的写入在同一个 SQLite 事务中完成。

---

### 任务 1：数据库迁移与 Schema 定义（0003 迁移）

**文件：**
- 修改：`src/main/db/schema.ts`
- 创建：`src/main/db/migrations/0003_windy_drill.sql`
- 测试：`tests/drill.migration.test.ts`

- [ ] **步骤 1：编写 0003 迁移与 Schema 映射的测试用例**

在 `tests/drill.migration.test.ts` 中测试：创建临时 SQLite 库，运行迁移至 0003，验证 `drill_sessions` 与 `drill_answers` 表结构、外键级联与索引正常工作。

- [ ] **步骤 2：运行测试验证失败**

运行：`npm test tests/drill.migration.test.ts`
预期：FAIL，找不到迁移文件或表不存在。

- [ ] **步骤 3：在 `src/main/db/schema.ts` 中定义 `drillSessions` 与 `drillAnswers` 表并导出类型**

在 `src/main/db/schema.ts` 末尾添加：
- `drillSessions`：
  - `id`: text('id').primaryKey()
  - `filterJson`: text('filter_json').notNull()
  - `totalCount`: integer('total_count').notNull()
  - `correctCount`: integer('correct_count').notNull().default(0)
  - `startedAt`: text('started_at').notNull()
  - `finishedAt`: text('finished_at')
  - 索引：`idx_drill_sessions_started` on `startedAt`
- `drillAnswers`：
  - `id`: integer('id').primaryKey({ autoIncrement: true })
  - `sessionId`: text('session_id').notNull().references(() => drillSessions.id, { onDelete: 'cascade' })
  - `questionId`: integer('question_id').notNull().references(() => questions.id, { onDelete: 'cascade' })
  - `selectedLabel`: text('selected_label')
  - `isCorrect`: integer('is_correct')
  - `answeredAt`: text('answered_at').notNull()
  - 索引：`idx_drill_answers_session` on `sessionId`
- 导出类型：`DrillSession`, `NewDrillSession`, `DrillAnswer`, `NewDrillAnswer`。

- [ ] **步骤 4：创建 `src/main/db/migrations/0003_windy_drill.sql`**

编写标准 SQL 迁移脚本：创建两张表及相应外键约束与索引，包含 `--> statement-breakpoint` 分隔符。

- [ ] **步骤 5：运行测试验证通过**

运行：`npm test tests/drill.migration.test.ts`
预期：PASS。

---

### 任务 2：实现纯函数组卷与打乱算法（compose.service.ts）

**文件：**
- 创建：`src/main/services/drill/compose.service.ts`
- 测试：`tests/drill.compose.test.ts`

- [ ] **步骤 1：编写组卷核心算法单元测试**

覆盖：
1. 标签过滤：支持多标签输入，任一匹配即中；tags 为空或坏格式不报错；
2. Section 与 Type 过滤：匹配指定 section 或题型；
3. 排序规则：mastered 升序（0 < 1 < 2）优先，同 mastered 按 wrongCount 降序，再同按 lastWrongAt 降序；同分用 questionId 保底稳定；
4. 加权重排与确定性随机：前 3 名固定位置，第 4 名及以后根据 sessionId 种子随机打乱；相同 sessionId 输出完全一致，不同 sessionId 产生不同随机序列；
5. 候选不足自动放宽：当初始掌握度候选少于 count 时，自动放宽掌握度限制，依然不足时返回全部实际候选，不报错。

- [ ] **步骤 2：运行测试验证失败**

运行：`npm test tests/drill.compose.test.ts`
预期：FAIL，找不到模块。

- [ ] **步骤 3：实现 `src/main/services/drill/compose.service.ts`**

实现：
- 导出类型 `DrillFilter` 与 `CandidateItem`；
- 实现轻量确定性伪随机数生成器（如 32-bit xorshift 或 mulberry32 算法，基于 `hashString(sessionId)` 作为种子）；
- 实现 Fisher-Yates shuffle 纯函数；
- 实现 `composeDrillQuestions(candidates: CandidateItem[], filter: DrillFilter, sessionId: string): CandidateItem[]`。

- [ ] **步骤 4：运行测试验证通过**

运行：`npm test tests/drill.compose.test.ts`
预期：PASS。

---

### 任务 3：实现 DrillRepository 与交卷事务

**文件：**
- 创建：`src/main/db/repositories/drill.repository.ts`
- 修改：`src/main/db/repositories/index.ts`（若有）
- 测试：`tests/drill.repository.test.ts`

- [ ] **步骤 1：编写仓储测试用例**

覆盖：
1. 从数据库读取候选错题列表 `getCandidates(filter)`；
2. 保存组卷会话 `saveSession(session)`；
3. 提交组卷 `submitSession(sessionId, answers)`：
   - 验证 `drill_answers` 写入与判分；
   - 验证 `drill_sessions` 的 `correct_count` 与 `finished_at` 更新；
   - 验证 `wrong_book` 掌握度变化：答对题 `mastered = min(2, mastered + 1)`；答错题 `wrong_count + 1`、`mastered = 0`、`last_wrong_at = now`；
4. 查询历史记录 `listHistory(limit)` 最近 20 条。

- [ ] **步骤 2：运行测试验证失败**

运行：`npm test tests/drill.repository.test.ts`
预期：FAIL。

- [ ] **步骤 3：实现 `src/main/db/repositories/drill.repository.ts`**

实现：
- `getCandidates(filter: DrillFilter)`：关联 `wrong_book`、`questions`、`papers`、`audio_assets`，提取候选及必要题干选项；
- `getQuestionDetails(questionIds: number[])`：提取题目详细选项与音频路径；
- `submitSession(...)`：在 `db.transaction` 内原子更新 `drill_sessions`、`drill_answers` 与 `wrong_book`；
- `listHistory(limit: number)`：倒序查询最近会话。

- [ ] **步骤 4：运行测试验证通过**

运行：`npm test tests/drill.repository.test.ts`
预期：PASS。

---

### 任务 4：定义共享契约与实现 IPC 及 Preload

**文件：**
- 修改：`src/shared/ipc-channels.ts`
- 修改：`src/shared/types/domain.ts`
- 创建：`src/main/ipc/drill.ipc.ts`
- 修改：`src/main/ipc/index.ts`
- 修改：`src/preload/index.ts`
- 修改：`src/preload/index.d.ts`

- [ ] **步骤 1：在 `ipc-channels.ts` 中登记通道常量**

添加：
- `DRILL_COMPOSE: 'drill:compose'`
- `DRILL_SUBMIT: 'drill:submit'`
- `DRILL_HISTORY: 'drill:history'`

- [ ] **步骤 2：在 `src/shared/types/domain.ts` 中定义类型**

定义：
- `DrillFilter`
- `DrillItem`（包含 `questionId, paperId, section, qNo, type, stem, options, audioUrl, audioStartMs, audioEndMs, paperTitle, tags, mastered`，严禁 `answerLabel`）
- `DrillComposeResult`
- `DrillSubmitPayload`
- `DrillSubmitResult`
- `DrillHistoryItem`

- [ ] **步骤 3：实现 `src/main/ipc/drill.ipc.ts` 并注册**

使用 zod 校验参数，包裹 `guard`，组装 `buildAudioUrl` 生成音频 URL，若无音频资产则返回 `audioUrl: null`。并在 `src/main/ipc/index.ts` 中调用 `registerDrillIpc()`。

- [ ] **步骤 4：在 `preload/index.ts` 及 `preload/index.d.ts` 暴露 API**

在 `window.api.drill` 暴露 `compose`、`submit`、`history`。

- [ ] **步骤 5：运行类型检查验证契约**

运行：`npm run typecheck`
预期：PASS。

---

### 任务 5：渲染层——组卷配置面板（DrillConfigModal）与错题本入口

**文件：**
- 创建：`src/renderer/src/components/wrongbook/DrillConfigModal.tsx`
- 修改：`src/renderer/src/pages/WrongBookPage.tsx`
- 修改：`src/renderer/src/App.tsx`

- [ ] **步骤 1：实现 `DrillConfigModal.tsx`**

功能：
- 接收 `isOpen`, `onClose`, `availableTags`, `onStartDrill(filter)`；
- 标签多选（从传入的标签列表去重展示，支持点选切换与清空）；
- Section 多选（A、B、C，默认全部勾选）；
- 题量单选（5 / 10 / 15 / 20 题，默认 10）；
- 开始组卷按钮与取消按钮。

- [ ] **步骤 2：在 `WrongBookPage.tsx` 顶部集成入口与聚合标签**

- 聚合错题列表中的所有 `tags`（去重排序）；
- 顶部右侧新增「自适应组卷」按钮（Button variant="primary" 或 secondary）；
- 点击打开弹窗，点击开始组卷时调用 `window.api.drill.compose`；
- 0 题提示：「当前筛选没有可练的错题，试试放宽条件」；
- 组卷成功后通过回调触发进入 `DrillPage`。

- [ ] **步骤 3：验证界面逻辑与类型**

运行：`npm run typecheck:web`
预期：PASS。

---

### 任务 6：渲染层——独立答题页面（DrillPage.tsx）

**文件：**
- 创建：`src/renderer/src/pages/DrillPage.tsx`
- 修改：`src/renderer/src/App.tsx`

- [ ] **步骤 1：实现 `DrillPage.tsx` 作答模式**

- 顶部栏：返回/放弃退出按钮（放弃直接回到错题本，不落库）、进度指示「第 N/M 题」；
- 波形音频区域：
  - 若 `item.audioUrl` 存在：挂载 `<Waveform key={item.questionId} url={item.audioUrl} ... />`；
  - 在 `onReady` 时自动 `playerEngine.seekTo(item.audioStartMs)`；
  - 监听时间更新，当时间到达 `item.audioEndMs` 时自动 `playerEngine.pause()`；
  - 若无音频，展示降级提示卡片：「本题音频缺失，已降级为纯文本作答」；
- 题目卡片：
  - 复用卡片展示结构（卷名、Section 徽标、题型、标签、题干、A/B/C/D 选项）；
  - 绑定键盘快捷键 A/B/C/D 选择，← / → 翻题；
- 底部操作栏：上一题、下一题（最后一题为「交卷」）。

- [ ] **步骤 2：实现 `DrillPage.tsx` 交卷结算态**

- 点「交卷」时调用 `window.api.drill.submit`；
- 展示总成绩（对/总数、正确率百分比）；
- 逐题列表展示：每题对错状态、用户选择、正确答案；
- 操作按钮：「再练一次」（重新用同一配置组卷）与「返回错题本」。

- [ ] **步骤 3：在 `App.tsx` 中接入 `DrillPage` 页面状态与切换**

在 `App.tsx` 中支持 `activeDrill` 状态，当处于组卷练习时展示 `DrillPage`。

---

### 任务 7：全局格式化、类型检查与全量测试验证

- [ ] **步骤 1：代码格式化**

运行：`npx prettier --write "src/**/*.{ts,tsx}" "tests/**/*.{ts,tsx}"`

- [ ] **步骤 2：完整运行测试套件**

运行：`npm test`
预期：所有现有测试与新增的组卷测试全部通过（100% 绿灯）。

- [ ] **步骤 3：完整运行 TypeScript 类型检查**

运行：`npm run typecheck`
预期：node 与 web 两份 tsconfig 均无任何报错。
