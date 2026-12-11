#!/usr/bin/env bash
# ============================================================
#  飞牛 fnOS / Linux 一键部署（git clone 源码方式）
#
#  首次部署：   ./deploy-fnos.sh
#  更新部署：   ./deploy-fnos.sh --update
#  只启动：     ./deploy-fnos.sh --start
#  查看日志：   ./deploy-fnos.sh --logs
#  停止：       ./deploy-fnos.sh --stop
#
#  可选参数：
#    --tree "Factory"                 部署前切换到指定分支 / 标签
#    --clear                          清空 data/ 存档（需确认；配合 --yes 跳过确认）
#    --yes                            跳过 --clear 的交互确认
#    --port 8080                      改游戏宿主机端口（默认 25122）
#    --admin-port 25124               改后台宿主机端口（默认 25123）
#    --admin-password "***"           设置后台密码（至少 8 位；首次部署不填会自动生成）
#    --registry https://registry.npmmirror.com   国内 npm 加速
#    --base-image docker.m.daocloud.io/library/node:22-alpine   基础镜像换源
#    --china                      一键切国内源（npm + 基础镜像）
# ============================================================
set -euo pipefail

# 启用 BuildKit，才能使用 pnpm store 缓存挂载
export DOCKER_BUILDKIT=1

ACTION="deploy"
FORCE_BUILD=0
TAG="noskyman:latest"
REG="https://registry.npmjs.org"
BASE_IMAGE="node:22-alpine"
PORT="25122"
ADMIN_PORT="25123"
ADMIN_PASSWORD="${FACTORY_ADMIN_PASSWORD:-}"
TREE=""
CLEAR_DATA=0
ASSUME_YES=0

require_value() {
  if [[ -z "${2:-}" || "${2}" == -* ]]; then
    echo "错误：$1 需要一个参数" >&2
    exit 1
  fi
}

valid_port() {
  [[ "$1" =~ ^[0-9]+$ ]] && (( $1 >= 1 && $1 <= 65535 ))
}

usage() {
  cat <<'EOF'
首次部署：   ./deploy-fnos.sh
更新部署：   ./deploy-fnos.sh --update
只启动：     ./deploy-fnos.sh --start
查看日志：   ./deploy-fnos.sh --logs
停止：       ./deploy-fnos.sh --stop

可选参数：
  --tree "Factory"                 部署前切换到指定分支 / 标签
  --clear                          清空 data/ 存档（需确认；配合 --yes 跳过确认）
  --yes                            跳过 --clear 的交互确认
  --port 8080                      改游戏宿主机端口（默认 25122）
  --admin-port 25124               改后台宿主机端口（默认 25123）
  --admin-password "***"           设置后台密码（至少 8 位；首次部署不填会自动生成）
  --registry https://registry.npmmirror.com   国内 npm 加速
  --base-image docker.m.daocloud.io/library/node:22-alpine   基础镜像换源
  --china                          一键切国内源（npm + 基础镜像）
EOF
  exit 0
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --update|-u)  ACTION="update"; shift ;;
    --start)      ACTION="start"; shift ;;
    --stop)       ACTION="stop"; shift ;;
    --restart)    ACTION="restart"; shift ;;
    --logs)       ACTION="logs"; shift ;;
    --status)     ACTION="status"; shift ;;
    --force|-f)   FORCE_BUILD=1; shift ;;
    --clear)      CLEAR_DATA=1; shift ;;
    --yes|-y)     ASSUME_YES=1; shift ;;
    --tree)
      TREE="${2:-}"
      if [[ -z "$TREE" || "$TREE" == -* ]]; then
        echo "错误：--tree 需要分支名或标签，例如：--tree \"Factory\""
        exit 1
      fi
      shift 2
      ;;
    --tag)
      require_value "$1" "${2:-}"
      TAG="$2"
      shift 2
      ;;
    --registry)
      require_value "$1" "${2:-}"
      REG="$2"
      shift 2
      ;;
    --base-image)
      require_value "$1" "${2:-}"
      BASE_IMAGE="$2"
      shift 2
      ;;
    --admin-password)
      require_value "$1" "${2:-}"
      ADMIN_PASSWORD="$2"
      if (( ${#ADMIN_PASSWORD} < 8 )); then
        echo "错误：后台密码至少需要 8 位" >&2
        exit 1
      fi
      shift 2
      ;;
    --china)      REG="https://registry.npmmirror.com"; BASE_IMAGE="docker.m.daocloud.io/library/node:22-alpine"; shift ;;
    --port)
      require_value "$1" "${2:-}"
      PORT="$2"
      valid_port "$PORT" || { echo "错误：游戏端口必须是 1-65535 的整数" >&2; exit 1; }
      shift 2
      ;;
    --admin-port)
      require_value "$1" "${2:-}"
      ADMIN_PORT="$2"
      valid_port "$ADMIN_PORT" || { echo "错误：后台端口必须是 1-65535 的整数" >&2; exit 1; }
      shift 2
      ;;
    -h|--help)    usage ;;
    *) echo "未知参数：$1"; exit 1 ;;
  esac
done

cd "$(dirname "$0")"

if [[ ! -f Dockerfile || ! -f package.json ]]; then
  echo "错误：请在项目根目录执行（需要 Dockerfile 和 package.json）"
  exit 1
fi

# ---------- 权限 ----------
if [[ $EUID -eq 0 ]]; then
  SUDO=""
elif command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
else
  SUDO=""
fi

# ---------- Docker ----------
if ! command -v docker >/dev/null 2>&1; then
  cat <<'EOF'
未检测到 docker。

飞牛：先在「应用中心」安装 Docker，再重新运行本脚本。
其他系统：curl -fsSL https://get.docker.com | sh
EOF
  exit 1
fi

if docker info >/dev/null 2>&1; then
  DOCKER="docker"
else
  DOCKER="$SUDO docker"
fi

# ---------- Compose ----------
if $DOCKER compose version >/dev/null 2>&1; then
  COMPOSE="$DOCKER compose"
  # compose v2 支持 --pull never，避免联网拉取本地已构建的镜像
  PULL_FLAGS="--pull never"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE="${SUDO:+$SUDO }docker-compose"
  PULL_FLAGS=""
else
  echo "错误：缺少 docker compose（飞牛 Docker 应用一般自带）"
  exit 1
fi

export FACTORIO_PORT="$PORT"
export FACTORY_ADMIN_PORT="$ADMIN_PORT"
mkdir -p data

# 清空 data/（世界存档、玩家分片、全局市场、账号）
if [[ $CLEAR_DATA -eq 1 ]]; then
  DATA_DIR="$PWD/data"
  if [[ -z "$DATA_DIR" || "$DATA_DIR" != */data ]]; then
    echo "错误：存档目录解析异常，已中止：$DATA_DIR"
    exit 1
  fi
  echo "警告：即将删除存档目录：$DATA_DIR"
  if [[ $ASSUME_YES -eq 0 ]]; then
    if [[ ! -t 0 ]]; then
      echo "错误：非交互环境使用 --clear 时必须同时加 --yes"
      exit 1
    fi
    read -r -p "确认清空全部存档？输入 yes 继续：" answer
    if [[ "$answer" != "yes" ]]; then
      echo "已取消"
      exit 1
    fi
  fi
  $COMPOSE down >/dev/null 2>&1 || true
  rm -rf -- "$DATA_DIR"
  mkdir -p "$DATA_DIR"
  echo "==> 已清空 $DATA_DIR"
fi

# ---------- 容器运行用户 ----------
# 容器内默认使用 node(1000)。如果宿主机用户不是 1000，bind mount 的 data/
# 会不可写；把当前 UID/GID 传给 compose 的 user 字段即可对齐。
HOST_UID="$(id -u 2>/dev/null || echo 1000)"
HOST_GID="$(id -g 2>/dev/null || echo 1000)"
if [[ "$HOST_UID" -eq 0 ]]; then
  HOST_UID=1000
  HOST_GID=1000
  echo "==> 当前以 root 运行：容器改用 UID/GID 1000，确保 data/ 可写"
  mkdir -p data
  chown -R "$HOST_UID:$HOST_GID" data 2>/dev/null || echo "警告：data/ 权限调整失败，请手动执行 chown -R 1000:1000 data"
fi
export PUID="$HOST_UID"
export PGID="$HOST_GID"

# ---------- 后台初始密码 ----------
# 服务端在 ADMIN_HOST=0.0.0.0 且无 data/admin.json 时会拒绝启动后台。
# 首次部署时生成一次强密码；服务端会把它写入 data/admin.json。
ensure_admin_password() {
  if (( ${#ADMIN_PASSWORD} > 0 && ${#ADMIN_PASSWORD} < 8 )); then
    echo "错误：后台密码至少需要 8 位" >&2
    exit 1
  fi
  if (( ${#ADMIN_PASSWORD} > 0 )); then
    return
  fi
  if [[ -f data/admin.json ]]; then
    return
  fi
  ADMIN_PASSWORD="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n' | cut -c1-24)"
  if [[ -z "$ADMIN_PASSWORD" ]]; then
    echo "错误：无法生成后台密码，请用 --admin-password 指定" >&2
    exit 1
  fi
  echo ""
  echo "==> 已生成后台初始密码：$ADMIN_PASSWORD"
  echo "    后台仅监听宿主机回环：http://127.0.0.1:${ADMIN_PORT}/（远程请用 SSH 隧道）"
  echo "    请登录后台后立即修改密码，并妥善保存。"
}

case "$ACTION" in
  deploy|update|start|restart)
    ensure_admin_password
    ;;
esac
export FACTORY_ADMIN_PASSWORD="$ADMIN_PASSWORD"

# 切换到指定分支 / 标签（--tree）
switch_tree() {
  if ! git rev-parse --git-dir >/dev/null 2>&1; then
    echo "错误：--tree 需要在 git 仓库中运行（当前目录不是 git 仓库）"
    exit 1
  fi

  echo "==> 切换分支/标签：$TREE"
  git fetch origin --prune --tags 2>/dev/null || echo "提示：git fetch 失败，尝试使用本地已有引用"

  if git show-ref --verify --quiet "refs/heads/$TREE"; then
    git checkout "$TREE"
  elif git show-ref --verify --quiet "refs/remotes/origin/$TREE"; then
    git checkout -B "$TREE" "origin/$TREE"
  else
    git checkout "$TREE" || {
      echo "错误：找不到分支或标签 $TREE"
      exit 1
    }
  fi

  # 有上游时快进到最新；部署时失败只提示，更新时失败直接退出
  if git rev-parse --abbrev-ref --symbolic-full-name '@{u}' >/dev/null 2>&1; then
    if ! git pull --ff-only; then
      if [[ "$ACTION" == "update" ]]; then
        echo "git pull 失败，请手动处理"
        exit 1
      fi
      echo "提示：当前分支无法快进，继续使用本地版本"
    fi
  fi
  echo "==> 当前版本：$(git rev-parse --short HEAD)（$(git rev-parse --abbrev-ref HEAD)）"
}

wait_for_health() {
  local cid status i
  cid="$($COMPOSE ps -q noskyman 2>/dev/null | head -n 1)"
  if [[ -z "$cid" ]]; then
    echo "警告：未找到 noskyman 容器，请执行 ./deploy-fnos.sh --status" >&2
    return 1
  fi
  for i in $(seq 1 30); do
    status="$($DOCKER inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || true)"
    case "$status" in
      healthy)
        echo "==> 容器健康检查通过"
        return 0
        ;;
      unhealthy|exited|dead)
        echo "错误：容器状态为 $status，最近日志：" >&2
        $COMPOSE logs --tail=80 noskyman >&2 || true
        return 1
        ;;
    esac
    sleep 2
  done
  echo "警告：容器 60 秒内未通过健康检查，请执行 ./deploy-fnos.sh --logs" >&2
  return 1
}

case "$ACTION" in
  deploy|update)
    if [[ -n "$TREE" ]]; then
      switch_tree
    elif [[ "$ACTION" == "update" ]]; then
      if git rev-parse --git-dir >/dev/null 2>&1; then
        echo "==> 拉取最新代码"
        git pull --ff-only || { echo "git pull 失败，请手动处理"; exit 1; }
      else
        echo "提示：当前目录不是 git 仓库，跳过拉取"
      fi
    fi
    STAMP_FILE=".deploy-last-commit"
    CURRENT="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
    BUILD_KEY="$CURRENT|$REG|$BASE_IMAGE|$TAG"
    IMAGE_EXISTS=0
    $DOCKER image inspect "$TAG" >/dev/null 2>&1 && IMAGE_EXISTS=1

    NEED_BUILD=1
    if [[ $FORCE_BUILD -eq 0 && $IMAGE_EXISTS -eq 1 && -f "$STAMP_FILE" ]]; then
      STAMP="$(cat "$STAMP_FILE")"
      DIRTY=0
      git diff --quiet 2>/dev/null || DIRTY=1
      git diff --cached --quiet 2>/dev/null || DIRTY=1
      if [[ "$STAMP" == "$BUILD_KEY" && $DIRTY -eq 0 ]]; then
        NEED_BUILD=0
        echo "==> 代码与构建参数未变化（$CURRENT），跳过构建（加 --force 可强制重建）"
      fi
    fi

    if [[ $NEED_BUILD -eq 1 ]]; then
      echo "==> 构建镜像 $TAG"
      echo "    npm 源：$REG"
      echo "    基础镜像：$BASE_IMAGE"
      $DOCKER build \
        --build-arg "NPM_REGISTRY=$REG" \
        --build-arg "BASE_IMAGE=$BASE_IMAGE" \
        -t "$TAG" .
      echo "$BUILD_KEY" > "$STAMP_FILE"
    fi
    echo "==> 启动容器"
    $COMPOSE up -d $PULL_FLAGS
    wait_for_health
    ;;
  start)
    $COMPOSE up -d $PULL_FLAGS
    wait_for_health
    ;;
  stop)
    $COMPOSE down
    ;;
  restart)
    $COMPOSE restart
    wait_for_health
    ;;
  logs)
    $COMPOSE logs -f --tail=200
    ;;
  status)
    $COMPOSE ps
    ;;
esac

if [[ "$ACTION" != "logs" && "$ACTION" != "status" && "$ACTION" != "stop" ]]; then
  IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
  [[ -z "${IP:-}" ]] && IP="<本机IP>"
  echo ""
  echo "访问地址： http://$IP:$PORT"
  echo "首次打开若显示旧界面：http://$IP:$PORT/reset-sw"
fi
