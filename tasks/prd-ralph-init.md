# PRD: 项目 Ralph 自动初始化

## Introduction

当用户在 Dashboard 中选择一个未安装 Ralph 的项目时（路径校验显示"缺少 scripts/ralph/ralph.sh"），弹出 Modal 询问用户是否初始化 Ralph。用户确认后，后端在目标项目目录下执行 `setup-ralph.sh` 脚本完成初始化，初始化完成后自动重新校验路径。

## Goals

- 降低新项目接入 Ralph 的门槛，无需手动执行 setup-ralph.sh
- 校验失败时自动识别"可初始化"场景并引导用户
- 初始化完成后无缝衔接到正常的启动流程

## User Stories

### US-001: Ralph 初始化 API

**Description:** As a developer, I need a backend API to run setup-ralph.sh in a target project directory.

**Acceptance Criteria:**

- 创建 `src/app/api/ralph/init/route.ts`，导出 `POST` 函数
- 请求体 JSON 格式：`{ projectPath: string }`
- 路径安全校验（复用 validate-path 的模式）：必须为绝对路径（`projectPath.startsWith("/")`），不含 `..`（`projectPath.includes("..")`），不在系统目录（`/etc`、`/var`、`/sys`、`/proc`、`/dev`、`/private`）。任一检查失败返回 `{ success: false, error: "路径不安全" }` + status 400
- 校验 projectPath 存在且为目录（使用 `node:fs/promises` 的 `stat`），失败返回 `{ success: false, error: "路径不存在或不是目录" }` + status 400
- 校验 projectPath 是 Git 仓库（检查 `{projectPath}/.git` 是否存在），失败返回 `{ success: false, error: "非 Git 仓库，请先执行 git init" }` + status 400
- 获取 Dashboard 自身的 setup-ralph.sh 路径：`path.resolve(process.cwd(), 'scripts/setup-ralph.sh')`，校验该文件存在，不存在返回 `{ success: false, error: "Dashboard 的 setup-ralph.sh 不存在" }` + status 500
- 使用 `child_process.execFile('bash', [setupScriptPath, '--no-skills'], { cwd: projectPath, timeout: 30000 })` 执行脚本。`--no-skills` 跳过 skills 安装（目标项目不需要 Dashboard 的 skills）
- 执行成功（exit code 0）返回 `{ success: true }`
- 执行失败返回 `{ success: false, error: stderr内容或 "初始化脚本执行失败 (exit code: N)" }`
- 在 `src/types/index.ts` 中添加 `RalphInitResponse` 类型：`{ success: boolean, error?: string }`
- Typecheck passes
- E2E 验证：使用 curl 测试——对一个有 .git 但无 scripts/ralph 的目录调用 `POST /api/ralph/init`，确认返回 `{ success: true }`，确认 `scripts/ralph/ralph.sh` 和 `scripts/ralph/CLAUDE.md` 文件已在目标目录中创建

### US-002: 初始化确认 Modal 与自动重新校验

**Description:** As a user, I want to be prompted to initialize Ralph when the project lacks it, and have the path re-validated automatically after initialization.

**Acceptance Criteria:**

- 在 `src/app/page.tsx` 中新增状态：`initModal`（`{ open: boolean }`，默认 `{ open: false }`）和 `initializing`（boolean，默认 false）和 `initError`（`string | null`，默认 null）和 `initSuccess`（boolean，默认 false）
- 判断"可初始化"条件：`result` 不为 null 且 `result.checks.exists === true && result.checks.isDirectory === true && result.checks.isGitRepo === true && (result.checks.hasRalphSh === false || result.checks.hasPrdJson === false)`。将此条件计算为 `const canInitRalph = ...` 变量
- 当 `canInitRalph` 为 true 时，在现有的校验错误信息（红色文字，如"缺少 scripts/ralph/ralph.sh"）下方渲染一个蓝色提示区域：背景 `bg-blue-500/10 border border-blue-500/20 rounded-lg p-3 mt-2`，内容为文字"该项目是有效的 Git 仓库，但尚未安装 Ralph 运行环境。" + 右侧"初始化 Ralph"按钮
- "初始化 Ralph"按钮样式：`rounded-lg px-4 py-1.5 text-sm font-medium text-white` + `background: linear-gradient(135deg, var(--color-accent), #2563eb)`（与设计系统一致），点击后设置 `initModal.open = true`
- Modal 容器样式复用归档确认 Modal 样式：外层 `fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm`，内层 `mx-4 w-full max-w-md rounded-2xl p-6 shadow-2xl bg-slate-900/90 backdrop-blur-xl border border-white/10`
- Modal 标题："初始化 Ralph"，使用 `text-lg font-semibold` + `color: var(--color-text-primary)`
- Modal 正文："该项目尚未安装 Ralph 运行环境，是否立即初始化？"，换行后显示灰色说明文字（`text-xs` + `color: var(--color-text-muted)`）："将安装 ralph.sh、CLAUDE.md、prd.json.example 到 scripts/ralph/ 目录"
- Modal 底部两个按钮："取消"（`bg-white/10 border-white/20`，点击关闭 Modal 并清除 initError）和"初始化"（蓝色渐变，同上述按钮样式）
- 点击"初始化"按钮后：设置 `initializing = true`、`initError = null`，按钮文字变为"初始化中..."且 disabled
- 调用 `fetch('/api/ralph/init', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectPath: path }) })`
- 响应成功（`data.success === true`）：关闭 Modal，设置 `initSuccess = true`，调用 `validate(path)` 触发重新校验。3 秒后设置 `initSuccess = false`（自动消失的成功提示）
- 响应失败（`data.success === false`）：Modal 保持打开，在 Modal 内按钮上方显示红色错误信息 `data.error`（样式 `text-sm text-red-400 mb-3`），按钮恢复可点击
- 网络错误（fetch catch）：同上显示 "网络错误，请重试"
- `initializing` 无论成功失败都在 finally 中设为 false
- 成功提示：当 `initSuccess === true` 时，在页面右上角显示固定定位的 toast（`fixed top-20 right-8 z-50 rounded-lg px-4 py-2 text-sm font-medium text-white shadow-lg` + `background: var(--color-success)`），内容"Ralph 初始化完成"，3 秒后自动消失
- 重新校验通过后（`result.valid === true`），`canInitRalph` 变为 false，蓝色提示区域自动消失，正常显示控制面板（启动 Ralph、生成 PRD 等）
- Typecheck passes
- Verify in browser using dev-browser skill
- E2E 验证：在 Dashboard 中输入一个有 .git 但无 scripts/ralph 的项目路径 → 确认出现蓝色提示 + "初始化 Ralph"按钮 → 点击按钮 → 确认弹出 Modal → 点击"初始化" → 确认 toast 出现"Ralph 初始化完成" → 确认页面自动重新校验并显示绿色勾号 → 确认控制面板（启动 Ralph 按钮）可见

## Functional Requirements

- FR-1: `POST /api/ralph/init` 接收 projectPath，执行 `bash scripts/setup-ralph.sh --no-skills`（cwd 为 projectPath）
- FR-2: API 执行前校验：路径安全 + 存在 + 是目录 + 是 Git 仓库
- FR-3: 校验结果为"目录有效、是 Git 仓库、但缺少 Ralph"时，显示初始化引导
- FR-4: 用户确认后执行初始化，完成后自动调用 validate(path) 重新校验
- FR-5: setup-ralph.sh 路径通过 `process.cwd()` 获取 Dashboard 安装目录

## Non-Goals

- **不做** 初始化进度的实时流式展示（setup-ralph.sh 执行很快）
- **不做** 自定义初始化选项（如选择安装目录）
- **不做** prd.json 的自动创建（由用户通过"生成 PRD"功能创建）
- **不做** 非 Git 仓库的自动 git init（用户需自行初始化 Git）

## Technical Considerations

- `setup-ralph.sh` 内部会 `git clone` Ralph 仓库到临时目录再复制文件，需要网络连接
- `--no-skills` 参数跳过 skills 安装（第 49 行 `INSTALL_SKILLS=false`）
- 脚本会自动创建 `scripts/ralph/` 目录、初始化 `progress.txt`、更新 `.gitignore`
- 脚本需要 `git`、`jq` 命令可用，不可用时脚本会报错，API 应将 stderr 返回给前端

## Success Metrics

- 用户从选择未初始化的项目到可以启动 Ralph，操作不超过 3 步（看到提示 → 点击初始化 → 确认）
- 初始化执行时间 < 15 秒（含 git clone）

