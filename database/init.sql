-- 仅在新集群首次启动时由官方镜像执行。重跑不覆盖已有角色或口令。
\set ON_ERROR_STOP on
\getenv test_owner_pwd TEST_OWNER_PASSWORD
\getenv test_app_pwd TEST_APP_PASSWORD
\getenv prod_owner_pwd PROD_OWNER_PASSWORD
\getenv prod_app_pwd PROD_APP_PASSWORD

select format('create role %I login password %L', username, pwd)
from (values
  ('factory_test_owner', :'test_owner_pwd'),
  ('factory_test_app', :'test_app_pwd'),
  ('factory_prod_owner', :'prod_owner_pwd'),
  ('factory_prod_app', :'prod_app_pwd')
) as accounts(username, pwd)
where not exists (select 1 from pg_roles where rolname = username)
\gexec

select format('create database %I', db)
from (values ('test'), ('prod')) as databases(db)
where not exists (select 1 from pg_database where datname = db)
\gexec

revoke all on database postgres, template1, test, prod from public;
grant connect on database test to factory_test_owner, factory_test_app;
grant connect on database prod to factory_prod_owner, factory_prod_app;

\connect test
revoke all on schema public from public;
create schema if not exists factory authorization factory_test_owner;
grant usage on schema factory to factory_test_app;
alter database test set search_path = factory;

\connect prod
revoke all on schema public from public;
create schema if not exists factory authorization factory_prod_owner;
grant usage on schema factory to factory_prod_app;
alter database prod set search_path = factory;
