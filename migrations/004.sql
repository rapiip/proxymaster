-- Expose per-proxy check totals, uptime percentage, and average latency on
-- inventory by joining hourly measurement rollups (indexed by PK (pid, bucket)).
create or replace view inventory as
select
  p.id,
  p.name,
  p.host,
  p.port,
  p.protocol,
  p.country,
  p.code,
  p.city,
  p.isp,
  p.asn,
  p.provider,
  p.kind,
  p.tags,
  p.gid,
  g.name as "group",
  p.notes,
  p.weight,
  p.enabled,
  p.monitor,
  p.minutes,
  p.status,
  p.failures,
  p.latency,
  p.ip,
  p.tested,
  p.success,
  p.failed,
  p.created,
  p.updated,
  p.secret is not null as authenticated,
  coalesce(h.checks, 0)::bigint as checks,
  coalesce(h.passed, 0)::bigint as passed,
  h.uptime,
  h.avg_latency
from proxies p
left join groups g on g.id = p.gid
left join (
  select
    pid,
    sum(checks)::bigint as checks,
    sum(passed)::bigint as passed,
    round(100.0 * sum(passed) / nullif(sum(checks), 0), 1) as uptime,
    round(sum(latency_sum) / nullif(sum(latency_n), 0))::int as avg_latency
  from hourly
  group by pid
) h on h.pid = p.id;
