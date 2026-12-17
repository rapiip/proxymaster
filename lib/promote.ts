import { z } from "zod";
import { check, digest, log, open, Problem, seal, tx, type DB } from "./db";
import { filters, where } from "./inventory";
import { reliabilityParams, reliabilitySql } from "./reliability";
import { id, name, settings, type Settings } from "./schema";

const request = z.strictObject({
  scope: z.enum(["filtered", "all"]),
  filter: filters.optional(),
  gid: id.optional(),
  name: name.optional(),
  preview: z.boolean().optional(),
  token: z.string().max(500).optional(),
});
const reviewed = z.object({ hash: z.string(), expires: z.number() });
const maxCandidates = 50000;

type Request = z.infer<typeof request>;
type Destination = { id: string | null; name: string };
type Proxy = { id: string; gid: string | null; group: string | null; measurement_generation: number };

async function destination(c: DB, input: Request): Promise<Destination | null> {
  const lock = input.preview ? "" : " for key share";
  if (input.gid) {
    const { rows } = await c.query<Destination>("select id,name from groups where id=$1" + lock, [input.gid]);
    check(rows[0], "Group missing", 404);
    return rows[0];
  }
  if (!input.name) return null;
  const { rows } = await c.query<Destination>("select id,name from groups where name=$1" + lock, [input.name]);
  return rows[0] ?? { id: null, name: input.name };
}

async function eligible(c: DB, input: Request, config: Settings, ids?: string[]) {
  const filter = where(input.filter, config);
  const args: unknown[] = [...filter.values, ...reliabilityParams(config)];
  const criteria = `${filter.sql} and ${reliabilitySql(filter.values.length)}='Verified'`;
  if (ids) args.push(ids);
  const { rows } = await c.query<Proxy>(
    `select id,gid,"group",measurement_generation from inventory where ${criteria}
       ${ids ? `and id=any($${args.length}::uuid[])` : ""}
       order by id limit ${maxCandidates + 1}`,
    args,
  );
  check(rows.length <= maxCandidates, "Narrow the filters to review up to 50,000 proxies at a time");
  return rows;
}

async function impact(c: DB, matched: Proxy[], target: Destination | null) {
  const moving = matched.filter((proxy) => !target?.id || proxy.gid !== target.id);
  const groups = new Map<string | null, { gid: string | null; name: string | null; count: number }>();
  for (const proxy of moving) {
    const group = groups.get(proxy.gid) ?? { gid: proxy.gid, name: proxy.group, count: 0 };
    group.count++;
    groups.set(proxy.gid, group);
  }
  const sources = [...groups.values()];
  const groupIds = [moving.length ? target?.id : null, ...groups.keys()].filter(Boolean);
  const { rows: profiles } = await c.query<{ id: string; name: string; gid: string; primary_affected: boolean }>(
    "select id,name,gid,coalesce(config->>'primary'=any($2::text[]),false) primary_affected from profiles where gid=any($1::uuid[]) order by id",
    [groupIds, moving.map((proxy) => proxy.id)],
  );
  return { sources, profiles, moving: moving.length, total: matched.length };
}

export async function promote(body: unknown, session: string) {
  const input = request.parse(body);
  check(input.scope === "all" ? input.filter === undefined : input.filter,
    "Provide the current filters or select all proxies explicitly");
  check(!(input.gid && input.name), "Choose a destination group");
  const context = "promote-preview:" + session;
  const expired = "The reviewed selection changed or expired. Preview the move again.";
  let expected: string | undefined;
  if (!input.preview) {
    check(input.gid || input.name, "Choose a destination group");
    check(input.token, expired, 409);
    const proof = (() => {
      try {
        return reviewed.parse(open(input.token!, context));
      } catch {
        return null;
      }
    })();
    check(proof && proof.expires >= Date.now(), expired, 409);
    expected = proof.hash;
  }

  return tx(async (c) => {
    if (input.preview) await c.query("set transaction isolation level repeatable read read only");
    else {
      // Use one consistent view of group/rotation impact and fail safely if a
      // worker or another operator changed a reviewed proxy while we acquire its lock.
      await c.query("set transaction isolation level serializable");
      const active = await c.query(
        "select token from sessions where token=$1 and expires>clock_timestamp() for key share",
        [session],
      );
      check(active.rowCount, "Sign in required", 401);
    }
    const config = settings.parse((await c.query(
      "select config from settings where id=1",
    )).rows[0]?.config);
    check(input.scope === "all" || where(input.filter, config).values.length > 0,
      "Provide the current filters or select all proxies explicitly");
    const target = await destination(c, input);
    let matched = await eligible(c, input, config);
    if (!input.preview && matched.length) {
      const proxyIds = matched.map((proxy) => proxy.id);
      await c.query("select id from proxies where id=any($1::uuid[]) order by id for update", [proxyIds]);
      matched = await eligible(c, input, config, proxyIds);
    }
    const summary = await impact(c, matched, target);
    const hash = digest(JSON.stringify([
      input.scope, input.filter, target, reliabilityParams(config), matched, summary.profiles,
    ]));
    if (input.preview) return {
      ...summary,
      destination: target,
      token: seal({ hash, expires: Date.now() + 5 * 60000 }, context),
    };

    check(expected === hash, expired, 409);
    check(matched.length, "No verified proxies match the current criteria yet");
    check(target, "Choose a destination group");
    if (!target.id) {
      const { rows } = await c.query<{ id: string }>(
        "insert into groups(name) values($1) returning id", [target.name],
      );
      target.id = rows[0].id;
      await log(c, "Group created", target.name);
    }
    const updated = await c.query(
      "update proxies set gid=$1,updated=now() where id=any($2::uuid[]) and gid is distinct from $1",
      [target.id, matched.map((proxy) => proxy.id)],
    );
    const moved = updated.rowCount ?? 0;
    if (moved) await log(c, "Verified proxies moved", `${target.name} · ${moved} moved`);
    return { gid: target.id, name: target.name, moved, total: summary.total };
  }).catch((error: unknown) => {
    if (["40001", "40P01", "23505"].includes(String((error as { code?: string })?.code)))
      throw new Problem(expired, 409);
    throw error;
  });
}
