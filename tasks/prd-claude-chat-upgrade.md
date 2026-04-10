# PRD: Claude 对话体验升级 — 对标 CLI 原生体验

## Introduction

当前 Ralph Dashboard 的 Claude 对话功能体验远不如原生 Claude Code CLI：只有简单的文本气泡，没有思考过程展示、工具调用可视化、流式逐字输出等。用户无法直观看到 Claude 在做什么——正在思考、调用了什么工具、读了哪个文件、执行了什么命令。

本次升级将 Claude 对话面板打造为**超越 CLI 的可视化体验**：终端风格的内联工具调用显示、代码 diff 高亮、文件变更摘要、执行耗时统计，同时保持逐字流式输出的实时感。

## Goals

- 实现逐字流式文本输出（使用 `--include-partial-messages` 获取 `text_delta` 增量）
- 默认展开展示思考过程（`thinking_delta`），灰色低对比度斜体，与正文区分
- 终端风格内联显示工具调用（工具名 + 参数 + 结果），最接近 CLI 体验
- 代码 diff 可视化（Edit 工具的变更用红绿高亮展示）
- 文件变更摘要（会话结束时展示本次涉及的文件列表）
- 执行耗时和 token 用量统计（从 `message_delta` 和 `result` 事件提取）

## User Stories

### US-001: 后端升级 — 支持 include-partial-messages 和原始事件转发
**Description:** As a developer, I need the backend to pass through raw stream-json events so the frontend can render fine-grained updates.

**Acceptance Criteria:**
- [ ] 修改 `src/lib/claude-session-manager.ts` 的 `send()` 方法，在 CLI 参数中添加 `--include-partial-messages`
- [ ] 修改 stdout 解析逻辑：不再手动拼接文本，改为将每个 `stream_event` JSON 原样通过 WebSocket 转发给前端
- [ ] WebSocket 消息格式改为 `{ type: 'stream-event', event: <原始 stream_event JSON> }` 和 `{ type: 'claude-done', ... }` / `{ type: 'claude-error', ... }`
- [ ] 保留 `result` 事件的处理：提取最终文本存入消息历史的 `content` 字段
- [ ] 保留 `session_id` 的捕获逻辑（从 `system` 类型事件中提取）
- [ ] 非 `stream_event` 类型的事件（`system`、`user`、`result`、`rate_limit_event`）也转发，前端按需处理
- [ ] 在 `src/types/index.ts` 中更新 `ClaudeWsMessage` 类型，新增 `type: 'stream-event'` 及 `event` 字段
- [ ] Typecheck passes

### US-002: 前端 — 流式事件解析引擎
**Description:** As a developer, I need a client-side event parser that converts raw stream events into renderable UI blocks.

**Acceptance Criteria:**
- [ ] 在 `src/lib/stream-parser.ts`（新文件）中创建事件解析器
- [ ] 定义 `ChatBlock` 联合类型：`ThinkingBlock | TextBlock | ToolUseBlock | ToolResultBlock`
- [ ] `ThinkingBlock`: `{ type: 'thinking', content: string, isComplete: boolean }`
- [ ] `TextBlock`: `{ type: 'text', content: string, isComplete: boolean }`
- [ ] `ToolUseBlock`: `{ type: 'tool_use', toolName: string, toolId: string, input: string, isComplete: boolean }`
- [ ] `ToolResultBlock`: `{ type: 'tool_result', toolId: string, content: string, isError: boolean }`
- [ ] 解析器维护一个 `ChatBlock[]` 数组，接收 `stream_event` 后根据事件类型增量更新：
  - `content_block_start` → 创建新 block
  - `content_block_delta` → 追加到对应 index 的 block 的 content（`thinking_delta` 追加 thinking，`text_delta` 追加 text，`input_json_delta` 追加 input）
  - `content_block_stop` → 标记 block 为 `isComplete: true`
  - `user` 类型且含 `tool_result` → 创建 `ToolResultBlock`
- [ ] `message_delta` 事件中提取 `usage` 信息（input_tokens, output_tokens, cache 信息）
- [ ] 导出 `parseStreamEvent(blocks: ChatBlock[], event: any): ChatBlock[]` 纯函数
- [ ] Typecheck passes

### US-003: 前端 — 思考过程展示组件
**Description:** As a user, I want to see Claude's thinking process in real-time so I understand its reasoning.

**Acceptance Criteria:**
- [ ] 创建 `src/components/chat/ThinkingBlock.tsx` 组件
- [ ] 默认展开显示，灰色斜体低对比度文本（`text-gray-500 italic`），与正文明显区分
- [ ] 顶部标题显示"💭 思考中..."（流式中）或"💭 思考过程"（完成后）
- [ ] 内容区域支持 Markdown 渲染（复用现有 react-markdown）
- [ ] 流式过程中内容逐字追加显示
- [ ] 有折叠/展开切换按钮（小箭头图标），用户可手动折叠
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-004: 前端 — 工具调用终端风格展示组件
**Description:** As a user, I want to see tool calls displayed inline in terminal style so I know what Claude is doing.

**Acceptance Criteria:**
- [ ] 创建 `src/components/chat/ToolCallBlock.tsx` 组件
- [ ] 终端风格显示（深色背景 `bg-[#1a1a2e]`，等宽字体），类似 CLI 的工具调用输出
- [ ] 顶部一行显示：工具图标 + 工具名（彩色，如 Bash 绿色、Read 蓝色、Edit 黄色、Write 紫色）+ 简短摘要
- [ ] 摘要规则：Bash → 显示命令内容前 80 字符；Read → 显示文件路径；Edit → 显示文件路径 + "修改"；Write → 显示文件路径 + "创建"；Grep → 显示搜索模式；Glob → 显示 glob 模式
- [ ] 工具参数区域默认折叠，点击展开显示完整 JSON 输入（代码块格式）
- [ ] 流式过程中参数逐字追加显示（`input_json_delta`）
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-005: 前端 — 工具结果展示组件
**Description:** As a user, I want to see tool results displayed clearly so I know what output Claude received.

**Acceptance Criteria:**
- [ ] 创建 `src/components/chat/ToolResultBlock.tsx` 组件
- [ ] 工具结果紧跟在对应工具调用下方，缩进显示表示从属关系
- [ ] Read 工具结果：以代码块展示文件内容，顶部显示文件名标签，语法高亮（根据文件扩展名）
- [ ] Bash 工具结果：终端风格输出（深色背景等宽字体），超过 20 行默认折叠，显示"展开 N 行输出"
- [ ] Edit 工具结果：显示"✓ 文件已修改"成功提示
- [ ] Write 工具结果：显示"✓ 文件已创建"成功提示
- [ ] 错误结果（`isError: true`）显示红色错误框
- [ ] 结果内容超长时（>50 行）自动折叠，可展开
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-006: 前端 — 重构 ChatPanel 集成新组件
**Description:** As a user, I want the chat panel to use the new stream parser and block components for a rich experience.

**Acceptance Criteria:**
- [ ] 重构 `src/components/ChatPanel.tsx`，使用 `stream-parser.ts` 的 `parseStreamEvent` 处理 WebSocket 消息
- [ ] Assistant 消息区域不再是单一 Markdown 气泡，改为渲染 `ChatBlock[]` 数组：按 block 类型分别使用 ThinkingBlock、TextBlock（保留现有 Markdown 渲染）、ToolCallBlock、ToolResultBlock 组件
- [ ] 用户消息保持蓝色气泡样式不变
- [ ] 流式过程中，正在处理的 block 显示脉冲动画边框
- [ ] 消息完成后，移除脉冲动画
- [ ] 保留底部输入框和 Shift+Enter 换行功能
- [ ] 保留自动滚动逻辑
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-007: 前端 — 代码 Diff 可视化
**Description:** As a user, I want to see code changes as colored diffs so I can understand what Claude modified.

**Acceptance Criteria:**
- [ ] 创建 `src/components/chat/DiffView.tsx` 组件
- [ ] 当 ToolCallBlock 的 toolName 为 "Edit" 时，解析 input 中的 `old_string` 和 `new_string` 字段
- [ ] 以 unified diff 格式展示：删除行红色背景（`bg-red-900/30`），新增行绿色背景（`bg-green-900/30`）
- [ ] 顶部显示文件路径
- [ ] 行号显示在左侧
- [ ] 代码内容语法高亮（使用 react-syntax-highlighter）
- [ ] 在 ToolCallBlock 组件中，当 toolName === "Edit" 时自动切换为 DiffView 渲染
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-008: 前端 — 执行统计面板
**Description:** As a user, I want to see execution stats so I know how much time and tokens were used.

**Acceptance Criteria:**
- [ ] 在 ChatPanel 底部（输入框上方）添加统计栏
- [ ] 显示当前会话的统计信息：总耗时（从第一条消息到最后一条回复完成）、总 token 用量（input + output + cache）、API 费用（从 `result` 事件的 `total_cost_usd` 提取）、工具调用次数
- [ ] 统计数据从 `message_delta` 的 `usage` 字段和 `result` 事件中累积
- [ ] 会话空闲时统计栏折叠为一行摘要（如"3 轮对话 · 12.5k tokens · $0.08"）
- [ ] 正在对话时显示实时计时器（秒数递增）
- [ ] 在 stream-parser.ts 中维护 `SessionStats` 类型和累积逻辑
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-009: 前端 — 文件变更摘要
**Description:** As a user, I want to see a summary of all files changed in the conversation.

**Acceptance Criteria:**
- [ ] 在统计栏旁（或下方）添加文件变更摘要区域
- [ ] 从 ToolCallBlock（Edit/Write）和 ToolResultBlock 中提取涉及的文件路径
- [ ] 分类展示：新建文件（绿色 +）、修改文件（黄色 ~）、读取文件（灰色 →）
- [ ] 每个文件显示操作次数（如果同一文件被多次编辑）
- [ ] 默认折叠，点击"📁 N 个文件变更"展开
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

## Functional Requirements

- FR-1: 后端 CLI 参数添加 `--include-partial-messages`，获取 `stream_event` 级别的增量事件
- FR-2: 后端将原始 `stream_event` JSON 通过 WebSocket 透传给前端，不做文本拼接
- FR-3: 前端 stream-parser 将事件流解析为 `ChatBlock[]` 数组，支持增量更新
- FR-4: 思考过程（thinking）默认展开，灰色斜体，可折叠
- FR-5: 工具调用终端风格内联展示，参数默认折叠可展开
- FR-6: 工具结果根据工具类型差异化渲染（代码块/终端输出/成功提示/错误框）
- FR-7: Edit 工具调用渲染为红绿 diff 视图
- FR-8: 会话统计（耗时、token、费用、工具调用次数）实时显示
- FR-9: 文件变更摘要分类展示（新建/修改/读取）

## Non-Goals

- **不做** PTY 终端模拟（不是 web shell）
- **不做** 工具调用的交互式审批（使用 `--dangerously-skip-permissions`）
- **不做** 图片/截图渲染（Claude 的截图工具结果暂不可视化）
- **不做** 会话统计的持久化（刷新后重置）
- **不做** 多会话 tab 切换（当前只支持一个活跃会话）

## Design Considerations

- **整体风格**：深色主题，接近 VS Code 终端和 Claude Code CLI 的视觉感
- **组件层级**：ChatPanel → (UserBubble | AssistantMessage → ChatBlock[])
- **ChatBlock 组件**：每种 block 类型独立组件，放在 `src/components/chat/` 子目录
- **流式渲染性能**：使用 React state 批量更新，避免每个 delta 都触发 re-render（可用 `useRef` + `requestAnimationFrame` 节流）
- **Diff 渲染**：不引入 `diff` 库，直接用 `old_string` / `new_string` 对比着色（Edit 工具已提供这两个字段）

## Technical Considerations

- **`--include-partial-messages`** 输出的 `stream_event` 类型：
  - `content_block_start` — 新 block 开始（type: thinking/text/tool_use）
  - `content_block_delta` — 增量内容（thinking_delta/text_delta/input_json_delta）
  - `content_block_stop` — block 结束
  - `message_delta` — 含 usage 统计
  - `message_start` / `message_stop` — 消息边界
- **`user` 类型事件**含 `tool_result`：Claude 执行工具后返回的结果
- **`result` 类型事件**含 `total_cost_usd`、`duration_ms`、`usage` 汇总
- **性能注意**：`input_json_delta` 会频繁触发（每几个字符一次），需要节流渲染
- **保留现有 PRD 检测功能**（US-008 from V2）：在 `result` 事件的最终文本中检测 JSON 代码块

## Success Metrics

- 文本输出延迟 < 100ms（从 delta 到达到屏幕更新）
- 思考过程、工具调用、工具结果都能实时可视化，无遗漏
- 用户在页面上的体验与 Claude Code CLI 相当或更好
- 代码 diff 一目了然，不需要手动对比 old_string / new_string

## Open Questions

- 是否需要支持 Agent/子 agent 的嵌套调用可视化（`parent_tool_use_id` 非 null 的事件）？
- `input_json_delta` 的渲染节流频率设多少合适？（16ms/requestAnimationFrame vs 100ms/debounce）
- Edit 的 `replace_all` 参数是否需要在 diff 视图中特殊标识？
