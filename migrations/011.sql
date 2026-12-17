-- Maintain the four lifetime counters used by inventory transactionally with
-- hourly. The time-series table remains the source for windowed analytics.
lock table proxies, hourly in share row exclusive mode;

create table proxy_rollups (
  pid uuid not null references proxies(id) on delete cascade,
  measurement_generation integer not null,
  checks bigint not null,
  passed bigint not null,
  latency_sum bigint not null,
  latency_n bigint not null,
  primary key(pid, measurement_generation)
);

insert into proxy_rollups
select pid, measurement_generation, sum(checks), sum(passed),
  sum(latency_sum), sum(latency_n)
from hourly group by pid, measurement_generation;

-- Transition tables keep bulk writes to one grouped delta per generation.
-- Ordered upserts also give concurrent writers a consistent lock order.
create function insert_proxy_rollups() returns trigger language plpgsql as $$
begin
  insert into proxy_rollups as r
  select pid, measurement_generation, sum(checks), sum(passed),
    sum(latency_sum), sum(latency_n)
  from new_hourly
  group by pid, measurement_generation
  order by pid, measurement_generation
  on conflict(pid, measurement_generation) do update set
    checks=r.checks+excluded.checks,
    passed=r.passed+excluded.passed,
    latency_sum=r.latency_sum+excluded.latency_sum,
    latency_n=r.latency_n+excluded.latency_n;
  return null;
end $$;

create function update_proxy_rollups() returns trigger language plpgsql as $$
begin
  insert into proxy_rollups as r
  select pid, measurement_generation, sum(checks), sum(passed),
    sum(latency_sum), sum(latency_n)
  from (
    select pid, measurement_generation, checks, passed, latency_sum, latency_n from new_hourly
    union all
    select pid, measurement_generation, -checks, -passed, -latency_sum, -latency_n from old_hourly
  ) delta
  group by pid, measurement_generation
  having sum(checks)<>0 or sum(passed)<>0 or sum(latency_sum)<>0 or sum(latency_n)<>0
  order by pid, measurement_generation
  on conflict(pid, measurement_generation) do update set
    checks=r.checks+excluded.checks,
    passed=r.passed+excluded.passed,
    latency_sum=r.latency_sum+excluded.latency_sum,
    latency_n=r.latency_n+excluded.latency_n;

  delete from proxy_rollups r using old_hourly o
  where r.pid=o.pid and r.measurement_generation=o.measurement_generation
    and r.checks=0 and r.passed=0 and r.latency_sum=0 and r.latency_n=0;
  return null;
end $$;

create function delete_proxy_rollups() returns trigger language plpgsql as $$
begin
  -- A proxy cascade may already have removed its summary. Only subtract
  -- from existing rows so that a cascade cannot recreate a deleted proxy.
  perform 1 from proxy_rollups r
  join (select distinct pid, measurement_generation from old_hourly) o
    on r.pid=o.pid and r.measurement_generation=o.measurement_generation
  order by r.pid, r.measurement_generation
  for update of r;

  update proxy_rollups r set
    checks=r.checks-d.checks,
    passed=r.passed-d.passed,
    latency_sum=r.latency_sum-d.latency_sum,
    latency_n=r.latency_n-d.latency_n
  from (
    select pid, measurement_generation, sum(checks) as checks, sum(passed) as passed,
      sum(latency_sum) as latency_sum, sum(latency_n) as latency_n
    from old_hourly group by pid, measurement_generation
  ) d
  where r.pid=d.pid and r.measurement_generation=d.measurement_generation;

  delete from proxy_rollups r using old_hourly o
  where r.pid=o.pid and r.measurement_generation=o.measurement_generation
    and r.checks=0 and r.passed=0 and r.latency_sum=0 and r.latency_n=0;
  return null;
end $$;

create function truncate_proxy_rollups() returns trigger language plpgsql as $$
begin
  delete from proxy_rollups;
  return null;
end $$;

create trigger hourly_rollup_insert after insert on hourly
referencing new table as new_hourly for each statement execute function insert_proxy_rollups();
create trigger hourly_rollup_update after update on hourly
referencing old table as old_hourly new table as new_hourly
for each statement execute function update_proxy_rollups();
create trigger hourly_rollup_delete after delete on hourly
referencing old table as old_hourly for each statement execute function delete_proxy_rollups();
create trigger hourly_rollup_truncate after truncate on hourly
for each statement execute function truncate_proxy_rollups();

create or replace view inventory as
select p.id,p.name,p.host,p.port,p.protocol,
  case when p.country<>'' or p.code<>'' then p.country else coalesce(p.observed_geo->>'country','') end as country,
  case when p.country<>'' or p.code<>'' then p.code else coalesce(p.observed_geo->>'code','') end as code,
  coalesce(nullif(p.city,''), p.observed_geo->>'city', '') as city,
  coalesce(nullif(p.isp,''), p.observed_geo->>'isp', '') as isp,
  coalesce(nullif(p.asn,''), p.observed_geo->>'asn', '') as asn,
  p.provider,p.kind,p.tags,p.gid,g.name as "group",p.notes,p.weight,p.enabled,
  p.monitor,p.minutes,p.status,p.failures,p.latency,p.ip,p.tested,p.success,p.failed,
  p.created,p.updated,p.secret is not null as authenticated,
  coalesce(h.checks,0)::bigint as checks,coalesce(h.passed,0)::bigint as passed,
  round(100.0*h.passed/nullif(h.checks,0),1) as uptime,
  round(h.latency_sum::numeric/nullif(h.latency_n,0))::int as avg_latency,
  p.measurement_generation,p.archived_at,p.observed_geo,p.observed_geo_at,
  jsonb_build_object('country',p.country,'code',p.code,'city',p.city,'isp',p.isp,'asn',p.asn) as manual_geo
from proxies p
left join groups g on g.id=p.gid
left join proxy_rollups h on h.pid=p.id and h.measurement_generation=p.measurement_generation;

create index jobs_terminal_retention on jobs(updated,id)
  where state in ('done','failed','cancelled','skipped');
create index incidents_recovered_retention on incidents(recovered_at,id)
  where recovered_at is not null;
