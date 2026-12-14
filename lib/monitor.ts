import { pool, tx, log, type DB } from "./db";
import type { Result } from "./network";
import type { Settings } from "./schema";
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
async function insert(c: DB, pid: string | null, r: Result, changed: boolean) {
  await c.query(
    "insert into tests(pid,ok,ip,changed,latency,tcp,tls,ttfb,total,http,dns,error,geo) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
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
    ],
  );
}
export async function recordDirect(r: Result) {
  return tx(async (c) => {
    const prev = (
      await c.query(
        "select ip from tests where pid is null and ok order by at desc limit 1",
      )
    ).rows[0]?.ip;
    await insert(c, null, r, !!prev && !!r.ip && prev !== r.ip);
  });
}
export async function record(
  c: DB,
  pid: string,
  revision: number,
  r: Result,
  s: Settings,
) {
  const p = (
    await c.query("select * from proxies where id=$1 for update", [pid])
  ).rows[0];
  if (!p || !p.enabled || p.revision !== revision) return false;
  let status = health(p.status, p.failures, r, s);
  if (status === "Healthy" && p.status === "Unstable") {
    const recent = (
      await c.query(
        "select ok from tests where pid=$1 order by at desc,id desc limit 4",
        [pid],
      )
    ).rows;
    if (
      recent.filter((x) => !x.ok).length >= 2 &&
      recent.some((x) => x.ok) &&
      !recent.slice(0, 2).every((x) => x.ok)
    )
      status = "Unstable";
  }
  const changed = !!p.ip && !!r.ip && p.ip !== r.ip;
  await insert(c, pid, r, changed);
  await c.query(
    `update proxies set status=$2,failures=case when $3 then 0 else failures+1 end,latency=case when $3 then $4::integer else null end,ip=coalesce($5,ip),tested=now(),success=case when $3 then now() else success end,failed=case when $3 then failed else now() end,due=now()+coalesce(minutes,$6)*interval '1 minute',country=coalesce($7,country),code=coalesce($8,code),city=coalesce($9,city),isp=coalesce($10,isp),asn=coalesce($11,asn) where id=$1`,
    [
      pid,
      status,
      r.ok,
      r.latency,
      r.ip,
      s.minutes,
      r.geo.country ?? (changed ? "" : null),
      r.geo.code ?? (changed ? "" : null),
      r.geo.city ?? (changed ? "" : null),
      r.geo.isp ?? (changed ? "" : null),
      r.geo.asn ?? (changed ? "" : null),
    ],
  );
  await log(
    c,
    "Proxy tested",
    p.name +
      " · " +
      (r.error || r.ip) +
      (r.geo.warning ? " · " + r.geo.warning : ""),
    pid,
    r.ok ? "OK" : "Failed",
  );
  if (changed)
    await log(c, "Exit IP changed", p.ip + " → " + r.ip, pid, "Notice");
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
