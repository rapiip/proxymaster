import { configuration } from "./backup";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  pool,
  tx,
  check,
  Problem,
  open,
  seal,
  log,
  limit,
  verify,
  hash,
} from "./db";
import { bulk, id, ids, name, proxy, settings, type Settings } from "./schema";
import { save, preview, where, renderExport, exportOptions } from "./inventory";
import { detail, overview, page, system } from "./read";
import { intel, trusted, probe } from "./network";
import { rotation } from "./rotation";
import { recordDirect } from "./monitor";
export async function dispatch(
  action: string,
  b: Record<string, unknown>,
  s: Settings,
  user: { name: string; hash: string; secret: string | null },
  token: string,
) {
  // The encrypted key and provider URL must come from the same settings snapshot.
  const providerKey = () =>
    s.provider !== "off" && user.secret
      ? open<string>(user.secret, "provider")
      : "";
  switch (action) {
    case "password": {
      await limit("password:" + user.name, 5, 60);
      const { password, next } = z
        .object({
          password: z.string().max(256),
          next: z.string().min(12).max(256),
        })
        .parse(b);
      check(
        await verify(password, user.hash),
        "Incorrect current password",
        403,
      );
      check(password !== next, "Choose a different password");
      const replacement = await hash(next);
      return tx(async (c) => {
        const r = await c.query(
          "update users set hash=$1 where name=$2 and hash=$3 and exists (select 1 from sessions where token=$4 and uid=users.id and expires>now()) returning id",
          [replacement, user.name, user.hash, token],
        );
        check(r.rowCount, "Sign in required", 401);
        await c.query("delete from sessions where uid=$1", [r.rows[0].id]);
        await log(c, "Administrator password changed", user.name);
      });
    }
    case "backup":
    case "restore":
      return configuration(action, b, user.hash);
    case "system":
      return { ...(await system(s)), user: user.name, settings: s };
    case "overview":
      return overview(s);
    case "inventory":
    case "history":
    case "events":
      return page(action, b, s);
    case "detail":
      return detail(b.id, s);
    case "save":
      return tx(async (c) => ({
        id: await save(
          c,
          proxy.parse(b.proxy),
          id.optional().parse(b.id),
          id.optional().parse(b.copy),
        ),
      }));
    case "bulk":
      return tx(async (c) => {
        const selected = ids.min(1).parse(b.ids),
          remove = b.remove === true,
          patch = bulk.parse(b.patch || {}),
          keys = Object.keys(patch);
        check(remove || keys.length, "Choose fields to change");
        const probeImpact = keys.some((k) =>
          ["enabled", "monitor", "minutes"].includes(k),
        );
        const result = remove
          ? await c.query("delete from proxies where id=any($1) returning id", [
              selected,
            ])
          : await c.query(
              "update proxies set updated=now()" +
                (probeImpact ? ",revision=revision+1,due=now()" : "") +
                "," +
                keys.map((k, i) => k + "=$" + (i + 2)).join(",") +
                " where id=any($1) returning id",
              [selected, ...Object.values(patch)],
            );
        await c.query(
          "insert into events(event,pid,result,details) select $1,x,'OK',$2 from unnest($3::uuid[]) x",
          [
            remove ? "Proxy deleted" : "Proxy updated",
            keys.join(", "),
            result.rows.map((x) => x.id),
          ],
        );
        return { affected: result.rowCount };
      });
    case "group":
      return tx(async (c) => {
        const gid = id.optional().parse(b.id),
          remove = b.remove === true;
        check(!remove || gid, "Choose group");
        const n = remove ? "" : name.parse(b.name);
        if (remove) await c.query("delete from groups where id=$1", [gid]);
        else if (gid)
          await c.query("update groups set name=$1 where id=$2", [n, gid]);
        else await c.query("insert into groups(name) values($1)", [n]);
        await log(
          c,
          "Group " + (remove ? "deleted" : gid ? "updated" : "created"),
          n || gid!,
        );
      });
    case "preview":
      return preview(pool, z.string().parse(b.raw));
    case "import": {
      const raw = z.string().min(1).parse(b.raw),
        gid = id.nullable().parse(b.gid ?? null),
        jid = randomUUID();
      await pool.query(
        "insert into jobs(id,kind,payload) values($1,'Import',$2)",
        [jid, seal({ raw, gid }, jid)],
      );
      return { id: jid };
    }
    case "test": {
      const f = where(b.filter, s);
      check(b.all === true || f.values.length > 0, "Choose proxies");
      const r = await pool.query(
        "insert into jobs(kind,pid) select 'Test',id from inventory where enabled and " +
          f.sql +
          " on conflict do nothing",
        f.values,
      );
      return { queued: r.rowCount };
    }
    case "promote": {
      const gid = id.optional().parse(b.gid),
        groupName = gid ? "" : name.parse(b.name);
      const rawFilter =
        b.filter && typeof b.filter === "object"
          ? { ...(b.filter as Record<string, unknown>) }
          : {};
      delete rawFilter.reliability;
      const f = where({ ...rawFilter, reliability: "Verified" }, s);
      return tx(async (c) => {
        let target: { id: string; name: string } | undefined;
        if (gid) {
          target = (
            await c.query("select id,name from groups where id=$1", [gid])
          ).rows[0];
          check(target, "Group missing", 404);
        } else {
          const created = await c.query(
            "insert into groups(name) values($1) on conflict(name) do nothing returning id,name",
            [groupName],
          );
          if (created.rowCount) {
            target = created.rows[0];
            await log(c, "Group created", groupName);
          } else {
            target = (
              await c.query("select id,name from groups where name=$1", [
                groupName,
              ])
            ).rows[0];
          }
          check(target, "Group missing", 404);
        }
        const matched = (
          await c.query("select id from inventory where " + f.sql, f.values)
        ).rows.map((r) => r.id as string);
        check(
          matched.length > 0,
          "No verified proxies match the current criteria yet",
        );
        const updated = await c.query(
          "update proxies set gid=$1,updated=now() where id=any($2::uuid[]) and gid is distinct from $1 returning id",
          [target.id, matched],
        );
        await log(
          c,
          "Verified proxies saved",
          target.name +
            " · " +
            (updated.rowCount ?? 0) +
            " moved · " +
            matched.length +
            " verified",
        );
        return {
          gid: target.id,
          name: target.name,
          moved: updated.rowCount ?? 0,
          total: matched.length,
        };
      });
    }
    case "cleanup": {
      const mode = z
        .enum(["disable_unreliable", "delete_offline"])
        .parse(b.mode);
      const rawFilter =
        b.filter && typeof b.filter === "object"
          ? { ...(b.filter as Record<string, unknown>) }
          : {};
      delete rawFilter.reliability;
      delete rawFilter.status;
      delete rawFilter.enabled;
      const f =
        mode === "disable_unreliable"
          ? where(
              { ...rawFilter, reliability: "Unreliable", enabled: true },
              s,
            )
          : where({ ...rawFilter, status: "Offline" }, s);
      return tx(async (c) => {
        const matched = (
          await c.query("select id from inventory where " + f.sql, f.values)
        ).rows.map((r) => r.id as string);
        if (!matched.length) return { affected: 0 };
        const res =
          mode === "disable_unreliable"
            ? await c.query(
                "update proxies set enabled=false,updated=now(),revision=revision+1 where id=any($1::uuid[]) and enabled returning id",
                [matched],
              )
            : await c.query(
                "delete from proxies where id=any($1::uuid[]) returning id",
                [matched],
              );
        const affected = res.rowCount ?? 0;
        if (affected > 0)
          await log(
            c,
            mode === "disable_unreliable"
              ? "Unreliable proxies disabled"
              : "Offline proxies deleted",
            affected + " proxies",
            null,
            mode === "delete_offline" ? "Notice" : "OK",
          );
        return { affected };
      });
    }
    case "cancel":
      return tx(async (c) => {
        const r = await c.query(
          "update jobs set state='cancelled',payload=null,updated=now(),lease=null where (id=$1 or $2) and state in ('queued','running') returning pid,kind",
          [b.all === true ? null : id.parse(b.id), b.all === true],
        );
        await c.query(
          "update proxies set due=now()+coalesce(minutes,$1)*interval '1 minute' where id=any($2)",
          [
            s.minutes,
            r.rows.filter((x) => x.kind === "Monitor").map((x) => x.pid),
          ],
        );
        await log(c, "Jobs cancelled", String(r.rowCount));
        return { cancelled: r.rowCount };
      });
    case "direct": {
      await limit(token + "direct", 12, 60);
      const r = await probe(s, providerKey(), AbortSignal.timeout(100000));
      await recordDirect(r);
      return r;
    }
    case "lookup":
      await limit(token + "lookup", 30, 60);
      check(s.provider !== "off", "Enable an IP provider in Settings");
      return intel(
        z.string().parse(b.ip),
        s,
        providerKey(),
        AbortSignal.timeout(20000),
        true,
      );
    case "export": {
      const options = exportOptions.parse(b);
      if (options.mode === "include") {
        await limit("export-auth", 6, 60);
        check(
          b.confirm === true &&
            (await verify(z.string().max(256).parse(b.password), user.hash)),
          "Confirm with your administrator password",
          403,
        );
      }
      const f = where(b.filter, s),
        r = await pool.query(
          "select name,protocol,host,port,provider,country,code,kind,identity,secret from proxies where id in (select id from inventory where " +
            f.sql +
            ") order by name,id limit 50001",
          f.values,
        );
      check(
        r.rows.length && r.rows.length <= 50000,
        "Select between 1 and 50,000 proxies",
      );
      const content = renderExport(r.rows, options);
      await log(
        pool,
        "Proxies exported",
        r.rows.length + " · " + options.format + " · " + options.mode,
      );
      return new Response(content, {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition":
            'attachment; filename="proxies.' + options.format + '"',
          "Cache-Control": "private, no-store",
        },
      });
    }
    case "settings":
      return tx(async (c) => {
        const v = settings.parse(b.settings);
        trusted(v.url, "CHECK_URLS");
        if (v.provider !== "off") trusted(v.geo, "GEO_URLS");
        const k = z.string().max(512).optional().parse(b.key);
        const previous = settings.parse(
          (await c.query("select config from settings for update")).rows[0]
            .config,
        );
        await c.query(
          "update settings set config=$1,secret=case when $2 then $3 else secret end",
          [
            v,
            !!k || b.clear === true || previous.geo !== v.geo,
            k ? seal(k, "provider") : null,
          ],
        );
        if (v.minutes !== previous.minutes)
          await c.query("update proxies set due=now() where minutes is null");
        await log(c, "Settings changed");
      });
    case "profiles":
    case "profile":
    case "select":
      return rotation(action, b, s);
    default:
      throw new Problem("Unknown action", 404);
  }
}
