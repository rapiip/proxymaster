import { pool } from "./db";
import { escapeLike, where } from "./inventory";
import { id, ids, list, settings, type Settings } from "./schema";
import {
  reliabilities,
  reliabilityOrderSql,
  reliabilitySql,
} from "./reliability";
import { z } from "zod";
const rows = async (sql: string, args: unknown[] = []) =>
  (await pool.query(sql, args)).rows;
export const groups = (s: Settings = settings.parse({})) =>
  rows(
    `select g.id,g.name,count(i.id)::int total,count(*) filter(where i.status='Healthy')::int healthy,count(*) filter(where i.status='Offline')::int offline,count(*) filter(where i.status='Unstable')::int unstable,count(*) filter(where i.status='Unknown')::int unknown,count(*) filter(where i.id is not null and i.enabled and i.status='Healthy' and i.checks>=$1 and i.uptime>=$2)::int verified,round(100.0*sum(i.passed)/nullif(sum(i.checks),0),1) uptime,round(avg(i.latency)) latency from groups g left join inventory i on i.gid=g.id group by g.id order by g.name`,
    [s.reliableChecks, s.reliableUptime],
  );
export async function system(s: Settings = settings.parse({})) {
  const [state, gs, jobs, active, alerts, imports] = await Promise.all([
    rows(
      "select coalesce(heartbeat>now()-interval '30 seconds',false) online,secret is not null keyed,heartbeat from settings",
    ),
    groups(s),
    rows(
      // Match the jobs_display expression index in migration 003.
      "select j.id,j.kind,j.pid,p.name as proxy_name,j.state,j.summary,j.attempt,j.created,j.updated from jobs j left join proxies p on p.id=j.pid order by (j.state in ('queued','running')) desc,j.created desc limit 60",
    ),
    rows(
      "select count(*)::int n from jobs where state in ('queued','running')",
    ),
    rows(
      "select e.*,p.name as proxy_name from events e left join proxies p on p.id=e.pid where e.result!='OK' order by e.at desc,e.id desc limit 12",
    ),
    rows(
      "select id,kind,pid,state,summary,attempt,created,updated from jobs where kind='Import' order by created desc limit 60",
    ),
  ]);
  return {
    ...state[0],
    groups: gs,
    jobs,
    activeJobs: Number(active[0]?.n ?? 0),
    alerts,
    imports,
    urls: list("CHECK_URLS"),
    geoUrls: list("GEO_URLS"),
    loginLimit: Number(process.env.LOGIN_LIMIT || 8),
  };
}
export async function overview(s: Settings = settings.parse({})) {
  const tierExpr = reliabilitySql("$1", "$2", "$3");
  const [stats, health, reliability, countries, recent, events, trend, metrics] =
    await Promise.all([
      rows(
        `select count(*)::int total,count(*) filter(where enabled)::int active,count(*) filter(where not enabled)::int inactive,count(*) filter(where status='Offline')::int failed,count(*) filter(where status='Unknown')::int unknown,count(distinct nullif(coalesce(nullif(code,''),country),''))::int countries,max(success) success,max(tested) tested,count(*) filter(where enabled and monitor)::int monitored from proxies`,
      ),
      rows("select status,count(*)::int n from proxies group by status"),
      rows(
        `select ${tierExpr} as tier,count(*)::int n from inventory group by 1`,
        [s.reliableChecks, s.reliableUptime, s.watchUptime],
      ),
      rows(
        "select country,code,count(*)::int n from proxies group by country,code order by n desc",
      ),
      rows(
        `select *,${tierExpr} as reliability from inventory order by created desc limit 6`,
        [s.reliableChecks, s.reliableUptime, s.watchUptime],
      ),
      rows("select * from events order by at desc limit 7"),
      historyTrend([]),
      aggregate([]),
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
async function aggregate(p: string[]) {
  return (
    await rows(
      `select coalesce(sum(checks),0)::bigint checks,
       round(100*sum(passed)/nullif(sum(checks),0),1) uptime,
       round(100*sum(checks-passed)/nullif(sum(checks),0),1) failure,
       round(sum(latency_sum)/nullif(sum(latency_n),0)) latency,
       min(low) min,max(high) max,max(lastok) lastok,max(lastfail) lastfail
       from hourly where cardinality($1::uuid[])=0 or pid=any($1)`,
      [p],
    )
  )[0];
}
const historyTrend = (p: string[], hours = 24) =>
  rows(
    `select date_bin(case when $2::int<=24 then interval '1 hour' else interval '1 day' end,bucket,'2000-01-01T00:00Z') at,
       round(sum(latency_sum)/nullif(sum(latency_n),0))::int latency,sum(checks)::bigint checks
       from hourly where bucket>=date_bin(interval '1 hour',now(),'2000-01-01T00:00Z')-($2::int-1)*interval '1 hour'
       and (cardinality($1::uuid[])=0 or pid=any($1)) group by 1 order by 1`,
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
    const tierExpr = reliabilitySql(
      "$" + (n + 1),
      "$" + (n + 2),
      "$" + (n + 3),
    );
    selectCols = "*," + tierExpr + " as reliability";
    queryValues = [...values, s.reliableChecks, s.reliableUptime, s.watchUptime];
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
    const baseTier = reliabilitySql(
      "$" + (bn + 1),
      "$" + (bn + 2),
      "$" + (bn + 3),
    );
    extras = async () => {
      const [facets, tierRows] = await Promise.all([
        rows(
          "select array_agg(distinct country) countries,array_agg(distinct provider) providers from proxies",
        ),
        rows(
          `select ${baseTier} as tier,count(*)::int n from inventory where ${base.sql} group by 1`,
          [...base.values, s.reliableChecks, s.reliableUptime, s.watchUptime],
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
      "(select t.*,p.name from tests t left join proxies p on p.id=t.pid) h";
    order = historySorts.includes(sort) ? sort : "at";
    const p = ids.parse(b.ids || []);
    sql = b.direct
      ? "pid is null"
      : "pid is not null and (cardinality($1::uuid[])=0 or pid=any($1))";
    if (b.changedOnly === true) sql += " and changed";
    values = b.direct ? [] : [p];
    queryValues = values;
    const hours = z.number().int().min(1).max(720).default(24).parse(b.hours);
    extras = async () => {
      if (b.direct) return { stats: {}, trend: [], comparison: [] };
      const [stats, trend, comparison] = await Promise.all([
        aggregate(p),
        historyTrend(p, hours),
        p.length > 1
          ? rows(
              `select p.id,p.name,count(t.id)::int checks,round(100*avg(t.ok::int),1) uptime,round(avg(t.latency) filter(where t.ok)) latency,round(avg(t.ttfb) filter(where t.ok)) ttfb,round(avg(t.total) filter(where t.ok)) total from proxies p left join tests t on t.pid=p.id where p.id=any($1) group by p.id order by latency nulls last`,
              [p],
            )
          : [],
      ]);
      return { stats, trend, comparison };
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
  return { ...extra, items, count: count[0].n };
}
export async function detail(value: unknown, s: Settings = settings.parse({})) {
  const pid = id.parse(value),
    tierExpr = reliabilitySql("$2", "$3", "$4"),
    [item, stats, latest, recent] = await Promise.all([
      rows(`select *,${tierExpr} as reliability from inventory where id=$1`, [
        pid,
        s.reliableChecks,
        s.reliableUptime,
        s.watchUptime,
      ]),
      aggregate([pid]),
      rows(
        "select * from tests where pid=$1 order by at desc,id desc limit 1",
        [pid],
      ),
      rows(
        "select id,at,ok,latency,error from tests where pid=$1 order by at desc,id desc limit 12",
        [pid],
      ),
    ]);
  return { item: item[0], stats, latest: latest[0], recent };
}
