# 联机数据库迁移规划

更新于 2026-12-17 · 分支 `mzgrxi/database-design` · main 基线 `15f0a27` · 联机存档 v8

首期将联机存档迁入 PostgreSQL 17。游戏仍在内存中结算，玩家的浏览器单机存档和现有玩法保持不变。

## 当前进度

第一阶段 1.1～1.5 已完成。1.1～1.3 已按主线 v8 复核，1.5 的五份模拟档均已读回。游戏仍用文件保存。双库迁移到新目录后，服务器端权限检查已通过，开发端连接和业务表清单留到 2.1 复验。

**下一步** 从 2.1 复验 test 连接、版本、权限和业务表清单。游戏服与存档数据在压测和迁移空间评估前补齐。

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

- 项目负责人分别确认测试服、正式服的迁移范围和上线版本。保留可读存档，不因迁移重建世界。
- 运维补齐容量、备份和恢复演练记录，确定停服窗口及故障时可接受的数据损失。
- 开发按候选发布版本重新核对存档字段，补齐主线新增字段后再对账。真实存档和坐标密钥不进仓库。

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

- [ ] **2.1 开发** 复验运维准备的 `test`，记录 PostgreSQL 版本。确认空库可连接，缺配置时明确报错，不自动连接任何环境。
  - 按附录 D 建库，先查询库名、用户和版本。库名不符或已有业务数据立刻停止，另建空库，不清空重试。
- [ ] **2.2 开发** 为 10 张表写字段字典和关系图。核对账号与角色 ID、坐标大整数、毫秒与秒、星币两位小数和小数库存。用实际边界值做读写对比。
  - 从附录 A、C 生成项目数据字典，验证 128 位地址、0.025 煤耗、星币两位小数和毫秒时间能往返。实际字段冲突先更新映射。
- [ ] **2.3 开发** 编写按版本执行的建表脚本、唯一约束和索引。验证空库初始化成功，重复运行无重复数据，跨宇宙同账号可用，同宇宙重复角色被拒绝。
  - 将附录 C 落为版本脚本，按附录 E 做反例验证。失败先回滚并检查约束，不能关闭外键或用冲突忽略掩盖坏数据。
- [ ] **2.4 开发** 区分建表账号与游戏运行账号，提供配置示例和连接检查命令。运行账号只具备所需读写权限，示例不含真实凭据。
  - 按附录 D 以运行账号检查读写及禁止建表。权限不符由运维修正，不能把管理员连接串交给服务进程。

### 3. 接入游戏服务端

- [ ] **3.1 开发** 统一启动加载和保存入口，保留内存 tick 与已有内容包、插件存档处理。空库建世界必须显式执行，连接失败或版本不符时禁止自动开新世界。
  - 按附录 B 新增存储接口，先通过隔离启动和故意错误连接测试。禁止把数据库异常传入 app.ts 旧世界自动重建分支。
- [ ] **3.2 开发** 接入账号、登录会话、发行区和模板。验证老账号能登录，新登录替换旧会话，模板和发行区保持原值。
  - 覆盖 authenticate、revokeSession、changePassword、rebindRegion、updateProfile、mergeAccounts 等入口。提交失败不颁发新令牌，旧会话按提交前状态有效。
- [ ] **3.3 开发** 接入宇宙、角色和世界存档。落户时在同一事务中保存坐标占用、母星、出生记录、邀请使用次数和邀请人奖励。重复请求不重复占位，失败后无残留。
  - 用两名玩家争用同一行星，再以相同 claimId 重试。只能一个归属，重试返回原结果。失败核对邀请码计数、注册器和账号 spawns 均未改变。
- [ ] **3.4 开发** 接入玩家快照，覆盖曲速任务、当前位置、燃料及离线到站。首期沿用当前默认 30 秒自动保存与脏玩家机制。保存期间的新改动保留到下一轮，失败可重试，旧修订不得覆盖新状态。
  - 房间保存成功后不再发玩家指令，仅让工厂生产或市场撮合，跨两个保存周期后断线重载，核对库存、成交和时间。
  - 在保存请求发出后立刻改第二次库存，模拟第一次写入延迟。最终重登必须看到第二次变更。冲突时保留脏标记并重新读版本，禁止盲目覆盖。
- [ ] **3.5 开发** 对照[全局市场](../../src/logic/factory/globalMarket.ts)接入挂单、撤单、公会交易和玩家撮合。沿用挂单不预扣规则，同一事务更新相关玩家资产、订单和成交记录。提交失败时不发布成功结果，内存与数据库保持一致。
  - 按附录 E 的 E4 让 A 卖、B 买，分别用两份副本验证部分成交和撮合前撤单。逐笔核对库存、双方星币、手续费及剩余量。失败冻结相关交易并核对提交状态。
- [ ] **3.6 开发** 为交易使用稳定请求标识和成交编号。模拟断线重连、重复请求及提交后回执丢失，确认不会重复扣款或发货，不能仅依赖连接内的 seq。
  - 同一个请求发两次，再用相同编号改数量。第二次原请求返回原回执，改参数的请求拒绝。掉线后客户端先查询结果，不自动补发。
- [ ] **3.7 开发** 接入后台备份、恢复、迁移和删除。验证删除角色不删账号，恢复前检查关联交易。无法对账的单人恢复应中止，避免复制已售物资。
  - 仅用可丢弃样例检查复制、移动、重置、删除、恢复。确认角色删除释放母星并清除挂单，账号与模板仍在。涉及其他玩家的恢复转人工核账。

### 4. 旧存档迁移与本地验收

- [ ] **4.1 开发** 编写只读预检，扫描 `world.json`、`players/`、`backups/` 和未完成写入标记 `save.txn`。列出版本不符、孤立账号、坏档和重复坐标，异常未解决前停止导入。
  - 按附录 D 先执行 plan。故意加入坏 JSON、重复 ID 和缺失注册器密钥，三种情况都应非零退出且目标库不变。
- [ ] **4.2 开发** 从一致的存档副本导入空库，复用现有存档解析规则。保留原 ID、坐标密钥版本、内容包标识及结算时间。全局订单簿只导一次，不把玩家订单镜像再次入库。
  - 仅向已核实的空库执行 apply。首期在同一事务写入并核对，源目录只读。大档超过维护窗口先重新设计，不把半成品交给服务。
- [ ] **4.3 开发** 核对账号数、角色数、母星、建筑、库存、星币、科技、模板、邀请奖励、探索占用、曲速进度、订单以及插件状态。按玩家和物品输出差异。历史成交只保留可核实记录，不能用有限日志推算完整流水。
  - 执行 verify 和附录 E 的核验。保存脱敏差异文件，任何未解释差异均阻断启动，先定位字段映射或版本问题。
- [ ] **4.4 开发** 重跑导入并模拟中途失败，确认不会重复写入或覆盖已运行的世界。旧 JSON 仅作为迁移输入和备份，运行期间不双写。
  - 相同源清单重跑应只读校验并报告已导入，不同源遇非空库拒绝。模拟写入中途终止后确认无半套账号或订单。
- [ ] **4.5 开发** 启动完整游戏，验证注册、落户、建造、模块复制、生产、前哨、市场、重登和重启。对照固定时间的副本检查离线收益只结算一次。
  - 执行附录 E 的构建和手动路径。用相同时间输入比较原版与数据库版，手动验收时提供实际完整游戏地址和测试数据说明。
- [ ] **4.6 开发** 模拟数据库断连、保存中断和双人成交中断。记录保存耗时、慢 tick、队列深度、指令确认耗时与恢复结果，对比文件版基线。
  - 在隔离环境断开数据库连接，记录故障前后指标。超过决策单阈值或发生重复扣款即失败，保留复现步骤并回到对应的 3.x。

### 5. 测试服部署与演练

- [ ] **5.1 运维** 复核 `test` 和专用账号，测试服接入前复核 SSH 隧道和回环端口并配置游戏服务端访问。运行开发提供的连接检查，确认目标库、权限和备份空间。
  - 先执行附录 D 的环境检查。测试服与正式服共用一个 PostgreSQL 数据卷，分库、分账号，游戏工作目录独立，目标不明立即停止。
- [ ] **5.2 开发** 重新对照准备部署的 main，检查阶段 1 之后新增的字段、存档版本和玩法。补完映射后重新跑阶段 4，交付版本号、脚本和验收清单。
  - 比较实施基线和部署提交，重新构建前后端及迁移工具，核对镜像标识。未包含新字段或部署镜像缺依赖时回到 1.2。
- [ ] **5.3 运维** 约定维护窗口，暂停写入并完成最后一次保存。备份完整数据目录、配置、对应程序版本与坐标密钥，密钥单独保管。在隔离目录验证备份可读。
  - 按附录 F 确认实例、玩家通知、停写、落盘与备份。落盘失败或不可恢复则保持旧实例数据，禁止切库。
- [ ] **5.4 运维与开发** 在测试库执行建表、预检、导入、对账。核对无误后启动测试服务，先限制外部登录，复查老账号、母星、市场和后台。
  - 用独立测试环境参数依次执行 plan、apply、verify。检查健康端点后再用测试账号登录，验收前禁止其他实例连接同一世界。
- [ ] **5.5 运维与开发** 在隔离环境分别演练数据库备份恢复和切回旧文件版，记录耗时与差异。确认能恢复后再开放测试服，至少观察一个完整备份周期。
  - 测量完整恢复所需分钟数，重启后再次对账。未通过恢复演练不得进入第 6 阶段，保留测试服备份及异常记录。

### 6. 正式服切换（另行确认）

- [ ] **6.1 项目负责人** 审核测试服对账、性能与回滚记录，明确正式服版本、执行人、维护窗口和停止条件。未批准前不操作正式服。
  - 把部署版本、差异报告、备份校验、回滚时限、负责人和用户验收附在记录中。缺任意一项只汇报，不执行生产操作。
- [ ] **6.2 运维** 独立准备正式库、账号与备份，按阶段 5 的已验证步骤停写、备份、迁移。确认连接目标和宇宙 ID，禁止将测试数据导入正式库。
  - 按受控变更单由运维执行，使用正式环境自己的离线副本。不得直接复用下文固定为测试库的命令或在聊天中粘贴连接串。
- [ ] **6.3 开发与运维** 在开放登录前完成对账与只读核验。失败则停止新服务，恢复原程序、配置与同一时点的文件备份，确认只有一个服务写入。
  - 保持维护模式，先离线 verify，再核实唯一写进程、健康状态、关键计数与恢复点。若已有新写入，一律按 6.4 处理。
- [ ] **6.4 运维** 开放后监控保存失败、交易差异、指令延迟与磁盘。出现异常先停写并保全新库，核对切换后新增进度，再决定修复或恢复。禁止直接用旧档覆盖新进度。
  - 监测一个备份周期并抽样恢复。回填备份位置代号、实测恢复时长、告警及处理人。禁止在未核账时重放交易。

## 交付标准

玩家可用原账号回到原母星，已有工厂、资产和挂单能对上。服务器重启不重复结算，成交中断不出现单边扣款，后台能恢复备份。交付建表与迁移脚本、字段映射、对账报告和可复现的恢复步骤。

## 附录 A · 字段去向与关系（1.2、2.2、4.3）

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

**v8 复验**。按 1.5 场景顺序，七组数据经 JSON 往返、按序还原订单并重建市场镜像后，逐项比对 32、42、21,973、805、820 个键和数组下标及对应值，再写入独立副本并读回，结果一致。04 另验当前会话、前次哈希和三处未知字段。未执行 SQL，未验证生产密钥、插件或历史档。2.2 核对列类型，4.3 对真实脱敏副本独立对账。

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

## 附录 C · 首期建表 SQL 草案（2.2～2.4）

在专用空库以迁移角色执行。主键、外键、唯一条件、索引与空值约束见下。字段后缀 ms 表示毫秒，s 表示游戏秒。numeric 从驱动读取时先校验范围再转换，星币沿用现有 round2。数据库时间仅用于审计。首次执行和重复执行后都要比对实际结构，if not exists 不会修正旧表。迁移执行记录单独保存在部署清单，包含脚本名、SHA-256、执行人、时间与结果。

```sql
begin;
create schema if not exists factory;
set local search_path = factory, pg_catalog;

create table if not exists account (
  id text primary key,
  name text not null,
  email text unique,
  password_hash text,
  password_salt text,
  region_binding jsonb,
  profile jsonb,
  templates jsonb,
  extra jsonb not null default '{}',
  revision bigint not null default 0,
  check ((password_hash is null) = (password_salt is null))
);

create table if not exists account_session (
  account_id text primary key references account(id) on delete cascade,
  token_hash text unique,
  previous_hash text,
  issued_ms bigint,
  last_used_ms bigint,
  expires_ms bigint,
  check ((token_hash is null and issued_ms is null and last_used_ms is null and expires_ms is null)
      or (token_hash is not null and issued_ms is not null and last_used_ms is not null
          and expires_ms is not null and expires_ms >= issued_ms))
);

create table if not exists universe (
  id text primary key,
  created_ms bigint not null,
  game_speed double precision not null check (game_speed > 0),
  locale text not null,
  address_prefix text
);

create table if not exists player (
  universe_id text not null references universe(id),
  account_id text not null references account(id),
  player_id text not null,
  spawn jsonb,
  homeworld_planet_id text,
  primary key (universe_id, player_id),
  unique (account_id, universe_id)
);

create table if not exists player_save (
  universe_id text not null,
  player_id text not null,
  state_version integer not null,
  revision bigint not null default 0,
  saved_at timestamptz not null default now(),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  primary key (universe_id, player_id),
  foreign key (universe_id, player_id) references player(universe_id, player_id)
);

create table if not exists world_save (
  universe_id text primary key references universe(id),
  state_version integer not null,
  revision bigint not null default 0,
  last_tick_ms bigint,
  next_match_s double precision,
  saved_at timestamptz not null default now(),
  payload jsonb not null check (jsonb_typeof(payload) = 'object')
);

create table if not exists market_order (
  universe_id text not null,
  order_id text not null,
  owner_id text not null,
  side text not null check (side in ('buy','sell')),
  material text not null,
  price numeric not null check (price > 0),
  amount numeric not null check (amount > 0),
  created_s double precision not null,
  expires_s double precision not null,
  escrow boolean not null default false,
  queue_no bigint not null check (queue_no >= 0),
  primary key (universe_id, order_id),
  unique (universe_id, queue_no),
  foreign key (universe_id, owner_id) references player(universe_id, player_id)
);
create index if not exists idx_order_owner on market_order(universe_id, owner_id);

create table if not exists market_trade (
  universe_id text not null references universe(id),
  trade_id text not null,
  request_key text not null,
  fill_no integer not null check (fill_no >= 0),
  kind text not null check (kind in ('guild','player')),
  buyer_id text,
  seller_id text,
  buy_order_id text,
  sell_order_id text,
  material text not null,
  amount numeric not null check (amount > 0),
  unit_price numeric not null check (unit_price > 0),
  gross numeric not null check (gross >= 0),
  fee numeric not null check (fee >= 0),
  traded_s double precision not null,
  receipt jsonb not null,
  primary key (universe_id, trade_id),
  unique (universe_id, request_key, fill_no),
  check ((kind = 'player' and buyer_id is not null and seller_id is not null)
      or (kind = 'guild' and ((buyer_id is null) <> (seller_id is null))))
);
create index if not exists idx_trade_time on market_trade(universe_id, traded_s);

create table if not exists save_backup (
  id text primary key,
  universe_id text not null,
  player_id text,
  state_version integer not null,
  object_path text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  verified_at timestamptz
);
create index if not exists idx_backup_lookup on save_backup(universe_id, player_id, created_at desc);

create table if not exists admin_log (
  id text primary key,
  universe_id text,
  actor_id text not null,
  action text not null,
  target_id text,
  reason text not null,
  result text not null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists idx_admin_time on admin_log(universe_id, created_at desc);
commit;
```

## 附录 D · 双库准备、授权与迁移命令（2、4、5）

### D1. 运维准备

现场已迁移至 factory-vue-storage 项目的 factory-vue-db-1，宿主机 /opt/factory-vue/database/data 绑定容器 /var/lib/postgresql/data。旧容器已停止，旧卷 factory-postgres_data 留存。不要在本机重跑原部署脚本或同时启动旧库。

由服务器负责人按[数据库部署说明](../../database/README.md)准备 PostgreSQL 17。本实例仅绑定服务器回环端口 15432，开发经 DataGrip 内置 SSH 隧道进入 test。Mac 侧动态端口随连接变化，JDBC 另需密码，不能依赖固定端口或复用已登录会话。无需重复部署。开发只接收 test 的建表凭据。禁止提交凭据或把连接口令放进命令行。两库共用一个集群，重启、资源耗尽和物理恢复会同时影响两库。破坏性演练使用隔离副本。

以下为后续有 psql 时的示例，当前 Mac 未采用。由运维在本机私有 libpq 服务配置中设置 factory_test_owner 和 factory_test_app 两个服务名，分别指向同一开发库的不同角色。下列命令依赖 2.3 已生成 SQL 文件。迁移脚本使用 owner，部署运行只使用 app；测试环境同样逐项替换角色和库名。不要直接把示例用于正式服。

```sh
set -eu
export PGSERVICE=factory_test_owner
test "$(psql -XAtc 'select current_database()')" = test
test "$(psql -XAtc 'select current_user')" = factory_test_owner
psql -X -v ON_ERROR_STOP=1 -f database/migrations/001_initial.sql
psql -X -v ON_ERROR_STOP=1 <<'SQL'
revoke all on schema factory from public;
grant usage on schema factory to factory_test_app;
grant select,insert,update,delete on factory.account, factory.account_session,
  factory.universe, factory.player, factory.player_save, factory.world_save,
  factory.market_order to factory_test_app;
grant select,insert on factory.market_trade, factory.admin_log to factory_test_app;
grant select,insert,update,delete on factory.save_backup to factory_test_app;
SQL
PGSERVICE=factory_test_app psql -X -v ON_ERROR_STOP=1 <<'SQL'
select current_database(),current_user,
  has_schema_privilege(current_user,'factory','CREATE') as can_create,
  has_table_privilege(current_user,'factory.player_save','UPDATE') as can_save,
  has_table_privilege(current_user,'factory.market_trade','DELETE') as can_delete_trade;
SQL
```

期望权限依次为 false、true、false。运行端 SQL 显式使用 factory 前缀。迁移和游戏进程使用独立的 pg 连接参数 PGHOST、PGPORT、PGDATABASE、PGUSER 和受保护的密码注入；不要假设 Node 驱动会读取 psql 的 PGSERVICE。远程连接按环境校验证书，容器内的 localhost 指向容器本身。

### D2. 开发需要交付的命令

**下列 db:* 命令尚不存在**。开发在 2.3、3.1、4.1～4.3 中实现后才可执行。使用仓库现有 Node 构建方式生成独立迁移入口；本地 pnpm 脚本与运行镜像调用同一份实现。镜像实际路径、挂载目录和调用方式写进交付说明。命令必须校验连接实际库名、UNIVERSE_ID、源清单哈希与目标模式版本，不接受空参数。仅成功时退出 0。

| 命令 | 实现约定 |
| --- | --- |
| db:check | 只读核对库名、角色、版本、10 张表、列类型、索引及权限，输出脱敏结果 |
| db:init | 仅显式初始化全新世界，库内已有世界或指定了迁移源时拒绝。迁移存档不运行此命令 |
| db:plan | 只读扫描源文件，先严格解析，再按现有存储边界校验内容。输出文件清单、SHA-256、版本、异常、各实体计数，不清理 save.txn |
| db:apply | 校验 plan 和所有源文件摘要，获取独占锁。按账号、会话、宇宙、角色、快照、订单、备份顺序导入。按源清单摘要在 admin_log 写入唯一成功记录，与导入同一事务提交 |
| db:verify | 只读回建并按附录 A 逐项对账，输出差异和退出码。禁止触发 tick、离线快进、重新分配坐标或更新保存时间 |

```sh
# 以下仅是实现后的本地调用示例，SOURCE 指向脱敏只读副本，REPORT 指向独立空目录
set -eu
: "${SOURCE:?}" "${REPORT:?}" "${UNIVERSE_ID:?}" "${PGDATABASE:?}"
test "$PGDATABASE" = test
test -f "$SOURCE/world.json"
test -d "$REPORT"
pnpm run db:check --expect-db test
pnpm run db:plan --source "$SOURCE" --universe "$UNIVERSE_ID" --report "$REPORT/plan.json"
pnpm run db:apply --source "$SOURCE" --plan "$REPORT/plan.json" --expect-db test
pnpm run db:verify --source "$SOURCE" --plan "$REPORT/plan.json" --expect-db test --report "$REPORT/diff.json"
```

发现 save.txn、文件缺失、重复 ID、源发生变化、内容包哈希不匹配或坐标密钥缺失时停止。不能直接拿 [loadWorld](../../server/persist.ts) 做预检，它可能跳过损坏分片并清理标记。保留原件，在额外副本上复核并重新生成清单。交付测试服版时改用明确的测试库白名单，正式版只允许变更单指定的目标，不移除防误连检查。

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

仅在一次性本地库中按以下用例验证约束。每个反例单独开启事务，捕获预期错误后 rollback，不能在同一已失败事务里继续。失败场景不要在真实测试服注入。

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

1. 先按 D1 为测试库授权。将已审核的新镜像、连接参数和独立工作数据目录写入测试部署配置。原版配置和源目录继续封存。迁移容器只读挂载恢复副本，报告写单独目录。确认数据库连接指向 test。
2. 依次运行已实现的 db:check、db:plan、db:apply、db:verify。应用前保存清单，应用后对账差异必须为零。未开放玩家写入前完成隔离恢复演练。
3. 仅在已确认部署配置引用新镜像时运行下列命令。检查健康端点后核对日志、主线版本、连接库、宇宙 ID 和单写锁，再做人工验收。服务启动可能已经推进世界，不能把健康检查当作绝对无写入。

```sh
: "${TEST_PORT:?}"
docker compose -p "$TEST_PROJECT" -f "$TEST_COMPOSE" up -d --no-deps noskyman
docker compose -p "$TEST_PROJECT" -f "$TEST_COMPOSE" ps
curl --fail --silent --show-error "http://127.0.0.1:$TEST_PORT/health"
```

### F3. 数据库备份与恢复演练

使用具有备份权限的测试库服务配置和另一个已经建好、完全空白的隔离演练库。以下只演练数据库，另需复制对应密钥、插件、内容包与备份文件，并将游戏实例指向演练库做离线核验。仅在同一时点可比较 4.3 全部结果。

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

**最终交接包**：实施分支与提交、字段映射、SQL 版本及摘要、部署配置样例、迁移工具用法、脱敏对账报告、验收结论、备份编号、恢复演练时长及未解决问题。真实凭据和备份仅由运维保管。
