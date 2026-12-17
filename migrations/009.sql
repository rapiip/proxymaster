alter table proxies
  add column observed_geo jsonb not null default '{}'::jsonb,
  add column observed_geo_at timestamptz;

-- Legacy fingerprints use the original spelling and bind encrypted credentials.
-- Index equivalent older destinations without changing their stored identity.
create function proxy_ipv6_address(value text) returns inet language plpgsql immutable strict as $$
begin
  if strpos(value,':')=0 or strpos(value,'%')>0 then return null; end if;
  return value::inet;
exception when invalid_text_representation then
  return null;
end $$;
create index proxies_ipv6_endpoint on proxies(protocol,port,proxy_ipv6_address(host))
  where strpos(host,':')>0;

-- Preserve editable installation metadata. Existing probe data also remains
-- available separately wherever its observation still belongs to this exit IP.
update proxies p set observed_geo=g.geo,observed_geo_at=g.at
from (
  select distinct on (p.id) p.id,t.geo-'warning' as geo,t.at
  from proxies p join tests t on t.pid=p.id and t.measurement_generation=p.measurement_generation
  where t.ok and t.ip=p.ip and t.geo-'warning'<>'{}'::jsonb
  order by p.id,t.at desc,t.id desc
) g where p.id=g.id;

alter table settings add column geo_revision bigint not null default 0;
create function advance_geo_revision() returns trigger language plpgsql as $$
begin
  if old.secret is distinct from new.secret or
    old.config->'provider' is distinct from new.config->'provider' or
    old.config->'geo' is distinct from new.config->'geo' then
    new.geo_revision=old.geo_revision+1;
  end if;
  return new;
end $$;
create trigger settings_geo_revision before update of config,secret on settings
  for each row execute function advance_geo_revision();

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
  h.uptime,h.avg_latency,p.measurement_generation,p.archived_at,
  p.observed_geo,p.observed_geo_at,
  jsonb_build_object('country',p.country,'code',p.code,'city',p.city,'isp',p.isp,'asn',p.asn) as manual_geo
from proxies p
left join groups g on g.id=p.gid
left join lateral (
  select sum(checks)::bigint as checks,sum(passed)::bigint as passed,
    round(100.0 * sum(passed) / nullif(sum(checks),0),1) as uptime,
    round(sum(latency_sum) / nullif(sum(latency_n),0))::int as avg_latency
  from hourly where pid=p.id and measurement_generation=p.measurement_generation
) h on true;
