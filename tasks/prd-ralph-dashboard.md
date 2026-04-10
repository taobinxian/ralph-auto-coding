# PRD: Ralph Claude Code Dashboard

## Introduction

Ralph 是一个基于 Claude Code 的自主 AI 编程循环系统，通过 `ralph.sh` 脚本读取 `prd.json` 中的用户故事，逐个迭代实现并提交代码。目前 Ralph 的使用方式是纯命令行：手动编辑 `prd.json`、在终端运行脚本、通过 `progress.txt` 查看结果。

Ralph Dashboard 是一个 Web 界面，让用户可以在浏览器中选择本机项目文件夹、一键触发 Ralph 执行、并实时观察执行过程（包括终端输出流和结构化进度摘要），降低使用门槛，提升可观测性。

**技术栈：** Next.js (React) + TypeScript，全栈一体。

**部署场景：** 局域网内多人使用，部署在内网服务器上。

## Goals

- 提供 Web 界面让用户输入/选择本机文件夹路径来指定项目
- 一键触发 Ralph 自主编程循环（调用 `ralph.sh --tool claude`）
- 实时推送 Ralph 子进程的 stdout 输出到浏览器（终端级实时体验）
- 解析并展示 `progress.txt` 的结构化进度摘要（用户故事完成状态）
- 局域网内可访问，支持多项目并行执行（后端不限制并发数，UI 提示当前运行数量供用户自行判断）

## User Stories

### US-001: 项目路径输入与校验
**Description:** As a user, I want to input a folder path so that Ralph knows which project to work on.

**Acceptance Criteria:**
- [ ] 页面顶部有一个文本输入框，用于输入项目的绝对路径
- [ ] 输入路径后，后端校验该路径是否存在、是否为 git 仓库、是否包含 `scripts/ralph/ralph.sh` 和 `scripts/ralph/prd.json`
- [ ] 后端校验 `claude` CLI 是否可用（`which claude`），不可用时显示安装提示
- [ ] 校验结果实时显示（路径有效显示绿色勾，无效显示红色错误信息并说明具体原因：路径不存在 / 非 git 仓库 / 缺少 ralph.sh / 缺少 prd.json）
- [ ] 有效路径可点击"启动 Ralph"按钮
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-002: 触发 Ralph 执行
**Description:** As a user, I want to click a button to start Ralph execution so that the autonomous coding loop begins.

**Acceptance Criteria:**
- [ ] 点击"启动 Ralph"按钮后，后端在指定项目目录下执行 `scripts/ralph/ralph.sh --tool claude`
- [ ] 按钮状态变为"执行中..."并禁用，防止重复触发
- [ ] 后端以子进程方式运行 ralph.sh，不阻塞 API 响应
- [ ] 支持设置最大迭代次数（默认 10，可在界面上修改）
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-003: prd.json 用户故事进度展示
**Description:** As a user, I want to see a structured progress panel so that I can quickly understand which user stories are done.

**Acceptance Criteria:**
- [ ] 页面侧边有一个进度面板，展示 `prd.json` 中每个用户故事的完成状态
- [ ] 每个故事显示：ID、标题、状态（passes: true/false 对应绿色"完成"/灰色"待处理"徽章）
- [ ] 每隔 5 秒轮询读取项目目录下的 `scripts/ralph/prd.json` 并更新状态
- [ ] 显示总体进度条（已完成/总数）
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-004: stdout 实时输出流
**Description:** As a user, I want to see Ralph's terminal output in real-time so that I know exactly what it's doing.

**Acceptance Criteria:**
- [ ] 页面右侧有一个终端风格的输出区域（深色背景、等宽字体）
- [ ] Ralph 子进程的 stdout/stderr 通过 WebSocket 实时推送到浏览器
- [ ] 输出自动滚动到底部，用户可手动上滚查看历史输出
- [ ] 输出区域支持 ANSI 颜色码的基本渲染（如 Ralph 的彩色分隔线）
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-005: 停止 Ralph 执行
**Description:** As a user, I want to stop a running Ralph process so that I can interrupt it if needed.

**Acceptance Criteria:**
- [ ] 执行中时显示红色"停止"按钮
- [ ] 点击后向后端发送停止请求，后端 kill Ralph 子进程及其子树
- [ ] 停止后按钮恢复为"启动 Ralph"
- [ ] 终端输出区显示"已手动停止"提示
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

### US-006: 执行状态持久化与恢复
**Description:** As a user, I want to see the status of running tasks when I refresh the page so that I don't lose context.

**Acceptance Criteria:**
- [ ] 后端在内存中维护当前所有运行中的 Ralph 进程信息（项目路径、PID、启动时间）
- [ ] 后端为每个任务缓存最近 1000 行输出到内存环形缓冲区
- [ ] 页面加载时通过 API 获取当前运行状态，如有进行中的任务则自动连接 WebSocket，先回放缓存的历史输出再接收实时流
- [ ] 页面刷新不会中断后端 Ralph 进程
- [ ] Typecheck passes
- [ ] Verify in browser using dev-browser skill

## Functional Requirements

- FR-1: 提供 `POST /api/validate-path` 接口，接收路径字符串，返回校验结果（是否存在、是否 git 仓库、是否有 ralph.sh、是否有 prd.json、claude CLI 是否可用）
- FR-2: 提供 `POST /api/ralph/start` 接口，接收项目路径和最大迭代次数，启动 Ralph 子进程，返回任务 ID
- FR-3: 提供 `POST /api/ralph/stop` 接口，接收任务 ID，终止对应 Ralph 子进程
- FR-4: 提供 `GET /api/ralph/status` 接口，返回所有当前运行中的 Ralph 任务列表
- FR-5: 提供 WebSocket 端点 `/api/ralph/ws?taskId=xxx`，实时推送指定任务的 stdout/stderr 输出；新连接时先回放内存缓存的最近 1000 行历史输出
- FR-6: 提供 `GET /api/ralph/progress?path=xxx` 接口，读取指定项目的 `prd.json` 并返回用户故事状态
- FR-7: 前端使用 WebSocket 接收实时输出，使用轮询获取 prd.json 进度
- FR-8: 后端使用 Node.js `child_process.spawn` 运行 `ralph.sh`，捕获 stdout/stderr 并通过 WebSocket 广播
- FR-9: 后端为每个任务维护环形缓冲区（最近 1000 行），供 WebSocket 重连时回放

## Non-Goals

- **不做** PRD 在线编辑功能（用户在本地或 Claude Code 中编辑 prd.json）
- **不做** 用户认证/权限管理（局域网信任环境）
- **不做** 并发队列调度（不限制并行数，不做排队机制，用户自行决定是否并行多个项目）
- **不做** 历史执行记录持久化到数据库（MVP 阶段只看当前/最近一次）
- **不做** 文件浏览器/文件树展示（用户直接输入路径）
- **不做** Ralph 配置项的 UI 编辑（如修改 CLAUDE.md）

## Design Considerations

- 整体布局采用单页应用，上方为项目路径输入+控制区，左侧为进度面板，右侧为终端输出区
- 终端输出区使用深色主题（类似 VS Code 终端），等宽字体，支持 ANSI 颜色
- 进度面板使用卡片式布局，每个用户故事一张卡片，绿色/灰色标识完成状态
- 响应式设计，最小支持 1280px 宽度
- 可考虑使用 `xterm.js` 渲染终端输出，或轻量的 ANSI-to-HTML 方案

## Technical Considerations

- **Next.js App Router** + Server Actions / Route Handlers
- **WebSocket**: 使用 Next.js 自定义 server 或独立 WebSocket 服务（Next.js 原生不支持 WebSocket，需要自定义 server 或使用 Socket.IO）
- **子进程管理**: 使用 `child_process.spawn` 并监听 `stdout`/`stderr` 的 `data` 事件，通过 WebSocket 转发
- **进程清理**: 服务器关闭时需清理所有 Ralph 子进程，避免僵尸进程
- **路径安全**: 后端必须校验路径，防止路径遍历攻击（虽然是局域网，但仍需基本防护）
- **网络绑定**: Next.js 启动时需绑定 `0.0.0.0`（而非默认 `localhost`），才能被局域网内其他机器访问
- **ANSI 渲染**: 前端可使用 `ansi-to-html` 或 `xterm.js` 来渲染带颜色的终端输出

## Success Metrics

- 用户从打开 Dashboard 到看到 Ralph 开始执行的操作不超过 3 步（输入路径 → 校验通过 → 点击启动）
- Ralph 输出延迟不超过 500ms（从子进程输出到浏览器展示）
- 进度面板在故事完成后 10 秒内更新状态

## Open Questions

- WebSocket 方案选型：使用 Next.js 自定义 server 还是独立的 WebSocket 服务？Socket.IO vs 原生 WebSocket？
- 环形缓冲区 1000 行是否足够？是否需要可配置？
- 后续是否需要将执行历史持久化到文件/数据库（当前 MVP 仅内存缓存，服务重启后丢失）？
