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
#  正式服 / 测试服（两套容器）：
#     ./deploy-fnos.sh              正式服：容器 noskyman，端口 25122/25123
#     ./deploy-fnos.sh --test       测试服：容器 noskyman-test，端口 25124/25125
#
#     --test 会切到测试服代码目录（默认与本目录同级的 Factory-Vue-test，
#     目录不存在时按本仓库 origin 自动克隆），可配合 --tree 切到测试分支。
#     镜像、data/、构建标记、部署代理队列都在各自目录内，两套互不影响。
#     测试目录名以 -test 结尾时，在该目录里直接执行脚本也按测试服处理。
#
#  后台部署代理（每个实例各跑一个）：
#     ./deploy-fnos.sh --agent          常驻，执行后台“部署管理”排队的任务
#     ./deploy-fnos.sh --test --agent   测试服自己的代理
#     ./deploy-fnos.sh --agent-once     把当前队列执行完后退出（适合 cron / 定时任务）
#
#  可选参数：
#    --tree "Factory"                 部署前切换到指定分支 / 标签
#    --test-dir /path/to/clone        指定测试服代码目录（默认 ../Factory-Vue-test）
#    --clear                          清空 data/ 存档（需确认；配合 --yes 跳过确认）
#    --yes                            跳过 --clear 的交互确认
#    --port 8080                      改游戏宿主机端口（正式 25122 / 测试 25124）
#    --admin-port 25124               改后台宿主机端口（正式 25123 / 测试 25125）
#    --admin-bind 0.0.0.0             后台绑定的宿主网卡（默认 127.0.0.1 仅本机；0.0.0.0 开放到局域网）
#    --admin-password "***"           设置后台密码（至少 8 位；首次部署不填会自动生成）
#    --registry https://registry.npmmirror.com   国内 npm 加速
#    --base-image docker.m.daocloud.io/library/node:22-alpine   基础镜像换源
#    --china                          一键切国内源（npm + 基础镜像）
# ============================================================
set -euo pipefail

# 启用 BuildKit，才能使用 pnpm store 缓存挂载
export DOCKER_BUILDKIT=1

ACTION="deploy"
FORCE_BUILD=0
TAG=""
REG="https://registry.npmjs.org"
BASE_IMAGE="node:22-alpine"
PORT=""
ADMIN_PORT=""
ADMIN_BIND="127.0.0.1"
PROFILE="prod"
SELF_IS_TEST=0
PROD_ROOT=""
TEST_DIR="${FACTORY_TEST_DIR:-}"
INSTANCE_DIR=""
INSTANCE_LABEL=""
CONTAINER=""
COMPOSE_PROJECT=""
DEFAULT_PORT=""
DEFAULT_ADMIN_PORT=""
DEFAULT_TAG=""
ADMIN_PASSWORD="${FACTORY_ADMIN_PASSWORD:-}"
TREE=""
CLEAR_DATA=0
GIT_CLEAN=0
ASSUME_YES=0
FOLLOW=1
AGENT_INTERVAL=2

require_value() {
  if [[ -z "${2:-}" || "${2}" == -* ]]; then
    echo "错误：$1 需要一个参数" >&2
    exit 1
  fi
}

valid_port() {
  [[ "$1" =~ ^[0-9]+$ ]] && (( $1 >= 1 && $1 <= 65535 ))
}

# 后台宿主机绑定地址：只接受 IPv4 字面量（0.0.0.0 表示所有网卡）或 IPv6 通配 ::
valid_bind() {
  [[ "$1" == "::" ]] && return 0
  [[ "$1" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || return 1
  local octet
  for octet in ${1//./ }; do
    (( octet <= 255 )) || return 1
  done
  return 0
}

usage() {
  cat <<'EOF'
首次部署：   ./deploy-fnos.sh
更新部署：   ./deploy-fnos.sh --update
只启动：     ./deploy-fnos.sh --start
查看日志：   ./deploy-fnos.sh --logs
停止：       ./deploy-fnos.sh --stop
部署代理：   ./deploy-fnos.sh --agent
单次代理：   ./deploy-fnos.sh --agent-once

正式服 / 测试服：
  （不带参数）                     正式服：容器 noskyman，端口 25122/25123
  --test                           测试服：容器 noskyman-test，端口 25124/25125
                                   切到测试服代码目录（默认 ../Factory-Vue-test，
                                   不存在则按 origin 自动克隆），数据与代理各自独立
  --test-dir /path/to/clone        指定测试服代码目录
  --tree "test"                    配合 --test 检出测试分支

Git 维护：
  --git-fetch                      只拉取远端引用，不改工作区
  --git-pull                       拉取并快进当前分支（git pull --ff-only）
  --git-reset                      强制同步当前分支到上游（丢弃本地改动；需 --yes 跳过交互确认）
  --git-clean                      配合 --git-reset 清理未跟踪文件

可选参数：
  --tree "Factory"                 部署前切换到指定分支 / 标签
  --clear                          清空 data/ 存档（需确认；配合 --yes 跳过确认）
  --yes                            跳过 --clear 的交互确认
  --port 8080                      改游戏宿主机端口（正式 25122 / 测试 25124）
  --admin-port 25124               改后台宿主机端口（正式 25123 / 测试 25125）
  --admin-bind 0.0.0.0             后台绑定的宿主网卡（默认 127.0.0.1 仅本机；0.0.0.0 开放到局域网）
  --admin-password "***"           设置后台密码（至少 8 位；首次部署不填会自动生成）
  --registry https://registry.npmmirror.com   国内 npm 加速
  --base-image docker.m.daocloud.io/library/node:22-alpine   基础镜像换源
  --china                          一键切国内源（npm + 基础镜像）
  --agent-interval 2               代理空闲轮询间隔（秒，默认 2）

测试服也可以在自己的代码目录里直接执行 ./deploy-fnos.sh（目录名以 -test 结尾时自动识别）。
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
    --agent)      ACTION="agent"; shift ;;
    --agent-once) ACTION="agent_once"; shift ;;
    --test)       PROFILE="test"; shift ;;
    --test-dir)
      require_value "$1" "${2:-}"
      TEST_DIR="$2"
      PROFILE="test"
      shift 2
      ;;
    --git-fetch)  ACTION="git_fetch"; shift ;;
    --git-pull)   ACTION="git_pull"; shift ;;
    --git-reset)  ACTION="git_reset"; shift ;;
    --git-clean)  GIT_CLEAN=1; shift ;;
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
    --admin-bind)
      require_value "$1" "${2:-}"
      ADMIN_BIND="$2"
      valid_bind "$ADMIN_BIND" || { echo "错误：--admin-bind 需要 IPv4 地址，例如 127.0.0.1 或 0.0.0.0" >&2; exit 1; }
      shift 2
      ;;
    --agent-interval)
      require_value "$1" "${2:-}"
      AGENT_INTERVAL="$2"
      if ! [[ "$AGENT_INTERVAL" =~ ^[0-9]+$ ]] || (( AGENT_INTERVAL < 1 || AGENT_INTERVAL > 300 )); then
        echo "错误：--agent-interval 必须是 1-300 的整数" >&2
        exit 1
      fi
      shift 2
      ;;
    -h|--help)    usage ;;
    *) echo "未知参数：$1"; exit 1 ;;
  esac
done

PROD_ROOT="$(cd "$(dirname "$0")" && pwd)"

# 目录名以 -test 结尾时自动按测试服处理：在测试目录里直接执行脚本，
# 也只会操作测试容器，不会顶替正式服。
if [[ "$PROFILE" != "test" && "$(basename "$PROD_ROOT")" == *-test ]]; then
  PROFILE="test"
  SELF_IS_TEST=1
fi

# 测试服代码目录不存在时，按正式目录的 origin 自动克隆，避免手工先建目录。
resolve_test_dir() {
  local origin parent
  if [[ -z "$TEST_DIR" ]]; then
    TEST_DIR="$PROD_ROOT/../Factory-Vue-test"
  fi
  case "$TEST_DIR" in
    /*) ;;
    *) TEST_DIR="$PROD_ROOT/$TEST_DIR" ;;
  esac
  if [[ -d "$TEST_DIR" ]]; then
    TEST_DIR="$(cd "$TEST_DIR" && pwd)"
    return
  fi
  parent="$(dirname "$TEST_DIR")"
  origin="$(git -C "$PROD_ROOT" remote get-url origin 2>/dev/null || true)"
  if [[ -z "$origin" ]]; then
    echo "错误：测试服代码目录不存在：$TEST_DIR" >&2
    echo "      且无法从正式目录读取 git origin，请手动克隆或用 --test-dir 指定：" >&2
    echo "        git clone <仓库地址> \"$TEST_DIR\"" >&2
    exit 1
  fi
  echo "==> 未找到测试服代码目录，自动克隆"
  echo "    $origin → $TEST_DIR"
  mkdir -p "$parent" 2>/dev/null || true
  if ! git clone "$origin" "$TEST_DIR"; then
    echo "错误：克隆失败，请手动克隆后重试，或用 --test-dir 指定已有目录" >&2
    exit 1
  fi
  TEST_DIR="$(cd "$TEST_DIR" && pwd)"
}

if [[ "$PROFILE" == "test" ]]; then
  if [[ "$SELF_IS_TEST" == "1" ]]; then
    INSTANCE_DIR="$PROD_ROOT"
  else
    resolve_test_dir
    INSTANCE_DIR="$TEST_DIR"
  fi
  INSTANCE_LABEL="测试服"
  CONTAINER="noskyman-test"
  # 固定 compose 项目名，避免与正式服目录同名时共用网络
  COMPOSE_PROJECT="noskyman-test"
  DEFAULT_PORT="25124"
  DEFAULT_ADMIN_PORT="25125"
  # 镜像标签与正式服分开，同一台 Docker 上互不覆盖
  DEFAULT_TAG="noskyman:test"
else
  INSTANCE_DIR="$PROD_ROOT"
  INSTANCE_LABEL="正式服"
  CONTAINER="noskyman"
  COMPOSE_PROJECT=""
  DEFAULT_PORT="25122"
  DEFAULT_ADMIN_PORT="25123"
  DEFAULT_TAG="noskyman:latest"
fi

PORT="${PORT:-$DEFAULT_PORT}"
ADMIN_PORT="${ADMIN_PORT:-$DEFAULT_ADMIN_PORT}"
TAG="${TAG:-$DEFAULT_TAG}"

cd "$INSTANCE_DIR"

if [[ ! -f Dockerfile || ! -f package.json ]]; then
  echo "错误：$INSTANCE_LABEL 目录不是项目根（需要 Dockerfile 和 package.json）：$INSTANCE_DIR"
  exit 1
fi

# 测试服依赖新版 compose 把容器名/镜像交给变量注入。旧目录里的 compose 仍写死
# container_name: noskyman，compose 会因正式服容器同名而报 Conflict，这里提前拦住。
require_instance_compose() {
  case "$ACTION" in deploy|update|start|restart) ;; *) return 0 ;; esac
  [[ "$PROFILE" == "test" ]] || return 0
  grep -q 'FACTORY_CONTAINER' docker-compose.yml 2>/dev/null && return 0

  echo "错误：[$INSTANCE_LABEL] 代码目录的 docker-compose.yml 还是旧版（没有 FACTORY_CONTAINER 占位）。" >&2
  echo "      目录：$INSTANCE_DIR" >&2
  echo "      提交：$(git rev-parse --short HEAD 2>/dev/null || echo 非 git 目录)" >&2
  echo "      旧版 compose 会把容器名写死成 noskyman，和正式服冲突（Conflict: name already in use）。" >&2
  echo "      先把测试目录更新到包含该改动的提交再部署：" >&2
  echo "        git -C \"$INSTANCE_DIR\" fetch origin --prune --tags" >&2
  echo "        git -C \"$INSTANCE_DIR\" checkout -B <分支> origin/<分支>" >&2
  echo "      也可以直接用 ./deploy-fnos.sh --test --tree <分支> 让它检出 origin 上的最新提交。" >&2
  exit 1
}

# 再核一遍 compose 解析出来的容器名：环境没传进去（sudo 清空环境）、或目录里有
# docker-compose.override.yml / .env 覆盖时，都会解析回 noskyman 并与正式服撞名。
verify_instance_compose() {
  case "$ACTION" in deploy|update|start|restart) ;; *) return 0 ;; esac
  [[ "$PROFILE" == "test" ]] || return 0

  local effective
  effective="$(compose config 2>/dev/null | awk '/container_name:/{print $2; exit}' || true)"
  [[ -z "$effective" || "$effective" == "$CONTAINER" ]] && return 0

  {
    echo "错误：compose 解析出的容器名是 $effective，期望 $CONTAINER，继续部署会和正式服撞名。"
    echo "      目录：$INSTANCE_DIR"
    echo "      常见原因："
    echo "        1) 该目录有 docker-compose.override.yml / .env 覆盖了容器名，检查并删除；"
    echo "        2) docker 需要 sudo 时环境变量会被清空，脚本已用 env 显式传递，"
    echo "           仍失败请执行：sudo env FACTORY_CONTAINER=probe docker compose config | grep container_name"
    echo "        3) 代码目录不是包含该改动的提交，先更新："
    echo "           git -C \"$INSTANCE_DIR\" fetch origin --prune --tags && git -C \"$INSTANCE_DIR\" checkout -B <分支> origin/<分支>"
  } >&2
  exit 1
}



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
  NEED_SUDO=0
else
  DOCKER="$SUDO docker"
  NEED_SUDO=1
fi

# ---------- Compose ----------
COMPOSE_MODE=""
if $DOCKER compose version >/dev/null 2>&1; then
  COMPOSE="$DOCKER compose"
  COMPOSE_MODE="v2"
  # compose v2 支持 --pull never，避免联网拉取本地已构建的镜像
  PULL_FLAGS="--pull never"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE="${SUDO:+$SUDO }docker-compose"
  COMPOSE_MODE="v1"
  PULL_FLAGS=""
else
  echo "错误：缺少 docker compose（飞牛 Docker 应用一般自带）"
  exit 1
fi

# compose 统一入口。sudo 默认清空环境变量，而容器名/镜像/端口/后台密码都靠
# compose 文件里的 ${...} 注入，所以走 sudo 时用 env 显式再传一遍。
compose() {
  local -a pass=()
  local key
  if [[ "$NEED_SUDO" == "1" ]] && [[ -n "$SUDO" ]]; then
    for key in FACTORIO_PORT FACTORY_ADMIN_PORT FACTORY_ADMIN_BIND \
               FACTORY_IMAGE FACTORY_CONTAINER \
               COMPOSE_PROJECT_NAME PUID PGID FACTORY_ADMIN_PASSWORD; do
      [[ -n "${!key-}" ]] && pass+=("$key=${!key}")
    done
    if [[ "$COMPOSE_MODE" == "v2" ]]; then
      $SUDO env "${pass[@]}" docker compose "$@"
    else
      $SUDO env "${pass[@]}" docker-compose "$@"
    fi
    return
  fi
  if [[ "$COMPOSE_MODE" == "v2" ]]; then
    docker compose "$@"
  else
    docker-compose "$@"
  fi
}

export FACTORIO_PORT="$PORT"
export FACTORY_ADMIN_PORT="$ADMIN_PORT"
export FACTORY_ADMIN_BIND="$ADMIN_BIND"
# compose 里的镜像、容器名随实例变化，正式服保持 noskyman / noskyman:latest
export FACTORY_IMAGE="$TAG"
export FACTORY_CONTAINER="$CONTAINER"
if [[ -n "$COMPOSE_PROJECT" ]]; then
  export COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT"
fi
mkdir -p data

if [[ "$ADMIN_BIND" != "127.0.0.1" ]]; then
  echo "警告：后台绑定 $ADMIN_BIND:$ADMIN_PORT，网络内可直接访问管理页。" >&2
  echo "      确认使用强密码，并用防火墙或反向代理限制来源。" >&2
fi

# 代理每轮从基准值重新套用请求参数，避免上一个任务的端口/分支污染下一个
BASE_PORT="$PORT"
BASE_ADMIN_PORT="$ADMIN_PORT"
BASE_REG="$REG"
BASE_BASE_IMAGE="$BASE_IMAGE"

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
  echo "==> [$INSTANCE_LABEL] 已生成后台初始密码：$ADMIN_PASSWORD"
  if [[ "$ADMIN_BIND" == "127.0.0.1" ]]; then
    echo "    后台仅监听宿主机回环：http://127.0.0.1:${ADMIN_PORT}/（远程请用 SSH 隧道）"
  else
    echo "    后台绑定 $ADMIN_BIND：http://<本机IP>:${ADMIN_PORT}/（已开放到网络，请限制来源）"
  fi
  echo "    请登录后台后立即修改密码，并妥善保存。"
}

# ---------- 清空存档 ----------
clear_data_dir() {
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

  # data/deploy 是后台与代理的任务通道，清档时暂存到仓库根目录再放回；
  # 否则正在写的任务日志、状态与心跳会随 data/ 一起被删掉。
  compose down >/dev/null 2>&1 || true

  local deploy_backup="$PWD/.deploy-clear.$$"
  local had_deploy=0
  if [[ -d "$DATA_DIR/deploy" ]]; then
    rm -rf -- "$deploy_backup"
    if mv "$DATA_DIR/deploy" "$deploy_backup"; then
      had_deploy=1
    else
      echo "错误：无法暂存 data/deploy，已中止清档" >&2
      exit 1
    fi
  fi

  rm -rf -- "$DATA_DIR"
  mkdir -p "$DATA_DIR"

  if [[ $had_deploy -eq 1 ]]; then
    if ! mv "$deploy_backup" "$DATA_DIR/deploy"; then
      echo "错误：data/deploy 未能放回，请手动从 $deploy_backup 恢复" >&2
      exit 1
    fi
  fi
  echo "==> 已清空 $DATA_DIR"
}

# ---------- 切换到指定分支 / 标签（--tree） ----------
switch_tree() {
  local mode="${1:-$ACTION}"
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
      if [[ "$mode" == "update" ]]; then
        echo "git pull 失败，请手动处理"
        exit 1
      fi
      echo "提示：当前分支无法快进，继续使用本地版本"
    fi
  fi
  echo "==> 当前版本：$(git rev-parse --short HEAD)（$(git rev-parse --abbrev-ref HEAD)）"
}

# ---------- 简单 Git 维护（后台“Git 维护”组） ----------
require_git_repo() {
  if ! git rev-parse --git-dir >/dev/null 2>&1; then
    echo "错误：当前目录不是 git 仓库，无法执行 Git 操作"
    exit 1
  fi
}

do_git_fetch() {
  require_git_repo
  echo "==> git fetch origin --prune --tags"
  git fetch origin --prune --tags
  echo "==> 已拉取远端引用：$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)@$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
}

do_git_pull() {
  require_git_repo
  do_git_fetch
  if ! git rev-parse --abbrev-ref --symbolic-full-name '@{u}' >/dev/null 2>&1; then
    echo "错误：当前分支没有上游分支，无法快进；请先切换分支或使用 --git-reset"
    exit 1
  fi
  echo "==> git pull --ff-only"
  git pull --ff-only
  echo "==> 当前版本：$(git rev-parse --short HEAD)（$(git rev-parse --abbrev-ref HEAD)）"
}

do_git_reset() {
  require_git_repo
  local branch upstream target
  branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo HEAD)"
  if [[ "$branch" == "HEAD" ]]; then
    echo "错误：当前为 detached HEAD，请先切换到分支后再强制同步"
    exit 1
  fi
  echo "警告：强制同步会丢弃当前分支的本地修改，分支：$branch"
  if (( ASSUME_YES == 0 )); then
    if [[ ! -t 0 ]]; then
      echo "错误：非交互环境使用 --git-reset 时必须同时加 --yes"
      exit 1
    fi
    read -r -p "确认丢弃本地改动并同步？输入 yes 继续：" answer
    if [[ "$answer" != "yes" ]]; then
      echo "已取消"
      exit 1
    fi
  fi
  do_git_fetch
  upstream="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || true)"
  target="${upstream:-origin/$branch}"
  if ! git rev-parse --verify --quiet "$target^{commit}" >/dev/null; then
    echo "错误：找不到上游 $target，无法强制同步"
    exit 1
  fi
  echo "==> git reset --hard $target"
  git reset --hard "$target"
  if [[ "$GIT_CLEAN" == "1" ]]; then
    echo "==> git clean -fd"
    git clean -fd
  fi
  echo "==> 当前版本：$(git rev-parse --short HEAD)（$(git rev-parse --abbrev-ref HEAD)）"
}

wait_for_health() {
  local cid status
  cid="$(compose ps -q noskyman 2>/dev/null | head -n 1)"
  if [[ -z "$cid" ]]; then
    echo "警告：未找到 $CONTAINER 容器，请执行 ./deploy-fnos.sh --status" >&2
    return 1
  fi
  for _ in $(seq 1 30); do
    status="$($DOCKER inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || true)"
    case "$status" in
      healthy)
        echo "==> 容器健康检查通过"
        return 0
        ;;
      unhealthy|exited|dead)
        echo "错误：容器状态为 $status，最近日志：" >&2
        compose logs --tail=80 noskyman >&2 || true
        return 1
        ;;
    esac
    sleep 2
  done
  echo "警告：容器 60 秒内未通过健康检查，请执行 ./deploy-fnos.sh --logs" >&2
  return 1
}

# ---------- 动作实现（CLI 与代理共用） ----------
do_deploy() {
  if [[ $CLEAR_DATA -eq 1 ]]; then
    clear_data_dir
  fi
  ensure_admin_password
  export FACTORY_ADMIN_PASSWORD="$ADMIN_PASSWORD"

  if [[ -n "$TREE" ]]; then
    switch_tree "$ACTION"
  elif [[ "$ACTION" == "update" ]]; then
    if git rev-parse --git-dir >/dev/null 2>&1; then
      echo "==> 拉取最新代码"
      git pull --ff-only || { echo "git pull 失败，请手动处理"; exit 1; }
    else
      echo "提示：当前目录不是 git 仓库，跳过拉取"
    fi
  fi

  # 代码目录已切到目标提交，再确认 compose 支持实例变量
  require_instance_compose
  verify_instance_compose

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
    echo "==> [$INSTANCE_LABEL] 构建镜像 $TAG"
    echo "    npm 源：$REG"
    echo "    基础镜像：$BASE_IMAGE"
    $DOCKER build \
      --build-arg "NPM_REGISTRY=$REG" \
      --build-arg "BASE_IMAGE=$BASE_IMAGE" \
      -t "$TAG" .
    echo "$BUILD_KEY" > "$STAMP_FILE"
  fi
  echo "==> [$INSTANCE_LABEL] 启动容器 $CONTAINER"
  # shellcheck disable=SC2086  # 需要拆成 --pull never 两个参数
  compose up -d $PULL_FLAGS
  wait_for_health
}

do_start() {
  require_instance_compose
  verify_instance_compose
  ensure_admin_password
  export FACTORY_ADMIN_PASSWORD="$ADMIN_PASSWORD"
  # shellcheck disable=SC2086  # 需要拆成 --pull never 两个参数
  compose up -d $PULL_FLAGS
  wait_for_health
}

do_stop() {
  compose down
}

do_restart() {
  require_instance_compose
  verify_instance_compose
  ensure_admin_password
  export FACTORY_ADMIN_PASSWORD="$ADMIN_PASSWORD"
  compose restart
  wait_for_health
}

do_logs() {
  if [[ $FOLLOW -eq 1 ]]; then
    compose logs -f --tail=200
  else
    compose logs --tail=200
  fi
}

do_status() {
  echo "==> 实例"
  echo "类型：$INSTANCE_LABEL"
  echo "目录：$INSTANCE_DIR"
  echo "容器：$CONTAINER${COMPOSE_PROJECT:+（compose 项目 $COMPOSE_PROJECT）}"
  if grep -q 'FACTORY_CONTAINER' docker-compose.yml 2>/dev/null; then
    echo "compose：支持实例变量（镜像/容器名跟随实例）"
  else
    echo "compose：旧版，容器名写死 noskyman（测试服会与正式服冲突，需更新该目录）"
  fi
  echo ""
  echo "==> 容器状态"
  compose ps || true
  echo ""
  echo "==> 版本"
  if git rev-parse --git-dir >/dev/null 2>&1; then
    echo "分支：$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
    echo "提交：$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
    DIRTY_COUNT="$(git status --porcelain 2>/dev/null | wc -l | tr -d ' ' || true)"
    echo "工作区：${DIRTY_COUNT:-0} 个未提交改动"
  else
    echo "当前目录不是 git 仓库"
  fi
  echo ""
  echo "==> 镜像"
  $DOCKER image inspect --format 'ID={{.Id}} 创建={{.Created}}' "$TAG" 2>/dev/null || echo "镜像 $TAG 不存在"
  echo ""
  echo "==> 端口"
  echo "游戏：$PORT → 容器 25122"
  if [[ "$ADMIN_BIND" == "127.0.0.1" ]]; then
    echo "后台：$ADMIN_BIND:$ADMIN_PORT → 容器 25123（仅本机，远程用 SSH 隧道）"
  else
    echo "后台：$ADMIN_BIND:$ADMIN_PORT → 容器 25123（已开放到网络）"
  fi
  echo ""
  echo "==> 数据目录"
  du -sh data 2>/dev/null || echo "data/（大小未知）"
  echo ""
  echo "==> 最近部署标记"
  if [[ -f .deploy-last-commit ]]; then
    cat .deploy-last-commit
  else
    echo "尚未通过本脚本记录构建"
  fi
}

# ============================================================
#  部署代理
# ============================================================
AGENT_VERSION=1
DEPLOY_ROOT="$PWD/data/deploy"
REQUESTS_DIR="$DEPLOY_ROOT/requests"
JOBS_DIR="$DEPLOY_ROOT/jobs"
CANCEL_DIR="$DEPLOY_ROOT/cancel"
AGENT_STATE="$DEPLOY_ROOT/agent.state"
AGENT_LOCK="$DEPLOY_ROOT/agent.lock"
LAST_OPTIONS="$DEPLOY_ROOT/last-options"
LAST_DEPLOY_AT="$DEPLOY_ROOT/last-deploy-at"
LAST_RESULT_FILE="$DEPLOY_ROOT/last-result"

AGENT_STARTED_AT=""
BRANCHES=""
BRANCHES_AT=0
CURRENT_JOB_ID=""
LAST_JOB_ID=""
LAST_RESULT="idle"
JOB_ACTION=""
JOB_TREE=""
JOB_PORT=""
JOB_ADMIN_PORT=""
JOB_REGISTRY=""
JOB_BASE_IMAGE=""
JOB_CHINA="0"
JOB_FORCE="0"
JOB_CLEAR="0"
JOB_CLEAN="0"
JOB_CONFIRM=""
JOB_NOTE=""
JOB_ACTOR=""
JOB_CREATED=""
JOB_STARTED=""
JOB_FINISHED=""
CURRENT_BRANCH=""
CURRENT_COMMIT=""
CURRENT_IMAGE=""
DOCKER_VERSION=""
COMPOSE_VERSION=""
HOST_NAME=""
MAX_KEEP_JOBS=40

now_ms() {
  echo $(( $(date +%s) * 1000 ))
}

sanitize_line() {
  tr '\n\r' '  ' | tr -d '\000-\010\013\014\016-\037\177' | cut -c1-500
}

agent_log() {
  printf '==> [agent] %s\n' "$1"
}

init_agent_dirs() {
  mkdir -p "$DEPLOY_ROOT" "$REQUESTS_DIR" "$JOBS_DIR" "$CANCEL_DIR"
}

# 同一仓库只允许一个代理：两个代理会互相把对方正在跑的任务判成“代理重启中断”
acquire_agent_lock() {
  local other=""
  if [[ -f "$AGENT_LOCK" ]]; then
    other="$(tr -dc '0-9' < "$AGENT_LOCK" 2>/dev/null || true)"
    if [[ -n "$other" ]] && kill -0 "$other" 2>/dev/null; then
      echo "错误：已有部署代理在运行（PID $other）。同一仓库只允许一个代理。" >&2
      echo "      确需替换时先停止旧代理，或删除 $AGENT_LOCK 后重试。" >&2
      exit 1
    fi
    rm -f "$AGENT_LOCK"
  fi
  printf '%s\n' "$$" > "$AGENT_LOCK"
}

release_agent_lock() {
  local other=""
  other="$(tr -dc '0-9' < "$AGENT_LOCK" 2>/dev/null || true)"
  if [[ "$other" == "$$" ]]; then
    rm -f "$AGENT_LOCK"
  fi
}

refresh_branches() {
  local force="${1:-0}" now tmp
  now="$(now_ms)"
  if (( force == 0 && BRANCHES_AT > 0 && now - BRANCHES_AT < 15000 )); then
    return
  fi
  BRANCHES_AT="$now"
  if ! git rev-parse --git-dir >/dev/null 2>&1; then
    BRANCHES=""
    return
  fi
  tmp="$DEPLOY_ROOT/.branches.$$"
  : > "$tmp"
  git for-each-ref --format='%(refname:short)' refs/heads >> "$tmp" 2>/dev/null || true
  git for-each-ref --format='%(refname:short)' refs/remotes/origin 2>/dev/null |
    sed -e 's#^origin/##' -e '/^HEAD$/d' -e '/^origin$/d' >> "$tmp" || true
  BRANCHES="$(awk 'NF && !seen[$0]++ { print; if (++count >= 200) exit }' "$tmp" | tr '\n' '\t')"
  BRANCHES="${BRANCHES%$'\t'}"
  rm -f "$tmp"
}

refresh_runtime_info() {
  CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
  CURRENT_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
  CURRENT_IMAGE="$($DOCKER image inspect --format '{{.Id}}' "$TAG" 2>/dev/null | cut -c1-19 || true)"
  [[ -n "$CURRENT_IMAGE" ]] || CURRENT_IMAGE="missing"
  refresh_branches 1
}

write_agent_state() {
  local state="$1"
  local tmp="$AGENT_STATE.tmp"
  local deploy_at=0
  if [[ -f "$LAST_DEPLOY_AT" ]]; then
    deploy_at="$(cat "$LAST_DEPLOY_AT" 2>/dev/null || echo 0)"
  fi
  {
    printf 'v=%s\n' "$AGENT_VERSION"
    printf 'pid=%s\n' "$$"
    printf 'state=%s\n' "$state"
    printf 'last_seen=%s\n' "$(now_ms)"
    printf 'started_at=%s\n' "$AGENT_STARTED_AT"
    printf 'repo=%s\n' "$PWD"
    printf 'profile=%s\n' "$PROFILE"
    printf 'instance=%s\n' "$INSTANCE_LABEL"
    printf 'container=%s\n' "$CONTAINER"
    printf 'branch=%s\n' "$CURRENT_BRANCH"
    printf 'commit=%s\n' "$CURRENT_COMMIT"
    printf 'branches=%s\n' "$BRANCHES"
    printf 'branches_at=%s\n' "$BRANCHES_AT"
    printf 'tag=%s\n' "$TAG"
    printf 'image=%s\n' "$CURRENT_IMAGE"
    printf 'docker=%s\n' "$DOCKER_VERSION"
    printf 'compose=%s\n' "$COMPOSE_VERSION"
    printf 'hostname=%s\n' "$HOST_NAME"
    printf 'current_job=%s\n' "$CURRENT_JOB_ID"
    printf 'last_result=%s\n' "$LAST_RESULT"
    printf 'last_job=%s\n' "$LAST_JOB_ID"
    printf 'game_port=%s\n' "$PORT"
    printf 'admin_port=%s\n' "$ADMIN_PORT"
    printf 'admin_bind=%s\n' "$ADMIN_BIND"
    printf 'last_deploy_at=%s\n' "$deploy_at"
    printf 'script_version=%s\n' "$AGENT_VERSION"
  } > "$tmp"
  mv "$tmp" "$AGENT_STATE"
}

write_last_options() {
  {
    printf 'profile=%s\n' "$PROFILE"
    printf 'tree=%s\n' "$TREE"
    printf 'port=%s\n' "$PORT"
    printf 'admin_port=%s\n' "$ADMIN_PORT"
    printf 'registry=%s\n' "$REG"
    printf 'base_image=%s\n' "$BASE_IMAGE"
    printf 'china=%s\n' "$JOB_CHINA"
  } > "$LAST_OPTIONS"
}

# 请求文件由后台 encodeURIComponent 编码；解码后写回任务日志或执行
kv_read() {
  local file="$1" key="$2" line raw
  line="$(grep -m1 "^${key}=" "$file" 2>/dev/null || true)"
  [[ -n "$line" ]] || return 0
  raw="${line#*=}"
  printf '%b' "${raw//%/\\x}" | tr -d '\000'
}

# 代理自己写的状态文件是原始 UTF-8，不做百分号解码
kv_raw() {
  local file="$1" key="$2" line
  line="$(grep -m1 "^${key}=" "$file" 2>/dev/null || true)"
  if [[ -n "$line" ]]; then
    printf '%s' "${line#*=}"
  fi
  return 0
}

valid_tree() {
  [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$ ]] && [[ "$1" != *..* ]]
}

valid_registry() {
  [[ "$1" =~ ^https?://[A-Za-z0-9._:/-]{1,200}$ ]]
}

valid_base_image() {
  [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,199}$ ]]
}

load_job_globals() {
  local file="$1" encoded="$2" reader="kv_raw"
  if [[ "$encoded" == "1" ]]; then
    reader="kv_read"
  fi
  JOB_ACTION="$($reader "$file" action)"
  JOB_TREE="$($reader "$file" tree)"
  JOB_PORT="$($reader "$file" port)"
  JOB_ADMIN_PORT="$($reader "$file" admin_port)"
  JOB_REGISTRY="$($reader "$file" registry)"
  JOB_BASE_IMAGE="$($reader "$file" base_image)"
  JOB_CHINA="$($reader "$file" china)"
  JOB_FORCE="$($reader "$file" force)"
  JOB_CLEAR="$($reader "$file" clear)"
  JOB_CLEAN="$($reader "$file" clean)"
  JOB_CLEAN="${JOB_CLEAN:-0}"
  JOB_CONFIRM="$($reader "$file" confirm)"
  JOB_NOTE="$($reader "$file" note)"
  JOB_ACTOR="$($reader "$file" actor)"
  JOB_CREATED="$($reader "$file" created_at)"
}

validate_job() {
  case "$JOB_ACTION" in
    deploy|update|start|stop|restart|status|logs|git_fetch|git_pull|git_reset) ;;
    *) echo "invalid_action"; return 1 ;;
  esac
  if [[ -n "$JOB_TREE" ]] && ! valid_tree "$JOB_TREE"; then echo "invalid_tree"; return 1; fi
  if [[ -n "$JOB_PORT" ]] && ! valid_port "$JOB_PORT"; then echo "invalid_port"; return 1; fi
  if [[ -n "$JOB_ADMIN_PORT" ]] && ! valid_port "$JOB_ADMIN_PORT"; then echo "invalid_admin_port"; return 1; fi
  if [[ -n "$JOB_PORT" && -n "$JOB_ADMIN_PORT" && "$JOB_PORT" == "$JOB_ADMIN_PORT" ]]; then
    echo "port_conflict"; return 1
  fi
  if [[ -n "$JOB_REGISTRY" ]] && ! valid_registry "$JOB_REGISTRY"; then echo "invalid_registry"; return 1; fi
  if [[ -n "$JOB_BASE_IMAGE" ]] && ! valid_base_image "$JOB_BASE_IMAGE"; then echo "invalid_base_image"; return 1; fi
  case "$JOB_CHINA" in 0|1) ;; *) echo "invalid_china"; return 1 ;; esac
  case "$JOB_FORCE" in 0|1) ;; *) echo "invalid_force"; return 1 ;; esac
  case "$JOB_CLEAR" in 0|1) ;; *) echo "invalid_clear"; return 1 ;; esac
  case "$JOB_CLEAN" in 0|1) ;; *) echo "invalid_clean"; return 1 ;; esac
  if [[ "$JOB_CLEAN" == "1" && "$JOB_ACTION" != "git_reset" ]]; then
    echo "clean_not_supported"; return 1
  fi
  if [[ "$JOB_CLEAR" == "1" ]]; then
    if [[ "$JOB_CONFIRM" != "清空存档" ]]; then echo "confirm_mismatch"; return 1; fi
    if [[ -z "$JOB_NOTE" ]]; then echo "note_required"; return 1; fi
    if [[ "$JOB_ACTION" != "deploy" && "$JOB_ACTION" != "update" ]]; then echo "clear_not_supported"; return 1; fi
  fi
  if [[ "$JOB_ACTION" == "git_reset" ]]; then
    if [[ "$JOB_CONFIRM" != "强制同步" ]]; then echo "confirm_mismatch"; return 1; fi
    if [[ -z "$JOB_NOTE" ]]; then echo "note_required"; return 1; fi
  fi
  return 0
}

apply_job_env() {
  ACTION="$JOB_ACTION"
  TREE="$JOB_TREE"
  PORT="${JOB_PORT:-$BASE_PORT}"
  ADMIN_PORT="${JOB_ADMIN_PORT:-$BASE_ADMIN_PORT}"
  REG="${JOB_REGISTRY:-$BASE_REG}"
  BASE_IMAGE="${JOB_BASE_IMAGE:-$BASE_BASE_IMAGE}"
  CLEAR_DATA="$JOB_CLEAR"
  GIT_CLEAN="$JOB_CLEAN"
  FORCE_BUILD="$JOB_FORCE"
  ASSUME_YES=1
  FOLLOW=0
  if [[ "$JOB_CHINA" == "1" ]]; then
    REG="https://registry.npmmirror.com"
    BASE_IMAGE="docker.m.daocloud.io/library/node:22-alpine"
  fi
  export FACTORIO_PORT="$PORT"
  export FACTORY_ADMIN_PORT="$ADMIN_PORT"
}

write_job_state() {
  local id="$1" state="$2" exit_code="$3" message="$4"
  local tmp="$JOBS_DIR/$id.job.tmp"
  {
    printf 'v=1\n'
    printf 'id=%s\n' "$id"
    printf 'action=%s\n' "$JOB_ACTION"
    printf 'state=%s\n' "$state"
    printf 'created_at=%s\n' "$JOB_CREATED"
    printf 'started_at=%s\n' "$JOB_STARTED"
    printf 'finished_at=%s\n' "$JOB_FINISHED"
    printf 'exit_code=%s\n' "$exit_code"
    printf 'message=%s\n' "$(printf '%s' "$message" | sanitize_line)"
    printf 'note=%s\n' "$(printf '%s' "$JOB_NOTE" | sanitize_line)"
    printf 'actor=%s\n' "$(printf '%s' "$JOB_ACTOR" | sanitize_line)"
    printf 'tree=%s\n' "$(printf '%s' "$JOB_TREE" | sanitize_line)"
    printf 'port=%s\n' "$JOB_PORT"
    printf 'admin_port=%s\n' "$JOB_ADMIN_PORT"
    printf 'clear=%s\n' "$JOB_CLEAR"
  } > "$tmp"
  mv "$tmp" "$JOBS_DIR/$id.job"
}

run_action() {
  case "$JOB_ACTION" in
    deploy|update) do_deploy ;;
    start) do_start ;;
    stop) do_stop ;;
    restart) do_restart ;;
    status) do_status ;;
    logs) do_logs ;;
    git_fetch) do_git_fetch ;;
    git_pull) do_git_pull ;;
    git_reset) do_git_reset ;;
  esac
}

truncate_job_log() {
  local file="$1" size
  [[ -f "$file" ]] || return 0
  size="$(wc -c < "$file" 2>/dev/null || echo 0)"
  if (( size > 4194304 )); then
    tail -c 4000000 "$file" > "$file.tmp" && mv "$file.tmp" "$file"
  fi
}

prune_jobs() {
  local file
  while IFS= read -r file; do
    [[ -n "$file" ]] || continue
    rm -f "$file" "${file%.job}.log" "${file%.job}.req"
  done < <(find "$JOBS_DIR" -maxdepth 1 -name '*.job' -printf '%T@ %p\n' 2>/dev/null | sort -rn | tail -n +$((MAX_KEEP_JOBS + 1)) | cut -d' ' -f2-)
}

run_job() {
  local id="$1" req="$2"
  local log="$JOBS_DIR/$id.log"
  local code=0 state message last_line heartbeat
  : > "$log"

  load_job_globals "$req" 1
  JOB_CREATED="${JOB_CREATED:-$(now_ms)}"
  CURRENT_JOB_ID="$id"
  LAST_RESULT="running"
  JOB_STARTED="$(now_ms)"
  JOB_FINISHED=""

  if ! validate_job >/tmp/deploy-agent-invalid.$$ 2>&1; then
    local reason
    reason="$(cat /tmp/deploy-agent-invalid.$$ 2>/dev/null || echo invalid_request)"
    rm -f "/tmp/deploy-agent-invalid.$$"
    JOB_FINISHED="$(now_ms)"
    message="请求校验失败：$reason"
    printf '==> [agent] 任务 %s 被拒绝：%s\n' "$id" "$reason" >> "$log"
    write_job_state "$id" failed 2 "$message"
    LAST_RESULT="failed"
    LAST_JOB_ID="$id"
    CURRENT_JOB_ID=""
    return 0
  fi
  rm -f "/tmp/deploy-agent-invalid.$$"

  write_job_state "$id" running "" ""
  write_agent_state busy

  agent_log "任务 $id 开始：$JOB_ACTION（$INSTANCE_LABEL，tree=${JOB_TREE:-保持}，port=${JOB_PORT:-默认}，admin_port=${JOB_ADMIN_PORT:-默认}）"
  {
    printf '==> [agent] 任务 %s 开始：%s（%s）\n' "$id" "$JOB_ACTION" "$INSTANCE_LABEL"
    printf '==> [agent] 实例=%s 容器=%s 目录=%s\n' "$INSTANCE_LABEL" "$CONTAINER" "$INSTANCE_DIR"
    printf '==> [agent] tree=%s port=%s admin_port=%s china=%s force=%s clear=%s\n' \
      "${JOB_TREE:-保持}" "${JOB_PORT:-默认}" "${JOB_ADMIN_PORT:-默认}" "$JOB_CHINA" "$JOB_FORCE" "$JOB_CLEAR"
    [[ -n "$JOB_NOTE" ]] && printf '==> [agent] 备注：%s\n' "$JOB_NOTE"
  } >> "$log"

  # 长构建期间保持心跳，避免后台把代理判成离线
  ( while :; do sleep 5; write_agent_state busy 2>/dev/null || true; done ) &
  heartbeat=$!

  apply_job_env
  ( run_action ) >> "$log" 2>&1 || code=$?

  kill "$heartbeat" 2>/dev/null || true
  wait "$heartbeat" 2>/dev/null || true

  JOB_FINISHED="$(now_ms)"
  last_line="$(tail -n 40 "$log" 2>/dev/null | grep -v '^[[:space:]]*$' | tail -n 1 | cut -c1-160 || true)"
  if (( code == 0 )); then
    state="succeeded"
    message="完成"
  else
    state="failed"
    message="退出码 $code"
  fi
  if [[ -n "$last_line" ]]; then
    message="$message：$last_line"
  fi
  write_job_state "$id" "$state" "$code" "$message"
  printf '==> [agent] 任务 %s 结束：%s（退出码 %s）\n' "$id" "$state" "$code" >> "$log"

  LAST_RESULT="$state"
  LAST_JOB_ID="$id"
  CURRENT_JOB_ID=""
  {
    printf 'state=%s\n' "$state"
    printf 'job=%s\n' "$id"
    printf 'action=%s\n' "$JOB_ACTION"
    printf 'finished_at=%s\n' "$JOB_FINISHED"
    printf 'exit_code=%s\n' "$code"
    printf 'message=%s\n' "$(printf '%s' "$message" | sanitize_line)"
  } > "$LAST_RESULT_FILE"

  if (( code == 0 )) && [[ "$JOB_ACTION" == "deploy" || "$JOB_ACTION" == "update" ]]; then
    printf '%s\n' "$(now_ms)" > "$LAST_DEPLOY_AT"
    write_last_options
  fi

  truncate_job_log "$log"
  prune_jobs
  refresh_runtime_info
  write_agent_state idle
}

process_one() {
  local req id
  for req in "$REQUESTS_DIR"/*.req; do
    [[ -e "$req" ]] || return 1
    id="$(basename "$req" .req)"
    if [[ ! "$id" =~ ^d[0-9]{14}-[a-f0-9]{6}$ ]]; then
      rm -f "$req"
      continue
    fi
    if ! mv "$req" "$JOBS_DIR/$id.req" 2>/dev/null; then
      continue
    fi
    run_job "$id" "$JOBS_DIR/$id.req"
    return 0
  done
  return 1
}

recover_stale_jobs() {
  local file id state
  # 代理在“领取请求”和“写 running”之间崩溃：保留请求副本，直接标记失败
  for file in "$JOBS_DIR"/*.req; do
    [[ -e "$file" ]] || continue
    id="$(basename "$file" .req)"
    [[ -f "$JOBS_DIR/$id.job" ]] && continue
    load_job_globals "$file" 1
    JOB_CREATED="${JOB_CREATED:-$(now_ms)}"
    JOB_STARTED=""
    JOB_FINISHED="$(now_ms)"
    write_job_state "$id" failed 130 "代理重启，任务中断；请重新发起"
  done
  # 正在执行时代理退出：没有进程会再更新这条任务，统一标记失败
  for file in "$JOBS_DIR"/*.job; do
    [[ -e "$file" ]] || continue
    state="$(kv_raw "$file" state)"
    if [[ "$state" == "running" || "$state" == "queued" ]]; then
      id="$(basename "$file" .job)"
      load_job_globals "$file" 0
      JOB_FINISHED="$(now_ms)"
      write_job_state "$id" failed 130 "代理重启，任务中断；请重新发起"
    fi
  done
}

run_agent() {
  local single="${1:-0}"
  init_agent_dirs
  acquire_agent_lock
  trap release_agent_lock EXIT
  AGENT_STARTED_AT="$(now_ms)"
  DOCKER_VERSION="$($DOCKER version --format '{{.Server.Version}}' 2>/dev/null || echo unknown)"
  COMPOSE_VERSION="$(compose version --short 2>/dev/null || echo unknown)"
  HOST_NAME="$(hostname 2>/dev/null || echo unknown)"
  if [[ -f "$LAST_RESULT_FILE" ]]; then
    LAST_RESULT="$(kv_raw "$LAST_RESULT_FILE" state)"
    LAST_JOB_ID="$(kv_raw "$LAST_RESULT_FILE" job)"
    [[ -n "$LAST_RESULT" ]] || LAST_RESULT="idle"
  fi
  refresh_runtime_info
  recover_stale_jobs
  write_agent_state idle

  trap 'echo ""; echo "==> 部署代理退出"; write_agent_state offline 2>/dev/null || true; exit 0' INT TERM

  echo "==> 部署代理已启动（$INSTANCE_LABEL）"
  echo "    仓库：$PWD"
  echo "    容器：$CONTAINER"
  echo "    队列：$REQUESTS_DIR"
  echo "    版本：$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)@$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
  echo "    后台「部署管理」页会显示代理在线状态与任务日志"
  if [[ "$single" == "1" ]]; then
    echo "    模式：单次执行，队列清空后退出"
  else
    echo "    模式：常驻（Ctrl+C 退出）"
  fi

  while :; do
    refresh_branches 0
    write_agent_state idle
    if process_one; then
      continue
    fi
    if [[ "$single" == "1" ]]; then
      break
    fi
    sleep "$AGENT_INTERVAL"
  done
  write_agent_state idle
}

# ---------- 执行 ----------
case "$ACTION" in
  deploy|update)
    do_deploy
    ;;
  start)
    do_start
    ;;
  stop)
    do_stop
    ;;
  restart)
    do_restart
    ;;
  logs)
    do_logs
    ;;
  status)
    do_status
    ;;
  git_fetch)
    do_git_fetch
    ;;
  git_pull)
    do_git_pull
    ;;
  git_reset)
    do_git_reset
    ;;
  agent)
    run_agent 0
    ;;
  agent_once)
    run_agent 1
    ;;
esac

case "$ACTION" in
  deploy|update|start|restart)
    IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
    [[ -z "${IP:-}" ]] && IP="<本机IP>"
    echo ""
    echo "==> [$INSTANCE_LABEL] 访问地址： http://$IP:$PORT"
    echo "    首次打开若显示旧界面：http://$IP:$PORT/reset-sw"
    if [[ "$ADMIN_BIND" == "127.0.0.1" ]]; then
      echo "    后台（仅本机 / SSH 隧道）：http://127.0.0.1:$ADMIN_PORT/"
    else
      echo "    后台：http://$IP:$ADMIN_PORT/"
    fi
    ;;
esac
