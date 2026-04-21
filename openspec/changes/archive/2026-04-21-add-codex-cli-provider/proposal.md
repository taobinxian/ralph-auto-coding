## Why

Ralph 目前强耦合于 Claude Code CLI：`ralph-runner.ts` 硬编码 `spawn("claude", ...)` 并直接解析 Claude 的 JSONL 事件（`stream_event` / `user` / `result`）。想让用户在同一套 Dashboard 体验里切换使用 OpenAI Codex CLI（或未来其他 Agent CLI），必须先把 CLI 调用与输出解析从 runner 里抽离出来。引入 CLI Provider 抽象层既能解耦 runner，也能让每个 CLI 的参数/输出差异在各自 provider 里收敛。

## What Changes

- 新增 CLI Provider 抽象：定义 `CliProvider` 接口、统一事件模型 `RalphEvent`、`ClaudeProvider`、`CodexProvider` 两种实现。
- Runner 参数化：`RalphRunner` 构造时注入 provider；移除 `spawn("claude", ...)` 与 Claude 专属 JSON 解析逻辑。
- 项目级 CLI 选择：`scripts/ralph/prd.json` 顶层新增 `cli: "claude" | "codex"` 字段；未声明时默认 `claude`（行为 100% 兼容现状）。
- 路径校验扩展：`POST /api/validate-path` 根据 prd.json 的 CLI 字段校验对应二进制可用性（`which claude` / `which codex`）。
- UI 切换入口：项目选择页新增 CLI 下拉，写回 prd.json。
- **BREAKING（对外部无感知）**：`RalphRunner` 构造函数签名变更（新增 `provider` 参数，但通过 `ProcessManager` 统一封装，外部调用方不受影响）。
- **非破坏性**：现有只有 `prd.json` 的老项目无需迁移，默认走 Claude provider。

## Capabilities

### New Capabilities
- `ralph-cli-provider`: 定义 Ralph 迭代引擎与底层 Agent CLI 的交互契约——包含 provider 接口、统一事件模型、Claude 与 Codex 两个具体 provider 的 CLI 参数构造与事件映射规则、以及配置系统如何选择 provider。

### Modified Capabilities
_无_（当前仓库 `openspec/specs/` 为空，`ralph-runner` 此前无 spec 级契约。）

## Impact

**受影响代码**
- `src/lib/ralph-runner.ts` — runner 改造为 provider 驱动
- `src/lib/process-manager.ts` — 创建 runner 时注入 provider
- `src/app/api/validate-path/route.ts` — 按 CLI 类型校验二进制
- `src/app/api/ralph/start/route.ts` — 接收 CLI 选择并传递
- `scripts/ralph/prd.json` schema 与样例项目数据
- 前端项目选择/启动 UI（新增 CLI 下拉）
- 新增目录 `src/lib/cli-providers/`（`types.ts` / `claude.ts` / `codex.ts` / `index.ts`）

**依赖 / 环境**
- 使用 Codex provider 时用户本机必须安装 `codex` 并已完成 `codex auth`（OpenAI 鉴权）。
- Codex 默认参数将使用 `--dangerously-bypass-approvals-and-sandbox`（别名 `--yolo`）与 `--skip-git-repo-check`，语义等价 Claude 的 `--dangerously-skip-permissions`，需在文档中明示风险。

**API 契约**
- `RalphEvent` 作为对 UI 的新统一事件模型，采用 **block-oriented** 设计（与 Claude 的 content block 模型对齐，以避免 M1 时 thinking 块、tool-input 流式、block pulse 动画等既有 UI 能力回归）。`kind` 取值：`block_start` / `block_delta` / `block_stop` / `tool_result` / `message_start` / `result` / `raw`。**替代**原先的 `stream_event` / `tool_result_event` / `ralph_result`；UI 层需要同步适配（前端 UI 豁免 TDD，但需人工验证 golden path）。
- Codex provider 以**合成 block 事件**的方式把 Codex 粗粒度的 `item.started/completed` 映射到 block 模型（每个 Codex item 合成为一个 block 的 start + delta + stop 序列）。

**不在本次范围**
- Codex session 续跑（`codex exec resume`）——ralph 当前每轮独立调用，本次不引入 session。
- Gemini CLI、Cursor CLI 等其他 provider——本次只交付 Claude / Codex 两个 provider，但接口设计需允许未来无改动地新增。
- 后端测试框架搭建——项目目前无 vitest/jest，provider 单测将随本次新增测试框架或以 `tsx`/`node --test` 形式最小落地。
