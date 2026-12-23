# 部署 Factory-Vue 数据库

适用于新的 Linux 主机或已确认无同名项目和数据卷的服务器。一个 PostgreSQL 17 容器内创建 test 和 prod，各有独立的 factory 模式、建表账号和运行账号。共用磁盘、内存和重启窗口。脚本自动完成 test 的表、索引、中文说明、授权与检查。prod 只保留基础库和角色，不初始化业务表。已有内测服无需重建或导入旧档。游戏容器接入见[数据库版测试服首次发布](../.codex/项目文档/运维/飞牛容器部署.md#数据库版测试服首次发布)。

## 一键初始化

全新主机核实端口、项目和数据卷没有冲突后，在仓库根目录运行：

```bash
bash database/deploy.sh
```

1. 构建一次性 Java 17 工具镜像，下载并核对固定版本的 PostgreSQL JDBC 驱动摘要。宿主机无需安装 Java。
2. PostgreSQL 首次启动空卷时由 [init.sql](init.sql) 创建基础库、角色和模式。脚本等待 TCP 就绪并检查四个账号的登录、建表及跨库权限。
3. 工具通过数据库容器的网络命名空间连接 test，建表口令仅经标准输入传递。执行 `initialize`，在同一事务内核对版本、应用缺失结构、初始化[中文数据字典](init-dictionary.sql)、授权并检查权限。有一步失败就回滚这批业务变更，基础库和数据卷仍保留。
4. 成功时输出“test 业务结构、中文说明及运行权限已初始化”。首次创建游戏宇宙仍由游戏服务执行 `--init-world`，数据库初始化不会生成玩家、世界或坐标密钥。

**现有内测服务器不要重跑部署脚本。** 现场已使用独立 Compose 项目和持久化目录。维护现有 test 请使用下方 Java 命令。新建项目的网络默认是 `factory-postgres_default`，数据库服务名为 `db`。游戏接入时须对照实际网络设置游戏 Compose 的外部网络名及 `PGHOST`，不能照搬现有内测机器的容器名。

## 服务器负责人操作

用同一个有 Docker 权限的 Linux 用户执行。需要 Bash、Docker Compose v2（支持 up --wait）、OpenSSL 1.1.1 以上和支持 BuildKit 的 Docker，以及可访问 postgres:17、eclipse-temurin:17-jdk 和 Maven Central 的网络。Docker Engine 版本不能代替 Compose 版本。请先检查磁盘、端口和同名资源。若已有 factory-postgres 项目或 factory-postgres_data 卷，先核对来源，不要直接套用。

```bash
cd database
docker compose version
docker compose ls -a
docker volume ls --filter name=factory-postgres_data
ss -lnt | grep ':15432 ' || true
df -h .
bash deploy.sh
```

默认仅绑定服务器 127.0.0.1:15432。脚本首次生成五个独立随机密码，保存在当前用户的 ~/.config/factory-postgres/.env。看到四行权限检查通过，表示各角色可以登录自己的库，只有 owner 可在 factory 建表，跨库连接被拒绝。检查在容器内进行，外部连通性要另验。失败时查看 docker compose -p factory-postgres -f docker-compose.yml logs --tail 60 db，分享前脱敏。不要删除数据卷。

## 允许开发者用公网 IPv4 直连 test

1. 先在云安全组或上游防火墙仅放行开发者当前公网出口 IPv4 的 /32 到 TCP 15432，检查没有更宽的放行规则。不要仅依赖主机 UFW。无法限制来源时保持本机模式。若有 NAT，需转发到该服务器并保留客户端源地址。
2. 首次本机检查通过后，在同一目录运行以下命令。将两个示例地址分别替换为服务器公网 IPv4 和开发者出口 IPv4。执行会重建数据库容器，保留卷。已有业务使用时须先安排维护窗口。

```bash
cfg="$HOME/.config/factory-postgres"
printf '%s %s\n' 203.0.113.10 198.51.100.20 > "$cfg/public.conf"
bash deploy.sh
openssl x509 -in "$cfg/server.crt" -noout -fingerprint -sha256 -enddate
```

脚本启用 TLS，监听所有 IPv4 接口，数据库远程访问规则只允许指定来源加密登录 test 的 factory_test_owner。prod、管理员和运行账号不接受公网登录。若出口 IP 变化，更新安全组和 public.conf，重新执行并核验。证书有效期一年，到期或服务器 IP 变化前由运维更换匹配的证书和私钥，重新部署并分发新证书。公网模式下始终用 bash deploy.sh 管理部署，不要单独执行基础 compose up。使用 Docker 权限的人员可读取容器环境变量，请限制权限。

3. 将服务器地址、实际端口、库名 test、用户名 factory_test_owner 和 server.crt 公钥证书交给开发者，另用安全渠道提供 .env 中 TEST_OWNER_PASSWORD 的值并核对证书指纹。不要发送整个 .env、server.key、管理员或 prod 凭据。开发者无需 SSH。客户端设置 SSL 模式 verify-full，根证书选收到的 server.crt，主机填证书对应的公网 IP。用实际外网客户端验证，不能关闭证书校验绕过错误。

```bash
psql "host=203.0.113.10 port=15432 dbname=test user=factory_test_owner sslmode=verify-full sslrootcert=./server.crt" -W -c "select current_database(), current_user, current_schema(), ssl from pg_stat_ssl where pid=pg_backend_pid();"
```

预期 test、factory_test_owner、factory、t。如只收到账号密码、没有可达地址或证书，请先补齐。运行账号 factory_test_app 和 factory_prod_app 的业务表权限在建表阶段单独授予。

## 后续维护

数据卷 factory-postgres_data 独立于代码目录。不要执行 down -v。另行备份两个数据库和凭据并演练恢复。更改 .env 不会修改已有口令。官方镜像只在首次初始化空数据目录时执行 init.sql，拉取新代码不会自动升级。首次执行中断时请先检查日志、角色和库的现状，不要清卷重试。结构变更见 [增量维护规则](migrations/README.md)。

## 开发端只读检查

从仓库根目录运行，使用 Java 17 和已有 PostgreSQL JDBC 驱动。预先设置 JDBC_JAR 为驱动绝对路径，PGPORT 为当前 SSH 隧道本地端口，PGPASSWORD_FILE 指向仓库外仅本人可读的单行密码文件。关闭隧道后重新核对端口。

```sh
PGHOST=127.0.0.1 PGPORT="${PGPORT:?}" PGDATABASE=test PGUSER=factory_test_owner \
  PGPASSWORD_FILE="${PGPASSWORD_FILE:?}" java -cp "${JDBC_JAR:?}" database/TestDatabase.java empty
```

首次初始化前必须带 empty，发现非系统表立即停止。建表后去掉 empty 可查看清单。check 和 empty 不执行建表或部署。

## 远程 test 结构和权限

当前服务器使用 SSH 隧道，数据目录为 /opt/factory-vue/database/data。上面的部署示例只用于准备新环境，不要在已有服务器重新部署。以下变量仅用于当前 shell，密码文件需要事先准备，禁止将密码写进命令或仓库。

```sh
export PGHOST=127.0.0.1 PGDATABASE=test PGUSER=factory_test_owner
export PGPORT="${PGPORT:?填写本次隧道端口}"
export PGPASSWORD_FILE="${PGPASSWORD_FILE:?填写建表账号私有密码文件路径}"
export JDBC_JAR="${JDBC_JAR:?填写 PostgreSQL 驱动路径}"
check_factory_test() { java -cp "$JDBC_JAR" database/TestDatabase.java "$@"; }
check_factory_test check
```

已有基础库时，确认目标、备份和[版本清单](migrations/README.md)后选择一种操作。全新空库可先执行 `check_factory_test empty`。

```sh
# 完整初始化或按版本升级，已执行的结构不会重建
check_factory_test initialize

# 如果只需同步当前 002 库的中文说明，单独执行此命令即可
check_factory_test dictionary
```

`dictionary` 只更新 10 张表、83 个字段、4 个业务索引的中文说明，不改模式版本清单、权限或存档。PostgreSQL 使用 `comment on` 写入元数据，重复执行会替换原说明，不会拼接文字。不要把说明另存为 003 增量脚本。修改说明统一在数据字典中维护。数据库客户端可能需要刷新模式缓存。

可使用仅限本人读取的口令文件，或设置 `PGPASSWORD_FILE=-` 从标准输入读取原始口令（不带末尾换行）。不要将明文放进命令参数、历史记录或仓库。

grant 只授予 test 运行角色所需权限，发现超额权限会回滚并报错，交由运维修正。permissions 为只读检查，核对 10 张表各 8 种权限及授权选项。成交和审计仅允许查、增，其余八表允许查、增、改、删。运行进程单独使用 PGHOST、PGPORT、PGDATABASE=test、PGUSER=factory_test_app，口令由部署环境私下提供。PGPASSWORD_FILE 是此 Java 工具读取的路径，不能假定游戏驱动自动读取。

如有运行账号的独立私有密码文件，可执行以下只读检查。

```sh
PGUSER=factory_test_app PGPASSWORD_FILE="${APP_PASSWORD_FILE:?}" java -cp "$JDBC_JAR" database/TestDatabase.java permissions
```

运行身份实测由运维在数据库主机执行 `sh database/check-test-app.sh`，需先将该脚本放到对应位置。脚本只连接容器内 test，使用运行账号完成模拟账号增改查删、验证建表被拒并回滚。出现异常时连接关闭也会回滚。无需传回密码。
