# 联机数据库迁移规划

更新于 2026-12-23 · 分支 `mzgrxi/database-design` · main 基线 `dd71196` · 联机存档 v8

首期将联机存档迁入 PostgreSQL 17。游戏仍在内存中结算，玩家的浏览器单机存档和现有玩法保持不变。

## 当前进度

第一阶段 1.1～1.5 已完成。1.1～1.3 已按主线 v8 复核，1.5 的五份模拟档均已读回。第一阶段结束时游戏仍用文件保存。第二阶段 2.1～2.4 已完成。远程 test（PostgreSQL 17.12）已从空库升级至 002，十张业务表已建，四个附加索引已生效。原生类型往返、约束、重复执行和运行账号权限均已验证。未导入存档，未操作 prod。

**第三阶段 3.1～3.7 开发完成，待负责人手动验收。** 已部署至内测实例，未导入旧档。

**内测现状** PR #33 已合入 main（019389b），现有 noskyman 已连接 test 并创建 fnos-test。无旧档迁移。2026-12-23 用建表账号执行中文数据字典初始化，运行账号逐条读回 97 项，差异 0。保留两个宇宙和两份世界存档，结构仍为 002。

**下一步** 新主机可用[一键初始化](../../database/README.md#一键初始化)。本机已验证 PostgreSQL 17.10 空库、重复初始化、权限、失败回滚，Docker 整套部署待独立新环境演练。现有服务器无需重新部署数据库。手动游戏验收仍待负责人确认。

**密码改动** 已在本地完成，保留在原分支工作区，等待与后续改动一起提交。其余[数据库读写与内存管理规划](#数据库读写与内存管理规划)仅供后续评估，不纳入本次上线验收。

## 实施约定

- **环境**。Linux 上一个 PostgreSQL 容器，test、prod 分库分账号。开发仅在 test 使用模拟数据。每个游戏实例独立用库，每个宇宙只有一个游戏写进程。沿用账号 ID，不合并跨实例同名账号。
- **验收**。按编号推进，除明确可并行的工作外，前一项验收后再做下一项。手工验收以负责人确认结果为准。每项记录验证依据、遗留风险和后续安排。记录不得包含邮箱、密码、令牌、原始 IP 或可用存档。
- **切换**。3.3～3.7 在隔离分支完成后一起发布。测试服和正式服分别申请授权、约定维护窗口。不得重复导入、清空存档或擅自重启在线服务。提交、推送及访问真实环境需单独授权。
- **版本**。每个阶段开始前核对分支和远端 main，记录提交号。工作区有未提交修改时不切分支、不变基。主线有更新时，复查字段、调用方和验收用例。已执行的 SQL 保持原样，变更另加递增版本。

```sh
git status -sb
git branch -vv
git fetch origin main
git rev-parse HEAD origin/main
git log --oneline 15f0a27..origin/main
git diff --stat 15f0a27 origin/main -- server src/core src/types src/logic scripts package.json Dockerfile docker-compose.yml
```

### 实施与交接记录

| 日期与编号 | 基线与实施分支 | 完成内容、文件 | 实际命令、结果或脱敏证据 | 待确认与下一步 |
| --- | --- | --- | --- | --- |
| 2026-12-16 规划 | b1eccac · mzgrxi/database-design | 首期方案与 SQL 草案 | 临时 PGlite 内存库执行两遍得到 10 张表，重复角色、无效订单归属、重复成交、不完整会话被拒绝，回滚有效。未验证原生 PostgreSQL、权限、部署和真实存档 | 从 1.1 开始，不能据此勾选实施任务 |
| 2026-12-16 1.1 进行中 | b1eccac · mzgrxi/database-design | 回填本计划决策单 | git ls-remote origin refs/heads/main 与本地 HEAD、main 一致。未连接数据库或服务器 | 待确认是否由运维准备远程测试库和正式库，以及测试库能否用于开发演练。确认后再进入 1.2 |
| 2026-12-16 1.1 已确认 | b1eccac · mzgrxi/database-design | 负责人确认双库方案，新增 database/ 部署包 | Bash 语法、YAML 解析、临时凭据生成和示例 IP 证书校验通过。未连接服务器，Docker 运行与权限待验 | 下一项 1.2。运维确认来源地址、端口与维护窗口，2.1 复验连接 |
| 2026-12-17 环境补录 | b1eccac · mzgrxi/database-design | postgres:17 单容器、持久卷、test/prod 双库已部署 | deploy.sh 返回 0，容器 healthy，四个角色通过本库连接、建表权限及跨库拒绝检查。DataGrip SSH 和 Java 17 + JDBC 42.7.13 均确认 test / factory_test_owner / factory，CREATE 为真 | 依据现场部署日志和连接结果。未核实服务端小版本、空库或断线保护，不勾选 2.1、2.4、5.1 |
| 2026-12-17 1.2 完成 | b1eccac · mzgrxi/database-design | 本文附录 A 字段核对表和模拟档往返 | GitHub API main 与 HEAD 同为 b1eccac1a14b8d4193ec27af0c28744fc296c43e。430 条路径和值一致，二次加载一致，未知字段探针保留 | 下一项 1.3，未接入真实库 |
| 2026-12-17 1.3 完成 | b1eccac · mzgrxi/database-design | 附录 B 补充文件读写入口和切库要求 | 核对远端 main，逐项追踪保存、后台和部署调用。静态盘点范围内无未分类写入口 | 1.4 收集容量，1.5 准备样例。自动保存、失败响应与删除顺序在阶段 3 复验 |
| 2026-12-17 1.1 复核 | 15f0a27 · v8 | 确认内测旧档处理范围、数据库目录变更 | 现场迁移备份和逐文件检查通过，新容器健康，四个角色检查通过 | 不启动旧容器，2.1 复验隧道 |
| 2026-12-17 1.2 复核 | 15f0a27 · v8 | 更新附录 A，重做五组字段往返 | 共核对 23,672 个键及数组下标，二次加载一致 | 2.2 验证原生列类型 |
| 2026-12-17 1.3 复核 | 15f0a27 · v8 | 更新附录 B 的探索、曲速、邀请及后台操作 | 静态核查完成，未改游戏逻辑 | 阶段 3 验证提交失败和重试 |
| 2026-12-17 1.4 进行中 | 负责人反馈及部署记录 | 内测不到 5 人，实际游戏服位置未知 | 数据库主机只有迁移前磁盘读数 | 待补主机资源、在线峰值和存档规模 |
| 2026-12-17 1.5 完成 | 15f0a27 · v8 | 五组离线样例、预期值和摘要 | 原版读回、重复生成和解压校验通过 | 4.3 从原包另取副本，另验真实数据 |
| 2026-12-17 1.4 补录 | 数据库主机迁移后 | 依据 nproc、free、df、du 现场输出补齐主机数据 | 2 个逻辑 CPU，内存可用 5,111 MiB，磁盘可用约 25 GiB | 游戏服是否同机待确认，未完成容量验收 |
| 2026-12-17 1.4 完成 | 负责人确认按内测范围收口 | 已记录数据库主机实测值和内测人数估计 | 游戏服位置、负载峰值、存档规模未实测，尚无容量达标结论 | 进入 2.1，压测和迁移前补测 |
| 2026-12-17 2.1 完成 | mzgrxi/database-design · 6bb85a9 · 远端 main 15f0a27 | 新增 database/TestDatabase.java，复核建表权限及空库 | 负责人在 DataGrip 实测 test / factory_test_owner / factory，PostgreSQL 17.12，CREATE=true，非系统表 0。Java 17 分别缺 PGHOST、PGPASSWORD_FILE 时均在连接前报错退出 | 2.2 独立 JDBC 连接仍需本机密码，写入前再次检查空库 |
| 2026-12-17 2.2 完成 | mzgrxi/database-design · 6bb85a9 · main 15f0a27 | 附录 A 补齐十表字典，沿用关系图 | Java 17 + JDBC 42.7.13 复查 test、建表角色、factory、17.12、CREATE=true、非系统表 0。事务内写入并比对 13 项，回滚后 to_regclass 为空 | TEMP=false，附录 E 反例的隔离方式待确认 |
| 2026-12-17 2.3 完成 | mzgrxi/database-design · 6bb85a9 · main 15f0a27 | database/migrations 下 001 建十表，002 加四个索引，TestDatabase.java 按版本执行 | 远程 test 执行 initial、migrate、migrate，重复 SQL 两遍结构摘要一致。跨宇宙两角色成功，重复角色、无归属订单、残缺会话、重复成交依次返回 23505、23503、23514、23505。修订号 0→1→回滚至 0，十表均空 | 2.4 验证运行账号。E4～E7 未实施 |
| 2026-12-17 2.4 进行中 | mzgrxi/database-design · 6bb85a9 · main 15f0a27 | grant-test.sql、TestDatabase.java、check-test-app.sh 和数据库说明 | 远程 test 执行 grant 和独立 permissions，建表角色核对运行角色的模式权限、80 项表权限和授权选项均通过。运行角色独立 JDBC 认证失败，未执行运行身份写入 | 容器内复用 TEST_APP_PASSWORD 实测并回滚后再勾选 |
| 2026-12-17 2.4 完成 | mzgrxi/database-design · 6bb85a9 · main 15f0a27 | 负责人在远程容器内复用运行凭据，以 factory_test_app 通过 TCP 登录 test | psql 核对库名和角色，模拟账号新增、修订、读取、删除成功，建表触发 insufficient_privilege。输出 BEGIN、权限通过提示、DO、ROLLBACK，事务已回滚 | 第二阶段结束。后续运行身份复验可用 database/check-test-app.sh，无需传递口令。3.1 尚未开始 |
| 2026-12-23 3.1 进行中 | mzgrxi/database-design · main dd71196 · v8 | package.json、pnpm-lock.yaml、scripts/vite.server.config.ts、server/db/{pool,snapshot,repository}.ts、规划、地图、索引及结构基线 | git ls-remote 首次核对一致，后续查询超时。Node 22.13.0，pnpm exec tsc -p tsconfig.server.json 通过。Vite 隔离打包连接池，运行账号核对 test、17.12、factory、002 的 SQL 散列及实际结构，第二连接申请同宇宙锁被拒。Node + Vite 加载仓库模块，在外层回滚事务内验证空世界拒载、显式初始化、读回、保存、旧修订与 v7 拒绝，模拟宇宙残留 0 | 未接入实际游戏进程。现有 ensureCoordinateKeyRing 读取损坏文件时可能覆盖原件，待确认。关联表按 3.2～3.5 推进，尚未进行真实游戏验收 |
| 2026-12-23 3.1 | mzgrxi/database-design · dd71196 | server/main.ts、app.ts、http.ts、saveAdminFacade.ts、registry/keys.ts、db/operations.ts、db/repository.ts | Node + Vite 隔离启动，远程 test 外层回滚。密钥缺失拒载、损坏不覆盖、显式初始化、health 200、自动及停服保存修订到 2，旧修订和 v7 拒绝，残留 0。仅显式初始化新宇宙允许创建缺失密钥 | 接入 3.2 账号会话。待生产构建隔离启动复核 |
| 2026-12-23 3.2 | mzgrxi/database-design · dd71196 | server/db/accounts.ts、snapshot.ts、repository.ts、app.ts、http.ts | 远程 test 外层回滚，HTTP 真实注册和密码登录，会话替换、前后哈希读回通过，未验收全部账号操作 | 3.3 落户与注册器 |
| 2026-12-23 3.3 | mzgrxi/database-design · dd71196 | server/db/players.ts、snapshot.ts、repository.ts、room.ts | Node + Vite 临时宇宙，实际候选落户、同 claimId 重试、首次进入前后读回通过，最终残留 0 | 3.4 玩家快照，争抢和邀请待补验 |
| 2026-12-23 3.4 | mzgrxi/database-design · dd71196 | server/db/players.ts、operations.ts、room.ts、app.ts | 远程 test 实际首档含母星、读回成功，自动和关闭保存通过。保存期间写操作按队列等待，修订冲突拒绝覆盖。待长周期产出与断线演练 | 3.5 市场事务 |
| 2026-12-23 3.5 | mzgrxi/database-design · dd71196 | server/db/market.ts、players.ts、repository.ts、snapshot.ts、operations.ts、commandQueue.ts、tickLoop.ts、src/core/types.ts、src/logic/factory/globalMarket.ts | Node + Vite 远程 test 两名模拟玩家按 E4 重建条件。首次读回余额归零，修复订单镜像初始化后 A 剩 6 和 4.66，B 有 4 和 95.2，手续费 0.14，余单 0。撤单未多退。非原 ZIP | 3.6 交易编号和重连查询 |
| 2026-12-23 3.6 | mzgrxi/database-design · dd71196 | server/app.ts、room.ts、state.ts、commandQueue.ts、db/market.ts、src/core/protocol.ts、src/net/onlineClient.ts | 同编号挂单去重、改量拒绝，公会重复卖出只扣一次，重新加载查到回执。所有演练使用外层回滚，残留 0。客户端重连及真实断线待验证 | 3.7 备份、恢复、迁移和审计 |
| 2026-12-23 3.7 | mzgrxi/database-design · dd71196 | server/db/backups.ts、server/saveAdminFacade.ts、server/admin/adminServer.ts、server/persist.ts | 远程 test 模拟档重置、恢复、复制、移动、删除及审计通过，成交后恢复被拒绝 | 负责人手动验收，暂不部署 |


#### 第三阶段复核 · 2026-12-23

- 在原分支 mzgrxi/database-design 开发，接手时 main 为 dd71196。未改历史 SQL，未进入第四阶段。
- pnpm typecheck、pnpm build:node-server、pnpm exec vite build（临时输出目录）通过。pnpm run smoke:server、smoke:account-admin、smoke:observability、smoke:factory-market、smoke:room-services 通过。smoke:http 首测反斜杠路径返回首页，修复后返回 403，复测通过。
- 远程 test 隔离联调使用模拟账号。独立进程重启修订 2 → 4，错误连接、缺密钥、重复初始化和第二写进程均被拒。两名玩家争抢同一星球仅一人成功。验证了邀请奖励、离线到站与燃料。连续两个默认保存周期铁矿 100 → 126 → 156，延迟保存后第二次修改读回 202。
- 按 E4 条件重建样例，未使用原压缩包。验证部分成交、撤单、重复请求和改量拒绝。WebSocket 发出交易即断开，重连查回执再重放，未重复扣款。模拟提交前回滚未发布成功，注入两种可重试错误后第三次成功。未在真实 COMMIT 瞬间断网。复核时 test 十张业务表均为零行。
- 待负责人验证。① 新建隔离测试宇宙，注册落户后重登并核对库存和坐标。② 双账号交易后断线重连，核对双方资产与剩余量。③ 后台验证安全恢复、成交后拒绝恢复及删除角色后账号保留。线上备份保留期限待定。暂不部署。

本次修改文件如下。

- `.codex/计划/database-联机数据库迁移规划.md`
- `.codex/项目地图.md`
- `.codex/项目文档/开发指南/开发与测试.md`
- `.codex/项目文档/开发指南/项目结构基线.md`
- `.codex/项目文档/文档索引.md`
- `.codex/项目文档/运维/联机架构与运维.md`
- `package.json`
- `pnpm-lock.yaml`
- `scripts/account-admin-smoke.ts`
- `scripts/admin-console-smoke.ts`
- `scripts/admin-security-smoke.ts`
- `scripts/capacity-baseline.ts`
- `scripts/email-smoke.ts`
- `scripts/http-robustness-smoke.ts`
- `scripts/mod-distribution-smoke.ts`
- `scripts/observability-smoke.ts`
- `scripts/progression-admin-smoke.ts`
- `scripts/server-smoke.ts`
- `scripts/smokeDatabase.ts`
- `scripts/vite.server.config.ts`
- `server/admin/adminServer.ts`
- `server/app.ts`
- `server/commandQueue.ts`
- `server/db/accounts.ts`
- `server/db/backups.ts`
- `server/db/market.ts`
- `server/db/operations.ts`
- `server/db/players.ts`
- `server/db/pool.ts`
- `server/db/repository.ts`
- `server/db/snapshot.ts`
- `server/http.ts`
- `server/main.ts`
- `server/persist.ts`
- `server/registry/index.ts`
- `server/registry/keys.ts`
- `server/registry/registry.ts`
- `server/room.ts`
- `server/saveAdminFacade.ts`
- `server/state.ts`
- `server/tickLoop.ts`
- `src/core/protocol.ts`
- `src/core/types.ts`
- `src/logic/factory/globalMarket.ts`
- `src/net/onlineClient.ts`

### 数据库初始化记录 · 2026-12-23

原分支 mzgrxi/database-design，main 基线 019389b。database/deploy.sh 调用 Initialize.Dockerfile 构建的一次性工具，构建上下文由 Initialize.Dockerfile.dockerignore 限定。TestDatabase.java 复用原迁移机制，init-dictionary.sql 统一维护 10 张表、83 个字段和 4 个业务索引的中文说明。部署脚本在库就绪后执行 initialize，已有 002 库仅执行 dictionary。未修改 001、002 或游戏启动校验。隔离环境模拟授权失败，核对 97 项说明未被部分覆盖。远程 test 使用命令行写入说明后逐项比对通过，未重启服务、未操作 prod。

### 1.1 决策单

由项目负责人填入并保留确认日期。空白表示未确认，不能视为同意上线。

| 事项 | 当前建议 | 确认结果 |
| --- | --- | --- |
| 数据库和依赖 | PostgreSQL 17，服务端使用 pg 及开发类型 @types/pg，参数化原生 SQL | 2026-12-16 确认 |
| 环境与身份 | 沿用当前账号 ID，禁止跨环境导入 | 2026-12-16 确认身份规则。单容器 test、prod 分库，由运维部署，开发仅取得 test 建表账号。2026-12-17 实际采用 SSH 隧道，不开放数据库公网端口 |
| 存档范围 | 以 v8 为准。内测更新不兼容时允许舍弃旧进度，预检先列明版本和范围，留存备份，不自动删档 | 2026-12-17 负责人确认内测策略。正式服不适用，读取异常不能当作空世界 |
| 容灾 | 已确认交易、账号与落户不丢失。普通生产暂按 30 秒目标测量，保存失败时另行告警 | 2026-12-16 确认为验收目标，尚未验证 |
| 性能与维护 | 运维填写峰值人数、最大存档、允许的停服分钟数、恢复时限、备份保留天数和延迟上限 | 待填写 |
| 上线条件 | 指定部署提交、备份负责人、验收人、回滚决策人和维护时段 | 测试服与正式服分别填写 |

## 切换前还需确认的事项

- 确认测试服发布提交、容器网络、凭据来源、宇宙 ID、密钥挂载和维护窗口。核实已有测试账号和在线实例，避免同时修改共享账号。
- 无旧存档需要导入。保留现有数据库、表结构、账号、其他宇宙和密钥。新建宇宙不会隔离账号及会话。
- 正式服另行审批。

## 首期 10 张业务表

| 表 | 存什么 | 需要守住的规则 |
| --- | --- | --- |
| `account` | 邮箱、密码哈希和盐、资料、权限、发行区、自制模板 | 沿用账号 ID 和邮箱规范化规则。删除角色保留账号与模板 |
| `account_session` | 当前令牌哈希、有效期、被替换会话哈希 | 一个账号最多一个当前会话，不保存明文令牌 |
| `universe` | 宇宙 ID、倍率、语言、创建时间 | 各宇宙的角色、市场和坐标隔离 |
| `player` | 账号与宇宙的关系、出生记录、母星指针 | 账号与宇宙组合唯一，兼容已建角色但尚未落户的状态 |
| `player_save` | 工厂、建筑、模块、仓库、星币、科技、前哨、插件状态 | 每个角色一份当前快照，带存档版本、修订号和结算时间 |
| `world_save` | 坐标注册器、发行区分配、天体、残骸、邀请码、内容包和下次撮合时间 | 每个宇宙一份，保留坐标计数器精度和世界时间 |
| `market_order` | 挂单人、材料、买卖方向、单价、剩余量、有效期 | 按宇宙隔离，保留撮合先后顺序。玩家订单列表从这里生成 |
| `market_trade` | 成交编号、交易双方、订单、材料、数量、金额、手续费与时间 | 一笔成交只记一次，区分公会与玩家交易 |
| `save_backup` | 备份范围、位置、版本、校验值及恢复记录 | 另存实际备份文件，只有记录不能恢复 |
| `admin_log` | 操作人、目标、原因、时间与结果 | 记录后台恢复、迁移、删档等操作，不记密码和令牌 |

首期把仍在频繁调整的工厂和世界数据放在 JSONB 中。星币与库存只以玩家快照为准，订单只以订单表为准。物品、配方和建筑定义继续使用内容包。暂不引入 Redis，不拆每台机器，不改 Steam、单机登录和 3D 客户端。

## 阶段任务

只在编号小项前标记进度。完成并验证后标 `[x]`，未完成、进行中或待验收均保留 `[ ]`。即使全部小项完成，阶段标题也不加勾。任务编号保持不变，验证结果写在对应小项下。

### 1. 确认范围和现状

- [x] **1.1 项目负责人** 确定数据库、迁移范围、存档版本和容灾目标，列明待定事项。
  - 2026-12-16 已记录决策。停服窗口和性能指标待运维提供，尚未授权上线。业务规则沿用主线 v8 和已归档的玩法计划，不能借迁移改变出生、收费、离线生产或账号策略。
- [x] **1.2 开发** 对照 [世界状态](../../server/state.ts)、[存档读写](../../server/persist.ts)、[玩家类型](../../src/types/game.ts) 列出字段去向。每个字段标明入表、保留在快照或由其他数据重建。
  - 按附录 A 将一份模拟档拆分再还原，对比原始键集合。遇到未知字段要记录路径，不能静默丢弃或复用同名字段。
  - 2026-12-17 已验证，结果见附录 A 的 1.2 字段核对表。
- [x] **1.3 开发** 盘点自动保存、退出、停服、后台备份、恢复、迁移、删角色及世界重建入口。列出所有直接读写存档文件的调用方，避免切库后后台仍修改旧文件。
  - 2026-12-17 已按立即事务、定期快照、只读、非游戏文件分类，见[附录 B 的入口清单](#13-存档读写入口清单)。切库前若发现新增写入口，须先补齐分类和验收。
- [x] **1.4 运维** 按负责人确认的内测范围，记录数据库主机资源、内测玩家估计和待补测项，见下方容量记录。
  - 压测和迁移前确认游戏服位置、CPU、内存、可用磁盘、实际玩家数、在线峰值与采样区间、存档总量及最大单档。备份空间须覆盖原件、迁移副本、数据库备份及一次隔离恢复。
- [x] **1.5 开发** 准备空世界、未落户账号、已落户大工厂、双人挂单、含模板与邀请的样例。先确认原版能载入，并记录预期库存、星币、坐标和订单。
  - 样例固定世界时间和内容包，至少两名玩家 A、B，一个未落户账号和一个挂单。保存原始副本校验值，后续每轮从副本重新开始。

#### 1.4 容量记录（2026-12-17）

| 对象 | 已知值与采样时间 | 仍需补齐 |
| --- | --- | --- |
| 内测玩家 | 负责人估计目前不足 5 人，未必同时在线，预期规模为几十人 | 游戏服位置、账号与角色实数、在线峰值和起止时间 |
| 游戏服 | 未确认是否与数据库同机 | CPU、内存、可用磁盘，活动存档总字节数和最大玩家分片字节数，历史备份另计 |
| 数据库主机 | 迁移后可用逻辑 CPU 2 个。内存共 5,663 MiB，已用 552 MiB，可用 5,111 MiB。交换空间 3,279 MiB，未使用。根分区共 28 GiB，已用 3.0 GiB（11%），可用约 25 GiB。数据库 data 占 70 MiB，backups 占 20 KiB | 单次采样，未测负载峰值。目录占用不代表游戏存档大小或备份可恢复性 |

游戏服可从 /health 查角色数和在线数，/metrics 的 factory_players 和 factory_online_players 也是瞬时值。无历史监控时从首次采样开始记录区间和最大观测值。未确认存档目录前不扫描整机。若旧档已舍弃，记录实际情况，不能把未知填为零。

建议用 5、20、50 人分档试跑，分别记录延迟和磁盘峰值。按文件系统分别列出原件、迁移副本、数据库备份与一次隔离恢复的同时占用量。和当前可用空间比较时扣除已计入已用空间的原件，另留运行增长空间。

#### 1.5 离线样例（2026-12-17）

仓库外保管 `Factory-Vue-v8-模拟存档-15f0a27.zip`。解压后执行 `shasum -a 256 -c SHA256SUMS`，清单本身的 SHA-256 为 `d1b7e8ddda480302072526713e00df954afd8ed386823a06947a9cccdcf6b6df`。每轮使用新的场景副本，模拟密钥不得替换服务器密钥。

固定时钟 1797465600000 毫秒，默认内容包摘要见 expected.json。出生坐标为 origin / 240e / aaaaaaaaaaaa / aaaaaadba5224b，A、B 分别在行星 2、3，卫星位为 0。C 未落户。下表按推进时间前的状态核对，未列订单均为空。

| 目录 | 账号 | 读回预期 |
| --- | --- | --- |
| 01-empty | 无 | 无角色、无订单 |
| 02-unsettled | C | 无出生记录和角色分片 |
| 03-factory | A、C | A 有 1,000 栋建筑，铁板 10,000,000、铁矿 20,000,000、煤 0.025、星币 0 |
| 04-market | A、B、C | A 有 10 铁板、0 星币，B 有 0 铁板、100 星币。单价 1.2，先卖 10 再买 4，挂单时不预扣。成交和撤单分开验证，见 E4 |
| 05-invite-warp | A、B、C | A 有 1 个自制模板、10 铁板、2,000,000 星币，邀请已用 1/3。B 有 0 铁板、100 星币。A 的四级曲速任务运行中，燃料从 500 降至 484。副本推进到站后星系由 48038396847006283 变为 48038394618416033 |

用原版 saveWorld、loadWorld 保存并读回全部场景，两轮生成结果逐字节相同。邀请使用和奖励通过服务端函数验证，未覆盖完整客户端登录、邀请交互或数据库写入。

### 2. 测试库准备与数据约定

- [x] **2.1 开发** 复验运维准备的 `test`，记录 PostgreSQL 版本。确认空库可连接，缺配置时明确报错，不自动连接任何环境。
  - 按附录 D 建库，先查询库名、用户和版本。库名不符或已有业务数据立刻停止，另建空库，不清空重试。
- [x] **2.2 开发** 为 10 张表写字段字典和关系图。核对账号与角色 ID、坐标大整数、毫秒与秒、星币两位小数和小数库存。用实际边界值做读写对比。
  - 从附录 A、C 生成项目数据字典，验证 128 位地址、0.025 煤耗、星币两位小数和毫秒时间能往返。实际字段冲突先更新映射。
- [x] **2.3 开发** 编写按版本执行的建表脚本、唯一约束和索引。验证空库初始化成功，重复运行无重复数据，跨宇宙同账号可用，同宇宙重复角色被拒绝。
  - 将附录 C 落为版本脚本，按附录 E 做反例验证。失败先回滚并检查约束，不能关闭外键或用冲突忽略掩盖坏数据。
- [x] **2.4 开发** 区分建表账号与游戏运行账号，提供配置示例和连接检查命令。运行账号只具备所需读写权限，示例不含真实凭据。
  - 按附录 D 以运行账号检查读写及禁止建表。权限不符由运维修正，不能把管理员连接串交给服务进程。

### 3. 接入游戏服务端

- [x] **3.1 开发** 统一启动加载和保存入口，保留内存 tick 与已有内容包、插件存档处理。空库建世界必须显式执行，连接失败或版本不符时禁止自动开新世界。
  - 按附录 B 新增存储接口，先通过隔离启动和故意错误连接测试。禁止把数据库异常传入 app.ts 旧世界自动重建分支。
- [x] **3.2 开发** 接入账号、登录会话、发行区和模板。验证老账号能登录，新登录替换旧会话，模板和发行区保持原值。
  - 覆盖 authenticate、revokeSession、changePassword、rebindRegion、updateProfile、mergeAccounts 等入口。提交失败不颁发新令牌，旧会话按提交前状态有效。
- [x] **3.3 开发** 接入宇宙、角色和世界存档。落户时在同一事务中保存坐标占用、母星、出生记录、邀请使用次数和邀请人奖励。重复请求不重复占位，失败后无残留。
  - 用两名玩家争用同一行星，再以相同 claimId 重试。只能一个归属，重试返回原结果。失败核对邀请码计数、注册器和账号 spawns 均未改变。
- [x] **3.4 开发** 接入玩家快照，覆盖曲速任务、当前位置、燃料及离线到站。首期沿用当前默认 30 秒自动保存与脏玩家机制。保存期间的新改动保留到下一轮，失败可重试，旧修订不得覆盖新状态。
  - 房间保存成功后不再发玩家指令，仅让工厂生产或市场撮合，跨两个保存周期后断线重载，核对库存、成交和时间。
  - 在保存请求发出后立刻改第二次库存，模拟第一次写入延迟。最终重登必须看到第二次变更。冲突时保留脏标记并重新读版本，禁止盲目覆盖。
- [x] **3.5 开发** 对照[全局市场](../../src/logic/factory/globalMarket.ts)接入挂单、撤单、公会交易和玩家撮合。沿用挂单不预扣规则，同一事务更新相关玩家资产、订单和成交记录。提交失败时不发布成功结果，内存与数据库保持一致。
  - 按附录 E 的 E4 让 A 卖、B 买，分别用两份副本验证部分成交和撮合前撤单。逐笔核对库存、双方星币、手续费及剩余量。失败冻结相关交易并核对提交状态。
- [x] **3.6 开发** 为交易使用稳定请求标识和成交编号。模拟断线重连、重复请求及提交后回执丢失，确认不会重复扣款或发货，不能仅依赖连接内的 seq。
  - 同一个请求发两次，再用相同编号改数量。第二次原请求返回原回执，改参数的请求拒绝。掉线后客户端先查询结果，不自动补发。
- [x] **3.7 开发** 接入后台备份、恢复、迁移和删除。验证删除角色不删账号，恢复前检查关联交易。无法对账的单人恢复应中止，避免复制已售物资。
  - 仅用可丢弃样例检查复制、移动、重置、删除、恢复。确认角色删除释放母星并清除挂单，账号与模板仍在。涉及其他玩家的恢复转人工核账。

### 4. 新世界验收

4.1～4.4 已取消，保留原编号便于追溯。无需开发或执行旧文件扫描、导入、历史对账和重复导入演练。数据库结构版本 001、002 仍须保留。4.5、4.6 转到隔离测试环境，待服务就绪后验证。

- [ ] **4.5 开发** 启动完整游戏，验证注册、落户、建造、模块复制、生产、前哨、市场、重登和重启。对照固定时间的副本检查离线收益只结算一次。
  - 执行附录 E 的构建和手动路径。核对重启前后同一测试账号的资产和离线收益，手动验收时提供实际完整游戏地址和测试数据说明。
- [ ] **4.6 开发** 模拟数据库断连、保存中断和双人成交中断。记录保存耗时、慢 tick、队列深度、指令确认耗时与恢复结果，对比文件版基线。
  - 在隔离环境断开数据库连接，记录故障前后指标。超过决策单阈值或发生重复扣款即失败，保留复现步骤并回到对应的 3.x。

### 5. 测试服部署与演练

2026-12-23 已适配 server/db/pool.ts、docker-compose.yml、deploy-fnos.sh 和 .env.example。类型检查、服务端构建、配置拒绝检查通过，飞牛容器已通过健康检查，test 已读回 fnos-test 世界快照。完整试玩与恢复演练仍待验收。

- [ ] **5.1 开发** 按[多环境配置](../项目文档/运维/飞牛容器部署.md#游戏服务端多环境配置)区分 dev、test、prod，prod 预留。支持测试服通过 Docker 内网连接现有 PostgreSQL，保留 Mac 隧道。仅游戏容器接入数据库网络，验证 test、运行角色、结构 002 和写锁。
- [ ] **5.2 开发** 为测试实例配置凭据、独立宇宙 ID 和持久化目录。核对发布提交，构建配套前后端，验证容器能读取数据库及坐标密钥。
- [ ] **5.3 发布** 经授权提交并推送原分支，由负责人合并 main 并核实原游戏目录的部署提交。保留原镜像、配置及数据目录。已有实例先协调停写。
- [ ] **5.4 首启** 核实目标宇宙不存在后单独执行一次初始化，再正常启动。后续更新直接加载。检查健康、注册、落户、自动保存、重启读回和交易。
- [ ] **5.5 验收** 完成 4.5、4.6，在隔离副本演练数据库与密钥恢复。记录版本、恢复耗时和结果，禁止清库重试。

### 6. 正式服切换（另行确认）

- [ ] **6.1 项目负责人** 审核测试服对账、性能与回滚记录，明确正式服版本、执行人、维护窗口和停止条件。未批准前不操作正式服。
  - 把部署版本、差异报告、备份校验、回滚时限、负责人和用户验收附在记录中。缺任意一项只汇报，不执行生产操作。
- [ ] **6.2 运维** 独立准备正式库、账号与备份，按独立批准的正式服方案停写、备份、初始化。确认连接目标和宇宙 ID，禁止将测试数据导入正式库。
  - 按受控变更单由运维执行，使用正式环境独立的配置和密钥。不得直接复用下文固定为测试库的命令或在聊天中粘贴连接串。
- [ ] **6.3 开发与运维** 在开放登录前完成对账与只读核验。失败则停止新服务，恢复原程序、配置与同一时点的文件备份，确认只有一个服务写入。
  - 保持维护模式，先检查数据库结构，再核实唯一写进程、健康状态、关键计数与恢复点。若已有新写入，一律按 6.4 处理。
- [ ] **6.4 运维** 开放后监控保存失败、交易差异、指令延迟与磁盘。出现异常先停写并保全新库，核对切换后新增进度，再决定修复或恢复。禁止直接用旧档覆盖新进度。
  - 监测一个备份周期并抽样恢复。回填备份位置代号、实测恢复时长、告警及处理人。禁止在未核账时重放交易。

## 交付标准

测试服可独立运行，不依赖 Mac 和 SSH 隧道。新账号能落户、生产和交易，重启后回到原母星，资产及订单一致，离线收益只结算一次。备份和恢复可验证。交付发布版本、配置说明和验收记录。

## 数据库读写与内存管理规划

### 已开发，待一起提交

- [x] **密码校验与保存** 联机服务启动时只读取是否设置密码。昵称、邮箱、WebSocket 密码登录和落户前的凭据校验按账号 ID 查库。改密、退出和注销需要密码时同样查库。只在注册、主动改密和重置时写密码列，资料、会话、自动保存和关服保存均不回写旧密码。详见[账号与后台](../项目文档/运维/账号与后台.md#42-登录)。
  - 直接维护时只成对修改 `factory.account` 的 `password_hash` 和 `password_salt` 并提交，保持 `revision` 不变。下一次密码登录读取新值。已有令牌仍可用，失败次数和锁定状态不变。需要使旧会话失效时使用后台重置。
  - 2026-12-23 在独立 PostgreSQL 17 环境连续两次修改模拟账号密码，不重启即可拒绝旧密码并接受新密码。自动保存、关服读回、账号改密、后台重置、类型检查和服务端构建通过。未发布到内测服，负责人尚未验收。
  - 另有既存问题。原提交与修改后的 `smoke:account-admin` 均在恢复工厂快照时失败，差异涉及市场的下次撮合时间和全局市场标记。后续单独排查，不能据此标记后台恢复验收通过。

### 可选优化，尚未排期

以下编号用于单独讨论和验收。未决定实施顺序，未授权开发。当前没有 Redis。服务启动时仍会加载账号、角色和世界，断线宽限结束只停止常规生产计算，完整角色仍留在内存。

| 编号 | 后续可做的事 | 如何验证 |
| --- | --- | --- |
| M1 账号资料与权限 | 邮箱、封禁、锁定和管理员权限以数据库为准，登录及敏感操作按需校验。昵称、头像等展示信息可短时缓存，修改后主动失效。 | 用已有会话检查封禁、解封、降权及资料更新，确认旧权限不能继续执行敏感操作。 |
| M2 会话与临时数据 | 区分断线、主动退出、过期、换设备登录和后台撤销。断线释放连接，保留有效重连资格。其余情况清理失效令牌及关联缓存。验证码用后失效，限流记录按窗口到期，断线不能清掉防刷计数。 | 验证短时重连、旧连接迟到关闭、过期令牌、重复验证码、跨设备替换和管理员踢出。确认临时记录不会无限增长。 |
| M3 数据库与缓存一致性 | 逐表列出读取入口、允许写入的字段、事务边界、缓存失效时机。普通保存只写本次变更，遇修订冲突重新读取并核对，提交结果不明先查库。 | 模拟后台改资料与自动保存并发、写入延迟和中断。旧快照不能覆盖新值，失败不得返回成功。 |
| M4 按需加载与离线释放 | 启动时加载世界公共状态和必要索引。玩家上线再加载工厂、库存、科技和建筑。沿用现有 30 秒断线宽限，宽限结束后确认最后一次保存成功、没有新连接或待处理请求，再释放完整角色。实际释放时间待测。 | 对比启动和首次登录耗时。覆盖保存期间重连、保存失败、重复上线及停服。不能重复加载、丢档或重复结算离线收益。 |
| M5 离线业务 | 释放角色前梳理市场挂单、曲速到站、邀请奖励、坐标归属、前哨和后台操作。保留必要调度信息，发生资产变化时按需加载并原子提交。成交历史、备份登记和审计记录按需分页读库。 | 玩家离线时完成部分成交、撤单、到站及奖励发放。重登和重启后核对双方资产、手续费、剩余订单、燃料和奖励次数。 |
| M6 容量与压力验证 | 先测现状，再用同一批模拟档对比优化结果。分开统计总账号、在线人数、内存中角色数、堆内存、进程常驻内存、数据库查询量、保存耗时、慢 tick 和登录延迟 P95。 | 固定在线人数增加离线档案，再反复登录退出，观察内存回落和数据库负载。验收阈值待实测后决定。 |
| M7 Redis 评估 | 现阶段保持单进程与 PostgreSQL。多实例确需共享会话、验证码、限流或热点缓存时再评估 Redis。先明确过期、撤销、故障降级与维护成本。 | 用 M6 数据判断收益。若引入，验证跨实例撤销、缓存失效和 Redis 不可用时的行为，确保不会放行失效凭据或丢失已提交资产。 |

工厂生产、战斗和市场撮合需要频繁计算，继续在游戏进程中运行。评估是否缓存时同时考虑访问频率、数据量、允许的延迟和释放条件。离线释放依赖 M5 的业务梳理，先记录 M6 基线再决定是否实施。

## 附录 A · 字段去向与关系（1.2、2.2）

```mermaid
erDiagram
    account ||--o| account_session : 登录
    account ||--o{ player : 创建
    universe ||--o{ player : 容纳
    universe ||--|| world_save : 保存
    player ||--|| player_save : 保存
    player ||--o{ market_order : 挂单
    universe ||--o{ market_trade : 成交
    universe ||..o{ save_backup : 备份
    universe o|..o{ admin_log : 审计
```

虚线只表示业务关联。成交参与者与历史订单号、备份、审计不级联删除，避免删角色后失去追溯信息。角色 ID 首期沿用现有玩家 ID，不擅自生成另一套 UUID。备份只用受控存储中的相对路径，恢复先校验散列、宇宙、账号和版本。

| 原数据 | 写入位置 | 还原及检查 |
| --- | --- | --- |
| world.json 的 version、universeId、createdAt、gameSpeed、locale、addressPrefix | world_save.state_version 与 universe 对应列 | universeId 必须等于 UNIVERSE_ID，默认值不能覆盖旧值 |
| accounts[id] 的 id、name、email、passwordHash、passwordSalt、regionBinding、profile、templates | account 对应列 | 走 normalizeEmail，空邮箱保留为 null，冲突列出账号标识后停。原哈希与盐原样保留 |
| session.hash、issuedAt、lastUsedAt、expiresAt、previousSessionHash | account_session 对应列 | 只有 previousSessionHash 时也保留该行，失效令牌不可复活。没有两类数据时不建行 |
| 账号其他键，如 locale、createdAt、lastSeenAt、emailVerifiedAt、status、role、failedAttempts、lockedUntil、passwordWeak | account.extra | 写入前排除已拆字段，读回按原键合并，拒绝覆盖单独列 |
| profile.spawns[当前宇宙]、Player.spawn、homeworldPlanetId | player.spawn 与 homeworld_planet_id | 两来源一致后只存一份，当前宇宙的 profile.spawns 从 player 还原，其他宇宙键保留在 profile。已落户无分片、归属不符或来源冲突先阻断并列明原因 |
| players/下各分片与内嵌 players | player、player_save.payload | 文件名按 persist.ts 的 safeId 校验。分片优先，内嵌冲突列入差异。账号可能没有角色，禁止凭空生成。快照排除单列 id、spawn、homeworldPlanetId |
| Player.factory.factory.stock、fluids、建筑、模块、Player.factory.market.credit、outposts、progression、任务、波次、ships、saveMeta、插件、其他 Player 键 | 原路径留在 player_save.payload | 保留原始键层级、玩家显示资料、未识别插件数据。保留 lastSimulatedAt 毫秒及 factory.lastTickAt 秒，不能用迁移时间替代 |
| globalMarket.orders[] | market_order，id → order_id，ownerId → owner_id，createdAt、expiresAt 为秒，数组序号 → queue_no | escrow 缺省 false，旧预扣订单保留 true 以支持原退款逻辑。按 queue_no 回读，新增序号由同宇宙写队列分配 |
| globalMarket.nextMatchAt、lastTickAt | world_save.next_match_s、last_tick_ms | 保存世界秒与墙钟毫秒。没有全局市场时按原版本初始化规则处理，不擅自把本地挂单变成全局挂单 |
| 玩家 market.orders、book、nextMatchAt、global | 联机全局市场存在时排除镜像 | 加载后调用 syncGlobalMarketMirror，保留玩家声望、日志和通知。历史日志有长度限制，不反推完整成交表 |
| planets、debrisFields、regions、coordinateRegistry、invites、content、其他未拆全局字段 | world_save.payload | 按 serializeState 输出保存注册器的 galaxies、systems、bodies、tombstones、claims、counters。整数用原十进制字符串，加载走 parseState 和 CoordinateRegistry.fromJSON，禁止直接 JSON 序列化 JS bigint |
| backups/ 和后台操作 | save_backup、admin_log | 原件只读保留，目录逐份校验后登记版本和散列。未识别文件生成清单。原安全审计、进度目录、配置与坐标密钥不随世界 JSON 导入 |

**对账方法**：在服务未推进时间前，把拆表结果重建为 v8 结构，先对原始键和值做比较，再用相同内容包、插件与时钟比较规范化结果。对象键排序，数组保序。允许差异仅限已登记的镜像重建、邮箱规范化、缺省值和保存时间。对账报告按对象列出键路径、数量及脱敏摘要，禁止输出会话、密码和密钥。未知非空字段必须有去向，缺失值和数值 0 不可混用。

### 1.2 字段核对表（2026-12-17，15f0a27）

逐个读取 TypeScript 接口的直接成员。下表列出的 JSON 子树包含其全部后代，保持原层级、数组顺序和可选键是否存在。仅拆出明确列出的字段。数据库生成的 revision、saved_at 不回填到游戏对象。

| 位置 | 拆列或重建 | 原样保留 |
| --- | --- | --- |
| [ServerState](../../server/state.ts) · 16 键 | universeId、createdAt、addressPrefix、gameSpeed、locale → universe.id、created_ms、address_prefix、game_speed、locale。version、lastTickAt → world_save.state_version、last_tick_ms。accounts、players、globalMarket 按下表拆分 | world_save.payload 收 planets、debrisFields、content、regions、coordinateRegistry、invites |
| Account · 19 键 | id、name、email、passwordHash、passwordSalt、regionBinding、profile、templates → account 同义列，session 和 previousSessionHash 单独拆出 | account.extra 收 emailVerifiedAt、locale、createdAt、lastSeenAt、status、role、failedAttempts、lockedUntil、passwordWeak。账号模板不随角色删除 |
| AccountSession · 4 键 | hash、issuedAt、lastUsedAt、expiresAt → token_hash、issued_ms、last_used_ms、expires_ms。账号上的 previousSessionHash → previous_hash | 只有历史哈希也建行，不能据此恢复登录。会话缺字段或多出未知键先记录路径并阻断 |
| [AccountProfile](../../src/core/protocol.ts) · 6 键 | spawns[universeId] 与角色 spawn 核对一致后，由 player.spawn 还原 | bio、avatarUrl、displayName、faction、homeworld 及其他宇宙的 spawns 留在 account.profile。不要混用旧 homeworld 选择与母星 ID |
| [Player](../../src/types/game.ts) · 23 键 | id、spawn、homeworldPlanetId → player.player_id、spawn、homeworld_planet_id。按 [joinService](../../server/joinService.ts) 的账号 ID 关联，校验账号键、角色键和分片名 | player_save.payload 收 name、planets、factory、currentSystem、warpMission、warpDriveTier、points、isGMEnabled、tutorialProgress、privacyAgreed、dismissedHints、hintsEnabled、backgroundEnabled、lastSeenAt、lastSimulatedAt、profile、saveMeta、cycle、discoveredSystems、chatMessages |
| 玩家 saveMeta | stateVersion 与世界版本核对，player_save.state_version 取已确认版本 | savedAt、stateVersion、gameVersion、contentHash、contentPacks、plugins 整体保留。还原对账前不调用 stampPlayerSaveMeta |
| [FactoryAccount](../../src/types/factory.ts) · 27 键 | 仅 market 的四个镜像键按下文处理 | factory、preset、lastTickAt、running、wave、ships、outposts、market、cycle、campaignClaimed、campaignReady、campaignAnchorId、campaignAnchorChapter、campaignAnchorOrder、campaignSkipped、campaignReadyHash、productionRates、productionMaterialRates、progression、darkMatter、achievements、achStats、factionRep、blueprintsPurchased、freeFleetEvents、eventCooldownUntil、lastActiveAt |
| PlanetFactory · 27 键 | 不拆列，不把插件内部字段当作数据库列 | stock、fluids、payloads、equipment、equipped、templates、zones、buildings、techs、infiniteResearch、oreReserve、oreReserveMax、oilExtracted、powerRatio、powerStats、powerPriority、lifetimeProduced、researchProgress、priority、suit、storedEnergy、rockets、unlockedRecipes、recipeBonus、moduleSlotBonus、orphaned、pluginData |
| [GlobalMarketState 和 GlobalOrder](../../src/logic/factory/globalMarket.ts) | nextMatchAt → world_save.next_match_s。orders[] 的 id、ownerId、side、material、price、amount、createdAt、expiresAt、escrow → order_id、owner_id、side、material、price、amount、created_s、expires_s、escrow。额外记录原下标 queue_no | 按 queue_no 升序还原。全局市场缺失与订单数组为空分别处理。未知订单字段没有承接列，须报路径并暂停 |
| [MarketState](../../src/logic/factory/market.ts) · 8 键 | 有全局市场时用 syncGlobalMarketMirror 重建 orders、book、nextMatchAt、global。book 的 ownerName、mine 依赖玩家列表，须先加载全部角色 | credit、minersGuildRep、notices、log 留在玩家快照。无全局市场时暂保留全部 8 键，在进入 Room 前核对 |

**读取顺序**。先只读检查 world.json、players/ 和 save.txn。若发现事务标记，记录并在隔离副本上处理。[loadWorld](../../server/persist.ts) 会移除标记，parseState 会规范化账号、邀请码和内嵌玩家，不能用加载结果代替原件。分片后合并，不能假定内嵌玩家的母星回填也作用于分片。safeId 将非法字符替换为下划线，发现同名覆盖风险先停。对照 [Room](../../server/room.ts) 和 [tickLoop](../../server/tickLoop.ts)，在启动补算和推进市场前比较，区分墙钟毫秒和工厂世界秒。

**坐标格式**。[注册表](../../server/registry/registry.ts) 中 bigint 为十进制字符串。[出生坐标](../../src/core/coordinates/serialize.ts) 中 region、galaxy、system 分别为 4、12、14 位十六进制字符串，保留前导零，planet 和 satellite 为数字。不能统一按十进制或 JS Number 转换。 currentSystem.region 是数字，system 是十进制字符串。discoveredSystems 的键按 universe:region:galaxy:system 核对。建档依赖 spawn，不能用旧 profile.homeworld 替代。解析可能修正内嵌玩家的异常 warpMission，先保留原值再对账。

**v7 历史验证**。用 Node 22.13.0 和项目 Vite 在临时目录运行一次性验证，固定时钟和内容包。createState、initializePlayer、saveWorld 生成 v7 世界及两个玩家分片。3 个账号含当前会话、仅前次哈希和无会话三种情况，2 个角色，2 笔反向排列后按序号还原的订单，覆盖 0.025 库存、20.05 星币、零值、false 和出生坐标。按上述职责拆成 7 组内存数据，经 JSON 往返、合并和市场镜像重建后，合并视图的 430 个键及数组下标路径和全部值一致。将结果写到另一临时目录，两份 loadWorld 结果深比较一致。另注入 futureWorld、accounts.C.futureAccount、players.B.futurePlayer，分别在世界快照、账号扩展、玩家快照保留，含子路径共 5 条新增路径。均为人为探针，不是生产字段。

**v8 复验**。按 1.5 场景顺序，七组数据经 JSON 往返、按序还原订单并重建市场镜像后，逐项比对 32、42、21,973、805、820 个键和数组下标及对应值，再写入独立副本并读回，结果一致。04 另验当前会话、前次哈希和三处未知字段。未执行 SQL，未验证生产密钥、插件或历史档。2.2 核对列类型。原 4.3 已取消。

### 2.2 字段字典与关系图

关系图见本附录开头。实线对应外键，虚线仅用于追溯。下表按列分组，未标类型的列均为 text，? 表示可空。时间列 ms 是墙钟毫秒，s 是游戏秒，审计时间用 timestamptz。字段来源、对象拆分和镜像还原沿用上方 v8 核对表。

| 表 | 字段、类型与含义 | 关系与约束 |
| --- | --- | --- |
| account | id 账号，name 名称，email? 规范化邮箱，password_hash?、password_salt? 凭据，region_binding?、profile?、templates?、extra 均为 jsonb，分别保存发行区绑定、资料、模板和其余属性，revision bigint 修订号 | id 主键，邮箱唯一，哈希与盐同时有值或同时为空 |
| account_session | account_id 账号，token_hash? 当前哈希，previous_hash? 上次哈希，issued_ms?、last_used_ms?、expires_ms? 为 bigint 签发、使用、过期时间 | 账号主外键，随账号删除。当前哈希唯一，与三个时间同时存在或同时为空，过期不得早于签发 |
| universe | id 宇宙，created_ms bigint 创建时间，game_speed double precision 倍速，locale 语言，address_prefix? 地址前缀 | id 主键，倍速大于零 |
| player | universe_id 宇宙，account_id 账号，player_id 角色，spawn? jsonb 落户坐标，homeworld_planet_id? 母星 | 宇宙和角色组成主键，宇宙和账号唯一。分别引用宇宙、账号，当前角色 ID 沿用账号键 |
| player_save | universe_id、player_id 定位角色，state_version integer 存档版本，revision bigint 修订号，saved_at timestamptz 保存时间，payload jsonb 玩家快照 | 宇宙和角色组成主外键，快照必须是对象 |
| world_save | universe_id 宇宙，state_version integer 存档版本，revision bigint 修订号，last_tick_ms? bigint 上次推进，next_match_s? double precision 下次撮合，saved_at timestamptz 保存时间，payload jsonb 世界快照 | 宇宙主外键，快照必须是对象 |
| market_order | universe_id、order_id 定位订单，owner_id 角色，side 买卖方向，material 物料，price、amount 为 numeric 单价和数量，created_s、expires_s 为 double precision 创建和到期时间，escrow boolean 是否预扣，queue_no bigint 原数组下标 | 宇宙和订单组成主键，同宇宙序号唯一且非负，归属引用本宇宙角色。方向 buy 或 sell，价格和数量为正 |
| market_trade | universe_id、trade_id 定位成交，request_key 请求，fill_no integer 成交序号，kind 类型，buyer_id?、seller_id? 双方角色，buy_order_id?、sell_order_id? 原订单，material 物料，amount、unit_price、gross、fee 为 numeric 数量、单价、总额和手续费，traded_s double precision 成交时间，receipt jsonb 回执 | 宇宙外键，宇宙和成交组成主键，同宇宙请求及非负序号唯一。player 双方齐全，guild 仅一方。量价为正，总额和费用非负 |
| save_backup | id 备份，universe_id 宇宙，player_id? 单人备份角色，state_version integer 版本，object_path 相对路径，sha256 摘要，created_at、verified_at? 为 timestamptz 创建和校验时间 | id 主键，摘要为 64 位小写十六进制，独立保留 |
| admin_log | id 事件，universe_id? 宇宙，actor_id 操作者，action 操作，target_id? 目标，reason 原因，result 结果，details jsonb 详情，created_at timestamptz 记录时间 | id 主键，历史标识不级联删除 |

星币余额在玩家快照中，沿用 globalMarket.ts 的 round2。订单数量和库存允许小数，不能统一按两位小数截断。地址上限按 2^128−1 的十进制字符串检查，出生坐标另验十六进制前导零。数据库 numeric 和 bigint 读回先核对精度和范围，再交给游戏层。

原生往返实测（test，17.12）：账号与角色文本 0007、128 位上限字符串及其 JSON 类型、出生坐标 0001 / 00000000000a / 0000000000000b、jsonb 和 numeric 各自的 0.025 与 20.05、bigint 毫秒 1797480000123、double precision 游戏秒 1234.125 全部与输入一致。探测表随事务回滚，未写入业务表。

## 附录 B · 代码实施路线（1.3、3.1～3.7）

下列命令从仓库根目录执行。读写入口清单记录当前代码，后面的修改计划列出待实现的接口和文件。

```sh
git grep -nE 'loadWorld|saveWorld|persistNow|playerShard|PlayerShard|PlayerBackup|prepareWorldReset' -- server scripts
git grep -nE 'markDirty|consumeDirtyPlayers|restoreDirtyPlayers|markClean|claimHomeworld|clearCharacterTraces|matchGlobalMarket|guildTradeGlobal' -- server src
git grep -nE 'world\.json|save\.txn|coordinates\.json|DATA_DIR|UNIVERSE_ID' -- server deploy-fnos.sh docker-compose.yml
```

### 1.3 存档读写入口清单

2026-12-17 对照 `15f0a27` 完成静态盘点。上面三组检索分别命中 108、45、29 行，含声明、注释和重复引用。另查文件系统调用、后台路由、部署脚本和测试目录。下表按业务动作归类，同一入口的读取和写入分别说明。分类指切库后的处理要求，当前实现仍然读写文件。

| 分类 | 当前入口 | 涉及的数据和切库要求 |
| --- | --- | --- |
| 只读 | [app.ts](../../server/app.ts) 138～166 → [persist.ts](../../server/persist.ts) 的 loadWorld、loadPlayerShards → parseState | 读取 world.json 和 players/*.json，按玩家 ID 合并，核对宇宙。读取源档用只读副本，清理事务标记单列如下 |
| 立即事务 | persist.ts 95～122、149～190 的 save.txn 创建与清理 | 现有保存顺序为写事务标记、写分片、写世界、删标记。加载也可能删除标记。数据库事务接管一致性后，旧标记只用于迁移预检，不能在原目录调用 loadWorld |
| 立即事务 | app.ts 167～181 → [registry/reset.ts](../../server/registry/reset.ts) 的 prepareWorldReset | 文件存在而加载返回空时，当前流程需 WORLD_RESET_CONFIRM 确认后才会移动世界和玩家目录。切库后只允许显式初始化，连接或解析出错就停服排查 |
| 定期快照 | app.ts 1860～1873 → Room.isDirty、consumeDirtyPlayers → saveWorld | 定时写世界和变化玩家。saveWorld 捕获插件状态、写 saveMeta，writeAtomic 写临时文件、同步、改名。成功才 markClean，失败 restoreDirtyPlayers。切库后按保存代次清理 |
| 定期快照 | [joinService.ts](../../server/joinService.ts) 的离线补算、leave，app.ts 1841 的断线回调，[tickLoop.ts](../../server/tickLoop.ts) 109～161 和 [commandQueue.ts](../../server/commandQueue.ts) 的普通指令 | 断线更新 lastSeenAt 并安排广播，不直接写盘。生产、曲速到站、补算时间及热更新后的 gameSpeed、locale 随快照保存。退出登录涉及的会话变更单独提交 |
| 立即事务 | [main.ts](../../server/main.ts) 385～401 → app.ts 1891～1909 的 close | SIGINT、SIGTERM 触发关闭，取消定时器后全量 saveWorld。切库后停止接收写入，等待队列清空，完成最后一次保存再关闭连接 |
| 立即事务 | [saveAdminFacade.ts](../../server/saveAdminFacade.ts) 229～238 的 persistNow，由 Room、[roomServices.ts](../../server/roomServices.ts) 和 [adminDomain.ts](../../server/admin/adminDomain.ts) 转发 | 现有调用全量写世界和所有玩家。下列触发方改为等待相应事务结果，失败不能返回成功 |
| 立即事务 | app.ts 470、605、747，joinService.ts 183、238，[accountGateway.ts](../../server/accountGateway.ts) 85、96、104、122、180 | 发行区纠偏、注册、邮件重置密码、新账号加入、资料、改密、退出登录、注销、邮箱变更。会话替换和失败计数也要跟随账号写入，不能仅迁移显式调用 persistNow 的分支 |
| 立即事务 | [room.ts](../../server/room.ts) 的 claimHomeworld、claimInvite、createInvite、revokeInvite、模板变更及 [落户服务](../../server/homeworld/service.ts) | 目前先改内存。落户涉及注册表、账号出生记录、角色、母星和邀请次数及邀请人奖励（本次样例为 2,000,000 星币，重试不得重复发放），提交后再确认。模板按账号保存 |
| 只读 | room.ts 的 warpPlan、exploreCandidates | 规划和候选不落为已执行任务或已占用坐标 |
| 立即事务 | room.ts 的 warpExecute、exploreClaim 成功后调用 persistNow | 曲速燃料和任务一起提交，探索占用与角色记录一起提交。重试不得重复扣费或占位 |
| 定期快照 | tickLoop.ts 的 advanceWarpMission | 离线角色也会推进。位置、航段和时间一起保存，到站不得二次结算 |
| 立即事务 | [commands.ts](../../src/core/commands.ts) → [globalMarket.ts](../../src/logic/factory/globalMarket.ts)，tickLoop.ts 143～147 | 挂单、撤单、公会交易、撮合和过期处理。订单、双方库存、星币、退款及成交记录一起提交。不能只看成交笔数 |
| 立即事务 | /api/account/character/delete → Room.deleteCharacter → [clearCharacterTraces](../../server/character/service.ts) → removePlayerData → persistNow | 角色自删清理世界引用和订单，保留账号。账号注销另经 roomServices 释放落户、撤销访问、清候选。removePlayerData 还会直接调用 removePlayerShard 删除分片 |
| 只读 | [adminServer.ts](../../server/admin/adminServer.ts) 的 /api/saves、/api/saves/:id、download、backups、/api/saves/audit、批量预览和 /api/accounts | 列表和账号统计用 playerShardInfo，详情和下载用内存对象，备份列表用 listPlayerBackups。体检虽为 POST 也只读。切库后统一查询快照和备份元数据 |
| 立即事务 | adminServer.ts 1227 的手工备份和各项操作前的安全备份 → persist.ts 252～319 | backupPlayerShard 优先取在线玩家，否则 readPlayerShard。写 backups/&lt;id&gt;/player.json 和 meta.json，prunePlayerBackups 按玩家保留最近 20 份。备份文件先校验再登记，清理失败可重试，不能把文件删除当作可回滚 SQL |
| 立即事务 | adminServer.ts 1029～1090、1264～1347 的 import、restore、migrate | 恢复用 readPlayerBackup，导入和恢复走 replacePlayerSave。迁移走 migratePlayerSave，copy 保留源，move 经 removePlayerData 删除源。核对目标和源的安全副本、在线状态及交易边界 |
| 立即事务 | adminServer.ts 1106～1190、1243～1263、1349～1373 的 batch、reset、DELETE | 单项重置、删除及批量操作走 resetPlayerSave 或 deletePlayerSave。单项重置、删除和批量删除另有直接 removePlayerShard 调用。批量纯备份不走 persistNow |
| 立即事务 | adminServer.ts 1392～1420、1464～1621 的坐标释放、删账号、合并、状态、改密 | 释放归属经 adminDomain.releaseHomeworld 删除出生记录及玩家档。删账号、合并还直接删除分片。合并按模式丢弃或移动源档。删除须核对 releaseOwnedPlanets，合并须移交或释放剩余归属，检查 releaseError。重置须清除曲速任务并恢复母星位置。禁用和改密涉及踢下线，提交失败须可追踪 |
| 立即事务 | [deploy-fnos.sh](../../deploy-fnos.sh) 的 do_deploy → clear_data_dir（命令行 --clear 或部署任务） | 当前是整目录清理，有独立确认流程。切库时禁止把它映射成自动清库，不能删除迁移原件、密钥和备份。只盘点，未执行 |
| 非游戏文件 | server/lock.ts、config.ts、audit.ts、registry/keys.ts、regions/geoipDb.ts、mail/、modAdmin.ts、progression/catalogPersistence.ts、admin/ 下的 adminAuth、adminAlerts、adminConfigHistory、adminDeploy | 进程锁、配置、安全审计、坐标密钥、地区库、邮件、模组、进度目录、后台认证和部署任务单独管理。进度目录也有 backups 子目录，不当作玩家备份导入 |

**开发与验收脚本**。以下调用只针对隔离样例，切换存储时同步复核，不能在运行中的数据目录执行。

| 分类 | 调用方与用途 |
| --- | --- |
| 只读 | scripts/server-smoke.ts、account-admin-smoke.ts、capacity-baseline.ts 读取世界、枚举或定位分片、回读样例。tests/server/character.test.ts 检查文件是否存在 |
| 定期快照 | scripts/capacity-baseline.ts 对比全量和单人保存。tests/server/persistence.test.ts 覆盖世界、分片及事务标记 |
| 立即事务 | scripts/account-admin-smoke.ts 手动保存分片，server-smoke.ts 改写模拟世界，observability-smoke.ts 制造保存失败，email-smoke.ts、capacity-baseline.ts 调用 persistNow。tests/server/persistence.test.ts 覆盖备份、裁剪及恢复标记，tests/registry/reset.test.ts 验证重建 |

**切库前需复验的三处风险**

1. **3.4 自动保存**。Room.markClean 清除房间标记后，markPlayerDirty 只向集合加入玩家。roomServices 的 markAllDirty 也只遍历玩家。若只有生产或撮合发生，app.ts 的 isDirty 判断可能跳过保存。用无新指令的连续两个保存周期复验，再模拟断线并重新加载。
2. **3.2、3.7 提交结果**。部分账号入口直接忽略 persistNow 的布尔值，部分后台接口同时返回 ok 和 saved。需要模拟写入失败，核对客户端收到的结果和重试行为。
3. **3.7 删除顺序**。分片删除可能早于全局保存，后台与门面有重复删除路径。验证中途失败后账号、角色、挂单和归属不会只更新一部分。


### 后续修改计划

| 编号 | 入口与修改 | 不得改变 |
| --- | --- | --- |
| 2.3～3.1 | 新增 server/db/pool.ts、snapshot.ts、repository.ts 及 database/migrations/001_initial.sql。分别负责连接、纯映射、事务读写与建表。server/main.ts 负责配置和关闭，server/app.ts 负责初始化、定时保存与退出 | 不在 Vue、共享引擎或 WebSocket 消息中放数据库凭据 |
| 3.1 | server/persist.ts 的 loadWorld、saveWorld、stampPlayerSaveMeta 分别梳理导入、数据库保存及内容元数据。server/state.ts 保留 parseState、serializeState 的校验和插件语义。检查 server/app.ts 中 !state 触发 prepareWorldReset 的分支 | 数据库读取错误必须终止启动，只有显式初始化允许创建空世界。旧文件解析仅迁移工具可用 |
| 3.2 | server/accounts.ts 账号变更、server/regions/、server/templates/、server/app.ts 的认证与路由。把同步调用链改为等待提交，包含撤销、禁用、改密、模板分享和账号合并 | 账号删除与角色删除分开，单会话、发行区纠偏和权限保持原规则 |
| 3.3 | server/homeworld/service.ts 的 claimHomeworld、server/invites/、server/registry/、server/character/service.ts 的 clearCharacterTraces、server/room.ts | 同一事务更改账号、角色、世界、邀请次数和订单。释放归属与退休天体遵守现有区别 |
| 3.4 | server/tickLoop.ts、server/room.ts、server/app.ts 定时器和停服路径 | 不在每个 tick 对每台机器写库。保存成功只清理已写入代次，失败恢复脏集合；停服停接新命令，等待进行中的写入，最后保存并关闭连接 |
| 3.5～3.6 | src/logic/factory/globalMarket.ts 的 placeGlobalOrder、cancelGlobalOrder、guildTradeGlobal、matchGlobalMarket、tickGlobalMarket，src/core/commands.ts，server/commandQueue.ts，src/core/protocol.ts，src/net/onlineClient.ts | 保留挂单不预扣、成交顺序、手续费和单机路径。共享逻辑只输出变更结果，不依赖 pg |
| 3.7 | server/saveAdminFacade.ts 的 resetPlayerSave、deletePlayerSave、replacePlayerSave、migratePlayerSave、persistNow；server/admin/adminServer.ts 直接调用的备份、查询和批量操作；同时检查后台域接口和调用方 | 在线恢复前阻止目标玩家继续写入、保存安全副本、核对跨玩家交易。失败不报成功，恢复和删除都记审计 |
| 4～5 | 新增 scripts/db-migrate.ts 和构建入口，更新 package.json、pnpm-lock.yaml、Dockerfile、docker-compose.yml、deploy-fnos.sh 及部署说明 | 当前运行镜像不带 node_modules。确认 pg 已打入产物或显式提供运行依赖；迁移工具使用同一套内容包和插件，不能只验证宿主机 |

### 写入与故障处理

1. 连接池使用参数化 SQL。同一事务必须借用同一客户端，依次 begin、执行、commit，异常 rollback，最终释放连接。数据库连接、日志、写队列均留在服务端。每宇宙用专用连接持有会话级 advisory lock，锁丢失立即停止接单，导入工具与服务端用相同锁键。
2. 先按宇宙串行化改变同一状态的 tick、指令、管理请求和保存。保存时捕获不可变数据与代次，按 world、账号、玩家 ID 升序、订单固定顺序锁定涉及的行。以 revision 做条件更新并递增，影响行数不是 1 时回滚。旧快照不得覆盖已成交库存。禁止数据库事务中等待玩家或网络响应。
3. 市场在隔离副本计算变更，撮合函数除笔数外返回逐笔成交明细，包括双方、订单号、成交价、数量、手续费及世界时间。全批持久化成功才替换内存状态、回复成功、广播。断开连接导致提交结果不明时先查持久记录，不凭超时回滚已成交资产。挂单、撤单和未成交但失效的订单也要保存。
4. 公会交易由客户端生成稳定请求 ID，服务端按宇宙、玩家、操作和请求 ID 限定范围，回执含参数摘要与结果。撮合采用持久的撮合轮次和订单编号，按成交顺序分配 fill_no。重复请求先查记录，相同参数返回已存结果，参数不同拒绝。未产生成交的挂单、撤单等用 player_save.payload 中保留的请求回执，约定有效期并拒绝过期标识，不制造虚假成交。重试必须沿用原编号，seq 仅作通信配对。
5. 单个玩家从交易前的备份恢复可能复制物资。记录备份时的交易边界，若之后有相关成交，首期拒绝自动恢复，由负责人选择整库一致恢复或审核补偿。单人备份不能用于整库灾备。

## 附录 C · 首期建表 SQL（2.2～2.4）

唯一执行来源为 [001 建表](../../database/migrations/001_initial.sql)、[002 索引](../../database/migrations/002_indexes.sql)及[运行授权](../../database/grant-test.sql)。完整初始化、增量、重复执行和清单校验见[结构变更](../../database/migrations/README.md)。字段语义见附录 A。数据库时间仅用于审计，游戏内时间沿用原单位。

## 附录 D · 双库准备、授权与迁移命令（2、4、5）

### D1. 运维准备

现场已迁移至 factory-vue-storage 项目的 factory-vue-db-1，宿主机 /opt/factory-vue/database/data 绑定容器 /var/lib/postgresql/data。旧容器已停止，旧卷 factory-postgres_data 留存。不要在本机重跑原部署脚本或同时启动旧库。

由服务器负责人按[数据库部署说明](../../database/README.md)准备 PostgreSQL 17。本实例仅绑定服务器回环端口 15432，开发经 DataGrip 内置 SSH 隧道进入 test。Mac 侧动态端口随连接变化，JDBC 另需密码，不能依赖固定端口或复用已登录会话。无需重复部署。开发只接收 test 的建表凭据。禁止提交凭据或把连接口令放进命令行。两库共用一个集群，重启、资源耗尽和物理恢复会同时影响两库。破坏性演练使用隔离副本。

实际执行见[数据库维护说明](../../database/README.md#远程-test-结构和权限)与[版本清单](../../database/migrations/README.md)。通过 Java 17 和 JDBC 执行 initialize，单独同步说明用 dictionary。迁移按版本执行，不能单独运行 001 代替完整初始化。运行角色实测见[服务器检查脚本](../../database/check-test-app.sh)。运行端 SQL 显式使用 factory 前缀，不能借用建表身份。远程直连须校验证书，容器内的 localhost 指向容器本身。

### D2. 游戏世界初始化入口

镜像内显式执行 `node server-dist/main.js --init-world`。必须指定新宇宙 ID 和独立持久化目录。日常运行使用 `node server-dist/main.js`。不执行旧档导入命令。具体前提见飞牛部署文档。

## 附录 E · 验证清单（2.3、4、5）

用只读连接执行第一组。表数应为 10，其余异常查询应返回零行；每个宇宙的角色数、存档数、未完成订单数与源清单相同。对照附录 A 的逐字段报告，不能只比行数。

```sql
select count(*) from information_schema.tables
 where table_schema = 'factory' and table_type = 'BASE TABLE';
select p.universe_id, p.player_id from factory.player p
 left join factory.player_save s using (universe_id,player_id) where s.player_id is null;
select u.id from factory.universe u left join factory.world_save w on w.universe_id = u.id
 where w.universe_id is null;
select universe_id, account_id from factory.player group by universe_id, account_id having count(*) > 1;
select universe_id, count(*) from factory.player_save group by universe_id;
select universe_id, count(*), sum(amount) from factory.market_order group by universe_id;
```

2026-12-17 负责人确认仅使用远程 test。E1～E3 在无业务数据、未接入游戏的 test 中逐项验证并回滚。E4～E7 属于后续业务演练，另行隔离。每个反例单独开启事务，捕获预期错误后 rollback，不能在同一已失败事务里继续。失败场景不要在真实测试服注入。

| 编号 | 操作 | 预期 |
| --- | --- | --- |
| E1 | 同账号在两个宇宙分别建角色，再在第一个宇宙新增不同角色 ID | 前两次成功，第三次唯一冲突 23505 |
| E2 | 给不存在的本宇宙角色挂单；只填会话哈希不填时间 | 分别外键错误 23503、检查约束错误 23514 |
| E3 | 改 trade_id 后重复写相同 universe_id、request_key、fill_no；另开事务更改修订号后回滚 | 重复成交 23505，回滚后修订号不变 |
| E4 | 04 副本按 1.2 撮合一次。另取原始副本，在撮合前撤销 A 的卖单 | 当前版本成交 4 后，A 剩 6 铁板、4.66 星币，B 有 4 铁板、95.2 星币，手续费 0.14，订单数为 0。独立撤单后 A 仍有 10 铁板，不额外返还。此处记录当前行为，余单规则是否调整另议 |
| E5 | 分别在提交前和提交后回执前模拟断线；用相同请求编号重查 | 提交前无单边变动，提交后只有一份结果。重启后不重复成交 |
| E6 | 同一坐标同时申请、同一 claimId 重试、删除角色后再次登录 | 最多一人成功，重试不重复消耗；删角色后可重新落户，模板和账号仍在 |
| E7 | 备份后先完成另一笔交易，再尝试单人恢复；另在空库全量恢复 | 前者拒绝并记录原因，后者库存、订单和世界时钟与备份点一致 |

在隔离工作区使用项目锁文件。下面是现有脚本，先核对 package.json 及冒烟用的数据路径，运行数据库版前将有关文件存储的断言迁到新的持久化边界。未通过时记录第一条真实错误，不跳过失败冒烟。

```sh
set -e
pnpm install --frozen-lockfile
pnpm run build
pnpm run build:node-server
pnpm run smoke:persistence
pnpm run smoke:account-policy
pnpm run smoke:room-services
pnpm run smoke:factory-engine
pnpm run smoke:factory-market
pnpm run check:docs
```

手工验收使用完整前端和同版本服务端。先检查空闲端口，独立 DATA_DIR 和数据库连接，保持客户端、服务端内容包相同。记录实际游戏 URL、部署 SHA、样例编号、开始与结束时间及重启前后差异。冒烟通过不代表手工通过。性能对比用相同玩家规模与存档，记录保存耗时、慢 tick、内存峰值、队列最大深度及指令确认 P95，按 1.1 确认的上限判定。

## 附录 F · 运维执行单（5、6）

以下旧文件切换示例留作历史参考，不适用于本次新世界发布。测试服按第 5 节执行，备份恢复参考 F3。

### F1. 识别实例与准备回退点

当前 Compose 服务名 noskyman，容器数据目录 /app/data，健康端点 /health。实际目录、端口、镜像和项目名以目标部署为准。先读 deploy-fnos.sh 和 docker-compose.yml，核对部署时用的项目名、环境文件及工作目录。不要直接运行部署脚本或输出包含密码的完整配置。

```sh
# 仅供已授权的测试环境。TEST_PROJECT 和 TEST_COMPOSE 必须由运维填写并核对
set -eu
: "${TEST_PROJECT:?}" "${TEST_COMPOSE:?}"
docker compose -p "$TEST_PROJECT" -f "$TEST_COMPOSE" ps
cid=$(docker compose -p "$TEST_PROJECT" -f "$TEST_COMPOSE" ps -q noskyman)
test -n "$cid"
docker inspect --format '{{.Name}} {{.Image}} {{range .Mounts}}{{.Source}} -> {{.Destination}} {{end}}' "$cid"
```

确认只有目标测试服、维护窗口生效且玩家已退出，运维才执行下一段。先阻断新写入并确认应用能优雅关闭，实际停服超时应大于实测落盘时间。超时或异常退出先检查，不继续导入。

```sh
: "${DATA_COPY_FROM:?}" "${BACKUP_DIR:?}"
umask 077
test -f "$DATA_COPY_FROM/world.json"
test -d "$BACKUP_DIR"
test ! -e "$BACKUP_DIR/source.tar"
docker compose -p "$TEST_PROJECT" -f "$TEST_COMPOSE" stop -t 120 noskyman
docker inspect --format '{{.State.Status}} {{.State.ExitCode}}' "$cid"
test "$(docker inspect --format '{{.State.ExitCode}}' "$cid")" = 0
test ! -e "$DATA_COPY_FROM/save.txn"
tar -C "$DATA_COPY_FROM" -cf "$BACKUP_DIR/source.tar" .
tar -tf "$BACKUP_DIR/source.tar" >/dev/null
sha256sum "$BACKUP_DIR/source.tar" > "$BACKUP_DIR/source.sha256"
sha256sum -c "$BACKUP_DIR/source.sha256"
```

以上为 Linux 运维示例。BACKUP_DIR 必须在数据目录外且权限受限。完整备份可能含 keys/coordinates.json，按密钥级别保护，不得对外分享。另保管外部密钥、原镜像摘要、配置、插件和内容包。在空目录恢复副本、核对文件摘要和旧版能否读取。原件保持不动。不能只验证 tar 能列目录。

### F2. 切换和验证

1. 核实游戏容器连接 test，运行角色为 factory_test_app。检查镜像、配置和独立目录，保留已有数据库及密钥。
2. 按 D2 仅为首次创建的测试宇宙执行初始化。若已存在，核实所属实例和密钥后直接加载。无需旧档导入。
3. 仅在已确认部署配置引用新镜像时运行下列命令。检查健康端点后核对日志、主线版本、连接库、宇宙 ID 和单写锁，再做人工验收。服务启动可能已经推进世界，不能把健康检查当作绝对无写入。

```sh
: "${TEST_PORT:?}"
docker compose -p "$TEST_PROJECT" -f "$TEST_COMPOSE" up -d --no-deps noskyman
docker compose -p "$TEST_PROJECT" -f "$TEST_COMPOSE" ps
curl --fail --silent --show-error "http://127.0.0.1:$TEST_PORT/health"
```

### F3. 数据库备份与恢复演练

使用具有备份权限的测试库服务配置和另一个已经建好、完全空白的隔离演练库。以下只演练数据库，另需复制对应密钥、插件、内容包与备份文件，并将游戏实例指向演练库做离线核验。使用同一时点的玩家资产和交易记录核对恢复结果。

```sh
set -eu
: "${BACKUP_DIR:?}"
test "$(PGSERVICE=factory_test_owner psql -XAtc 'select current_database()')" = test
test "$(PGSERVICE=factory_restore_owner psql -XAtc 'select current_database()')" = factory_restore
test "$(PGSERVICE=factory_restore_owner psql -XAtc "select count(*) from pg_namespace where nspname='factory'")" = 0
test ! -e "$BACKUP_DIR/test.dump"
PGSERVICE=factory_test_owner pg_dump -Fc -f "$BACKUP_DIR/test.dump"
pg_restore --list "$BACKUP_DIR/test.dump" >/dev/null
PGSERVICE=factory_restore_owner pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname=factory_restore "$BACKUP_DIR/test.dump"
```

恢复后重授演练库专属运行权限，禁止旧服务连接演练库。记录备份大小、开始结束时间、校验值及恢复结果。生产环境另行配置定期备份与恢复点策略，备份间隔必须能满足已确认的灾备目标。

### F4. 失败决策

| 现场 | 操作 | 恢复服务前要看到 |
| --- | --- | --- |
| 预检、导入、离线核验失败，新服务从未写入 | 保全报告，停止迁移，确认无新进程，恢复原配置、原程序和原数据目录 | 原版读档、关键计数和旧挂单正确，只有一个实例 |
| 已有新写入或不确定是否写入 | 封闭入口，停止写入，备份新库及日志。比对交易编号、账号变更、玩家修订和时间，负责人批准恢复点后修复或一致恢复 | 新增资产与进度已逐项对账，用户影响明确 |
| 连接中断、第二个写进程、密钥错误或版本不符 | 立即停止放量，保留源档和当前数据库，定位原因。禁止删库、重建世界或换密钥试错 | 同一个宇宙、密钥和内容版本可重新载入，单写锁有效 |

**最终交接包**：实施分支与提交、字段映射、SQL 版本及摘要、部署配置样例、首次初始化与重启步骤、脱敏核验记录、验收结论、备份编号、恢复演练时长及未解决问题。真实凭据和备份仅由运维保管。
