# PRD: Ralph Dashboard V2 - 文件夹选择、PRD 生成与 Claude Code 交互

## Introduction

Ralph Dashboard V1 已实现基础功能：手动输入项目路径、一键触发 Ralph 执行、实时终端输出和进度展示。V2 在此基础上增强三个方向：

1. **文件夹选择器** — 通过文件树浏览服务器上的目录，替代纯手动输入路径，降低出错率
2. **PRD 生成工作流** — 在页面上描述功能需求，通过 Claude Code 生成结构化 PRD 并保存为 prd.json，打通"需求 → PRD → Ralph 执行"的完整链路
3. **Claude Code 对话交互** — 聊天式 UI 与 Claude Code 对话，支持在项目上下文中提问、生成代码、审查等操作

核心价值：将"选项目 → 写需求 → 生成 PRD → 触发 Ralph"的完整工作流搬到浏览器中完成，用户无需切换终端。

**技术栈：** Next.js (React) + TypeScript（沿用 V1）

## Goals

- 提供文件树浏览器，让用户在页面上点选服务器文件夹，同时保留手动输入路径的方式
- 提供专门的 PRD 生成表单 UI，用户填写项目名和功能描述后，通过 Claude Code 生成结构化 PRD
- 生成的 PRD 可预览、编辑并一键保存为项目的 `scripts/ralph/prd.json`
- 提供聊天式 Claude Code 交互界面，支持在项目上下文中自由对话
- PRD 生成表单底层复用 Claude Code 对话能力，PRD 生成过程在聊天区域可见

## User Stories

### US-001: 文件夹列表 API
**Description:** As a developer, I need a backend API to list directory contents so that the frontend can render a file tree.

**Acceptance Criteria:**
- [ ] 创建 `GET /api/filesystem/list` 路由，接收 query param `path`（默认为 `/`）
- [ ] 返回 JSON: `{ path: string, items: Array<{ name: string, type: 'directory' | 'file', path: string }> }`
- [ ] 只返回目录（不返回文件），按名称字母排序
- [ ] 隐藏以 `.` 开头的目录（如 `.git`、`.node_modules`），但允许通过 `showHidden=true` 参数显示
- [ ] 路径安全校验：必须为绝对路径、不含 `..`、不允许访问 `/etc`、`/var`、`/sys` 等系统目录
- [ ] 路径不存在或无权限时返回 `{ error: string }`
- [ ] Typecheck passes

### US-002: 文件夹选择器 UI 组件
**Description:** As a user, I want to browse and select a project folder visually so that I don't need to type the full path manually.

**Acceptance Criteria:**
- [ ] 在路径输入框旁边添加"浏览"按钮，点击后弹出文件夹选择弹窗（Modal）
- [ ] 弹窗内展示文件树，支持点击目录展开/折叠子目录（懒加载，点击时调用 list API）
- [ ] 显示当前已选中路径的面包屑导航（如 `/Users / taobinxian / my-project`）
- [ ] 目录旁显示标识：检测到 `.git` 目录的文件夹显示 Git 图标，检测到 `scripts/ralph` 的显示 Ralph 图标
- [ ] 点击"选择"按钮将路径填入输入框并自动触发校验
- [ ] 保留现有手动输入路径功能不变
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-003: Claude Code 会话管理 API
**Description:** As a developer, I need backend APIs to create and manage Claude Code sessions so that the frontend can interact with Claude Code.

**Acceptance Criteria:**
- [ ] 创建 `lib/claude-session-manager.ts` 单例模块
- [ ] `create(projectPath: string)` 方法：在指定项目目录下通过 `child_process.spawn` 启动 `claude --print -p <prompt>` 进程，返回 sessionId
- [ ] `send(sessionId: string, message: string)` 方法：向指定会话发送新消息（启动新的 `claude --print -p <message>` 进程，附带 `--continue` 参数以延续上下文）
- [ ] `stop(sessionId: string)` 方法：终止当前正在运行的 Claude 进程
- [ ] `getAll()` 方法：返回所有活跃会话列表
- [ ] 每个会话维护消息历史记录：`Array<{ role: 'user' | 'assistant', content: string, timestamp: number }>`
- [ ] 会话的 Claude 进程 stdout 通过 WebSocket 实时推送给前端（复用现有 WebSocket 基础设施，增加 type: 'claude-session'）
- [ ] 创建 `POST /api/claude/create` 路由：`{ projectPath: string }` → `{ sessionId: string }`
- [ ] 创建 `POST /api/claude/send` 路由：`{ sessionId: string, message: string }` → `{ success: boolean }`
- [ ] 创建 `POST /api/claude/stop` 路由：`{ sessionId: string }` → `{ success: boolean }`
- [ ] 创建 `GET /api/claude/history` 路由：`{ sessionId: string }` → `{ messages: Message[] }`
- [ ] Typecheck passes

### US-004: Claude Code 聊天 UI
**Description:** As a user, I want a chat interface to interact with Claude Code so that I can ask questions and get help within the project context.

**Acceptance Criteria:**
- [ ] 在页面上新增"Claude 对话"标签页/面板（与现有终端输出区域切换或并列）
- [ ] 聊天界面采用气泡式布局：用户消息靠右蓝色气泡，Claude 回复靠左灰色气泡
- [ ] Claude 回复内容支持 Markdown 渲染（代码块语法高亮、列表、标题等）
- [ ] 底部输入框支持多行输入（Shift+Enter 换行，Enter 发送）
- [ ] 发送消息后显示"思考中..."加载指示器
- [ ] Claude 进程的 stdout 通过 WebSocket 实时流式追加到当前 assistant 气泡中（打字机效果）
- [ ] 进程完成后消息状态变为"已完成"
- [ ] 选择项目路径后自动创建对应的 Claude 会话（切换项目则切换会话）
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-005: PRD 生成表单 UI
**Description:** As a user, I want a dedicated form to describe features and generate a PRD so that I can quickly go from idea to structured requirements.

**Acceptance Criteria:**
- [ ] 在页面上新增"生成 PRD"入口按钮（在控制区域旁边），点击弹出 PRD 生成表单弹窗
- [ ] 表单字段：项目名称（预填当前项目目录名）、功能描述（多行文本域，placeholder 示例："添加用户通知系统，支持站内通知和邮件通知"）
- [ ] 点击"生成"按钮后：弹窗关闭，自动切换到 Claude 对话面板
- [ ] 底层向 Claude Code 会话发送预构建 prompt：`请为以下功能生成 Ralph 格式的 prd.json：\n\n项目名称：{projectName}\n功能描述：{description}\n\n要求：输出完整的 prd.json JSON，遵循 Ralph PRD 格式（包含 project、branchName、description、userStories 数组），每个 story 要足够小可在一次迭代内完成。`
- [ ] Claude 的回复在聊天面板中实时展示生成过程
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-006: PRD 预览与保存
**Description:** As a user, I want to preview and save the generated PRD so that Ralph can execute it.

**Acceptance Criteria:**
- [ ] Claude 回复包含 JSON 代码块时，自动在消息下方显示"预览 PRD"和"保存为 prd.json"操作按钮
- [ ] 检测逻辑：正则匹配回复中的 ```json ... ``` 代码块，解析后验证是否包含 `project`、`branchName`、`userStories` 字段
- [ ] 点击"预览 PRD"展开一个结构化预览面板：显示项目名、分支名、每个用户故事的 ID/标题/验收标准
- [ ] 预览面板中可展开/折叠每个故事的详细信息
- [ ] 点击"保存为 prd.json"调用 `POST /api/ralph/save-prd`，将 JSON 写入项目的 `scripts/ralph/prd.json`
- [ ] 创建 `POST /api/ralph/save-prd` 路由：接收 `{ projectPath: string, prd: object }`，写入文件，返回 `{ success: boolean }`
- [ ] 保存前检查是否已存在 prd.json，若存在则提示"将覆盖现有 PRD，是否继续？"
- [ ] 保存成功后显示提示，并在控制区域的"启动 Ralph"按钮旁显示"PRD 已就绪"标识
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

## Functional Requirements

- FR-1: `GET /api/filesystem/list?path=xxx` — 列出指定目录下的子目录
- FR-2: `POST /api/claude/create` — 在指定项目路径下创建 Claude Code 会话
- FR-3: `POST /api/claude/send` — 向指定会话发送消息并获取回复
- FR-4: `POST /api/claude/stop` — 终止指定会话的当前 Claude 进程
- FR-5: `GET /api/claude/history` — 获取指定会话的消息历史
- FR-6: `POST /api/ralph/save-prd` — 将 PRD JSON 写入项目的 `scripts/ralph/prd.json`
- FR-7: WebSocket 扩展 — 现有 `/api/ralph/ws` 端点增加 `type: 'claude-session'` 消息类型，推送 Claude 进程输出
- FR-8: PRD 生成底层使用 Claude Code 会话，发送包含 Ralph PRD 格式要求的 prompt
- FR-9: 前端检测 Claude 回复中的 JSON 代码块，自动渲染预览和保存按钮
- FR-10: 文件夹选择器弹窗懒加载目录内容，支持展开/折叠

## Non-Goals

- **不做** 在页面上直接编辑 prd.json 的字段级编辑器（用户可在聊天中要求 Claude 修改）
- **不做** Claude Code 的完整终端模拟（不支持 PTY、不支持文件编辑确认等交互式操作）
- **不做** 多轮 PRD 迭代优化 UI（用户可在聊天中自然语言要求修改，但不做专门的"重新生成"/"优化"按钮）
- **不做** Claude 会话的持久化到数据库（会话仅在内存中，服务重启后丢失）
- **不做** 文件上传/下载功能
- **不做** 文件内容预览（文件夹选择器只展示目录结构，不展示文件内容）

## Design Considerations

- 页面整体布局升级为多标签/多面板：
  - 顶部：项目路径（输入框 + 浏览按钮）+ 控制区（启动/停止 Ralph、生成 PRD 按钮）
  - 左侧面板：进度面板（保留 V1）
  - 右侧区域切换：终端输出 | Claude 对话（Tab 切换）
- 文件夹选择弹窗：全屏 Modal，左侧文件树，右侧当前路径信息 + 确认按钮
- 聊天 UI：参考主流 AI 对话界面（ChatGPT 风格），支持 Markdown 渲染
- Claude 回复中的 JSON 代码块渲染为可操作卡片（预览/保存按钮）
- 使用 `react-markdown` + `react-syntax-highlighter` 渲染 Markdown 和代码高亮

## Technical Considerations

- **Claude Code CLI 交互方式**：使用 `claude --print -p "<message>"` 非交互模式执行单次对话；使用 `--continue` 参数延续对话上下文
- **会话管理**：每个项目路径对应一个会话，会话内多次调用 `claude --print -p --continue` 保持上下文连续
- **WebSocket 复用**：扩展现有 WebSocket 端点，通过 `type` 字段区分 Ralph 执行输出和 Claude 会话输出
- **进程并发**：同一时间一个会话只能有一个 Claude 进程在运行（用户发送新消息时，前一个必须完成或被取消）
- **文件系统安全**：文件夹列表 API 需限制可访问的根路径范围，防止浏览敏感系统目录
- **Markdown 渲染安全**：使用 `react-markdown` 时禁用 `allowDangerousHtml`，防止 XSS

## Success Metrics

- 从打开 Dashboard 到 PRD 生成完成的完整流程可在 5 分钟内走通（选项目 → 描述需求 → 生成 PRD → 保存 → 启动 Ralph）
- 文件夹选择器比手动输入路径减少操作失误（路径校验失败率降低）
- Claude 对话回复延迟不超过 2 秒（首字符输出时间）

## Open Questions

- `claude --print --continue` 是否能稳定延续上下文？是否需要改用 Claude Code SDK 的编程式 API？
- 文件夹选择器是否需要设置"常用目录"书签功能？
- 是否需要限制 Claude 会话的并发数量（防止 API 速率限制）？
- PRD 生成的 prompt 模板是否需要支持用户自定义？
