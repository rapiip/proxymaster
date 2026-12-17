-- Existing checks lack a connection identity. Retain them on generation zero.
-- A nonzero revision can include endpoint edits, so start those proxies on a
-- fresh generation rather than letting ambiguous history qualify them again.
alter table proxies
  add column measurement_generation integer not null default 0,
  add column archived_at timestamptz,
  add column archived_enabled boolean;

update proxies set measurement_generation=1,revision=revision+1,
  status='Unknown',failures=0,latency=null,ip=null,tested=null,success=null,failed=null,due=now()
where revision>0;

alter table tests add column measurement_generation integer not null default 0;
create index tests_generation_time on tests (pid,measurement_generation,at desc,id desc)
  where pid is not null;

alter table hourly add column measurement_generation integer not null default 0;
alter table hourly drop constraint hourly_pkey,
  add primary key(pid,measurement_generation,bucket);

create or replace function accumulate_measurement() returns trigger language plpgsql as $$
begin
  insert into hourly as h (
    pid,measurement_generation,bucket,checks,passed,latency_sum,latency_n,low,high,lastok,lastfail
  ) values (
    new.pid,new.measurement_generation,date_bin(interval '1 hour',new.at,'2000-01-01T00:00Z'),1,new.ok::int,
    case when new.ok then coalesce(new.latency,0) else 0 end,
    (new.ok and new.latency is not null)::int,
    case when new.ok then new.latency end,case when new.ok then new.latency end,
    case when new.ok then new.at end,case when not new.ok then new.at end
  ) on conflict(pid,measurement_generation,bucket) do update set
    checks=h.checks+1,passed=h.passed+excluded.passed,
    latency_sum=h.latency_sum+excluded.latency_sum,latency_n=h.latency_n+excluded.latency_n,
    low=least(h.low,excluded.low),high=greatest(h.high,excluded.high),
    lastok=greatest(h.lastok,excluded.lastok),lastfail=greatest(h.lastfail,excluded.lastfail);
  return new;
end $$;

create or replace view inventory as
select p.id,p.name,p.host,p.port,p.protocol,p.country,p.code,p.city,p.isp,p.asn,
  p.provider,p.kind,p.tags,p.gid,g.name as "group",p.notes,p.weight,p.enabled,
  p.monitor,p.minutes,p.status,p.failures,p.latency,p.ip,p.tested,p.success,p.failed,
  p.created,p.updated,p.secret is not null as authenticated,
  coalesce(h.checks,0)::bigint as checks,coalesce(h.passed,0)::bigint as passed,
  h.uptime,h.avg_latency,p.measurement_generation,p.archived_at
from proxies p
left join groups g on g.id=p.gid
left join lateral (
  select sum(checks)::bigint as checks,sum(passed)::bigint as passed,
    round(100.0*sum(passed)/nullif(sum(checks),0),1) as uptime,
    round(sum(latency_sum)/nullif(sum(latency_n),0))::int as avg_latency
  from hourly
  where pid=p.id and measurement_generation=p.measurement_generation
) h on true;
