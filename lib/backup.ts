import { z } from "zod";
import { check, log, open, seal, tx, Problem, verify, limit } from "./db";
import { settings } from "./schema";
import { trusted } from "./network";
const context = "configuration-backup-v1";
const tables = ["groups", "proxies", "profiles"] as const;
const rowId = z.uuid();
const nullableId = rowId.nullable();
const snapshot = z.object({
  groups: z.array(z.looseObject({ id: rowId, name: z.string() })),
  proxies: z.array(
    z.looseObject({
      id: rowId,
      name: z.string(),
      host: z.string(),
      port: z.number().int().min(1).max(65535),
      protocol: z.string(),
      identity: z.string(),
      gid: nullableId,
      enabled: z.boolean(),
      monitor: z.boolean(),
      archived_at: z.string().nullable().optional(),
      archived_enabled: z.boolean().nullable().optional(),
      measurement_generation: z.number().int().nonnegative().default(0),
      observed_geo: z.record(z.string(), z.string()).default({}),
    }),
  ),
  profiles: z.array(z.looseObject({ id: rowId, name: z.string(), gid: nullableId, sticky: nullableId, config: z.record(z.string(), z.unknown()) })),
  config: settings,
  secret: z.string().nullable(),
});
export async function configuration(
  action: string,
  b: Record<string, unknown>,
  hash: string,
) {
  await limit("backup-auth", 5, 60);
  check(
    await verify(z.string().max(256).parse(b.password), hash),
    "Administrator password required",
    403,
  );
  if (action === "backup") {
    const content = await tx(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const data: Record<string, unknown> = (
        await c.query("select config,secret from settings")
      ).rows[0];
      for (const table of tables) {
        const size = (
          await c.query(
            "select coalesce(sum(octet_length(row_to_json(t)::text)),0) n from " +
              table +
              " t",
          )
        ).rows[0].n;
        check(
          Number(size) < 5500000,
          "Use a full host backup for this inventory",
        );
        data[table] = (await c.query("select * from " + table)).rows;
      }
      const encrypted = seal(data, context);
      check(
        encrypted.length < 8000000,
        "Use a full host backup for this inventory",
      );
      await log(c, "Configuration backup created");
      return encrypted;
    });
    return new Response(content, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": 'attachment; filename="manager.mpm"',
        "Cache-Control": "no-store",
      },
    });
  }
  if (action === "restore") {
    check(b.confirm === "RESTORE", "Type RESTORE to replace configuration");
  }
  let data: z.infer<typeof snapshot>;
  try {
    data = snapshot.parse(open(z.string().max(8_000_000).parse(b.content), context));
    const groups = new Set(data.groups.map((group) => group.id));
    const proxies = new Set(data.proxies.map((proxy) => proxy.id));
    const unique = <T,>(items: T[], key: (item: T) => string) => new Set(items.map(key)).size === items.length;
    if (groups.size !== data.groups.length || !unique(data.groups, (group) => group.name) ||
      proxies.size !== data.proxies.length || !unique(data.proxies, (proxy) => proxy.identity) ||
      !unique(data.profiles, (profile) => profile.id) || !unique(data.profiles, (profile) => profile.name) ||
      data.proxies.some((proxy) => !!proxy.gid && !groups.has(proxy.gid) || !!proxy.archived_at && typeof proxy.archived_enabled !== "boolean") ||
      data.profiles.some((profile) => !!profile.gid && !groups.has(profile.gid) || !!profile.sticky && !proxies.has(profile.sticky))) {
      throw Error("Invalid backup relationships");
    }
  } catch {
    throw new Problem("Invalid backup or different encryption key");
  }
  trusted(data.config.url, "CHECK_URLS");
  if (data.config.provider !== "off") trusted(data.config.geo, "GEO_URLS");
  if (action === "restore-preview") {
    return tx(async (c) => {
      await c.query("set transaction isolation level repeatable read read only");
      const { rows: [current] } = await c.query(
        `select (select count(*)::int from groups) groups,
                (select count(*)::int from proxies) proxies,
                (select count(*)::int from profiles) profiles,
                (select count(*)::int from jobs where state in ('queued','running')) pending`,
      );
      return {
        format: 1,
        backup: { groups: data.groups.length, proxies: data.proxies.length, profiles: data.profiles.length },
        current,
      };
    });
  }
  return tx(async (c) => {
    await c.query(
      "lock table settings,proxies,groups,profiles,jobs,tests in exclusive mode",
    );
    check(
      !(
        await c.query(
          "select 1 from jobs where state in ('queued','running') limit 1",
        )
      ).rowCount,
      "Pause monitoring and finish or cancel jobs before restoring",
    );
    await c.query(
      "delete from profiles; delete from proxies; delete from groups; delete from jobs; delete from check_runs",
    );
    // Only authenticated snapshots made by this installation can reach this point.
    // Table names are fixed and data is passed as a bound JSON parameter.
    for (const table of tables)
      await c.query(
        "insert into " +
          table +
          " select * from json_populate_recordset(null::" +
          table +
          ",$1::json)",
        [JSON.stringify(data[table])],
      );
    await c.query(
      "update proxies set status='Unknown',ip=null,latency=null,failures=0,tested=null,success=null,failed=null,due=now(),revision=revision+1,observed_geo='{}',observed_geo_at=null",
    );
    await c.query("update settings set config=$1,secret=$2", [
      { ...data.config, monitor: false },
      data.secret,
    ]);
    await c.query("delete from sessions");
    await log(
      c,
      "Configuration restored",
      "Monitoring paused. Proxy history cleared.",
      null,
      "Notice",
    );
  });
}
