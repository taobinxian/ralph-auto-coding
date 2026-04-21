## 1. 接口与类型骨架（M1 起点）

- [x] 1.1 新建 `src/lib/cli-providers/types.ts`：定义 block-oriented `RalphEvent` discriminated union（`block_start` / `block_delta` / `block_stop` / `tool_result` / `message_start` / `result` / `raw`）、`BlockInit` / `BlockDelta` / `ToolResultContent`、`CliRunOpts`、`CliProvider` 接口（`parseLine` 签名返回 `RalphEvent[]`，空数组表忽略）。TDD 豁免：纯类型定义。
- [x] 1.2 新建 `src/lib/cli-providers/index.ts`：导出 `createProvider(name: 'claude' | 'codex'): CliProvider` 工厂与类型。工厂内部 switch-case 在未知 name 时抛出明确错误。
- [x] 1.3 为 `RalphEvent` 每个 `kind` 写 type guard（`isBlockStart` / `isBlockDelta` / `isBlockStop` / `isToolResult` / `isMessageStart` / `isResult` / `isRaw`）以便前端复用。
- [x] 1.4 在 `src/types/index.ts`（或新增 `src/types/ralph-events.ts`）导出 `RalphEvent` 与相关子类型给前端使用。

## 2. ClaudeProvider 实现（M1 等价重构）

- [x] 2.1 **先写测试（TDD RED）**：新增 `src/lib/cli-providers/claude.test.ts`，使用 `node:test` + `node:assert`。覆盖 spec 的所有 Claude scenario：
  - `buildArgs` 有无 skipPermissions 两种；
  - `parseLine` 覆盖 `message_start` / `content_block_start` (text/thinking/tool_use) / `content_block_delta` (text_delta/thinking_delta/input_json_delta) / `content_block_stop` / `type:"user"` 单与多 tool_result / `type:"result"` 成功与失败 / 未识别 stream_event 子类型 / 未识别顶层 type；
  - `parseLine` 返回空数组的场景（空行、非 JSON）；
  - `isTurnEnd` 对各 kind 的返回值。
- [x] 2.2 **写实现（TDD GREEN）**：新增 `src/lib/cli-providers/claude.ts`，实现 `ClaudeProvider`。`parseLine` 按 design.md 的映射表把 Claude 原生事件转换为 `RalphEvent[]`（大多数是 1:1，`type:"user"` 遍历 `content` 数组产出多条 `tool_result`）。不在 provider 内部做 block state 累积——保持无状态，只做 JSON 结构到 RalphEvent 的直转。
- [x] 2.3 在 `package.json` 增加 `test:providers` 脚本：`node --import tsx --test src/lib/cli-providers/*.test.ts`。验证所有 Claude 测试通过。
- [x] 2.4 **重构（TDD REFACTOR）**：消除重复，把 Claude JSON 事件解析的分支常量（如 `STREAM_EVENT_TYPE = "stream_event"`）集中。

## 3. RalphRunner 接入 provider（M1 核心）

- [x] 3.1 **先写测试（TDD RED）**：新增 `src/lib/ralph-runner.test.ts`，用 `node:test` + 假 provider（`parseLine` 返回预置事件序列、`isTurnEnd` 按需返回）。断言：runner 调用 `provider.binary` / `buildArgs` / `buildSpawnOptions` 构造 spawn；按 `parseLine` 输出转发 `RalphEvent` 到 `onStreamEvent` 回调；`isTurnEnd` 返回非 null 时记录当轮成败；仍需等待子进程 close 事件完成清理。
- [x] 3.2 **改造 Runner（TDD GREEN）**：修改 `src/lib/ralph-runner.ts`：
  - 构造函数新增必填参数 `provider: CliProvider`（与 callbacks 合并到 options 对象）
  - 删除 `handleStreamLine` 方法
  - `runClaude` 改名为 `runCli`，内部 `spawn(provider.binary, provider.buildArgs(...), provider.buildSpawnOptions(...))`
  - 逐行 parse → 调 `provider.parseLine` → 把非 null 的 `RalphEvent` 传给 `onStreamEvent` 回调
  - 维护 `lastTurnResult: 'success' | 'error' | null`；每个事件后调用 `provider.isTurnEnd(event)`，非 null 时记录该值（作为本轮成败依据，替代 exit code）
  - 仍在 `close` 事件中 resolve Promise：成败以 `lastTurnResult` 为准，若到 close 时仍为 null（异常退出）则视为 `'error'`
- [x] 3.3 修改 `src/lib/process-manager.ts` 的 `start()`：读取 prd.json 的 `cli` 字段，调 `createProvider(cli ?? 'claude')`，传给 `new RalphRunner({ provider, ...callbacks })`。保持 `onStreamEvent` 回调签名与现在一致的外层 WsMessage 包装（`{ type: "stream-event", event, timestamp }`），内部 `event` 从旧的原始 JSON 变为 `RalphEvent`。
- [x] 3.4 `src/types/index.ts` 的 `WsMessage` 中 `stream-event` 变体的 `event` 字段类型更新为 `RalphEvent`。
- [x] 3.5 **前端同步消费改造**（M1 合并必须与上述同 PR）：
  - `src/lib/stream-parser.ts`：改造 `parseStreamEvent` 的入参从 `event: Record<string, unknown>` 改为接受 RalphEvent 的 block-* 子集，或新增一个 `applyBlockEvent(blocks, ralphEvent, messageOffset)` 同构函数。内部 block 维护逻辑（index + messageOffset 路由、thinking/text/tool_use 的 start/delta/stop、input_json_delta 累积）全部保留；
  - `src/components/TerminalOutput.tsx`：`processMessage` 的 `msg.type === "stream-event"` 分支改为按 `msg.event.kind` switch：`block_*` 调 applyBlockEvent；`tool_result` 调 parseToolResult 的新 RalphEvent 入参版本；`message_start` 重置 `messageOffsetRef`；`result` 记入 stats；`raw` 可选忽略或 debug；
  - 迁移期**不保留**旧事件名兼容 shim，一次切干净。
- [x] 3.6 运行 `npm run test:providers` 与 runner 测试，全部通过。
- [ ] 3.7 **人工验证 M1 不回归**：启动 dev server，加载一个现有 Claude 项目，跑一轮 ralph，逐项对比改造前/后：partial text 打字机效果、tool use/result 展示、进度条、终止按钮、异常（如手动 kill claude 子进程）行为。

## 4. CodexProvider 实现（M2 开始）

- [x] 4.1 **先写测试（TDD RED）**：新增 `src/lib/cli-providers/codex.test.ts`，覆盖 spec 中所有 Codex scenario：
  - `buildArgs` 含 `exec --json --skip-git-repo-check` 且 `skipPermissions=true` 时含 `--dangerously-bypass-approvals-and-sandbox`；
  - `parseLine` 对 `item.started` (command_execution / mcp_tool_call) 合成 `block_start(tool_use)` 并 bump `nextBlockIndex`、记录 `itemIdToBlockIndex`；
  - `parseLine` 对 `item.completed` (command_execution / mcp_tool_call) 合成 `block_stop + tool_result`（isError 由 status 决定）；
  - `parseLine` 对 `item.completed` (agent_message) 合成 `block_start + block_delta + block_stop` 三元组（顺序严格、共享同一 index）；
  - `parseLine` 对 `turn.completed` 带 usage 映射 `result {success:true, usage}`；`turn.failed` / `error` 映射 `result {success:false}`；
  - 容错：`item.completed` 未见对应 `item.started` 时 command/mcp 只发 `tool_result`，agent_message 仍发完整三元组；
  - 未识别事件（`thread.started` / `turn.started` / `reasoning` / `file_change` / `plan_update` / `web_search`）映射 `raw`。
- [x] 4.2 **写实现（TDD GREEN）**：新增 `src/lib/cli-providers/codex.ts`。`parseLine` 按 design.md 的映射表做 switch，维护私有 `nextBlockIndex` 和 `itemIdToBlockIndex: Map<string, number>`。
- [x] 4.3 在 `createProvider('codex')` 中**每次调用返回新实例**（避免跨 run 状态污染）。
- [x] 4.4 **重构（TDD REFACTOR）**：如果 Claude/Codex 的 `buildSpawnOptions` 实现相同，抽到共享 helper。

## 5. 配置 + 路径校验（M2 完成）

- [x] 5.1 更新 `src/types/index.ts` 的 `RalphPrd`（若已存在）或 `src/lib/ralph-runner.ts` 的 `RalphPrd` 接口：加 `cli?: 'claude' | 'codex'` 字段。
- [x] 5.2 更新 `ValidationChecks` 类型：`claudeAvailable` 泛化为 `cliAvailable: boolean` 并新增 `cliName: 'claude' | 'codex'` 字段以便前端显示。
- [x] 5.3 修改 `src/app/api/validate-path/route.ts`：读取 prd.json（若存在）的 `cli` 字段（默认 `claude`），按此 `which <cli>`。错误信息按所选 CLI 区分（`"codex CLI not found in PATH. Install with: npm i -g @openai/codex"`）。
- [x] 5.4 **先写测试（TDD RED）**：新增 `src/app/api/validate-path/route.test.ts`（或同目录下 `*.spec.ts`），mock `execFile` 覆盖 claude/codex 两种可用性 × prd.json 三种状态（不存在 / 有 cli 字段 / 无 cli 字段）的组合。
- [x] 5.5 **写实现（TDD GREEN）**：确保 5.3 改造后所有 5.4 测试通过。
- [x] 5.6 对 `scripts/ralph/prd.json` 的 JSON schema / example 追加 `cli` 字段说明（若项目有 `scripts/ralph/prd.schema.json` 则更新，否则跳过）。

## 6. Codex-specific UI 扩展（M2 前端部分）

> 前端 UI 组件豁免自动化 TDD（项目无前端测试框架），但 **MUST** 在 dev server 上人工验证 golden path 与边界场景。
>
> 注：通用的 `RalphEvent.kind` 消费已在 3.5 完成；本节只负责 Codex 特有的 UI 扩展。

- [x] 6.1 在 Codex 模式下新增 "Agent thinking..." loading 态：当收到 `kind: 'raw'` 且 payload.type 为 `turn.started` 时维持 loading；首个 `tool_use` / `text_delta` 到达后切到正常视图。
- [x] 6.2 在项目选择/启动页面新增 CLI 下拉（选项：`claude` / `codex`）；默认选中 prd.json 的 `cli` 字段（缺失显示 `"claude (default)"`）。
- [x] 6.3 切换下拉时调用 `/api/ralph/save-prd`（或新增简化 endpoint）把 `cli` 字段写回 prd.json，不动其它字段。
- [x] 6.4 在启动按钮附近新增 "Using CLI: <name>" 文本，以及 `--yolo` 安全提示（与现有 `--dangerously-skip-permissions` 提示并列）。
- [x] 6.5 **可选逃生舱**（rollback 保险）：支持环境变量 `RALPH_DISABLE_CODEX=1` 在启动时强制 `createProvider` 只返回 Claude（即使 prd.json 声明了 `cli: "codex"`），并在 UI 上以 disabled 的下拉项提示原因。
- [ ] 6.6 **人工验证**：
  - Claude 项目启动 ralph：partial text 流式显示、tool use / tool result 时间线展示正确、完成后进度条更新；
  - Codex 项目启动 ralph（需本机安装 codex）：loading 态先显示、agent_message 成段出现、command_execution 时间线正确、turn.completed 后进度更新；
  - 下拉切换 claude ↔ codex：prd.json 正确写回，重启后 validate-path 按新 CLI 校验；
  - Codex 未安装时：UI 校验失败提示精准指向 codex；
  - 设置 `RALPH_DISABLE_CODEX=1` 后：即便 prd.json 声明 codex 仍回退到 Claude，UI 有明确提示。

## 7. 文档与一致性

- [x] 7.1 更新项目根 `README.md`：新增 "Choosing CLI" 段落，解释 prd.json `cli` 字段、两个 provider 对应的二进制安装方式与 `--yolo` 风险。
- [x] 7.2 如有 `scripts/ralph/CLAUDE.md`，补一行说明 prompt 是通用的（对 Codex 同样适用）；如有需要 Codex 专属的 prompt 差异，在此 change 范围外处理。
- [x] 7.3 更新 `src/lib/cli-providers/README.md`（新增）：记录如何接入第三个 provider、接口契约、事件模型示例。

## 8. 验证与归档准备

- [x] 8.1 运行 `npm run build`（或等价的 TS 编译/ lint）确保无类型错误。
- [x] 8.2 运行 `npm run test:providers` 和所有新增的 test 文件，全部通过，贴完整输出。
- [x] 8.3 调用 `superpowers:requesting-code-review` skill 对变更做 code review，修复所有 Critical / Important issues。
- [x] 8.4 运行 `openspec validate add-codex-cli-provider --strict` 确认 change 合法，可归档。
- [ ] 8.5 **硬门禁完成前检查清单**：逐条确认 TDD 已执行（或豁免理由匹配）、verification-before-completion 已执行并贴证据、code-review 已完成。
