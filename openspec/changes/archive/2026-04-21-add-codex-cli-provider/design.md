## Context

Ralph 是本项目的核心迭代引擎（`src/lib/ralph-runner.ts`），通过在循环里反复 spawn 一个 Agent CLI 子进程来逐步完成 `prd.json` 里声明的 user stories。当前实现把"调用 Claude CLI"与"解析 Claude JSONL 事件"两件事耦合在 runner 里：

- `spawn("claude", [...])` 命令名硬编码（第 177 行）
- CLI 参数 `--output-format stream-json --verbose --include-partial-messages --dangerously-skip-permissions` 是 Claude 专属
- 事件解析代码直接判定 `type === "stream_event" | "user" | "result"`（第 241-267 行），并向 UI 回调 emit 三种合成事件（`stream_event` / `tool_result_event` / `ralph_result`）

我们希望用户能按项目选择底层 CLI（现阶段 Claude 或 OpenAI Codex），将来也能以最小成本接入第三个 CLI。OpenAI Codex CLI 的事件 schema 与 Claude 完全不同（`thread.started` / `turn.started` / `turn.completed` / `item.started` / `item.completed` 等），没有 partial text 流式 delta，命令行参数也另成体系，因此需要一层 provider 抽象把差异隔离。

**相关外部文档**（2026-04 核对）：
- Codex `--json` 输出 schema：https://developers.openai.com/codex/noninteractive
- Codex CLI 参数：https://developers.openai.com/codex/cli/reference

## Goals / Non-Goals

**Goals:**
- 把"选择哪个 CLI"从项目配置驱动，而非 runner 代码驱动
- 提供稳定的 `CliProvider` 接口，新增第三个 provider 时 runner 无改动
- 两个 provider 对 UI 发出**同一套** `RalphEvent` 事件模型，前端无需分支判断
- 默认行为（Claude）行为 100% 等价现状，不引入兼容性回归
- Codex 模式下的已知能力降级（无 token 级流式）在 UI 上有清晰的降级体验，不是"没反应"

**Non-Goals:**
- 不实现 Codex 的 session 续跑（`codex exec resume`）——ralph 当前每轮独立调用，保持一致
- 不改造前端对 `RalphEvent` 的消费入口以外的组件
- 不引入 Gemini CLI、Cursor CLI 或其他 provider（接口设计预留，但本次不交付）
- 不改 `RALPH_PROMPT` 字符串内容（prompt 与 CLI 解耦）
- 不引入后端单测框架的大改造——只以最轻方式（vitest 或 `node --test`）覆盖 provider 的纯函数逻辑

## Decisions

### 决策 1：统一事件模型 `RalphEvent`（block-oriented）

**选择**：以 Claude 的 content-block 模型作为 lingua franca，定义一个 block-oriented discriminated union：

```ts
// 块初始化形态（对应 stream-parser 的 ChatBlock 创建时的种子）
export type BlockInit =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };

// 块增量 delta（对应 Claude content_block_delta.delta）
export type BlockDelta =
  | { type: 'text_delta'; text: string }
  | { type: 'thinking_delta'; thinking: string }
  | { type: 'input_json_delta'; partial_json: string };

// tool_result 的 content 支持字符串或富内容数组（兼容 Claude `type:"user"` 的数组形态）
export type ToolResultContent =
  | string
  | Array<{ type: 'text'; text: string } | Record<string, unknown>>;

export type RalphEvent =
  | { kind: 'block_start'; index: number; block: BlockInit }
  | { kind: 'block_delta'; index: number; delta: BlockDelta }
  | { kind: 'block_stop'; index: number }
  | { kind: 'tool_result'; toolUseId: string; content: ToolResultContent; isError: boolean }
  | { kind: 'message_start' }
  | { kind: 'result'; success: boolean; error?: string; usage?: Record<string, number> }
  | { kind: 'raw'; provider: 'claude' | 'codex'; payload: Record<string, unknown> };
```

**理由**：
- 与现有 `stream-parser.ts` 的 ChatBlock / parseStreamEvent 模型**直接同构**：Claude provider 几乎零损失地重播，UI 侧 pulse 动画、thinking 块、tool input 流式等既有能力不回归
- Codex 的粗粒度输出可以**以合成 block 事件的方式**映射到这个模型（见决策 6）：`item.started` → `block_start`，`item.completed` agent_message → `block_start + block_delta + block_stop` 三连
- `block_start.index` + `message_start` 语义与 Claude 原生 `content_block_start.index` / `message_start` 一致，可直接喂给既有 `parseStreamEvent(blocks, ..., messageOffset)`
- `raw` 兜底：provider 识别不了或不需要上屏的事件（Claude `message_delta` usage 片段、Codex `thread.started` / `reasoning` / `plan_update` 等）原样透传，UI 可选择显示调试信息
- `kind` 字段使用而非 `type`，避免与 Claude/Codex 原生 `type` 字段冲突、便于日志排查

**拒绝的替代方案**：
- **方案 A：扁平化 `text_delta` / `tool_use` / `tool_result` / `result`**（本 change 初稿）— 丢失 thinking 块、tool input 流式、block 完成信号，M1 会导致 UI 回归，已被本次 review 驳回
- **方案 B：对 UI 保持现有 `stream_event` / `tool_result_event` / `ralph_result` 协议** — 会让 Codex provider 被迫反向构造 Claude envelope，长期可维护性差
- **方案 C：裸转发原生 JSON，UI 内分支处理** — 把 CLI 耦合下推到前端，违反本次抽象初衷

### 决策 2：`CliProvider` 接口形态

**选择**：

```ts
export interface CliRunOpts {
  cwd: string;
  skipPermissions: boolean;
}

export interface CliProvider {
  readonly name: 'claude' | 'codex';
  readonly binary: string;
  buildArgs(prompt: string, opts: CliRunOpts): string[];
  buildSpawnOptions(opts: CliRunOpts): import('node:child_process').SpawnOptions;
  parseLine(line: string): RalphEvent | null;
  isTurnEnd(event: RalphEvent): 'success' | 'error' | null;
}
```

**理由**：
- `parseLine` 返回 `null` 表示忽略该行（空行、无法解析、无关事件），runner 无需处理 provider 内部过滤
- `buildSpawnOptions` 独立出来是因为 Codex 可通过 `--cd` 显式传 cwd，而 Claude 依赖 spawn 的 `cwd` 选项——两者由 provider 自己决定
- `isTurnEnd` 把"一轮结束"的判定权下放给 provider，runner 只等这个信号来触发进度回写

**拒绝的替代方案**：
- **方案 A：让 provider 持有整个 spawn 生命周期** — 会让 `stop()`、kill process group 等进程控制逻辑在两个 provider 里重复
- **方案 B：传入 stream 对象由 provider 内部按 chunk 消费** — 更灵活但过度工程；两个 CLI 都走行缓冲 JSONL，逐行 parse 已够

### 决策 3：配置选择 CLI 的位置

**选择**：在 `scripts/ralph/prd.json` 顶层加 `cli: "claude" | "codex"`，默认 `claude`。`ProcessManager.start()` 读取 prd.json 并 new 对应 provider，注入给 `RalphRunner` 构造函数。

**理由**：
- prd.json 本身已是 project-per-project 配置，自然承载"这个项目用哪个 CLI"
- Codex / Claude 在 user story 的描述风格上可能存在偏差（Codex 对 shell 指令更敏感，Claude 对 task 描述更敏感），未来甚至可以按项目写不同 prompt——配置放 prd.json 是未来演进的自然位置
- 不引入新的 config 文件，降低复杂度

**拒绝的替代方案**：
- **方案 A：环境变量 `RALPH_CLI=codex`** — 全局唯一，无法按项目区分，不适合 dashboard 多项目场景
- **方案 B：新增 `scripts/ralph/config.json`** — 引入第三份配置文件，无收益

### 决策 4：Codex 的 partial text 降级

**选择**：Codex 不产生 token 级流式 delta。`CodexProvider` 在收到 `item.completed` 的 `agent_message` 时合成 `block_start { type:'text', text:'' }` + `block_delta { type:'text_delta', text: 整段 }` + `block_stop` 三个事件，UI 走与 Claude 同一条消费路径。不模拟按标点切片的伪流式。

**理由**：官方 Codex `--json` 明确表明 `item.completed` 带完整 `text`，没有增量事件。假装流式（按标点切片）属于治标——切片节奏不真实，反而误导用户。合成完整的 start/delta/stop 三元组可以复用 Claude 的块渲染路径（pulse 动画在 delta 到达瞬间就会 complete，视觉上是整段瞬时出现）。

**权衡**：Codex 模式下 agent 的"思考过程"在 UI 上是一段一段跳出来（turn 结束点才可见），而不是打字机效果。前端已有 loading spinner，体验可接受。

### 决策 5：Codex 默认附加参数

**选择**：CodexProvider.buildArgs 在 `skipPermissions=true` 时一律附加：
- `--dangerously-bypass-approvals-and-sandbox`（等价 `--yolo`）
- `--skip-git-repo-check`（ralph 场景允许非 git 目录）
- `--json`（事件流）

`--cd <projectPath>` 由 `buildSpawnOptions` 通过 spawn 的 `cwd` 直接传，不再冗余加 `--cd` 参数（保持与 Claude 对齐）。

**权衡**：`--yolo` 需要用户知情——这是 Ralph 本就要求的（Claude 侧也是 `--dangerously-skip-permissions`），在 UI 上的启动按钮附近要给出安全提示。

### 决策 6：事件映射细节（block-oriented）

**Claude 原生 → RalphEvent**（几乎直通；`ClaudeProvider` 基本只做解包）

| Claude JSON 外层 | 内部条件 | 产出的 RalphEvent |
|---|---|---|
| `type: "stream_event"` | `event.type = "message_start"` | `{ kind: 'message_start' }` |
| `type: "stream_event"` | `event.type = "content_block_start"` | `{ kind: 'block_start', index: event.index, block: event.content_block-形态 }` |
| `type: "stream_event"` | `event.type = "content_block_delta"` | `{ kind: 'block_delta', index: event.index, delta: event.delta }` |
| `type: "stream_event"` | `event.type = "content_block_stop"` | `{ kind: 'block_stop', index: event.index }` |
| `type: "stream_event"` | 其他 `event.type`（`message_delta` / `message_stop` / ping 等） | `{ kind: 'raw', provider: 'claude', payload: event }` |
| `type: "user"` | 对 `message.content` 中每个 `tool_result` block | `{ kind: 'tool_result', toolUseId, content, isError }`（可能产出多条） |
| `type: "result"` | `is_error ?? false == false` | `{ kind: 'result', success: true, usage }` |
| `type: "result"` | `is_error === true` | `{ kind: 'result', success: false, error }` |
| 其他顶层 type | — | `{ kind: 'raw', provider: 'claude', payload: 原始 JSON }` |

**Codex 原生 → RalphEvent**（合成 block 事件；`CodexProvider` 维护内部状态）

| Codex JSON | 同步的内部状态 | 产出的 RalphEvent（可能多条） |
|---|---|---|
| `type: "thread.started"` | — | `raw` |
| `type: "turn.started"` | — | `raw` |
| `type: "item.started"`，item.type = `command_execution` | 分配 index N；`itemId → N` 记录为 `tool_use-command` | `block_start { N, { type:'tool_use', id: item.id, name:'shell', input:{ command: item.command } } }` |
| `type: "item.started"`，item.type = `mcp_tool_call` | 分配 index N；记录 `tool_use-mcp` | `block_start { N, { type:'tool_use', id: item.id, name: item.name, input: item.arguments ?? {} } }` |
| `type: "item.completed"`，item.type = `command_execution` | 查 N；释放 | `block_stop { N }` + `tool_result { toolUseId: item.id, content: item.output ?? '', isError: item.status !== 'success' }` |
| `type: "item.completed"`，item.type = `mcp_tool_call` | 查 N；释放 | `block_stop { N }` + `tool_result { toolUseId: item.id, content: item.result ?? '', isError: item.status !== 'success' }` |
| `type: "item.completed"`，item.type = `agent_message` | 分配 index N | `block_start { N, { type:'text', text:'' } }` + `block_delta { N, { type:'text_delta', text: item.text } }` + `block_stop { N }` |
| `type: "item.completed"`，item.type = `file_change` / `plan_update` / `web_search` | — | `raw` |
| `type: "turn.completed"` | — | `result { success: true, usage }` |
| `type: "turn.failed"` | — | `result { success: false, error }` |
| `type: "error"` | — | `result { success: false, error }` |
| 其他 | — | `raw` |

**`item.started` 必须记住 item.id → 块索引** 以便在 `item.completed` 时发出正确的 `block_stop.index`。该状态放在 `CodexProvider` 实例上，一次 `codex exec` 对应一个 provider 实例（由 `ProcessManager` 在每次 `start()` 时 `new CodexProvider()`）。

**Codex 的 `reasoning` item** 当前归为 `raw`（UI 不特殊渲染）。未来若要专门展示 Codex 推理链，可在 `BlockInit` 扩展一个 `type:'thinking'` 的映射——无接口 breaking change。

### 决策 7：路径校验的行为

**选择**：`/api/validate-path` 接收 `projectPath`，读取其 `scripts/ralph/prd.json` 的 `cli` 字段，按此 `which <binary>`。若 prd.json 不存在或无 `cli` 字段，回退到 `claude`（保持现状）。

**理由**：校验当前选择的 CLI 而不是两个都查——查不到 codex 却用户选 claude 没必要报错。

## Risks / Trade-offs

| 风险 | 缓解 |
|---|---|
| UI 现有逻辑依赖 `stream_event` / `tool_result_event` / `ralph_result` 事件名，改为 `RalphEvent` 后前端要同步改 | 在 tasks.md 中把"前端事件适配"作为必做项；改造前扫描前端对这些事件名的引用清单；改造后启动 dev server 人工验证 golden path（豁免 TDD 但不豁免人工验证） |
| Codex 的 partial text 缺失导致 agent 长时间"沉默"被误判为卡死 | UI 侧在 Codex 模式下展示 "Agent thinking..." loading 态；turn.started 事件转 `raw` 透传给前端用于驱动 loading 态 |
| `--yolo` 在非隔离环境运行可能导致破坏性命令执行 | 文档明示、UI 启动前提示；与现状（Claude `--dangerously-skip-permissions`）安全等级一致，不新增额外风险 |
| Codex `item.started` 后未收到对应 `item.completed`（进程被 kill） | runner `stop()` 时强制 resolve `result {success: false, error: "stopped"}`；provider 不依赖状态机完整性发 `result` |
| prd.json 无 `cli` 字段的老项目在切 provider 时被"静默"默认 Claude，用户不知情 | UI 启动前明确显示"当前使用 CLI: claude (default)"；下拉支持显式切换 |
| Codex CLI 的 `--json` schema 未来演进字段名变化 | 在 `CodexProvider.parseLine` 保持防御性解析（`item?.type`、`event?.usage?.input_tokens`）；`raw` 兜底不会让未识别事件导致崩溃 |
| provider 层单测需要测试框架，项目目前无 vitest/jest | 用 Node 自带 `node:test` 最小落地（project 已经在 Node 22+ / TS 环境），覆盖 `buildArgs` / `parseLine` / `isTurnEnd` 三个纯函数；UI 层仍豁免自动化测试 |

## Migration Plan

本次变更对**存量项目**的 prd.json 完全向后兼容：未声明 `cli` 字段时默认 `"claude"`。迁移分两个里程碑，**必须作为一个整体合并**——不允许只合并 M1 而让 M2 悬空，原因见下。

1. **M1 — provider 抽象 + Claude provider + UI 消费改造**（行为等价，单 CLI）
   - 新增 `src/lib/cli-providers/` 与 `ClaudeProvider`，`RalphRunner` 改造为 provider 驱动，运行时回调的 `onStreamEvent(event: RalphEvent)` 签名落地
   - 前端 `TerminalOutput.tsx` / `stream-parser.ts` 同步切换到按 `RalphEvent.kind` 分支消费（替换旧的 `stream_event` / `tool_result_event` / `ralph_result` 判定）
   - 此阶段 merge 后系统仍只支持 Claude，且**外部可观察行为与现状 100% 等价**（partial text 流式、工具调用时间线、进度回调）
   - **为什么 UI 改造必须与 M1 同步而非独立 M3**：Codex provider 无法产生现有的 `stream_event` 外形事件（Codex 事件结构完全不同），要想在 M2 接入 Codex，UI 必须先具备按 `RalphEvent.kind` 消费的能力；如果把 UI 改造拖到 M2 后面，M2 会在 merge 的瞬间 UI 全黑

2. **M2 — Codex provider + 配置 + CLI 切换入口**
   - 新增 `CodexProvider`
   - `scripts/ralph/prd.json` 接受 `cli` 字段
   - `ProcessManager` 根据字段选择 provider
   - `/api/validate-path` 按所选 CLI 校验二进制
   - 前端项目页新增 CLI 下拉与 "Using CLI: ..." 显示，以及 Codex 模式下 "Agent thinking..." loading 态

**回滚策略**：
- M1 合并后若发现 Claude 行为回归，直接 revert 即可；因为 UI 与 runner 是同一 commit/PR 改造，不存在半步状态。
- M2 合并后若 Codex 出现问题，用户仍可把 prd.json 的 `cli` 字段改回 `"claude"`（或删字段）获取 Claude 行为，不影响其它项目；系统层面可通过环境变量 `RALPH_DISABLE_CODEX=1` 在启动时强制 `createProvider` 只返回 Claude——此逃生舱作为可选任务在 tasks 中列出。

## Open Questions

所有先前的开放问题（Codex 流式/工具粒度/结束信号/错误语义）在提案锁定前已通过 OpenAI 官方文档核实并给出最终决策，见 Decisions 章节。

尚未决定但不阻塞本 change 交付的问题：
- 未来支持的第三个 provider（例如 Gemini CLI）是否需要把 `name` 字段从字面量类型 `'claude' | 'codex'` 放宽为 `string`？倾向保持窄类型直到真正接入第三个时再改。
- 是否在 `RalphEvent` 里新增 `reasoning` 事件（Codex 有 reasoning item）？当前方案归到 `raw`，若 UI 后续想专门展示 Codex 的推理链可以再 ADDED。
