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
