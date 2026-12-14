-- Measurements are append-only. A proxy deletion cascades to both raw and
-- hourly data. Keep missing timings out of their respective denominators.
create table hourly (
  pid uuid references proxies on delete cascade,
  bucket timestamptz,
  checks bigint not null, passed bigint not null,
  latency_sum bigint not null, latency_n bigint not null,
  low integer, high integer,
  lastok timestamptz, lastfail timestamptz,
  primary key(pid,bucket)
);
create index hourly_time on hourly(bucket);
create index jobs_display on jobs ((state in ('queued','running')) desc,created desc);
create index tests_direct_time on tests(at desc,id desc) where pid is null;
create index tests_display on tests(at desc,id desc);

lock table tests in share row exclusive mode;
insert into hourly
select pid,date_bin(interval '1 hour',at,'2000-01-01T00:00Z'),count(*),count(*) filter(where ok),
       coalesce(sum(latency) filter(where ok),0),count(latency) filter(where ok),
       min(latency) filter(where ok),max(latency) filter(where ok),
       max(at) filter(where ok),max(at) filter(where not ok)
from tests where pid is not null group by 1,2;

create function accumulate_measurement() returns trigger language plpgsql as $$
begin
  insert into hourly as h values (
    new.pid,date_bin(interval '1 hour',new.at,'2000-01-01T00:00Z'),1,new.ok::int,
    case when new.ok then coalesce(new.latency,0) else 0 end,
    (new.ok and new.latency is not null)::int,
    case when new.ok then new.latency end,case when new.ok then new.latency end,
    case when new.ok then new.at end,case when not new.ok then new.at end
  ) on conflict(pid,bucket) do update set
    checks=h.checks+1,passed=h.passed+excluded.passed,
    latency_sum=h.latency_sum+excluded.latency_sum,latency_n=h.latency_n+excluded.latency_n,
    low=least(h.low,excluded.low),high=greatest(h.high,excluded.high),
    lastok=greatest(h.lastok,excluded.lastok),lastfail=greatest(h.lastfail,excluded.lastfail);
  return new;
end $$;
create trigger measurement_insert after insert on tests
for each row when (new.pid is not null) execute function accumulate_measurement();
