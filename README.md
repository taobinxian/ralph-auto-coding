# Ralph Dashboard

基于 [Ralph](https://github.com/snarktank/ralph/) 的 Claude Code 可视化管理平台。在浏览器中选择项目、触发 Ralph 自主编程循环、实时查看 Claude 的思考过程和工具调用，并与 Claude Code 直接对话。

## 核心功能

- **项目管理** — 文件夹浏览器选择项目，路径校验（Git 仓库 + Ralph 配置 + Claude CLI）
- **Ralph 执行** — 一键启动/停止，实时流式终端输出，多实例并行监控
- **结构化渲染** — 思考过程、工具调用（Bash/Read/Edit/Write/Grep/Glob）、代码 Diff 可视化
- **进度追踪** — prd.json 用户故事进度面板，WebSocket 实时推送 + 轮询双通道
- **Claude 对话** — 聊天式交互，Markdown 渲染，流式输出，会话历史切换
- **PRD 工作流** — 页面描述需求 → Claude 生成 PRD → 预览/保存 prd.json → 启动 Ralph
- **实例监控** — 扫描系统所有 Ralph 进程（Dashboard + 外部终端启动的），统一管理

## 技术栈

- **前端** — Next.js 15 + React 19 + TypeScript + Tailwind CSS
- **后端** — Next.js App Router (API Routes) + 自定义 WebSocket Server
- **核心引擎** — RalphRunner（Node.js 迭代循环，替代 ralph.sh）
- **测试** — Playwright e2e

## 快速开始

### 前提条件

- Node.js 18+
- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) 已安装（`npm install -g @anthropic-ai/claude-code`）
- Git

### 安装

```bash
git clone https://codeup.aliyun.com/deepinnet/deepinnet-tools/ralph-dashboard.git
cd ralph-dashboard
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

访问 `http://localhost:3001`

### 使用流程

1. 输入项目路径（或点击"浏览"选择文件夹），校验通过后显示控制面板
2. 点击 **启动 Ralph** — 在终端输出面板实时查看 Claude 的执行过程
3. 点击 **生成 PRD** — 描述功能需求，Claude 生成结构化 PRD，一键保存后启动 Ralph 执行
4. 切换到 **Claude 对话** — 自由与 Claude Code 交互，提问、审查代码、生成文件

## 项目结构

```
ralph-dashboard/
├── src/
│   ├── app/                    # Next.js App Router
│   │   ├── api/                # 后端 API Routes
│   │   │   ├── claude/         # Claude 会话管理（create/send/stop/history/sessions）
│   │   │   ├── filesystem/     # 文件系统浏览（list）
│   │   │   ├── ralph/          # Ralph 管理（start/stop/status/instances/progress/save-prd/archive/kill）
│   │   │   └── validate-path/  # 路径校验
│   │   ├── page.tsx            # 主页面
│   │   ├── layout.tsx          # 根布局（字体 + 主题）
│   │   └── globals.css         # CSS 变量设计系统
│   ├── components/             # React 组件
│   │   ├── chat/               # 聊天子组件（ThinkingBlock/ToolCallBlock/ToolResultBlock/DiffView）
│   │   ├── ChatPanel.tsx       # Claude 对话面板
│   │   ├── TerminalOutput.tsx  # Ralph 终端输出
│   │   ├── ProgressPanel.tsx   # PRD 进度面板
│   │   ├── InstanceList.tsx    # 实例监控列表
│   │   ├── FolderPicker.tsx    # 文件夹选择器
│   │   └── PrdForm.tsx         # PRD 生成表单
│   ├── lib/                    # 后端业务逻辑
│   │   ├── ralph-runner.ts     # Ralph 迭代引擎（替代 ralph.sh）
│   │   ├── process-manager.ts  # 进程管理器（单例）
│   │   ├── claude-session-manager.ts  # Claude 会话管理器（单例）
│   │   ├── stream-parser.ts    # 流式事件解析引擎（ChatBlock 解析）
│   │   └── format-utils.ts     # 工具函数
│   ├── types/                  # 共享 TypeScript 类型
│   └── server.ts               # 自定义服务器（HTTP + WebSocket）
├── scripts/
│   ├── ralph/                  # Ralph 运行时配置
│   │   ├── CLAUDE.md           # Ralph Agent 指令
│   │   ├── prd.json            # 当前 PRD（用户故事列表）
│   │   ├── progress.txt        # 执行进度日志
│   │   └── archive/            # 历史 PRD 归档
│   ├── setup-ralph.sh          # Ralph 一键安装脚本
│   └── start-dashboard.sh      # 生产模式自动恢复启动脚本
├── e2e/                        # Playwright e2e 测试
├── docs/                       # PRD 文档 + 截图
└── .claude/skills/             # Claude Code Skills（prd/ralph）
```

## 开发说明

### 端口

- 默认端口 3000 可能被 Docker 占用，建议使用 `PORT=3001`
- e2e 测试使用端口 3099（`playwright.config.ts` 中配置）

### Ralph 执行期间的注意事项

Ralph 会修改项目源码，在 `npm run dev` 模式下可能导致 Next.js 编译缓存损坏。推荐：

- 日常跑 Ralph 用 `npm run serve`（生产模式 + 自动恢复）
- 开发 Dashboard UI 时才用 `npm run dev`

### 运行测试

```bash
# 安装浏览器（首次）
npx playwright install chromium

# 运行 e2e 测试
npm run test:e2e
```

## License

MIT
