#!/bin/bash
# ============================================================
#  setup-ralph.sh — 一键初始化 Ralph 自主 AI 编程循环
#
#  用法:
#    curl -fsSL <url> | bash          # 远程执行
#    bash setup-ralph.sh              # 本地执行
#    bash setup-ralph.sh --run 15     # 初始化后立即运行（15轮迭代）
#
#  前提条件:
#    - git, jq 已安装
#    - Claude Code 已安装 (npm install -g @anthropic-ai/claude-code)
#    - 当前目录是一个 git 仓库
# ============================================================

set -euo pipefail

# ---- 颜色输出 ----
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

info()    { echo -e "${BLUE}[INFO]${NC}  $*"; }
success() { echo -e "${GREEN}[OK]${NC}    $*"; }
warn()    { echo -e "${YELLOW}[WARN]${NC}  $*"; }
error()   { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }

# ---- 参数解析 ----
AUTO_RUN=false
MAX_ITERATIONS=10
INSTALL_SKILLS=true
RALPH_DIR="scripts/ralph"
REPO_URL="https://github.com/snarktank/ralph.git"
TMP_DIR=""

while [[ $# -gt 0 ]]; do
  case $1 in
    --run)
      AUTO_RUN=true
      if [[ "${2:-}" =~ ^[0-9]+$ ]]; then
        MAX_ITERATIONS="$2"
        shift
      fi
      shift
      ;;
    --no-skills)
      INSTALL_SKILLS=false
      shift
      ;;
    --dir)
      [[ -z "${2:-}" ]] && error "--dir 需要指定路径"
      RALPH_DIR="$2"
      shift 2
      ;;
    -h|--help)
      echo "用法: bash setup-ralph.sh [选项]"
      echo ""
      echo "选项:"
      echo "  --run [N]       初始化后立即运行 Ralph（默认 10 轮迭代）"
      echo "  --no-skills     跳过 skills 安装（如已通过插件安装）"
      echo "  --dir <path>    自定义 Ralph 安装目录（默认 scripts/ralph）"
      echo "  -h, --help      显示帮助信息"
      exit 0
      ;;
    *)
      shift
      ;;
  esac
done

# ---- 清理函数 ----
cleanup() {
  if [[ -n "$TMP_DIR" && -d "$TMP_DIR" ]]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

# ---- 环境检查 ----
echo ""
echo -e "${CYAN}╔══════════════════════════════════════════════╗${NC}"
echo -e "${CYAN}║       Ralph 自主 AI 编程循环 - 初始化       ║${NC}"
echo -e "${CYAN}╚══════════════════════════════════════════════╝${NC}"
echo ""

info "检查环境依赖..."

# 检查 git
command -v git >/dev/null 2>&1 || error "未找到 git，请先安装: https://git-scm.com"
success "git $(git --version | awk '{print $3}')"

# 检查 jq
command -v jq >/dev/null 2>&1 || error "未找到 jq，请先安装: brew install jq (macOS) / apt install jq (Linux)"
success "jq $(jq --version 2>&1)"

# 检查 Claude Code
if command -v claude >/dev/null 2>&1; then
  success "Claude Code 已安装"
else
  warn "未找到 claude 命令，请确保已安装: npm install -g @anthropic-ai/claude-code"
fi

# 检查当前是否在 git 仓库中
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  PROJECT_ROOT=$(git rev-parse --show-toplevel)
  success "Git 仓库: $PROJECT_ROOT"
else
  error "当前目录不是 git 仓库，请先 git init 或 cd 到项目目录"
fi

echo ""

# ---- 克隆 Ralph 仓库 ----
info "克隆 Ralph 仓库..."
TMP_DIR=$(mktemp -d)
if ! git clone --depth 1 --quiet "$REPO_URL" "$TMP_DIR/ralph" 2>&1; then
  error "克隆仓库失败，请检查网络连接或 URL: $REPO_URL"
fi
success "仓库克隆完成"

# ---- 安装运行文件 ----
INSTALL_DIR="$PROJECT_ROOT/$RALPH_DIR"

if [[ -f "$INSTALL_DIR/ralph.sh" ]]; then
  warn "$RALPH_DIR/ralph.sh 已存在，将覆盖更新"
fi

info "安装 Ralph 运行文件到 $RALPH_DIR/ ..."
mkdir -p "$INSTALL_DIR"

# 复制核心文件
cp "$TMP_DIR/ralph/ralph.sh"        "$INSTALL_DIR/ralph.sh"
cp "$TMP_DIR/ralph/CLAUDE.md"       "$INSTALL_DIR/CLAUDE.md"
cp "$TMP_DIR/ralph/prd.json.example" "$INSTALL_DIR/prd.json.example"
chmod +x "$INSTALL_DIR/ralph.sh"

success "ralph.sh        -> $RALPH_DIR/"
success "CLAUDE.md       -> $RALPH_DIR/"
success "prd.json.example -> $RALPH_DIR/"

# ---- 安装 Skills ----
if [[ "$INSTALL_SKILLS" == true ]]; then
  echo ""
  SKILLS_DIR="$PROJECT_ROOT/.claude/skills"
  info "安装 Skills 到 .claude/skills/ ..."

  mkdir -p "$SKILLS_DIR/prd"
  mkdir -p "$SKILLS_DIR/ralph"

  cp "$TMP_DIR/ralph/skills/prd/SKILL.md"   "$SKILLS_DIR/prd/SKILL.md"
  cp "$TMP_DIR/ralph/skills/ralph/SKILL.md" "$SKILLS_DIR/ralph/SKILL.md"

  success "prd skill   -> .claude/skills/prd/"
  success "ralph skill -> .claude/skills/ralph/"
fi

# ---- 初始化 progress.txt ----
if [[ ! -f "$INSTALL_DIR/progress.txt" ]]; then
  cat > "$INSTALL_DIR/progress.txt" <<'PROGRESS'
# Ralph Progress Log
## Codebase Patterns
<!-- Add reusable patterns here as they are discovered -->
---
PROGRESS
  success "progress.txt 已初始化"
fi

# ---- 创建 tasks/ 目录 ----
TASKS_DIR="$PROJECT_ROOT/tasks"
if [[ ! -d "$TASKS_DIR" ]]; then
  mkdir -p "$TASKS_DIR"
  success "tasks/ 目录已创建（PRD 输出位置）"
fi

# ---- 更新 .gitignore ----
GITIGNORE="$PROJECT_ROOT/.gitignore"
ENTRIES_TO_ADD=()
RALPH_IGNORE_ENTRIES=(
  "$RALPH_DIR/progress.txt"
  "$RALPH_DIR/.last-branch"
  "$RALPH_DIR/archive/"
)

for entry in "${RALPH_IGNORE_ENTRIES[@]}"; do
  if [[ -f "$GITIGNORE" ]]; then
    grep -qxF "$entry" "$GITIGNORE" 2>/dev/null || ENTRIES_TO_ADD+=("$entry")
  else
    ENTRIES_TO_ADD+=("$entry")
  fi
done

if [[ ${#ENTRIES_TO_ADD[@]} -gt 0 ]]; then
  # 避免重复添加注释行
  if ! grep -qxF "# Ralph runtime files" "$GITIGNORE" 2>/dev/null; then
    echo "" >> "$GITIGNORE"
    echo "# Ralph runtime files" >> "$GITIGNORE"
  fi
  for entry in "${ENTRIES_TO_ADD[@]}"; do
    echo "$entry" >> "$GITIGNORE"
  done
  success ".gitignore 已更新（排除 Ralph 运行时文件）"
fi

# ---- 完成提示 ----
echo ""
echo -e "${GREEN}╔══════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║            Ralph 初始化完成!                ║${NC}"
echo -e "${GREEN}╚══════════════════════════════════════════════╝${NC}"
echo ""
echo -e "  ${CYAN}安装位置:${NC} $RALPH_DIR/"
echo -e "  ${CYAN}Skills:${NC}   .claude/skills/prd/ & .claude/skills/ralph/"
echo ""
echo -e "  ${YELLOW}使用方法:${NC}"
echo ""
echo -e "  1. 在 Claude Code 中生成 PRD:"
echo -e "     ${CYAN}> 创建一个 PRD，为 [你的功能描述]${NC}"
echo ""
echo -e "  2. 转换为 Ralph JSON 格式:"
echo -e "     ${CYAN}> 把 tasks/prd-xxx.md 转换为 prd.json${NC}"
echo ""
echo -e "  3. 将 prd.json 移到 $RALPH_DIR/ 目录下"
echo ""
echo -e "  4. 启动自主循环:"
echo -e "     ${CYAN}./$RALPH_DIR/ralph.sh --tool claude [迭代次数]${NC}"
echo ""

# ---- 可选: 立即运行 ----
if [[ "$AUTO_RUN" == true ]]; then
  if [[ ! -f "$INSTALL_DIR/prd.json" ]]; then
    warn "未找到 $RALPH_DIR/prd.json，请先生成 PRD 并转换为 JSON 格式"
    info "运行已跳过"
  else
    echo ""
    info "启动 Ralph 自主循环（最大 $MAX_ITERATIONS 轮迭代）..."
    echo ""
    exec "$INSTALL_DIR/ralph.sh" --tool claude "$MAX_ITERATIONS"
  fi
fi
