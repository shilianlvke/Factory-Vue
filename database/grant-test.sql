-- 仅由 test 建表账号在迁移完成后执行，重复授权不改变已有数据。
do $guard$
begin
  if current_database() <> 'test' or current_user <> 'factory_test_owner' then
    raise exception '仅限 test 建表账号';
  end if;
end
$guard$;
revoke all on schema factory from public;
grant usage on schema factory to factory_test_app;
grant select, insert, update, delete on factory.account, factory.account_session,
  factory.universe, factory.player, factory.player_save, factory.world_save,
  factory.market_order, factory.save_backup to factory_test_app;
grant select, insert on factory.market_trade, factory.admin_log to factory_test_app;
