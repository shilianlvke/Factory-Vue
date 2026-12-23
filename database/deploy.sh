#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
docker compose version
docker info >/dev/null
secrets="$HOME/.config/factory-postgres"
mkdir -p "$secrets"
export FACTORY_CONFIG="$secrets"
envfile="$secrets/.env"
if [[ ! -e $envfile ]]; then
  if docker volume inspect factory-postgres_data >/dev/null 2>&1; then
    echo '已有数据卷，请先找回原 .env，禁止用新密码覆盖。' >&2
    exit 1
  fi
  command -v openssl >/dev/null
  (
    set -C
    while IFS= read -r line; do
      if [[ $line == *_PASSWORD= ]]; then
        password=$(openssl rand -hex 32)
        line="$line$password"
      fi
      echo "$line"
    done < .env.example > "$envfile"
  )
fi
chmod 600 "$envfile"
compose=(docker compose -p factory-postgres --env-file "$envfile" -f docker-compose.yml)
recreate=()
export DB_BIND=127.0.0.1
if [[ -e $secrets/public.conf ]]; then
  read -r public_ip client_ip < "$secrets/public.conf"
  for ip in "$public_ip" "$client_ip"; do
    [[ $ip =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo '请填写两个 IPv4 地址' >&2; exit 1; }
    IFS=. read -ra parts <<< "$ip"
    for part in "${parts[@]}"; do (( 10#$part <= 255 )) || exit 1; done
  done
  if [[ ! -e $secrets/server.key && ! -e $secrets/server.crt ]]; then
    openssl req -x509 -newkey rsa:3072 -nodes -days 365 -subj "/CN=$public_ip" \
      -addext "subjectAltName=IP:$public_ip" -keyout "$secrets/server.key" -out "$secrets/server.crt"
  fi
  openssl verify -CAfile "$secrets/server.crt" -verify_ip "$public_ip" "$secrets/server.crt"
  cat > "$secrets/pg_hba.conf" <<HBA
local all all trust
host all all 127.0.0.1/32 scram-sha-256
hostssl test factory_test_owner $client_ip/32 scram-sha-256
host all all all reject
HBA
  export DB_BIND=0.0.0.0
  recreate=(--force-recreate)
  compose+=(-f public.yml)
fi
"${compose[@]}" config -q
# 先构建工具，下载失败时不启动半套新环境。
initializer=$(docker build -q -f Initialize.Dockerfile .)
"${compose[@]}" up -d --wait --wait-timeout 120 ${recreate[@]+"${recreate[@]}"}
"${compose[@]}" exec -T db sh -eu <<'CHECK'
check_role() {
  export PGPASSWORD="$1"
  role=$2
  db=$3
  other=$4
  expected=$5
  result=$(psql -XAt -w -h 127.0.0.1 -U "$role" -d "$db" -v ON_ERROR_STOP=1 -c \
    "select current_database(), current_user, current_schema(), has_schema_privilege('factory','create'), has_database_privilege('$other','connect')")
  [ "$result" = "$db|$role|factory|$expected|f" ] || { echo "权限异常 $result" >&2; exit 1; }
  if psql -Xw -h 127.0.0.1 -U "$role" -d "$other" -c 'select 1' >/dev/null 2>&1; then
    echo "$role 可跨库连接，停止交付" >&2
    exit 1
  fi
  echo "$db $role 权限检查通过"
}
check_role "$TEST_OWNER_PASSWORD" factory_test_owner test prod t
check_role "$TEST_APP_PASSWORD" factory_test_app test prod f
check_role "$PROD_OWNER_PASSWORD" factory_prod_owner prod test t
check_role "$PROD_APP_PASSWORD" factory_prod_app prod test f
CHECK
# 仅把 test 建表口令送入一次性进程，不放进镜像、命令行或游戏容器。
cid=$("${compose[@]}" ps -q db)
[[ -n "$cid" ]] || { echo '未找到数据库容器' >&2; exit 1; }
"${compose[@]}" exec -T db sh -ec 'printf %s "${TEST_OWNER_PASSWORD:?}"' |
  docker run --rm -i --network "container:$cid" "$initializer"
echo '双库基础权限已核对，test 业务结构、中文说明及运行权限已初始化。'
