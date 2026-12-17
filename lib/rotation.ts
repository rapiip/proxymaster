import { randomInt } from "node:crypto";
import { tx, check, log } from "./db";
import { id, profile, settings, type Profile, type Settings } from "./schema";
import { maxAgeMinutesSql, reliabilityParams, reliabilitySql } from "./reliability";
type Candidate = {
  id: string;
  name: string;
  weight: number;
  latency: number | null;
};
export function choose(
  items: Candidate[],
  p: Profile,
  cursor: number,
  sticky: string | null,
  rand = randomInt,
) {
  check(
    items.length,
    "No eligible proxies. Check health, reliability, cooldown and group.",
  );
  const held = items.find((x) => x.id === sticky);
  if (p.sticky && held) return held;
  switch (p.strategy) {
    case "Round robin":
      return items[cursor % items.length];
    case "Failover":
      return items.find((x) => x.id === p.primary) || items[0];
    case "Lowest latency":
      return items.reduce((a, b) =>
        (a.latency ?? Infinity) <= (b.latency ?? Infinity) ? a : b,
      );
    case "Random":
      return items[rand(items.length)];
    case "Weighted random": {
      let n = rand(items.reduce((s, x) => s + x.weight, 0));
      return items.find((x) => (n -= x.weight) < 0)!;
    }
  }
}
export async function rotation(
  action: string,
  b: Record<string, unknown>,
  s: Settings = settings.parse({}),
) {
  return tx(async (c) => {
    if (action === "profiles")
      return (await c.query("select * from profiles order by name")).rows;
    const pid = id.optional().parse(b.id);
    if (action === "profile") {
      if (b.remove) {
        await c.query("delete from profiles where id=$1", [id.parse(pid)]);
      } else {
        const p = profile.parse(b);
        const normalized = p.reliable ? { ...p, unstable: false } : p;
        if (normalized.primary)
          check(
            (
              await c.query(
                "select id from proxies where id=$1 and archived_at is null and ($2::uuid is null or gid=$2)",
                [normalized.primary, normalized.gid],
              )
            ).rowCount,
            "Primary must belong to the selected pool",
          );
        if (pid)
          await c.query(
            "update profiles set name=$1,gid=$2,config=$3,cursor=0,sticky=null where id=$4",
            [normalized.name, normalized.gid, normalized, pid],
          );
        else
          await c.query(
            "insert into profiles(name,gid,config) values($1,$2,$3)",
            [normalized.name, normalized.gid, normalized],
          );
      }
      await log(c, "Rotation profile changed");
      return;
    }
    const r = (
      await c.query("select * from profiles where id=$1 for update", [
        id.parse(pid),
      ])
    ).rows[0];
    check(r, "Profile missing");
    const p = profile.parse(r.config);
    const maxAge = `least(${maxAgeMinutesSql("$10", "i.")},nullif($6::int,0))`;
    const { candidates, excluded }: { candidates: Candidate[]; excluded: Record<string, number> } = (
      await c.query(
        `with pool as (
          select i.id,i.name,i.weight,i.latency,i.host,i.port,i.protocol,i.created,i.success,i.tested,
            case
              when not i.enabled then 'disabled'
              when i.tested is null then 'untested'
              when i.tested<statement_timestamp()-${maxAge}*interval '1 minute'
                or ($5 and i.success<statement_timestamp()-${maxAge}*interval '1 minute') then 'stale'
              when not (i.status='Healthy' or ($2 and not $5 and i.status='Unstable')) then 'health'
              when i.failures>$3 then 'failures'
              when i.failed>now()-$4*interval '1 second' then 'cooldown'
              when $5 and ${reliabilitySql(6, "i.")}<>'Verified' then 'reliability'
            end as exclusion
          from inventory i where i.archived_at is null and (i.gid=$1 or $1::uuid is null)
        )
        select coalesce((select jsonb_agg(to_jsonb(p)-'exclusion'-'created' order by created,id)
          from pool p where exclusion is null),'[]'::jsonb) candidates,
          coalesce((select jsonb_object_agg(exclusion,n) from
            (select exclusion,count(*)::int n from pool where exclusion is not null group by exclusion) x),'{}'::jsonb) excluded`,
        [
          p.gid,
          p.unstable,
          p.max,
          p.cooldown,
          p.reliable,
          p.maxAgeMinutes,
          ...reliabilityParams(s),
        ],
      )
    ).rows[0];
    const preview = b.preview === true,
      choices: Candidate[] = [];
    if (!candidates.length) {
      if (preview) return { choices, backups: [], eligible: 0, excluded };
      check(
        false,
        Object.keys(excluded).length === 1 && excluded.stale
          ? "No eligible proxies. Run fresh checks for this pool."
          : "No eligible proxies. Preview the pool to see why candidates were excluded.",
      );
    }
    let sticky = b.release ? null : r.sticky;
    for (let i = 0; i < (preview ? 5 : 1); i++) {
      const x = choose(candidates, p, r.cursor + i, sticky);
      choices.push(x);
      sticky = x.id;
    }
    const remaining = candidates.slice(),
      backups: Candidate[] = [];
    let current = choices[0];
    while (backups.length < p.retries && remaining.length > 1) {
      remaining.splice(remaining.indexOf(current), 1);
      current = choose(remaining, p, r.cursor % remaining.length, null);
      backups.push(current);
    }
    if (!preview) {
      await c.query(
        "update profiles set cursor=(cursor+1)%2147483647,sticky=$2 where id=$1",
        [pid, p.sticky ? sticky : null],
      );
      await log(c, "Proxy selected", p.name, choices[0].id);
    }
    return { choices, backups, eligible: candidates.length, excluded };
  });
}
