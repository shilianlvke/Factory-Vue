-- test 业务结构初始化中的中文数据字典。整段作为一条语句执行，失败时全部回滚。
do $dictionary$
begin
  if current_database() <> 'test' or current_user <> 'factory_test_owner'
     or current_schema() <> 'factory' or current_setting('server_version_num')::int / 10000 <> 17 then
    raise exception '仅允许 PostgreSQL 17 的 test 建表账号初始化中文说明';
  end if;
  perform set_config('lock_timeout', '5s', true);
  perform pg_advisory_xact_lock(170017, 810);

  comment on table factory.account is '联机账号。不同宇宙共享登录身份和个人资料';
  comment on column factory.account.id is '账号唯一标识';
  comment on column factory.account.name is '指挥官名称';
  comment on column factory.account.email is '登录邮箱，未绑定时为空';
  comment on column factory.account.password_hash is '登录密码的哈希值，不保存明文';
  comment on column factory.account.password_salt is '密码哈希使用的随机盐';
  comment on column factory.account.region_binding is '发行区绑定及分配依据';
  comment on column factory.account.profile is '个人资料与展示设置';
  comment on column factory.account.templates is '账号保存的模板';
  comment on column factory.account.extra is '未拆列的账号扩展信息';
  comment on column factory.account.revision is '账号和会话共用的修订号，防止旧快照覆盖';

  comment on table factory.account_session is '账号当前会话。重新登录替换旧会话';
  comment on column factory.account_session.account_id is '所属账号，每个账号最多一条会话';
  comment on column factory.account_session.token_hash is '当前登录令牌的哈希值';
  comment on column factory.account_session.previous_hash is '上一次会话的令牌哈希值';
  comment on column factory.account_session.issued_ms is '签发时间，Unix 毫秒';
  comment on column factory.account_session.last_used_ms is '最近使用时间，Unix 毫秒';
  comment on column factory.account_session.expires_ms is '失效时间，Unix 毫秒';

  comment on table factory.universe is '宇宙基本设置。每个宇宙只允许一个游戏进程写入';
  comment on column factory.universe.id is '宇宙唯一标识，对应 UNIVERSE_ID';
  comment on column factory.universe.created_ms is '创建时间，Unix 毫秒';
  comment on column factory.universe.game_speed is '游戏时间相对现实时间的倍率';
  comment on column factory.universe.locale is '宇宙默认语言';
  comment on column factory.universe.address_prefix is '宇宙坐标地址前缀';

  comment on table factory.player is '账号在宇宙内的角色及落户信息';
  comment on column factory.player.universe_id is '所属宇宙标识';
  comment on column factory.player.account_id is '所属账号，同一宇宙内只能拥有一个角色';
  comment on column factory.player.player_id is '宇宙内的角色标识';
  comment on column factory.player.spawn is '出生记录，包含落户坐标和归属信息';
  comment on column factory.player.homeworld_planet_id is '母星标识，尚未完成落户时为空';

  comment on table factory.player_save is '角色的最新存档。与角色按宇宙和角色标识关联';
  comment on column factory.player_save.universe_id is '所属宇宙标识';
  comment on column factory.player_save.player_id is '所属角色标识';
  comment on column factory.player_save.state_version is '玩家存档格式版本';
  comment on column factory.player_save.revision is '玩家存档修订号，写入时校验';
  comment on column factory.player_save.saved_at is '最近一次保存时间';
  comment on column factory.player_save.payload is '玩家状态，含工厂、行星、曲速任务和交易回执，首次进入前可仅含待进入标记';

  comment on table factory.world_save is '宇宙共享状态的最新存档，不含单独存储的角色和订单';
  comment on column factory.world_save.universe_id is '所属宇宙，每个宇宙一份世界存档';
  comment on column factory.world_save.state_version is '世界存档格式版本';
  comment on column factory.world_save.revision is '世界修订号，防止旧状态覆盖新存档';
  comment on column factory.world_save.last_tick_ms is '最近一次模拟结算时间，Unix 毫秒';
  comment on column factory.world_save.next_match_s is '下一轮市场撮合时间，单位为游戏秒';
  comment on column factory.world_save.saved_at is '最近一次保存时间';
  comment on column factory.world_save.payload is '世界共享状态，含坐标注册表、邀请和公共事件等';

  comment on table factory.market_order is '全局市场当前挂单，按队列位置恢复撮合顺序';
  comment on column factory.market_order.universe_id is '所属宇宙标识';
  comment on column factory.market_order.order_id is '宇宙内的订单标识';
  comment on column factory.market_order.owner_id is '挂单角色标识';
  comment on column factory.market_order.side is '订单方向，buy 买入，sell 卖出';
  comment on column factory.market_order.material is '交易物资标识';
  comment on column factory.market_order.price is '每单位物资的挂单价，单位为星币';
  comment on column factory.market_order.amount is '尚未成交的物资数量';
  comment on column factory.market_order.created_s is '挂单时间，单位为游戏秒';
  comment on column factory.market_order.expires_s is '到期时间，单位为游戏秒';
  comment on column factory.market_order.escrow is '是否已托管资产，默认不预扣';
  comment on column factory.market_order.queue_no is '订单在队列中的位置，从零开始';

  comment on table factory.market_trade is '市场逐笔成交流水。运行账号只可读取和追加';
  comment on column factory.market_trade.universe_id is '成交所在宇宙';
  comment on column factory.market_trade.trade_id is '宇宙内唯一的成交编号';
  comment on column factory.market_trade.request_key is '交易请求或撮合事件的去重标识';
  comment on column factory.market_trade.fill_no is '同一请求内的成交序号，从零开始';
  comment on column factory.market_trade.kind is '交易类型，guild 公会交易，player 玩家撮合';
  comment on column factory.market_trade.buyer_id is '买方角色，公会买入时为空';
  comment on column factory.market_trade.seller_id is '卖方角色，公会卖出时为空';
  comment on column factory.market_trade.buy_order_id is '关联买单标识，无买单时为空';
  comment on column factory.market_trade.sell_order_id is '关联卖单标识，无卖单时为空';
  comment on column factory.market_trade.material is '成交物资标识';
  comment on column factory.market_trade.amount is '本笔成交数量';
  comment on column factory.market_trade.unit_price is '每单位成交价，单位为星币';
  comment on column factory.market_trade.gross is '未扣手续费的成交总额，单位为星币';
  comment on column factory.market_trade.fee is '本笔手续费，单位为星币';
  comment on column factory.market_trade.traded_s is '成交时间，单位为游戏秒';
  comment on column factory.market_trade.receipt is '成交回执，含成交编号及请求校验信息';

  comment on table factory.save_backup is '存档备份登记。备份正文保存在数据目录';
  comment on column factory.save_backup.id is '备份唯一标识';
  comment on column factory.save_backup.universe_id is '备份所属宇宙';
  comment on column factory.save_backup.player_id is '备份所属角色';
  comment on column factory.save_backup.state_version is '备份时的存档格式版本';
  comment on column factory.save_backup.object_path is '备份对象的存储路径';
  comment on column factory.save_backup.sha256 is '备份内容的 SHA-256 摘要，用于恢复前校验';
  comment on column factory.save_backup.created_at is '备份登记时间';
  comment on column factory.save_backup.verified_at is '最近一次校验通过时间，未校验时为空';

  comment on table factory.admin_log is '后台操作审计。运行账号只可读取和追加';
  comment on column factory.admin_log.id is '审计记录唯一标识';
  comment on column factory.admin_log.universe_id is '操作涉及的宇宙标识';
  comment on column factory.admin_log.actor_id is '操作人标识';
  comment on column factory.admin_log.action is '后台操作类型';
  comment on column factory.admin_log.target_id is '操作对象标识';
  comment on column factory.admin_log.reason is '执行原因';
  comment on column factory.admin_log.result is '操作结果';
  comment on column factory.admin_log.details is '审计补充信息，备份登记包含关联成交数和备份元数据';
  comment on column factory.admin_log.created_at is '审计记录创建时间';

  comment on index factory.idx_order_owner is '按宇宙和挂单角色查找未成交订单';
  comment on index factory.idx_trade_time is '按宇宙和成交时间查询市场流水';
  comment on index factory.idx_backup_lookup is '按宇宙和角色倒序查找存档备份';
  comment on index factory.idx_admin_time is '按宇宙和时间倒序查询后台审计记录';

  if exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'factory'::regnamespace and c.relkind in ('r','p')
      and (nullif(obj_description(c.oid, 'pg_class'), '') is null
        or nullif(col_description(c.oid, a.attnum), '') is null)
  ) then
    raise exception '存在缺少中文说明的表或字段';
  end if;
end
$dictionary$;
