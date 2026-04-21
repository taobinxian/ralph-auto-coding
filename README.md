# Ralph Dashboard

基于 [Ralph](https://github.com/snarktank/ralph/) 的 Claude Code 可视化管理平台。在浏览器中选择项目、触发 Ralph 自主编程循环、实时查看 Claude 的思考过程和工具调用，并与 Claude Code 直接对话。

## 核心功能

### 项目管理
- **文件夹浏览器** — 点击"浏览"打开文件夹选择器，支持懒加载目录树，Git/Ralph 项目标识
- **路径校验** — 自动检测 Git 仓库、Ralph 配置、Claude CLI 可用性
- **一键初始化** — 非 Git 目录提示"初始化 Git"，缺少 Ralph 提示"初始化 Ralph"（自动执行 setup-ralph.sh）
- **文件树查看** — 浏览项目文件结构，点击文件打开代码查看器（语法高亮 + 行号 + 复制）

### Ralph 执行
- **一键启动/停止** — 支持设置最大迭代次数，归档确认（检测分支切换自动归档历史）
- **RalphRunner 引擎** — Node.js 原生迭代循环替代 ralph.sh，直接获取 stream-json 事件流
- **结构化终端输出** — 思考过程（可折叠）、工具调用（彩色工具名 + 参数摘要）、工具结果（差异化渲染）、代码 Diff（红绿高亮）
- **可折叠迭代** — 已完成迭代自动收起为单行摘要，新迭代到来时自动折叠上一个
- **多实例监控** — 扫描系统所有 Ralph 进程（Dashboard 启动 + 外部终端启动），统一管理、终止

### Claude Code 对话
- **终端风格聊天 UI** — 全宽消息布局，绿色提示符，Markdown 渲染，代码块语法高亮 + 复制按钮
- **流式增量输出** — `--include-partial-messages` 逐字显示，思考过程/工具调用实时可视化
- **会话管理** — 侧边栏切换历史会话，会话持久化（服务运行期间）
- **执行统计** — 耗时、token 用量、API 费用、工具调用次数、文件变更摘要
- **键盘快捷键** — Enter 发送、Shift+Enter 换行、Cmd+C 中断、Cmd+L 清屏
- **中文输入法兼容** — IME 组合输入期间不触发发送

### PRD 工作流
- **生成 PRD** — 页面表单描述需求 → Claude 生成结构化 prd.json（自动注入项目结构约束）
- **预览/保存** — 检测 Claude 回复中的 JSON 代码块，底部操作栏一键预览和保存
- **启动执行** — 保存 prd.json 后直接启动 Ralph 执行

### 进度追踪
- **实时进度面板** — prd.json 用户故事进度，WebSocket 推送 + 5 秒轮询双通道
- **完成动画** — story 完成时进度条渐变发光 + 卡片脉冲高亮

### 用户认证
- **登录/注册** — JWT (HS256) + scrypt 密码哈希
- **路由保护** — Next.js Middleware 拦截，Cookie + Bearer 双通道
- **用户数据** — JSON 文件存储（data/users.json）

### 设计系统
- **深色主题** — Industrial Command Center 风格，CSS 变量色板，玻璃拟态
- **字体** — Outfit（UI）+ JetBrains Mono（代码）
- **微交互** — 入场动画、hover 悬浮、状态脉冲、渐变按钮

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端框架 | Next.js 15 + React 19 + TypeScript |
| 样式 | Tailwind CSS 4 + CSS 变量设计系统 |
| 后端 | Next.js App Router (API Routes) + 自定义 WebSocket Server |
| 核心引擎 | RalphRunner（Node.js 迭代循环，stream-json 事件流） |
| 流式解析 | stream-parser.ts（ChatBlock 联合类型，messageOffset 多轮支持） |
| 认证 | JWT (jose) + scrypt (node:crypto) |
| 测试 | Playwright e2e |

## 快速开始

### 前提条件

- Node.js 18+
- 至少一个 Agent CLI（按项目可切换，见下方「选择 CLI」）：
  - [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code)：`npm install -g @anthropic-ai/claude-code`
  - [OpenAI Codex CLI](https://developers.openai.com/codex)：`npm install -g @openai/codex`（需完成 `codex auth`）
- Git

### 选择 CLI（Claude vs Codex）

每个项目在 `scripts/ralph/prd.json` 顶层的 `cli` 字段决定使用哪个 Agent CLI：

```json
{ "project": "...", "cli": "codex", "userStories": [...] }
```

- `cli: "claude"`（默认，字段缺失时等价）：调用 `claude -p <prompt> --output-format stream-json --include-partial-messages --dangerously-skip-permissions`
- `cli: "codex"`：调用 `codex exec --json --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox <prompt>`

在 Dashboard 项目页上，验证通过后会出现 CLI 下拉切换（仅当 prd.json 已存在时可见），切换后立即写回 `prd.json`。

**安全提示**：两个 CLI 都以跳权限/跳沙箱的方式运行，等价于给 Agent 完整 shell 能力，请只在受控的仓库中使用。若临时需要强制 Claude 覆盖 Codex 选择，设置 `RALPH_DISABLE_CODEX=1` 即可。

### 安装

```bash
git clone https://github.com/taobinxian/ralph-auto-coding.git
cd ralph-auto-coding
npm install
```

### 启动

```bash
# 开发模式（带 HMR 热更新，适合开发 Dashboard 本身）
PORT=3001 npm run dev

# 生产模式（推荐日常使用，不会因 Ralph 修改源码导致服务崩溃）
npm run serve 3001

# 手动生产模式
npm run build && PORT=3001 npm run start
```

访问 `http://localhost:3001`（首次需注册账号）

### 使用流程

```
选择/输入项目路径 → 校验通过
  ├─ 缺少 Git？ → 点击"初始化 Git" → 自动 git init
  ├─ 缺少 Ralph？ → 点击"初始化 Ralph" → 自动 setup-ralph.sh
  └─ 校验通过 → 显示控制面板
       ├─ 启动 Ralph → 终端实时查看 Claude 执行（思考/工具调用/代码变更）
       ├─ 生成 PRD → 描述需求 → Claude 生成 prd.json → 保存 → 启动 Ralph
       ├─ Claude 对话 → 自由交互（提问/审查/生成代码/提交）
       └─ 文件树 → 浏览项目文件 → 点击查看代码
```

## 项目结构

```
ralph-auto-coding/
├── src/
│   ├── app/                    # Next.js App Router
│   │   ├── api/
│   │   │   ├── auth/           # 登录/注册（login/register）
│   │   │   ├── claude/         # Claude 会话（create/send/stop/history/sessions）
│   │   │   ├── filesystem/     # 文件系统（list/read）
│   │   │   ├── ralph/          # Ralph 管理（start/stop/status/instances/progress/
│   │   │   │                   #   save-prd/archive/check-archive/init/git-init/kill）
│   │   │   └── validate-path/  # 路径校验
│   │   ├── login/page.tsx      # 登录页
│   │   ├── page.tsx            # 主页面
│   │   ├── layout.tsx          # 根布局（字体 + 主题）
│   │   └── globals.css         # CSS 变量设计系统
│   ├── components/
│   │   ├── chat/               # 聊天子组件
│   │   │   ├── ThinkingBlock.tsx          # 思考过程（可折叠）
│   │   │   ├── ToolCallBlock.tsx          # 工具调用（终端风格）
│   │   │   ├── ToolResultBlock.tsx        # 工具结果（差异化渲染）
│   │   │   ├── DiffView.tsx              # 代码 Diff（红绿高亮）
│   │   │   └── CollapsibleIterationSection.tsx  # 可折叠迭代区块
│   │   ├── ChatPanel.tsx       # Claude 对话面板
│   │   ├── TerminalOutput.tsx  # Ralph 终端输出（结构化渲染）
│   │   ├── ProgressPanel.tsx   # PRD 进度面板
│   │   ├── InstanceList.tsx    # 实例监控列表
│   │   ├── FolderPicker.tsx    # 文件夹选择器
│   │   ├── FileTree.tsx        # 文件树浏览
│   │   ├── FileViewer.tsx      # 文件代码查看器
│   │   └── PrdForm.tsx         # PRD 生成表单
│   ├── lib/
│   │   ├── ralph-runner.ts     # Ralph 迭代引擎（替代 ralph.sh）
│   │   ├── process-manager.ts  # 进程管理器（单例）
│   │   ├── claude-session-manager.ts  # Claude 会话管理器
│   │   ├── stream-parser.ts    # 流式事件解析引擎
│   │   ├── auth.ts             # JWT 签发/验证
│   │   ├── user-store.ts       # 用户数据存储
│   │   ├── client-auth.ts      # 客户端 Token 解析
│   │   └── format-utils.ts     # 工具函数
│   ├── types/index.ts          # 共享 TypeScript 类型
│   ├── middleware.ts           # 路由认证拦截
│   └── server.ts               # 自定义服务器（HTTP + WebSocket）
├── scripts/
│   ├── ralph/                  # Ralph 运行时
│   │   ├── CLAUDE.md           # Ralph Agent 指令（含项目结构约束）
│   │   ├── prd.json            # 当前 PRD
│   │   ├── progress.txt        # 执行进度日志
│   │   └── archive/            # 历史归档
│   ├── setup-ralph.sh          # Ralph 一键安装脚本
│   └── start-dashboard.sh      # 生产模式自动恢复启动脚本
├── e2e/                        # Playwright e2e 测试
├── docs/                       # PRD 文档
└── .claude/skills/             # Claude Code Skills（prd/ralph）
```

## 开发说明

### 端口

- 默认端口 3000 可能被 Docker 占用，建议使用 `PORT=3001`
- e2e 测试使用端口 3099（`playwright.config.ts` 中配置）

### 开发 vs 生产

| 场景 | 命令 | 说明 |
|------|------|------|
| 开发 Dashboard UI | `PORT=3001 npm run dev` | HMR 热更新，不要同时跑 Ralph |
| 跑 Ralph | `npm run serve 3001` | 生产模式 + 自动恢复，不怕源码变化 |
| 一次性启动 | `npm run build && PORT=3001 npm run start` | 手动生产模式 |

### 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | 3000 | 服务端口 |
| `JWT_SECRET` | `ralph-dashboard-dev-secret` | JWT 签名密钥（生产环境必须修改） |
| `RALPH_DISABLE_CODEX` | — | 设为 `1` 或 `true` 时拒绝使用 Codex CLI（即便 prd.json 声明 `cli: "codex"`），作为 Codex 侧异常的紧急逃生舱 |

### 运行测试

```bash
# 单元测试（provider / runner / CLI 检测）
npm run test:providers

# e2e 测试
npx playwright install chromium   # 首次安装浏览器
npm run test:e2e
```

## License

MIT
