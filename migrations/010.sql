create table incidents (
  id uuid primary key default gen_random_uuid(),
  pid uuid not null references proxies on delete cascade,
  measurement_generation integer not null,
  opened_at timestamptz not null default now(),
  last_failure_at timestamptz not null default now(),
  failures integer not null default 1,
  last_error text,
  recovered_at timestamptz,
  acknowledged_at timestamptz,
  snoozed_until timestamptz
);
create unique index incidents_open on incidents(pid,measurement_generation) where recovered_at is null;
create index incidents_last_failure on incidents(last_failure_at desc,id desc);
