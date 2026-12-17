create table if not exists counters (
  id bigint generated always as identity primary key,
  target text not null unique,
  count bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
