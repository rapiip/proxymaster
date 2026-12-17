import { pool, tx, log, type DB } from "./db";
import { trackIncident } from "./incidents";
import type { Result } from "./network";
import type { Settings } from "./schema";
import { canonicalIp } from "./ip";
export function health(
  prev: string,
  failures: number,
  r: Pick<Result, "ok" | "latency">,
  s: Settings,
) {
  if (!s.recover && prev === "Offline") return "Offline";
  if (!r.ok) return failures + 1 >= s.threshold ? "Offline" : "Unstable";
  return (r.latency ?? 0) > s.slow ? "Unstable" : "Healthy";
}
async function insert(
  c: DB,
  pid: string | null,
  r: Result,
  changed: boolean,
  generation = 0,
) {
  const result = await c.query<{ at: Date }>(
    "insert into tests(pid,ok,ip,changed,latency,tcp,tls,ttfb,total,http,dns,error,geo,measurement_generation,at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,clock_timestamp()) returning at",
    [
      pid,
      r.ok,
      r.ip,
      changed,
      r.latency,
      r.tcp,
      r.tls,
      r.ttfb,
      r.total,
      r.http,
      r.dns,
      r.error,
      r.geo,
      generation,
    ],
  );
  return result.rows[0].at;
}
export async function recordDirect(r: Result) {
  return tx(async (c) => {
    await c.query("select pg_advisory_xact_lock(980340)");
    const prev = (
      await c.query(
        "select ip from tests where pid is null and ok order by at desc,id desc limit 1",
      )
    ).rows[0]?.ip;
    const oldIp = canonicalIp(prev),
      ip = canonicalIp(r.ip);
    return insert(c, null, { ...r, ip }, Boolean(oldIp && ip && oldIp !== ip));
  });
}
export async function record(
  c: DB,
  pid: string,
  revision: number,
  r: Result,
  s: Settings,
  geoRevision?: string,
) {
  const p = (
    await c.query("select * from proxies where id=$1 for update", [pid])
  ).rows[0];
  if (!p || !p.enabled || p.archived_at || p.revision !== revision)
    return false;
  let status = health(p.status, p.failures, r, s);
  if (status === "Healthy" && p.status === "Unstable") {
    const recent = (
      await c.query(
        "select ok from tests where pid=$1 and measurement_generation=$2 order by at desc,id desc limit 4",
        [pid, p.measurement_generation],
      )
    ).rows;
    if (
      recent.filter((x) => !x.ok).length >= 2 &&
      recent.some((x) => x.ok) &&
      !recent.slice(0, 2).every((x) => x.ok)
    )
      status = "Unstable";
  }
  const previousIp = canonicalIp(p.ip),
    ip = canonicalIp(r.ip);
  const changed = Boolean(previousIp && ip && previousIp !== ip);
  const { warning, observed_at: observedAt, ...location } = r.geo;
  const observation =
    r.ok && ip && s.provider !== "off" && Object.keys(location).length
      ? { ...location, source: s.provider }
      : null;
  await insert(c, pid, { ...r, ip }, changed, p.measurement_generation);
  await c.query(
    `with observation as (
       select $7::jsonb geo where $7::jsonb is not null and
         ($8::bigint is null or $8::bigint=(select geo_revision from settings where id=1))
     )
     update proxies set status=$2,failures=case when $3 then 0 else failures+1 end,
       latency=case when $3 then $4::integer else null end,ip=coalesce($5,ip),tested=now(),
       success=case when $3 then now() else success end,failed=case when $3 then failed else now() end,
       due=now()+coalesce(minutes,$6)*interval '1 minute',
       observed_geo=coalesce((select geo from observation),case when $9 then '{}'::jsonb else observed_geo end),
       observed_geo_at=case when exists(select 1 from observation) then coalesce($10::timestamptz,now()) when $9 then null else observed_geo_at end
     where id=$1`,
    [
      pid,
      status,
      r.ok,
      r.latency,
      ip,
      s.minutes,
      observation,
      geoRevision ?? null,
      changed,
      observedAt ?? null,
    ],
  );
  if (!r.ok || status === "Healthy") {
    await trackIncident(
      c,
      pid,
      p.measurement_generation,
      r.ok ? null : r.error || "Check failed",
    );
  }
  await log(
    c,
    "Proxy tested",
    p.name + " · " + (r.error || ip) + (warning ? " · " + warning : ""),
    pid,
    r.ok ? "OK" : "Failed",
  );
  if (changed)
    await log(c, "Exit IP changed", previousIp + " → " + ip, pid, "Notice");
  if (status !== p.status)
    await log(
      c,
      "Health changed",
      p.status + " → " + status,
      pid,
      status === "Healthy" ? "OK" : "Notice",
    );
  return true;
}
