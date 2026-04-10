# PRD: Ralph 实例监控 - 多任务视图

## 概述

在当前 Ralph Dashboard 中增加多实例监控能力：扫描当前机器上所有运行中的 Ralph 进程（包括非 Dashboard 启动的），展示实例列表及每个实例的 PRD 进度，支持点击切换查看详情。

## 背景

当前 Dashboard 仅支持管理自身启动的单个 Ralph 任务。实际使用中，用户可能同时通过终端手动启动多个 Ralph 实例。需要一个统一视图来监控所有实例的运行状态和进度。

## 目标

- 展示当前机器上所有运行中的 Ralph 进程
- 显示每个实例的 PRD 完成进度
- 支持在实例间切换查看详情
- 每 5 秒自动刷新实例列表

## 非目标

- 不支持远程/多机器实例监控
- 不支持从列表直接启停外部实例
- 不实现 WebSocket 实时推送（使用轮询）

---

## User Stories

### US-001: 扫描系统 Ralph 进程 API

**作为** Dashboard 用户
**我希望** 后端能扫描当前机器上所有 Ralph 进程
**以便** 获取完整的实例运行情况

#### 验收标准

1. 新增 `GET /api/ralph/instances` 端点
2. 通过 `ps aux` 扫描所有包含 `ralph.sh` 的进程
3. 从进程命令行参数中解析出 `projectPath`
4. 与 `ProcessManager.getAll()` 数据合并去重（按 PID 匹配）
5. 每个实例返回以下字段：
   - `instanceId`: string（Dashboard 任务用 taskId，外部进程用 `ext-{pid}`）
   - `pid`: number
   - `projectPath`: string
   - `status`: `'running' | 'completed' | 'stopped' | 'failed'`
   - `startTime`: string（ISO 格式，外部进程从 `ps` 的 STARTED 列获取）
   - `source`: `'dashboard' | 'external'`（标识来源）
6. 外部进程（非 ProcessManager 管理的）标记为 `source: 'external'`
7. ProcessManager 管理的任务标记为 `source: 'dashboard'`

#### 技术说明

- 使用 `child_process.execSync('ps aux')` 扫描进程
- 正则匹配 `ralph.sh` 相关进程行
- 过滤掉 grep 自身的进程
- 合并逻辑：以 PID 为 key，ProcessManager 数据优先（信息更完整）

---

### US-002: 获取实例 PRD 进度信息

**作为** Dashboard 用户
**我希望** 能看到每个 Ralph 实例的 PRD 完成进度
**以便** 快速了解各项目的进展

#### 验收标准

1. 修改 `GET /api/ralph/progress` 端点，支持 `projectPath` 查询参数
2. 当传入 `projectPath` 时，读取该路径下的 `scripts/ralph/prd.json`
3. 返回数据包含：
   - `projectName`: string
   - `description`: string
   - `totalStories`: number
   - `completedStories`: number
   - `stories`: Array<{ id, title, completed }>
4. 路径不存在或无 `prd.json` 时返回 `null`（不报错）
5. 保留现有的安全校验（路径校验、禁止遍历）

#### 技术说明

- 复用现有 `progress` route 的读取逻辑
- 添加 `projectPath` query param 支持
- 对外部实例的路径同样执行安全校验

---

### US-003: 实例列表 UI 组件

**作为** Dashboard 用户
**我希望** 看到一个实例列表展示所有运行中的 Ralph
**以便** 一目了然地了解当前运行情况

#### 验收标准

1. 新增 `InstanceList` 组件
2. 以水平卡片列表形式展示所有实例（页面顶部区域）
3. 每个实例卡片显示：
   - 项目名称（从 projectPath 取最后一级目录名）
   - 运行状态（带颜色指示：running=绿色, completed=蓝色, stopped=灰色, failed=红色）
   - PRD 进度条（已完成/总数）
   - 来源标识（dashboard / external 小标签）
   - 启动时间（相对时间，如"5分钟前"）
4. 当前选中的实例卡片有高亮边框
5. 无实例时显示"暂无运行中的 Ralph 实例"提示
6. 卡片列表支持横向滚动（实例多时）

#### 技术说明

- 使用 Tailwind CSS 样式，与现有深色主题一致
- 卡片使用 flex 水平排列，`overflow-x: auto`
- 进度条使用简单的 div 宽度百分比实现

---

### US-004: 实例选中与详情切换

**作为** Dashboard 用户
**我希望** 点击某个实例卡片后能查看其详细信息
**以便** 深入了解特定实例的运行情况

#### 验收标准

1. 点击实例卡片后，下方详情区域切换到该实例
2. Dashboard 来源的实例：显示终端输出（TerminalOutput）和进度面板（ProgressPanel）
3. External 来源的实例：仅显示进度面板（ProgressPanel），终端区域显示"外部实例不支持查看终端输出"提示
4. 切换实例时，ProgressPanel 加载对应 projectPath 的 PRD 进度
5. 切换实例时，TerminalOutput 连接到对应 taskId 的 WebSocket
6. 页面刷新后，默认选中第一个实例（如有）

#### 技术说明

- 使用 React state 管理 `selectedInstanceId`
- 修改 ProgressPanel 接受 `projectPath` prop（当前是硬编码读取）
- 修改 TerminalOutput 接受 `taskId` prop（当前通过 props 传入，需支持动态切换）
- 切换时先断开旧 WebSocket 再建立新连接

---

### US-005: 实例列表自动刷新

**作为** Dashboard 用户
**我希望** 实例列表每 5 秒自动更新
**以便** 及时看到实例的状态变化

#### 验收标准

1. 实例列表每 5 秒调用 `GET /api/ralph/instances` 刷新
2. 每个实例的 PRD 进度每 5 秒更新（批量请求）
3. 刷新时保持当前选中状态不变
4. 如果选中的实例已消失（进程结束），保持选中但状态更新为 stopped
5. 新发现的实例自动追加到列表
6. 组件卸载时清除定时器

#### 技术说明

- 使用 `useEffect` + `setInterval` 实现轮询
- 实例列表和进度信息可合并为一个请求（在 instances API 中包含进度摘要）
- 使用 `useRef` 保存 interval ID，确保正确清理

---

### US-006: 页面布局改造为多任务视图

**作为** Dashboard 用户
**我希望** 页面布局从单任务视图改为多任务视图
**以便** 支持同时监控多个 Ralph 实例

#### 验收标准

1. 页面顶部区域：实例列表卡片（InstanceList）
2. 页面左侧：进度面板（ProgressPanel）- 显示选中实例的进度
3. 页面右侧：终端输出 / Claude 聊天 tab 切换
4. 保留现有的"启动新任务"功能入口（可折叠的配置区域）
5. 保留现有的路径选择、PRD 配置等功能
6. 首次加载时，如果有运行中的实例则自动选中第一个
7. 如果没有运行中的实例，显示启动新任务的引导界面

#### 技术说明

- 布局使用 CSS Grid：顶部实例列表 + 下方左右分栏
- 启动新任务的配置区域改为可折叠面板
- 复用现有组件，通过 props 传入实例相关数据

---

## 数据模型

### RalphInstance

```typescript
interface RalphInstance {
  instanceId: string;       // Dashboard: taskId, External: `ext-${pid}`
  pid: number;
  projectPath: string;
  status: 'running' | 'completed' | 'stopped' | 'failed';
  startTime: string;        // ISO 格式
  source: 'dashboard' | 'external';
  progress?: {              // PRD 进度摘要
    projectName: string;
    totalStories: number;
    completedStories: number;
  };
}
```

### API 响应

```typescript
// GET /api/ralph/instances
interface InstancesResponse {
  instances: RalphInstance[];
}
```

---

## 实施顺序

1. **US-001** → 后端扫描 API（无前端依赖）
2. **US-002** → 进度 API 改造（无前端依赖）
3. **US-003** → 实例列表组件（依赖 US-001）
4. **US-006** → 布局改造（依赖 US-003）
5. **US-004** → 选中与切换（依赖 US-003, US-006）
6. **US-005** → 自动刷新（依赖 US-003）

## 技术约束

- 使用 Next.js 15 App Router
- 使用 Tailwind CSS 深色主题
- TypeScript strict mode
- 复用现有 ProcessManager、ProgressPanel、TerminalOutput
- 不引入新依赖
