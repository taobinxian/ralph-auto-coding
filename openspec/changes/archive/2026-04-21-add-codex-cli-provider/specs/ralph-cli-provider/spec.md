## ADDED Requirements

### Requirement: Provider 接口契约

系统 SHALL 提供一个 `CliProvider` 接口，用于把 Ralph 迭代引擎与具体 Agent CLI 的调用细节解耦。每个具体 provider MUST 实现以下能力：

- `name: 'claude' | 'codex'`：provider 的稳定标识符；
- `binary: string`：要 spawn 的命令名（例如 `"claude"` / `"codex"`）；
- `buildArgs(prompt, opts) => string[]`：构造传给子进程的 CLI 参数；
- `buildSpawnOptions(opts) => SpawnOptions`：构造 `child_process.spawn` 的选项（至少包含 `cwd`、`detached`、`stdio`）；
- `parseLine(line) => RalphEvent[]`：把一行 stdout JSONL 解析为零个或多个统一事件；空行、解析失败、或不关心的事件 SHALL 返回空数组而非抛错。返回数组是为了支持**一行原生事件合成多条 RalphEvent** 的场景（Claude `type:"user"` 带多个 tool_result、Codex `item.completed` 合成 block_start+delta+stop 三元组）。
- `isTurnEnd(event) => 'success' | 'error' | null`：判断一个已解析事件是否标志本轮迭代结束及其成败。

`RalphRunner` MUST NOT 直接引用任何 provider 的具体实现类；它 SHALL 仅依赖 `CliProvider` 接口。

#### Scenario: Runner 仅通过接口调用 provider

- **WHEN** `RalphRunner.start()` 开始一轮迭代
- **THEN** runner 调用 `provider.binary`、`provider.buildArgs(...)`、`provider.buildSpawnOptions(...)` 构造子进程
- **AND** runner 对每行 stdout 调用 `provider.parseLine(line)`
- **AND** runner 对 `parseLine` 返回数组中的每个事件调用 `provider.isTurnEnd(event)` 决定是否结束本轮

#### Scenario: 新增第三个 provider 无需改动 Runner

- **WHEN** 未来新增一个实现 `CliProvider` 接口的新 provider（例如 Gemini）
- **THEN** `src/lib/ralph-runner.ts` 无需新增任何 provider-specific 分支或 import
- **AND** 只需在 `src/lib/cli-providers/index.ts` 的 provider 工厂映射里注册新 provider

---

### Requirement: 统一事件模型 RalphEvent（block-oriented）

系统 SHALL 定义一个 discriminated union 类型 `RalphEvent`，所有 provider 的 `parseLine` MUST 返回该类型实例的数组。模型采用 **block-oriented** 设计，与 Claude 原生 content block 同构，以保障 UI 既有的 thinking 块、tool input 流式、block pulse 动画等能力不回归。类型定义（discriminator 字段为 `kind`）：

- `{ kind: 'block_start'; index: number; block: BlockInit }`
- `{ kind: 'block_delta'; index: number; delta: BlockDelta }`
- `{ kind: 'block_stop'; index: number }`
- `{ kind: 'tool_result'; toolUseId: string; content: ToolResultContent; isError: boolean }`
- `{ kind: 'message_start' }`
- `{ kind: 'result'; success: boolean; error?: string; usage?: Record<string, number> }`
- `{ kind: 'raw'; provider: 'claude' | 'codex'; payload: Record<string, unknown> }`

其中：
- `BlockInit` = `{ type: 'text'; text: string }` \| `{ type: 'thinking'; thinking: string }` \| `{ type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }`
- `BlockDelta` = `{ type: 'text_delta'; text: string }` \| `{ type: 'thinking_delta'; thinking: string }` \| `{ type: 'input_json_delta'; partial_json: string }`
- `ToolResultContent` = `string \| Array<{ type: 'text'; text: string } \| Record<string, unknown>>`

UI 层与 runner 回调 MUST 仅依赖 `kind`（以及每个 kind 内已声明的字段）做分支判断，MUST NOT 依赖 `raw.payload` 的 provider-specific 字段来驱动主流程。

#### Scenario: UI 按 kind 分支消费事件

- **WHEN** 前端收到一个 `RalphEvent`
- **THEN** 前端按 `event.kind` 做 switch 分支渲染（`block_start` / `block_delta` / `block_stop` / `tool_result` / `message_start` / `result` / `raw`）
- **AND** 对 `kind: 'raw'` 的事件前端可选择忽略或仅在调试视图展示

#### Scenario: provider 无法识别的行不污染事件流

- **WHEN** provider 的 `parseLine` 收到一行无法解析的 JSONL（空行、非 JSON、JSON 但无 type）
- **THEN** `parseLine` 返回空数组 `[]`
- **AND** runner 不会向 UI 回调发送任何事件

#### Scenario: block 索引在同一 provider 实例内唯一

- **WHEN** provider 为一次 `cli exec` 合成多个 block_start
- **THEN** 每个 `block_start.index` 在该实例内严格单调（但不要求连续自增）
- **AND** 对应的 `block_delta.index` 与 `block_stop.index` 与之前 `block_start.index` 精确匹配

---

### Requirement: Claude provider 行为

系统 SHALL 提供 `ClaudeProvider`，在 Claude CLI 本机已安装（`which claude` 可定位）时可用。其行为 MUST 满足：

- `binary === 'claude'`
- `buildArgs(prompt, { skipPermissions })` 返回 `['-p', prompt, '--output-format', 'stream-json', '--verbose', '--include-partial-messages']`，当 `skipPermissions === true` 时 additionally append `'--dangerously-skip-permissions'`；
- `buildSpawnOptions({ cwd })` 返回 `{ cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }`；
- `parseLine` 按下方 scenario 表把 Claude JSONL 事件映射到 `RalphEvent[]`（Claude 几乎直通：多数事件是 1:1 映射，仅 `type:"user"` 可能产出多条 `tool_result`）；
- `isTurnEnd` 仅对 `kind: 'result'` 返回非 `null`。

#### Scenario: Claude message_start 映射为 message_start

- **WHEN** Claude 输出一行 `{"type":"stream_event","event":{"type":"message_start", ...}}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'message_start' }]`

#### Scenario: Claude content_block_start (text) 映射为 block_start

- **WHEN** Claude 输出一行 `{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'block_start', index: 0, block: { type: 'text', text: '' } }]`

#### Scenario: Claude content_block_start (thinking) 映射为 block_start

- **WHEN** Claude 输出一行 `{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'block_start', index: 0, block: { type: 'thinking', thinking: '' } }]`

#### Scenario: Claude content_block_start (tool_use) 映射为 block_start

- **WHEN** Claude 输出一行 `{"type":"stream_event","event":{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"tool_123","name":"Read","input":{}}}}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'block_start', index: 1, block: { type: 'tool_use', id: 'tool_123', name: 'Read', input: {} } }]`

#### Scenario: Claude text_delta 映射为 block_delta

- **WHEN** Claude 输出一行 `{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Hello"}}}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'block_delta', index: 1, delta: { type: 'text_delta', text: 'Hello' } }]`

#### Scenario: Claude thinking_delta 映射为 block_delta

- **WHEN** Claude 输出一行 `{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Let me think"}}}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Let me think' } }]`

#### Scenario: Claude input_json_delta 映射为 block_delta

- **WHEN** Claude 输出一行 `{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"file_path\""}}}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"file_path"' } }]`

#### Scenario: Claude content_block_stop 映射为 block_stop

- **WHEN** Claude 输出一行 `{"type":"stream_event","event":{"type":"content_block_stop","index":1}}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'block_stop', index: 1 }]`

#### Scenario: Claude type=user 单 tool_result 映射为 tool_result

- **WHEN** Claude 输出一行 `{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"tool_123","content":"ok","is_error":false}]}}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'tool_result', toolUseId: 'tool_123', content: 'ok', isError: false }]`

#### Scenario: Claude type=user 多 tool_result 映射为多条 tool_result

- **WHEN** Claude 输出一行 `{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"a","is_error":false},{"type":"tool_result","tool_use_id":"t2","content":"b","is_error":true}]}}`
- **THEN** `ClaudeProvider.parseLine` 返回包含两条 tool_result 的数组，保留原有顺序

#### Scenario: Claude type=result 成功映射为 result success=true

- **WHEN** Claude 输出一行 `{"type":"result","subtype":"success","usage":{"input_tokens":100,"output_tokens":50}, ...}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'result', success: true, usage: { input_tokens: 100, output_tokens: 50 } }]`
- **AND** `ClaudeProvider.isTurnEnd(event)` 返回 `'success'`

#### Scenario: Claude type=result 失败映射为 result success=false

- **WHEN** Claude 输出一行 `{"type":"result", "is_error": true, "error": "...", ...}`
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'result', success: false, error: <message> }]`
- **AND** `ClaudeProvider.isTurnEnd(event)` 返回 `'error'`

#### Scenario: 未识别的 Claude stream_event 子类型回退为 raw

- **WHEN** Claude 输出一行 `{"type":"stream_event","event":{"type":"message_delta", ...}}`（当前未显式映射到任何 block_* / message_start）
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'raw', provider: 'claude', payload: <event 对象> }]`

#### Scenario: 未识别的 Claude 顶层 type 回退为 raw

- **WHEN** Claude 输出一行 `{"type":"system", ...}`（当前未被 Claude provider 显式映射）
- **THEN** `ClaudeProvider.parseLine` 返回 `[{ kind: 'raw', provider: 'claude', payload: <原始 JSON> }]`

---

### Requirement: Codex provider 行为

系统 SHALL 提供 `CodexProvider`，在 OpenAI Codex CLI 本机已安装（`which codex` 可定位）时可用。其行为 MUST 满足：

- `binary === 'codex'`
- `buildArgs(prompt, { skipPermissions })` 返回 `['exec', '--json', '--skip-git-repo-check', prompt]`，当 `skipPermissions === true` 时 additionally insert `'--dangerously-bypass-approvals-and-sandbox'`；
- `buildSpawnOptions({ cwd })` 返回 `{ cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }`；
- Provider 实例 MUST 在内部维护：
  - `nextBlockIndex: number`，从 0 开始，每次合成 `block_start` 后自增 1；
  - `itemIdToBlockIndex: Map<string, number>`，`item.started` 时记录，`item.completed` 时查阅后释放；
- `parseLine` 按下方 scenario 表把 Codex `--json` 事件合成为 `RalphEvent[]`；同一 Codex 事件可能产出多条 RalphEvent（`item.completed` 的三元组）；
- `isTurnEnd` 仅对 `kind: 'result'` 返回非 `null`。

#### Scenario: Codex item.started 命令执行合成 block_start (tool_use)

- **WHEN** Codex 输出一行 `{"type":"item.started","item":{"id":"i1","type":"command_execution","command":"ls","status":"running"}}`
- **AND** provider 的 `nextBlockIndex` 当前为 `N`
- **THEN** `CodexProvider.parseLine` 返回 `[{ kind: 'block_start', index: N, block: { type: 'tool_use', id: 'i1', name: 'shell', input: { command: 'ls' } } }]`
- **AND** provider 的 `nextBlockIndex` 变为 `N + 1`
- **AND** provider 内部记录 `i1 → N`

#### Scenario: Codex item.started MCP 工具调用合成 block_start (tool_use)

- **WHEN** Codex 输出一行 `{"type":"item.started","item":{"id":"i2","type":"mcp_tool_call","name":"fs.read","arguments":{"path":"/x"}, ...}}`
- **AND** provider 的 `nextBlockIndex` 当前为 `N`
- **THEN** `CodexProvider.parseLine` 返回 `[{ kind: 'block_start', index: N, block: { type: 'tool_use', id: 'i2', name: 'fs.read', input: { path: '/x' } } }]`

#### Scenario: Codex item.completed 命令结束合成 block_stop + tool_result

- **WHEN** Codex 输出一行 `{"type":"item.completed","item":{"id":"i1","type":"command_execution","status":"success","output":"done\n"}}`
- **AND** provider 之前已记录 `i1 → 3`
- **THEN** `CodexProvider.parseLine` 返回 `[{ kind: 'block_stop', index: 3 }, { kind: 'tool_result', toolUseId: 'i1', content: 'done\n', isError: false }]`
- **AND** provider 释放 `i1` 的索引映射

#### Scenario: Codex item.completed 命令失败映射 isError=true

- **WHEN** Codex 输出一行 `{"type":"item.completed","item":{"id":"i1","type":"command_execution","status":"error","output":"oops"}}`
- **AND** provider 之前已记录 `i1 → 2`
- **THEN** 返回数组包含 `{ kind: 'tool_result', toolUseId: 'i1', content: 'oops', isError: true }`

#### Scenario: Codex item.completed agent_message 合成 block_start+delta+stop 三元组

- **WHEN** Codex 输出一行 `{"type":"item.completed","item":{"id":"m1","type":"agent_message","text":"整段回复"}}`
- **AND** provider 的 `nextBlockIndex` 当前为 `N`
- **THEN** `CodexProvider.parseLine` 返回三条事件、顺序严格为：
  1. `{ kind: 'block_start', index: N, block: { type: 'text', text: '' } }`
  2. `{ kind: 'block_delta', index: N, delta: { type: 'text_delta', text: '整段回复' } }`
  3. `{ kind: 'block_stop', index: N }`
- **AND** provider 的 `nextBlockIndex` 变为 `N + 1`

#### Scenario: Codex turn.completed 映射为 result 成功

- **WHEN** Codex 输出一行 `{"type":"turn.completed","usage":{"input_tokens":1,"cached_input_tokens":0,"output_tokens":2}}`
- **THEN** `CodexProvider.parseLine` 返回 `[{ kind: 'result', success: true, usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 2 } }]`
- **AND** `CodexProvider.isTurnEnd(event)` 返回 `'success'`

#### Scenario: Codex turn.failed 映射为 result 失败

- **WHEN** Codex 输出一行 `{"type":"turn.failed","error":"rate limit"}` 或 `{"type":"error","message":"..."}`
- **THEN** `CodexProvider.parseLine` 返回 `[{ kind: 'result', success: false, error: <message> }]`
- **AND** `CodexProvider.isTurnEnd(event)` 返回 `'error'`

#### Scenario: Codex item.completed 对未记录的 item.id 容错处理

- **WHEN** Codex 输出 `item.completed` 但 provider 内部未记录该 id（异常顺序）
- **THEN** `CodexProvider.parseLine` 对 command_execution / mcp_tool_call 只发 `tool_result`（不发 `block_stop`）；对 agent_message 仍发完整三元组（不依赖先前状态）
- **AND** 不抛异常

#### Scenario: 未识别的 Codex 事件回退为 raw

- **WHEN** Codex 输出 `thread.started` / `turn.started` / 或 `item.completed` 的 `file_change` / `plan_update` / `web_search` / `reasoning` 等未显式映射的类型
- **THEN** `CodexProvider.parseLine` 返回 `[{ kind: 'raw', provider: 'codex', payload: <原始 JSON> }]`

---

### Requirement: 项目配置驱动 provider 选择

`scripts/ralph/prd.json` SHALL 接受顶层可选字段 `cli: "claude" | "codex"`。系统 MUST 按以下规则解析：

- `cli === "claude"` 或字段缺失或 prd.json 不存在 → 使用 `ClaudeProvider`（默认）
- `cli === "codex"` → 使用 `CodexProvider`
- `cli` 为其他值 → 返回可读错误，不启动迭代

`ProcessManager.start()` MUST 在每次启动迭代前读取一次 prd.json，按上述规则实例化 provider 并注入给新建的 `RalphRunner`。

#### Scenario: 老项目无 cli 字段默认走 Claude

- **WHEN** 用户启动一个 `prd.json` 中没有 `cli` 字段的老项目
- **THEN** 系统使用 `ClaudeProvider`
- **AND** 运行行为与 add-codex-cli-provider 之前版本等价

#### Scenario: cli=codex 时使用 CodexProvider

- **WHEN** 用户的 `prd.json` 顶层包含 `"cli": "codex"`
- **THEN** 系统使用 `CodexProvider`
- **AND** spawn 的命令为 `codex`
- **AND** CLI 参数包含 `exec --json --skip-git-repo-check`

#### Scenario: cli 字段为非法值报错

- **WHEN** 用户的 `prd.json` 顶层包含 `"cli": "gemini"`（未支持）
- **THEN** 系统拒绝启动迭代
- **AND** 错误信息包含可识别的字段名和合法取值列表

---

### Requirement: 路径校验感知 CLI 选择

`POST /api/validate-path` SHALL 读取目标项目的 `scripts/ralph/prd.json`，按其 `cli` 字段校验对应二进制是否可定位：

- `cli === "claude"` 或默认 → `which claude`
- `cli === "codex"` → `which codex`

若 prd.json 不存在，fall back 到 `which claude`。若选中的二进制不存在，response SHALL 返回对目标 CLI 的明确错误（例如 `"codex CLI not found in PATH. Install with: npm i -g @openai/codex"`）。

#### Scenario: 项目选 codex 但本机未装 codex

- **WHEN** `prd.json` 声明 `"cli": "codex"` 但 `which codex` 失败
- **THEN** `/api/validate-path` 返回 `{ ok: false, error: <明确提示> }`
- **AND** 错误信息指明是 codex 而非 claude 未找到

#### Scenario: 项目选 codex 且已装

- **WHEN** `prd.json` 声明 `"cli": "codex"` 且 `which codex` 成功
- **THEN** `/api/validate-path` 返回 `{ ok: true, ... }`

---

### Requirement: UI 选择 CLI 入口

前端项目启动/配置界面 SHALL 提供一个下拉选择控件，允许用户在 `claude` 与 `codex` 之间切换当前项目的 CLI。选择后 SHALL 立即写回该项目的 `scripts/ralph/prd.json` 的 `cli` 字段。当前 CLI 选择 SHALL 在启动按钮附近可见。

#### Scenario: 切换 CLI 持久化到 prd.json

- **WHEN** 用户在项目页把 CLI 从 `claude` 切到 `codex`
- **THEN** `scripts/ralph/prd.json` 的 `cli` 字段被更新为 `"codex"`
- **AND** 其它字段（project / description / branchName / userStories）保持不变

#### Scenario: 启动前 UI 显示当前 CLI

- **WHEN** 用户进入项目页准备启动 ralph
- **THEN** 页面明确显示 "Using CLI: <claude|codex>"
- **AND** 若是默认回退（prd.json 无字段），显示 "Using CLI: claude (default)"

---

### Requirement: UI 事件渲染兼容两个 provider

前端消费 runner 事件流时 MUST 基于 `RalphEvent.kind` 分支渲染，且 MUST 保留既有能力：

- `kind: 'block_start' | 'block_delta' | 'block_stop'`：按 `block.type` / `delta.type` 喂给 stream-parser 的 ChatBlock 生成逻辑；保留 thinking 块、text 块、tool_use 块的差异渲染；保留 pulse 动画（依赖 `isComplete=false → block_stop → isComplete=true`）；保留 tool_use.input 的 input_json_delta 流式拼接
- `kind: 'tool_result'`：追加 ToolResultBlock
- `kind: 'message_start'`：触发 `messageOffset` 重置逻辑
- `kind: 'result'`：记录 session stats（duration / cost / tokens）
- `kind: 'raw'`：调试视图可选展示；Codex 的 `turn.started` 应维持 "Agent thinking..." loading 态

在 Codex 模式下（`raw.payload.type === 'turn.started'`），SHALL 在 UI 上继续保持 loading 态直到首个 `block_start` 到达，避免误判卡死。

#### Scenario: Claude 模式下 partial text 流式显示

- **WHEN** 启动 Claude 模式的 ralph，底层 claude 逐 token 流式输出
- **THEN** 前端每收到一次 `block_delta` 立即追加到对应索引的 block
- **AND** 行为与 add-codex-cli-provider 之前版本等价（含 thinking 块展示、tool_use input 流式、pulse 动画）

#### Scenario: Claude 模式下 thinking 块仍独立渲染

- **WHEN** Claude 先发 thinking block 再发 text block
- **THEN** 前端 ThinkingBlock 组件正确显示 thinking 内容
- **AND** 随后的 text block 显示在 thinking 下方

#### Scenario: Codex 模式下 agent 思考期间 UI 不卡

- **WHEN** 启动 Codex 模式的 ralph，底层 codex 正在思考（尚未产生 item.completed）
- **THEN** 前端持续显示 loading 态直到第一个 `block_start` 事件到达
- **AND** 用户不会看到"完全静止无反应"的界面

#### Scenario: Codex 模式下整段 agent_message 瞬时显示

- **WHEN** Codex `item.completed` 的 agent_message 到达
- **THEN** 前端按 block_start→block_delta→block_stop 顺序渲染
- **AND** 文本块作为一个完整的 text ChatBlock 显示在终端输出中
- **AND** pulse 动画在 block_stop 瞬间消失（因为 delta 同刻到达）
