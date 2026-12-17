import { configuration } from "./backup";
import { cleanup } from "./cleanup";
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
import { save, preview, parseRows, where, renderExport, exportOptions } from "./inventory";
import { maxTransferRecords, renderImportIssues, type ImportIssue } from "./transfer-format";
import { detail, overview, page, system } from "./read";
import { intel, trusted, probe } from "./network";
import { rotation } from "./rotation";
import { promote } from "./promote";
import { checkRuns, enqueueCheckRun } from "./check-runs";
import { incidents } from "./incidents";
import { recordDirect } from "./monitor";
export async function dispatch(
  action: string,
  b: Record<string, unknown>,
  s: Settings,
  user: { name: string; hash: string; secret: string | null; geo_revision?: string },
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
    case "restore-preview":
      return configuration(action, b, user.hash);
    case "system":
      return { ...(await system(s, b.lightweight === true)), user: user.name, settings: s };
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
        if (remove) {
          await c.query("select id from jobs where pid=any($1::uuid[]) order by id for update", [selected]);
          await c.query("select id from proxies where id=any($1::uuid[]) order by id for update", [selected]);
        }
        const result = remove
          ? await c.query("delete from proxies where archived_at is null and id=any($1) returning id", [
              selected,
            ])
          : await c.query(
              "update proxies set updated=now()" +
                (probeImpact ? ",revision=revision+1,due=now()" : "") +
                "," +
                keys.map((k, i) => k + "=$" + (i + 2)).join(",") +
                " where archived_at is null and id=any($1) returning id",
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
      const raw = z.string().parse(b.raw),
        gid = id.nullable().parse(b.gid ?? null),
        jid = randomUUID();
      check(parseRows(raw).some((row) => row.p), "At least one valid record is required");
      await tx(async (c) => {
        if (gid)
          check(
            (await c.query("select id from groups where id=$1 for key share", [gid])).rowCount,
            "Import target group no longer exists. Choose another group and retry.",
            404,
          );
        await c.query(
          "insert into jobs(id,kind,payload) values($1,'Import',$2)",
          [jid, seal({ raw, gid, formatVersion: 1 }, jid)],
        );
      });
      return { id: jid };
    }
    case "import-report": {
      const jid = id.parse(b.id);
      const { rows: issues } = await pool.query<ImportIssue>(
        `select i.row_number row,i.status,i.reason from import_issues i
          join jobs j on j.id=i.jid
          where j.id=$1 and j.kind='Import' and j.state not in ('queued','running')
          order by i.row_number`,
        [jid],
      );
      check(issues.length, "No row issues are available for this import", 404);
      return new Response(renderImportIssues(issues), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="import-issues.csv"',
          "Cache-Control": "private, no-store",
        },
      });
    }
    case "check-import": {
      const jid = id.parse(b.id);
      const { rows } = await pool.query<{ pid: string }>(
        `select m.pid from import_members m join jobs j on j.id=m.jid
          where j.id=$1 and j.kind='Import' and j.state='done' order by m.pid`,
        [jid],
      );
      check(rows.length, "No imported proxies are available to check", 404);
      return enqueueCheckRun({ filter: { ids: rows.map((row) => row.pid) } }, s);
    }
    case "test":
      return enqueueCheckRun(b, s);
    case "check-runs":
      return checkRuns(b.id);
    case "incidents":
      return incidents(b);
    case "promote":
      return promote(b, token);
    case "cleanup":
      return cleanup(b, s, token);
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
      const r = await probe(s, providerKey(), AbortSignal.timeout(100000), undefined, undefined, undefined, user.geo_revision);
      const at = await recordDirect(r);
      return { ...r, at };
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
        user.geo_revision,
      );
    case "export-preview": {
      const f = where(b.filter, s);
      const { rows } = await pool.query(
        `select (select count(*)::int from inventory where ${f.sql}) count,
          (select coalesce(array_agg(distinct country order by country),'{}')
            from inventory where archived_at is null and country<>'') countries`,
        f.values,
      );
      return rows[0];
    }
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
          `select name,protocol,host,port,provider,country,code,kind,identity,secret
            from proxies where id in (select id from inventory where ${f.sql})
            order by name,id limit ${maxTransferRecords + 1}`,
          f.values,
        );
      check(
        r.rows.length && r.rows.length <= maxTransferRecords,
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
        const saved = await c.query(
          "update settings set config=$1,secret=case when $2 then $3 else secret end returning secret is not null as keyed",
          [
            v,
            !!k || b.clear === true || previous.geo !== v.geo,
            k ? seal(k, "provider") : null,
          ],
        );
        if (v.minutes !== previous.minutes)
          await c.query("update proxies set due=now() where minutes is null");
        await log(c, "Settings changed");
        return { settings: v, keyed: saved.rows[0].keyed as boolean };
      });
    case "profiles":
    case "profile":
    case "select":
      return rotation(action, b, s);
    default:
      throw new Problem("Unknown action", 404);
  }
}
