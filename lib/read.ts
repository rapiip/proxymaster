import { pool } from "./db";
import { incidentCount } from "./incidents";
import { escapeLike, filters, where } from "./inventory";
import { canonicalIp } from "./ip";
import { id, ids, list, settings, type Settings } from "./schema";
import {
  reliabilities,
  reliabilityColumns,
  reliabilityOrderSql,
  reliabilityParams,
  reliabilitySql,
} from "./reliability";
import { z } from "zod";
const rows = async (sql: string, args: unknown[] = []) =>
  (await pool.query(sql, args)).rows;
export const groups = (s: Settings = settings.parse({})) =>
  rows(
    `select g.id,g.name,count(i.id)::int total,count(*) filter(where i.status='Healthy')::int healthy,count(*) filter(where i.status='Offline')::int offline,count(*) filter(where i.status='Unstable')::int unstable,count(*) filter(where i.status='Unknown')::int unknown,count(*) filter(where ${reliabilitySql(0, "i.")}='Verified')::int verified,round(100.0*sum(i.passed)/nullif(sum(i.checks),0),1) uptime,round(avg(i.latency)) latency from groups g left join inventory i on i.gid=g.id and i.archived_at is null group by g.id order by g.name`,
    reliabilityParams(s),
  );
export async function system(s: Settings = settings.parse({}), lightweight = false) {
  const [state, gs, jobs, active, alerts, imports, unreadIncidents, maintenance] = await Promise.all([
    rows(
      "select coalesce(heartbeat>now()-interval '30 seconds',false) online,secret is not null keyed,heartbeat from settings",
    ),
    lightweight ? Promise.resolve(null) : groups(s),
    rows(
      // Match the jobs_display expression index in migration 003.
      "select j.id,j.kind,j.pid,p.name as proxy_name,j.state,j.summary,j.attempt,j.created,j.updated from jobs j left join proxies p on p.id=j.pid order by (j.state in ('queued','running')) desc,j.created desc limit 60",
    ),
    rows(
      "select count(*)::int n,min(created) oldest from jobs where state in ('queued','running')",
    ),
    lightweight ? Promise.resolve(null) : rows(
      "select e.*,p.name as proxy_name from events e left join proxies p on p.id=e.pid where e.result!='OK' order by e.at desc,e.id desc limit 12",
    ),
    rows(
      `select j.*, exists(select 1 from import_issues i where i.jid=j.id) report_available,
        exists(select 1 from import_members m join proxies p on p.id=m.pid
          where m.jid=j.id and p.archived_at is null) check_available
        from (select id,kind,pid,state,summary,attempt,created,updated from jobs
          where kind='Import' order by created desc,id desc limit 60) j
        order by j.created desc,j.id desc`,
    ),
    incidentCount(),
    lightweight ? Promise.resolve(null) : rows(
      `with oldest as (
         select least((select min(at) from tests),(select min(at) from events),
           (select min(updated) from jobs where state in ('done','failed','cancelled','skipped')),
           (select min(recovered_at) from incidents where recovered_at is not null)) as raw,
           (select min(bucket) from hourly) as hourly
       ) select (select count(*)::int from proxies where $1 and enabled and monitor
         and archived_at is null and due<now()-interval '1 minute') overdue,
         raw as oldest_raw,hourly as oldest_hourly,
         coalesce($2>0 and raw<now()-$2*interval '1 day',false) raw_pending,
         coalesce($3>0 and hourly<date_trunc('hour',now()-$3*interval '1 day'),false) hourly_pending
       from oldest`,
      [s.monitor,s.retentionDays,s.aggregateRetentionDays],
    ),
  ]);
  return {
    ...state[0],
    ...(gs && { groups: gs }),
    jobs,
    activeJobs: Number(active[0]?.n ?? 0),
    oldestActiveJob: active[0]?.oldest ?? null,
    unreadIncidents,
    ...(maintenance && { maintenance: maintenance[0] }),
    ...(alerts && { alerts }),
    imports,
    urls: list("CHECK_URLS"),
    geoUrls: list("GEO_URLS"),
    loginLimit: Number(process.env.LOGIN_LIMIT || 8),
  };
}
export async function overview(s: Settings = settings.parse({})) {
  const tierExpr = reliabilitySql();
  const [stats, health, reliability, countries, recent, events, trend, metrics] =
    await Promise.all([
      rows(
        `select count(*)::int total,count(*) filter(where enabled)::int active,count(*) filter(where not enabled)::int inactive,count(*) filter(where status='Offline')::int failed,count(*) filter(where status='Unknown')::int unknown,count(distinct nullif(coalesce(nullif(code,''),country),''))::int countries,max(success) success,max(tested) tested,count(*) filter(where enabled and monitor)::int monitored from inventory where archived_at is null`,
      ),
      rows("select status,count(*)::int n from proxies where archived_at is null group by status"),
      rows(
        `select ${tierExpr} as tier,count(*)::int n from inventory where archived_at is null group by 1`,
        reliabilityParams(s),
      ),
      rows(
        "select country,code,count(*)::int n from inventory where archived_at is null group by country,code order by n desc",
      ),
      rows(
        `select *,${reliabilityColumns()} from inventory where archived_at is null order by created desc limit 6`,
        reliabilityParams(s),
      ),
      rows("select * from events order by at desc limit 7"),
      historyTrend(null),
      aggregate(null),
    ]);
  const verified =
    reliability.find((x) => x.tier === "Verified")?.n ?? 0;
  return {
    stats: { ...stats[0], ...metrics, verified },
    health,
    reliability,
    countries,
    recent,
    events,
    trend,
  };
}
const windowStart = (hours: string) =>
  `date_bin(interval '1 hour',now(),'2000-01-01T00:00Z')-(${hours}::int-1)*interval '1 hour'`;

const scopedProxy = (pid: string, archivedAt: string) =>
  `(($1::uuid[] is null and ${archivedAt} is null) or ${pid}=any($1))`;

async function aggregate(p: string[] | null, hours: number | null = null) {
  return (
    await rows(
      `select coalesce(sum(checks),0)::bigint checks,
       round(100.0*sum(passed)/nullif(sum(checks),0),1) uptime,
       round(100.0*sum(checks-passed)/nullif(sum(checks),0),1) failure,
       round(sum(latency_sum)/nullif(sum(latency_n),0)) latency,
       min(low) min,max(high) max,max(lastok) lastok,max(lastfail) lastfail,
       min(bucket) first_bucket
       from hourly h join proxies p on p.id=h.pid and p.measurement_generation=h.measurement_generation
       where ${scopedProxy("pid", "p.archived_at")}
         and ($2::int is null or bucket>=${windowStart("$2")})`,
      [p, hours],
    )
  )[0];
}
const historyTrend = (p: string[] | null, hours = 24) =>
  rows(
    `with bounds as (
       select ${windowStart("$2")} as start_at,
         case when $2::int<=24 then interval '1 hour' else interval '1 day' end as width
     ), sampled as (
       select date_bin(width,bucket,'2000-01-01T00:00Z') at,
         round(sum(latency_sum)/nullif(sum(latency_n),0))::int latency,
         sum(checks)::bigint checks,sum(passed)::bigint passed
       from hourly h join proxies p on p.id=h.pid and p.measurement_generation=h.measurement_generation
       cross join bounds where bucket>=start_at
         and ${scopedProxy("pid", "p.archived_at")} group by 1
     ) select slot.at,sampled.latency,coalesce(sampled.checks,0) checks,coalesce(sampled.passed,0) passed
       from bounds cross join lateral generate_series(date_bin(width,start_at,'2000-01-01T00:00Z'),
         date_bin(width,now(),'2000-01-01T00:00Z'),width) slot(at)
       left join sampled on sampled.at=slot.at order by slot.at`,
    [p, hours],
  );
const inventorySorts = [
  "name",
  "host",
  "port",
  "protocol",
  "status",
  "reliability",
  "uptime",
  "checks",
  "latency",
  "avg_latency",
  "created",
  "country",
  "provider",
  "tested",
  "ip",
  "kind",
  "enabled",
];
const historySorts = [
  "name",
  "ip",
  "latency",
  "tcp",
  "tls",
  "ttfb",
  "total",
  "http",
  "ok",
];
const sorts = [...new Set([...inventorySorts, ...historySorts, "at", "event", "result"])];
export async function page(
  action: string,
  b: Record<string, unknown>,
  s: Settings = settings.parse({}),
) {
  const offset = z
      .number()
      .int()
      .min(0)
      .max(100000000)
      .default(0)
      .parse(b.offset),
    size = z.number().int().min(1).max(100).default(25).parse(b.size);
  const sort =
      typeof b.sort === "string" && sorts.includes(b.sort) ? b.sort : "",
    dir = b.asc ? " asc" : " desc";
  let source = "",
    selectCols = "*",
    sql = "true",
    values: unknown[] = [],
    queryValues: unknown[] = [],
    order = "",
    extras: () => Promise<Record<string, unknown>> = async () => ({});
  if (action === "inventory") {
    source = "inventory";
    ({ sql, values } = where(b.filter, s));
    const n = values.length;
    const tierExpr = reliabilitySql(n);
    selectCols = "*," + reliabilityColumns(n);
    queryValues = [...values, ...reliabilityParams(s)];
    order =
      sort === "reliability"
        ? reliabilityOrderSql(tierExpr)
        : inventorySorts.includes(sort)
          ? sort
          : "created";
    const rawFilter =
      b.filter && typeof b.filter === "object"
        ? { ...(b.filter as Record<string, unknown>) }
        : {};
    delete rawFilter.reliability;
    const base = where(rawFilter, s);
    const bn = base.values.length;
    const baseTier = reliabilitySql(bn);
    extras = async () => {
      const [facets, tierRows] = await Promise.all([
        rows(
          "select array_agg(distinct country) countries,array_agg(distinct provider) providers from inventory where archived_at is null",
        ),
        rows(
          `select ${baseTier} as tier,count(*)::int n from inventory where ${base.sql} group by 1`,
          [...base.values, ...reliabilityParams(s)],
        ),
      ]);
      const tiers: Record<string, number> = Object.fromEntries(
        reliabilities.map((k) => [k, 0]),
      );
      let total = 0;
      for (const r of tierRows) {
        tiers[String(r.tier)] = Number(r.n);
        total += Number(r.n);
      }
      tiers.total = total;
      return { ...facets[0], tiers };
    };
  } else if (action === "events") {
    source =
      "(select e.*,p.name as proxy_name from events e left join proxies p on p.id=e.pid) ev";
    order = ["event", "result"].includes(sort) ? sort : "at";
    if (b.q) {
      const q = z.string().max(250).parse(b.q);
      sql =
        "concat_ws(' ',event,details,pid,proxy_name,result) ilike '%'||$1||'%' escape '!'";
      values.push(escapeLike(q));
    }
    if (b.result) {
      values.push(z.string().parse(b.result));
      sql += " and result=$" + values.length;
    }
    queryValues = values;
  } else {
    source =
      "(select t.*,p.name,t.measurement_generation=p.measurement_generation as is_current,p.archived_at from tests t left join proxies p on p.id=t.pid) h";
    order = historySorts.includes(sort) ? sort : "at";
    const selected = ids.parse(b.ids || []);
    let p: string[] | null = selected.length ? selected : null;
    if (!b.direct && b.filter !== undefined) {
      const f = where(filters.parse(b.filter), s);
      const condition = selected.length ? ` and id=any($${f.values.length+1}::uuid[])` : "";
      const result = await rows(`select array(select id from inventory where ${f.sql}${condition}) as ids`,
        selected.length ? [...f.values, selected] : f.values);
      p = result[0].ids;
    }
    sql = b.direct
      ? "pid is null"
      : "pid is not null and " + scopedProxy("pid", "archived_at");
    if (b.changedOnly === true) sql += " and changed";
    values = b.direct ? [] : [p];
    queryValues = values;
    const hours = z.number().int().min(1).max(720).default(24).parse(b.hours);
    extras = async () => {
      if (b.direct) return { stats: {}, trend: [], comparison: [] };
      const [stats, trend, comparison] = await Promise.all([
        aggregate(p, hours),
        historyTrend(p, hours),
        p && p.length > 1 && b.filter === undefined
          ? rows(
              `select p.id,p.name,count(t.id)::int checks,round(100*avg(t.ok::int),1) uptime,
                round(avg(t.latency) filter(where t.ok)) latency,round(avg(t.ttfb) filter(where t.ok)) ttfb,
                round(avg(t.total) filter(where t.ok)) total,
                count(t.latency) filter(where t.ok)::int latency_samples,
                round((percentile_cont(.5) within group(order by t.latency) filter(where t.ok))::numeric)::int p50,
                round((percentile_cont(.95) within group(order by t.latency) filter(where t.ok))::numeric)::int p95
               from proxies p left join tests t on t.pid=p.id and t.measurement_generation=p.measurement_generation
                 and t.at>=${windowStart("$2")} where p.id=any($1) group by p.id order by latency nulls last`,
              [p, hours],
            )
          : [],
      ]);
      return { stats, trend, comparison, hours };
    };
  }
  const [items, count, extra] = await Promise.all([
    rows(
      "select " +
        selectCols +
        " from " +
        source +
        " where " +
        sql +
        " order by " +
        order +
        dir +
        " nulls last,id desc limit " +
        size +
        " offset " +
        offset,
      queryValues,
    ),
    rows("select count(*)::int n from " + source + " where " + sql, values),
    extras(),
  ]);
  return {
    ...extra,
    items: action === "inventory" ? items.map((item) => ({ ...item, ip: canonicalIp(item.ip) })) : items,
    count: count[0].n,
  };
}
export async function detail(value: unknown, s: Settings = settings.parse({})) {
  const pid = id.parse(value),
    [item, stats, latest, recent, previous] = await Promise.all([
      rows(`select *,${reliabilityColumns(1)} from inventory where id=$1`, [pid, ...reliabilityParams(s)]),
      aggregate([pid]),
      rows(
        "select t.* from tests t join proxies p on p.id=t.pid and p.measurement_generation=t.measurement_generation where t.pid=$1 order by t.at desc,t.id desc limit 1",
        [pid],
      ),
      rows(
        "select t.id,t.at,t.ok,t.latency,t.error,t.measurement_generation from tests t join proxies p on p.id=t.pid and p.measurement_generation=t.measurement_generation where t.pid=$1 order by t.at desc,t.id desc limit 12",
        [pid],
      ),
      rows(
        "select t.id,t.at,t.ok,t.latency,t.error,t.measurement_generation from tests t join proxies p on p.id=t.pid and p.measurement_generation<>t.measurement_generation where t.pid=$1 order by t.at desc,t.id desc limit 12",
        [pid],
      ),
    ]);
  return { item: item[0], stats, latest: latest[0], recent, previous };
}
