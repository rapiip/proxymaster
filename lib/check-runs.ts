import { z } from "zod";
import { check, pool, tx } from "./db";
import { filters, where } from "./inventory";
import { id, type Settings } from "./schema";

const start = z.strictObject({
  all: z.boolean().optional(),
  filter: filters.optional(),
  retryOf: id.optional(),
});

const failed = "(j.state='failed' or (j.state='done' and j.summary->>'ok'='false'))";

export async function enqueueCheckRun(body: unknown, settings: Settings) {
  const input = start.parse(body);
  const scope = where(input.filter, settings);
  check(input.retryOf ? !input.all && !input.filter : input.all || scope.values.length > 0, "Choose proxies");
  return tx(async (c) => {
    if (input.retryOf) {
      const parent = await c.query("select id from check_runs where id=$1 for key share", [input.retryOf]);
      check(parent.rowCount, "Check run missing", 404);
    }
    const args: unknown[] = [...scope.values];
    if (input.retryOf) args.push(input.retryOf);
    const retryFilter = input.retryOf
      ? ` and id in (select pid from jobs j where j.run_id=$${args.length} and ${failed})`
      : "";
    const { rows: [run] } = await c.query<{ id: string }>(
      "insert into check_runs(retry_of) values($1) returning id",
      [input.retryOf ?? null],
    );
    args.push(run.id);
    const { rows: [count] } = await c.query<{ matched: number; queued: number; disabled: number }>(
      `with candidates as materialized (
         select id,enabled from inventory where ${scope.sql}${retryFilter}
       ), added as (
         insert into jobs(kind,pid,run_id) select 'Test',id,$${args.length} from candidates where enabled
         order by id on conflict do nothing returning id
       ) select (select count(*)::int from candidates) matched,
         (select count(*)::int from candidates where not enabled) disabled,
         (select count(*)::int from added) queued`,
      args,
    );
    if (count.matched === 0) {
      await c.query("delete from check_runs where id=$1", [run.id]);
      return { id: null, ...count, pending: 0 };
    }
    await c.query("update check_runs set matched=$2,queued=$3,disabled=$4 where id=$1", [run.id,count.matched,count.queued,count.disabled]);
    return { id: run.id, ...count, pending: count.matched - count.queued - count.disabled };
  });
}

export async function checkRuns(value: unknown) {
  const runId = id.optional().parse(value);
  const { rows: runs } = await pool.query(
    `select r.*,r.matched-r.queued-r.disabled as pending,
       j.waiting,j.running,j.passed,j.failed,j.skipped,r.queued-j.tracked as removed,j.oldest
     from (select * from check_runs where ($1::uuid is null or id=$1) order by created desc,id desc limit 12) r
     left join lateral (
       select count(*)::int tracked,
         count(*) filter(where state='queued')::int waiting,
         count(*) filter(where state='running')::int running,
         count(*) filter(where state='done' and summary->>'ok'='true')::int passed,
         count(*) filter(where ${failed})::int failed,
         count(*) filter(where state in ('cancelled','skipped'))::int skipped,
         min(j.created) filter(where state in ('queued','running')) oldest
       from jobs j where j.run_id=r.id
     ) j on true order by r.created desc,r.id desc`,
    [runId ?? null],
  );
  if (!runId) return { runs };
  check(runs[0], "Check run missing", 404);
  const { rows: results } = await pool.query(
    `select j.id,j.pid,p.name,j.state,j.summary->>'ok' ok,j.summary->>'error' error,j.updated
     from jobs j left join proxies p on p.id=j.pid where j.run_id=$1
     order by j.state in ('queued','running') desc,${failed} desc,j.updated desc,j.id limit 50`,
    [runId],
  );
  return { run: runs[0], results };
}
