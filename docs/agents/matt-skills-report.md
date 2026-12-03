# 本地 Matt 相关 Skills 分析报告

## 1. 报告范围

本报告分析 `C:\Users\ADMIN\.agents\skills` 中属于 Matt Pocock 工程工作流的 skills，以及与这套流程直接配合的辅助 skills。

这些 skills 共同组成一套从需求到交付的工程流程：

```text
想法
  ↓
/grill-with-docs
  ↓
/to-spec
  ↓
/to-tickets
  ↓
/implement 或 /implement-spec
  ↓
/tdd
  ↓
/code-review
  ↓
/pr
  ↓
/retro
```

特殊入口：

```text
Bug / 性能问题       → /diagnosing-bugs
外部 Issue / PR      → /triage
大型且方向不清的项目 → /wayfinder
架构维护             → /improve-codebase-architecture
```

## 2. 当前仓库配置

当前 Mini Form 已经完成工程 skills 的基础配置：

- Issue Tracker：本地 Markdown
- Spec：`.scratch/<feature-slug>/spec.md`
- Tickets：`.scratch/<feature-slug>/issues/NN-<slug>.md`
- Triage 标签：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`
- Domain：单上下文
- Glossary：根目录 `GLOSSARY.md`，目前尚未创建
- ADR：`docs/adr/`，目前尚未创建

相关配置文件：

- `AGENTS.md`
- `docs/agents/issue-tracker.md`
- `docs/agents/domain.md`
- `docs/agents/triage-labels.md`

## 3. Skills 逐项说明

### 3.1 路由和初始化

#### `ask-matt`

**用途：** 整套 skills 的路由器。用户不确定下一步使用哪个 skill 时使用。

**常见场景：**

- “我有一个新功能，不知道先做什么。”
- “这个问题适合哪个 skill？”
- “我想从需求一直做到交付。”

**推荐关系：**

| 情况 | Skill |
|---|---|
| 新想法，需要澄清 | `/grill-with-docs` |
| 需求明确，形成规格 | `/to-spec` |
| 拆分实现任务 | `/to-tickets` |
| 单个任务实现 | `/implement` |
| 整个规格自动编排 | `/implement-spec` |
| 难复现 Bug | `/diagnosing-bugs` |
| 外部 Issue 或 PR | `/triage` |
| 大型模糊项目 | `/wayfinder` |
| 架构改进 | `/improve-codebase-architecture` |
| 开发复盘 | `/retro` |

#### `setup-matt-pocock-skills`

**用途：** 初始化仓库级配置，让其他工程 skills 知道：

- Issue 存在哪里；
- 使用哪些 triage 标签；
- Glossary 和 ADR 存在哪里。

**当前仓库：** 已配置完成，通常不需要重复运行。只有切换 Issue Tracker、重新生成配置或调整目录结构时才需要使用。

---

### 3.2 需求澄清和领域建模

#### `grilling`

**用途：** 通过多轮、有推荐答案的问题，把模糊想法变成明确决策。

**工作方式：**

1. 找出当前可以回答的问题；
2. 给出推荐答案；
3. 一次询问同一层级的问题；
4. 根据答案展开下一层；
5. 直到没有未解决的重要决策。

**适合：** 新功能设计、方案评审、产品规则澄清。

#### `grill-with-docs`

**用途：** 项目内的需求澄清入口，同时调用 `grilling` 和 `domain-modeling`。

**适合：**

- 新功能设计；
- 业务概念不清；
- 术语重叠；
- 需要保存设计决策。

**可能产物：** `GLOSSARY.md` 和 `docs/adr/*.md`。

#### `domain-modeling`

**用途：** 建立和维护项目的领域模型。

**主要工作：**

- 精确命名业务概念；
- 发现术语冲突和重载；
- 用具体场景验证概念边界；
- 对照代码检查业务描述是否真实；
- 必要时更新 Glossary 或 ADR。

**ADR 条件：** 决策难以反转、没有上下文会令人困惑，并且存在真实方案权衡时才建议写 ADR。

#### `loop-me`

**用途：** 设计用户反复执行的工作流，并保存到 `workflows/*.md`。

**核心概念：**

- Trigger：触发事件或计划；
- Checkpoint：人工确认点；
- Push right：尽量延迟人工介入；
- Brief：给人的简短决策摘要。

**适合：** 每日重复任务、Issue 自动处理、批量内容处理等工作流。

---

### 3.3 规格和任务拆分

#### `to-spec`

**用途：** 把已经讨论清楚的内容整理成规格，并发布到当前 Issue Tracker。

**不会做：** 不重新采访用户，而是综合当前对话、代码库、Glossary、ADR 和原型结果。

**规格内容：**

- Problem Statement；
- Solution；
- User Stories；
- Implementation Decisions；
- Testing Decisions；
- Out of Scope；
- Further Notes。

**当前仓库产物：** `.scratch/<feature-slug>/spec.md`。

#### `to-tickets`

**用途：** 把规格拆成可独立完成的实现 Ticket。

**Ticket 原则：**

- 每个 Ticket 是完整的垂直切片；
- 能独立演示或验证；
- 能在一个新上下文中完成；
- 明确声明阻塞关系。

**适合：** “请把这个 spec 拆成可执行任务。”

**关键概念：** `Blocked by`。只有依赖任务完成后，后续 Ticket 才进入可执行 frontier。

---

### 3.4 实现和测试

#### `implement`

**用途：** 实现一个具体的规格或 Ticket。

**流程：**

- 读取规格或 Ticket；
- 尽可能使用 TDD；
- 定期运行类型检查和单文件测试；
- 最后运行完整测试；
- 使用 `code-review`；
- 提交当前分支。

**适合：** 小功能、独立 Ticket、边界明确的工作。

#### `implement-spec`

**用途：** 实现整个 spec 下的全部 Tickets。

**主要机制：**

- 创建 integration branch；
- 每个 Ticket 使用新的 Agent、worktree 和分支；
- 没有阻塞关系的 Ticket 可以并行；
- 完成后合并到 integration branch；
- 全部完成后统一 Review；
- 清理 worktree。

**适合：** 已经有完整 spec 和任务图的中大型功能。

#### `tdd`

**用途：** 测试驱动开发。

**循环：**

```text
Red → Green → Refactor
```

规则：

1. 先写失败测试；
2. 只写足够让测试通过的代码；
3. 一次推进一个行为；
4. 测试公开行为，不测试内部实现；
5. 测试应该从约定的 seam 进入。

**适合：** 需要稳定行为、回归保护或用户要求 test-first 的功能。

---

### 3.5 Review 和交付

#### `code-review`

**用途：** 对固定基点之后的变更做双轴 Review：

1. Standards：是否符合项目编码规范；
2. Spec：是否符合原始规格。

**检查内容：** 命名、重复代码、Feature Envy、Data Clumps、Primitive Obsession、Shotgun Surgery、Divergent Change、Speculative Generality 等。

**调用示例：**

```text
/code-review main
/code-review HEAD~3
```

**价值：** 代码可能符合规范但实现错需求，也可能实现正确但违反项目规范，因此两个轴要分开报告。

#### `pr`

**用途：** 编写 Pull Request 正文。

**结构：**

- Summary：最小的结构图、调用树、组件树或 Diff；
- Evidence：Before / After 证据；
- Merge Danger：单向门或双向门，以及影响范围。

适合在实现和 Review 完成后生成 PR body。

#### `retro`

**用途：** 复盘一次编码会话，改进 Agent 的工作环境，而不是修改业务代码。

**寻找的问题：**

- 文件导航困难；
- 缺少自动检查；
- 编码规范缺失；
- `AGENTS.md` 信息过多；
- 工具调用浪费；
- 无效指令；
- Agent 缺少必要信息。

**适合：** 完成一个功能、修复一个复杂 Bug 或一次工作过程明显绕路后使用。

---

### 3.6 Bug、Issue 和大型项目入口

#### `diagnosing-bugs`

**用途：** 处理难复现、间歇性、性能退化或原因不明显的 Bug。

**强制顺序：**

```text
建立可复现反馈循环
  ↓
确认问题真实存在
  ↓
缩小复现范围
  ↓
列出 3～5 个可证伪假设
  ↓
逐个验证
  ↓
先写回归测试
  ↓
修复并清理调试代码
```

反馈循环可以是失败测试、HTTP 脚本、CLI、浏览器脚本、请求回放、fuzz、git bisect 或性能测量。

**适合：**

- “这个 Bug 很难复现。”
- “页面偶尔白屏。”
- “操作有时丢图片。”
- “最近性能变慢了。”

#### `triage`

**用途：** 处理外部 Issue 和 PR，并将其推进到明确状态。

**分类角色：** `bug`、`enhancement`。

**状态角色：**

- `needs-triage`；
- `needs-info`；
- `ready-for-agent`；
- `ready-for-human`；
- `wontfix`。

**流程：**

1. 读取完整 Issue 或 PR；
2. 检查是否已经实现；
3. 检查历史拒绝记录；
4. 给出分类和状态建议；
5. 验证 Bug 或 PR 的描述；
6. 必要时补充需求；
7. 更新状态并写 Agent Brief。

**当前仓库：** 处理 `.scratch/` 中的本地 Markdown 工作项，不使用 GitHub 命令。

#### `wayfinder`

**用途：** 处理非常大型、模糊、跨多个会话的项目。

它创建的是“决策地图”，不是直接实现代码。

**决策 Ticket 类型：**

| 类型 | 作用 |
|---|---|
| `research` | 研究官方文档、API 或源码 |
| `prototype` | 用原型验证行为或 UI |
| `grilling` | 与用户讨论决策 |
| `task` | 执行一个能解锁后续决策的任务 |

**和 `to-tickets` 的区别：**

| Skill | Ticket 解决的问题 |
|---|---|
| `/wayfinder` | 应该怎么做 |
| `/to-tickets` | 具体要做哪些实现工作 |

地图清晰后，通常回到 `/to-spec`、`/to-tickets` 和 `/implement-spec`。

---

### 3.7 架构和模块设计

#### `codebase-design`

**用途：** 提供设计深模块的统一词汇和原则。

核心概念：

| 术语 | 含义 |
|---|---|
| Module | 有接口和实现的模块 |
| Interface | 调用者必须知道的全部信息 |
| Implementation | 模块内部实现 |
| Depth | 接口提供的能力深度 |
| Seam | 可以替换行为的位置 |
| Adapter | 在 seam 上满足接口的具体实现 |
| Leverage | 调用者获得的复用价值 |
| Locality | 维护者获得的修改集中度 |

**关键原则：**

- 小接口隐藏大量实现；
- 接受依赖，不在内部创建依赖；
- 返回结果，减少隐藏副作用；
- 测试应该经过接口；
- 两个 Adapter 才足以说明一个 seam 可能真实存在。

#### `improve-codebase-architecture`

**用途：** 扫描代码库并找出可以“加深模块”的架构机会。

**流程：**

1. 从提交历史寻找热点；
2. 读取 Glossary 和 ADR；
3. 探索模块之间的摩擦；
4. 生成临时 HTML 报告；
5. 让用户选择候选；
6. 对候选进行 grilling；
7. 必要时更新 Glossary 或 ADR。

**关注问题：**

- 模块接口是否和实现一样复杂；
- 是否需要在许多文件之间跳转；
- 是否存在测试专用函数但真实 Bug 藏在调用关系中；
- 模块是否泄漏太多内部结构；
- 是否很难通过公开接口测试。

---

### 3.8 独立辅助 Skills

#### `prototype`

用一次性原型回答一个具体问题：状态模型是否合理，或 UI 应该怎样表现。

原则：明确标记、容易运行、不默认持久化、不追求生产级错误处理、展示状态、验证后把结论带回正式代码。

#### `research`

把外部资料调查交给后台 Agent，要求使用官方文档、源码、标准和第一方 API，并将带引用的结果写入 Markdown 文件。

适合研究 API、库、协议和官方行为。

#### `to-questionnaire`

当答案掌握在其他人手中时，生成问卷，而不是继续猜测。

适合产品、客户、设计和运维信息收集。

#### `wizard`

生成交互式脚本，引导人完成 Agent 无法代替的操作，例如配置第三方服务、API Key、CI Secret 或手工切换。

#### `handoff`

将当前上下文整理成临时目录中的交接文档，供新 Agent、同事或新会话继续工作。会包含建议使用的 skills，并自动避开敏感信息。

#### `grill-me`

`grilling` 的无状态版本。没有项目工作目录或不想写 Glossary 时使用。当前仓库一般优先使用 `/grill-with-docs`。

#### `wait-what`

前面的解释没有被理解时，重新用更清楚的语言解释，并尽量使用项目 Glossary 中的术语。

#### `teach`

通过多个会话教授一个概念或技能，并在工作目录中保存学习状态。

#### `writing-for-agents`

编写 Agent 会读取的 `SKILL.md`、`AGENTS.md`、`CLAUDE.md` 和其他规则文档。关注文档导航、上下文成本和指令可执行性。

## 4. 推荐使用流程

### 新功能

```text
/grill-with-docs
/to-spec
/to-tickets
/implement 或 /implement-spec
/code-review
/pr
/retro
```

### 难复现 Bug

```text
/diagnosing-bugs
```

简单 Bug 可以直接实现，但复杂 Bug 应先建立可复现的反馈循环。

### 外部 Issue

```text
/triage
```

确认需求充分后，再进入 `/to-spec`、`/to-tickets` 和 `/implement`。

### 大型模糊项目

```text
/wayfinder
/to-spec
/to-tickets
/implement-spec
```

### 架构维护

```text
/improve-codebase-architecture
```

选择候选后，再通过 `/grilling`、`/domain-modeling` 和 `/codebase-design` 明确接口、seam 和测试方式。

### UI 功能

```text
/prototype
/ui-styling 或相关 UI skill
/to-spec
/to-tickets
/implement
```

## 5. 最重要的使用原则

1. 需求模糊时先使用 `/grill-with-docs`，不要直接实现。
2. `/to-tickets` 生成的是完整垂直切片，不是单纯的前端、后端、数据库分层任务。
3. 难复现 Bug 必须先建立能稳定变红的反馈循环。
4. `GLOSSARY.md` 只记录领域概念，不记录临时实现细节。
5. 只有难反转、令人意外且存在真实权衡的决定才记录 ADR。
6. `code-review` 要分开检查规范和规格，不要用一个维度掩盖另一个维度。
7. 当前项目使用本地 `.scratch/` tracker，不要默认调用 GitHub Issue 命令。

## 6. 快速索引

| 目标 | Skill |
|---|---|
| 不知道该用什么 | `/ask-matt` |
| 初始化工程配置 | `/setup-matt-pocock-skills` |
| 澄清设计 | `/grilling` 或 `/grill-with-docs` |
| 整理领域术语 | `/domain-modeling` |
| 设计重复工作流 | `/loop-me` |
| 写规格 | `/to-spec` |
| 拆实现任务 | `/to-tickets` |
| 实现一个任务 | `/implement` |
| 实现整个规格 | `/implement-spec` |
| 测试驱动开发 | `/tdd` |
| Review 代码 | `/code-review` |
| 写 PR 正文 | `/pr` |
| 复盘编码过程 | `/retro` |
| 诊断复杂 Bug | `/diagnosing-bugs` |
| 分流 Issue 或 PR | `/triage` |
| 规划大型模糊项目 | `/wayfinder` |
| 设计深模块 | `/codebase-design` |
| 扫描架构问题 | `/improve-codebase-architecture` |
| 验证 UI 或状态模型 | `/prototype` |
| 调查官方资料 | `/research` |
| 收集他人信息 | `/to-questionnaire` |
| 引导人工操作 | `/wizard` |
| 交接上下文 | `/handoff` |
| 重新解释 | `/wait-what` |
| 学习概念 | `/teach` |
| 编写 Agent 文档 | `/writing-for-agents` |
