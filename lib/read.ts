import { pool } from "./db";
import { escapeLike, where } from "./inventory";
import { id, ids, list } from "./schema";
import { z } from "zod";
const rows = async (sql: string, args: unknown[] = []) =>
  (await pool.query(sql, args)).rows;
export const groups = () =>
  rows(
    `select g.id,g.name,count(p.id)::int total,count(*) filter(where status='Healthy')::int healthy,count(*) filter(where status='Offline')::int offline,count(*) filter(where status='Unstable')::int unstable,count(*) filter(where status='Unknown')::int unknown,round(avg(latency)) latency from groups g left join proxies p on gid=g.id group by g.id order by g.name`,
  );
export async function system() {
  const [state, gs, jobs, alerts, imports] = await Promise.all([
    rows(
      "select coalesce(heartbeat>now()-interval '30 seconds',false) online,secret is not null keyed,heartbeat from settings",
    ),
    groups(),
    rows(
      // Match the jobs_display expression index in migration 003.
      "select id,kind,pid,state,summary,attempt,created,updated from jobs order by (state in ('queued','running')) desc,created desc limit 60",
    ),
    rows(
      "select * from events where result!='OK' order by at desc,id desc limit 12",
    ),
    rows(
      "select id,kind,pid,state,summary,attempt,created,updated from jobs where kind='Import' order by created desc limit 60",
    ),
  ]);
  return {
    ...state[0],
    groups: gs,
    jobs,
    alerts,
    imports,
    urls: list("CHECK_URLS"),
    geoUrls: list("GEO_URLS"),
    loginLimit: Number(process.env.LOGIN_LIMIT || 8),
  };
}
export async function overview() {
  const [stats, health, countries, recent, events, trend, metrics] =
    await Promise.all([
      rows(
        `select count(*)::int total,count(*) filter(where enabled)::int active,count(*) filter(where not enabled)::int inactive,count(*) filter(where status='Offline')::int failed,count(*) filter(where status='Unknown')::int unknown,count(distinct nullif(coalesce(nullif(code,''),country),''))::int countries,max(success) success,max(tested) tested,count(*) filter(where enabled and monitor)::int monitored from proxies`,
      ),
      rows("select status,count(*)::int n from proxies group by status"),
      rows(
        "select country,code,count(*)::int n from proxies group by country,code order by n desc",
      ),
      rows("select * from inventory order by created desc limit 6"),
      rows("select * from events order by at desc limit 7"),
      historyTrend([]),
      aggregate([]),
    ]);
  return {
    stats: { ...stats[0], ...metrics },
    health,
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
const sorts = [
  "name",
  "host",
  "port",
  "protocol",
  "status",
  "latency",
  "created",
  "country",
  "provider",
  "tested",
  "ip",
  "kind",
  "enabled",
  "at",
  "tcp",
  "tls",
  "ttfb",
  "total",
  "http",
  "ok",
  "event",
  "result",
];
export async function page(action: string, b: Record<string, unknown>) {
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
    sql = "true",
    values: unknown[] = [],
    order = "",
    extras: () => Promise<Record<string, unknown>> = async () => ({});
  if (action === "inventory") {
    source = "inventory";
    ({ sql, values } = where(b.filter));
    order = sorts.slice(0, 13).includes(sort) ? sort : "created";
    extras = async () =>
      (
        await rows(
          "select array_agg(distinct country) countries,array_agg(distinct provider) providers from proxies",
        )
      )[0];
  } else if (action === "events") {
    source = "events";
    order = ["event", "result"].includes(sort) ? sort : "at";
    if (b.q) {
      const q = z.string().max(250).parse(b.q);
      sql =
        "concat_ws(' ',event,details,pid,result) ilike '%'||$1||'%' escape '!'";
      values.push(escapeLike(q));
    }
    if (b.result) {
      values.push(z.string().parse(b.result));
      sql += " and result=$" + values.length;
    }
  } else {
    source =
      "(select t.*,p.name from tests t left join proxies p on p.id=t.pid) h";
    order = [
      "name",
      "ip",
      "latency",
      "tcp",
      "tls",
      "ttfb",
      "total",
      "http",
      "ok",
    ].includes(sort)
      ? sort
      : "at";
    const p = ids.parse(b.ids || []);
    sql = b.direct
      ? "pid is null"
      : "pid is not null and (cardinality($1::uuid[])=0 or pid=any($1))";
    values = b.direct ? [] : [p];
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
      "select * from " +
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
      values,
    ),
    rows("select count(*)::int n from " + source + " where " + sql, values),
    extras(),
  ]);
  return { ...extra, items, count: count[0].n };
}
export async function detail(value: unknown) {
  const pid = id.parse(value),
    [item, stats, latest] = await Promise.all([
      rows("select * from inventory where id=$1", [pid]),
      aggregate([pid]),
      rows(
        "select * from tests where pid=$1 order by at desc,id desc limit 1",
        [pid],
      ),
    ]);
  return { item: item[0], stats, latest: latest[0] };
}
