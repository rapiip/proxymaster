import { randomInt } from "node:crypto";
import { tx, check, log } from "./db";
import { id, profile, settings, type Profile, type Settings } from "./schema";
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
                "select id from proxies where id=$1 and ($2::uuid is null or gid=$2)",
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
    const candidates: Candidate[] = (
      await c.query(
        `select id,name,weight,latency,host,port,protocol from inventory where enabled and (gid=$1 or $1::uuid is null) and (status='Healthy' or ($2 and not $5 and status='Unstable')) and failures<=$3 and (failed is null or failed<=now()-$4*interval '1 second') and (not $5 or (checks>=$6 and uptime>=$7)) order by created,id`,
        [
          p.gid,
          p.unstable,
          p.max,
          p.cooldown,
          p.reliable,
          s.reliableChecks,
          s.reliableUptime,
        ],
      )
    ).rows;
    const preview = b.preview === true,
      choices: Candidate[] = [];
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
    return { choices, backups, eligible: candidates.length };
  });
}
