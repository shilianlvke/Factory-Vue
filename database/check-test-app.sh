#!/bin/sh
# 在远程数据库主机上运行，沿用容器内的 test 运行凭据。
set -eu
docker exec -i factory-vue-db-1 sh -ec 'export PGPASSWORD="$TEST_APP_PASSWORD"; exec psql -Xw -h 127.0.0.1 -U factory_test_app -d test -v ON_ERROR_STOP=1' <<'SQL'
begin;
do $$
declare k text := 'check-' || gen_random_uuid();
begin
  if current_database() <> 'test' or current_user <> 'factory_test_app' or current_schema() <> 'factory' then
    raise exception '环境不符';
  end if;
  insert into factory.account(id,name) values (k,k);
  update factory.account set revision=1 where id=k;
  if not exists (select 1 from factory.account where id=k and revision=1) then
    raise exception '读写失败';
  end if;
  delete from factory.account where id=k;
  if not found then raise exception '删除失败'; end if;
  begin
    create table factory.app_permission_probe(id int);
    raise exception '运行账号不应能建表';
  exception when insufficient_privilege then
    raise notice 'test 运行账号读写通过，建表被拒绝';
  end;
end $$;
rollback;
SQL
