import { setTimeout as sleep } from "node:timers/promises";
import { pool, tx, open, log, Problem, type DB } from "./db";
import { parseRows, save } from "./inventory";
import { probe } from "./network";
import { record } from "./monitor";
import { settings } from "./schema";
let lastPrune = 0;
export async function pruneRetention(days: number) {
  if (days <= 0) return;
  await pool.query(
    "delete from tests where id in (select id from tests where at<now()-$1*interval '1 day' limit 5000)",
    [days],
  );
  await pool.query(
    "delete from jobs where id in (select id from jobs where state in ('done','failed','cancelled','skipped') and updated<now()-$1*interval '1 day' limit 5000)",
    [days],
  );
  await pool.query(
    "delete from events where id in (select id from events where at<now()-$1*interval '1 day' limit 5000)",
    [days],
  );
}
export async function tick() {
  const row = (
      await pool.query("update settings set heartbeat=now() returning config")
    ).rows[0],
    s = settings.parse(row.config);
  if (s.monitor)
    await pool.query(
      `insert into jobs(kind,pid) select 'Monitor',p.id from proxies p where enabled and monitor and due<=now() and not exists(select 1 from jobs j where j.pid=p.id and state in ('queued','running')) order by due limit 1000 on conflict do nothing`,
    );
  await pool.query("delete from sessions where expires<now()");
  await pool.query("delete from limits where expires<now()");
  if (s.retentionDays > 0 && Date.now() - lastPrune > 3600000) {
    lastPrune = Date.now();
    await pruneRetention(s.retentionDays);
  }
  return { s };
}
export async function claim() {
  return (
    await pool.query(
      `update jobs set state='running',lease=gen_random_uuid(),attempt=attempt+1,updated=now(),due=now()+interval '60 seconds' where id=(select id from jobs where state in ('queued','running') and due<=now() order by due for update skip locked limit 1) returning *`,
    )
  ).rows[0];
}
type Job = {
  id: string;
  lease: string;
  kind: string;
  pid: string;
  payload: string;
  attempt: number;
  summary?: {
    total: number;
    processed: number;
    imported: number;
    duplicates: number;
    invalid: number;
    skipped: number;
  };
};
const lock = async (c: DB, j: Job) =>
  (
    await c.query(
      "select id from jobs where id=$1 and lease=$2 and state='running' for update",
      [j.id, j.lease],
    )
  ).rowCount;
const finish = (c: DB, j: Job, state: string, summary: unknown) =>
  c.query(
    "update jobs set state=$3,summary=$4,updated=now(),payload=null,lease=null where id=$1 and lease=$2",
    [j.id, j.lease, state, summary],
  );
async function ingest(j: Job, signal: AbortSignal) {
  const { raw, gid } = open<{ raw: string; gid: string | null }>(
      j.payload,
      j.id,
    ),
    rows = parseRows(raw),
    m = j.summary || {
      total: rows.length,
      processed: 0,
      imported: 0,
      duplicates: 0,
      invalid: 0,
      skipped: 0,
    };
  while (m.processed < rows.length) {
    signal.throwIfAborted();
    const active = await tx(async (c) => {
      if (!(await lock(c, j))) return false;
      for (const row of rows.slice(m.processed, m.processed + 150)) {
        if (!row.p) m.invalid++;
        else if (await save(c, { ...row.p, gid }, undefined, undefined, true))
          m.imported++;
        else m.duplicates++;
        m.processed++;
      }
      m.skipped = m.invalid + m.duplicates;
      if (m.processed === m.total) {
        await finish(c, j, "done", m);
        await log(
          c,
          "Proxies imported",
          m.imported +
            " imported · " +
            m.duplicates +
            " duplicates · " +
            m.invalid +
            " invalid",
        );
      } else
        await c.query("update jobs set summary=$2,updated=now() where id=$1", [
          j.id,
          m,
        ]);
      return true;
    });
    if (!active) return;
  }
}
export async function runJob(j: Job, controller = new AbortController()) {
  const signal = controller.signal;
  const timer = setInterval(() => {
    pool
      .query(
        "update jobs set due=now()+interval '60 seconds' where id=$1 and lease=$2",
        [j.id, j.lease],
      )
      .then((r) => {
        if (!r.rowCount) controller.abort();
      })
      .catch(() => controller.abort());
  }, 2000);
  try {
    if (j.kind === "Import") {
      await ingest(j, signal);
      return;
    }
    // Read the endpoint, provider key and thresholds together at execution.
    // A job submitted immediately after Settings is saved must see the change.
    const p = (
      await pool.query(
        "select p.*,s.config,s.secret as provider_key from proxies p join jobs j on j.pid=p.id cross join settings s where p.id=$1 and j.id=$2 and j.lease=$3 and j.state='running'",
        [j.pid, j.id, j.lease],
      )
    ).rows[0];
    if (!p) return;
    const s = settings.parse(p.config);
    if (
      !p.enabled ||
      (j.kind === "Monitor" &&
        (!p.monitor ||
          !p.due ||
          new Date(p.due).getTime() > Date.now() + 1000 ||
          !s.monitor))
    ) {
      await finish(pool, j, "skipped", {});
      return;
    }
    const key =
      s.provider !== "off" && p.provider_key
        ? open<string>(p.provider_key, "provider")
        : "";
    let r = await probe(s, key, signal, p);
    for (let i = 0; !r.ok && i < s.retries; i++) {
      await sleep(500 * 2 ** i, undefined, { signal });
      r = await probe(s, key, signal, p);
    }
    signal.throwIfAborted();
    await tx(async (c) => {
      if (!(await lock(c, j))) return;
      const saved = await record(c, p.id, p.revision, r, s);
      await finish(
        c,
        j,
        saved ? "done" : "skipped",
        saved
          ? { ok: r.ok, error: r.error, ip: r.ip }
          : { reason: "Configuration changed" },
      );
    });
  } catch (e) {
    await tx(async (c) => {
      if (!(await lock(c, j))) return;
      if (j.attempt < 3 && !(e instanceof Problem)) {
        await c.query(
          "update jobs set state='queued',lease=null,due=now()+$2*interval '1 second' where id=$1",
          [j.id, 2 ** j.attempt],
        );
        return;
      }
      const error =
        e instanceof Problem
          ? e.message
          : "Job failed. Check group, database, key and worker configuration.";
      await c.query(
        "update jobs set state='failed',lease=null,payload=null,updated=now(),summary=coalesce(summary,'{}')||jsonb_build_object('error',$2::text) where id=$1",
        [j.id, error],
      );
      await log(c, "Job failed", error, j.pid, "Failed");
    });
  } finally {
    clearInterval(timer);
  }
}
