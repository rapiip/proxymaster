alter table proxies add constraint proxy_archive_state check (
  (archived_at is null and archived_enabled is null) or
  (archived_at is not null and archived_enabled is not null and not enabled)
);
create index proxies_archive on proxies(archived_at desc, id) where archived_at is not null;
create index jobs_proxy on jobs(pid);

create table cleanup_plans (
  id uuid primary key default gen_random_uuid(),
  session_token text not null references sessions(token) on delete cascade,
  mode text not null check (mode in ('archive_offline', 'disable_unreliable', 'delete_offline')),
  filter jsonb not null,
  candidates uuid[] not null,
  revisions integer[] not null,
  expires timestamptz not null default now() + interval '5 minutes',
  check (cardinality(candidates) > 0 and cardinality(candidates) = cardinality(revisions))
);
create index cleanup_plans_session on cleanup_plans(session_token);
create index cleanup_plans_expiry on cleanup_plans(expires);
