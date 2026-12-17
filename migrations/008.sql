create table check_runs (
  id uuid primary key default gen_random_uuid(),
  created timestamptz not null default now(),
  matched int not null default 0,
  queued int not null default 0,
  disabled int not null default 0,
  retry_of uuid references check_runs on delete set null
);
create index check_runs_created on check_runs(created desc,id desc);
alter table jobs add column run_id uuid references check_runs on delete set null;
create index jobs_check_run on jobs(run_id,state) where run_id is not null;
