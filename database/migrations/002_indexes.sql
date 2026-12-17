set local search_path = factory, pg_catalog;
create index if not exists idx_order_owner on market_order(universe_id, owner_id);
create index if not exists idx_trade_time on market_trade(universe_id, traded_s);
create index if not exists idx_backup_lookup on save_backup(universe_id, player_id, created_at desc);
create index if not exists idx_admin_time on admin_log(universe_id, created_at desc);
