# cli-providers

Ralph 与底层 Agent CLI 的抽象层。每个 provider 负责：
- 构造 CLI 子进程参数（`buildArgs` / `buildSpawnOptions`）
- 把 CLI stdout 的 JSONL 事件解析为统一 `RalphEvent[]`（`parseLine`）
- 标记一轮迭代结束（`isTurnEnd`）

## 接口与事件模型

见 [types.ts](./types.ts)。`RalphEvent` 采用 **block-oriented** 设计（与 Claude 原生 content block 同构），kind 取值：

- `block_start` / `block_delta` / `block_stop`：段落级文本 / thinking / tool_use 的开始、增量、结束
- `tool_result`：工具执行结果
- `message_start`：新 assistant 消息开始（重置 block index offset）
- `result`：本轮结束（带 `success` / `error` / `usage`）
- `raw`：provider 未识别或不需要上屏的透传事件

## 已有 provider

- [claude.ts](./claude.ts) — Claude Code CLI（`--output-format stream-json --include-partial-messages`）。几乎直通映射。
- [codex.ts](./codex.ts) — OpenAI Codex CLI（`exec --json`）。用 `item.id → block_index` 映射合成 block 事件。

## 新增第三个 provider

1. 新增 `src/lib/cli-providers/<name>.ts`，实现 `CliProvider` 接口
2. 在 [index.ts](./index.ts) 的 `createProvider` switch 里新增分支
3. 把 `ProviderName` 字面量类型拓宽到新 CLI
4. 新增 `<name>.test.ts`（`node:test`），覆盖所有 spec scenario
5. 更新 [cli-detect.ts](../cli-detect.ts) 的 `VALID_PROVIDERS` 和 `installHint`
6. 在 UI 的 CLI 下拉（[page.tsx](../../app/page.tsx)）新增选项

Runner 侧无需任何改动——`RalphRunner` 只依赖接口。

## 测试

```bash
npm run test:providers
```

测试覆盖：
- 每个 provider 的 `buildArgs` / `buildSpawnOptions` / `parseLine`（所有 scenario）/ `isTurnEnd`
- `consumeProviderStream` 的行缓冲、多事件展开、turnEnd 检测
- `RalphRunner` 的 provider 注入、isTurnEnd 驱动成败、spawn 错误处理
- `cli-detect` 的 prd.json cli 字段解析
