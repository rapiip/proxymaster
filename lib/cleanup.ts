import { z } from "zod";
import { check, log, pool, tx, type DB } from "./db";
import { filters, where } from "./inventory";
import { reliabilityParams, reliabilitySql } from "./reliability";
import { id, ids, settings, type Settings } from "./schema";

const mode = z.enum([
  "archive_offline",
  "disable_unreliable",
  "delete_offline",
]);
const request = z.discriminatedUnion("operation", [
  z.strictObject({
    operation: z.literal("preview"),
    mode,
    scope: z.enum(["filtered", "all"]),
    filter: filters.optional(),
  }),
  z.strictObject({
    operation: z.literal("execute"),
    id,
    confirm: z.number().int().positive(),
  }),
  z.strictObject({
    operation: z.literal("archived"),
    page: z.number().int().min(0).max(100000).default(0),
    search: z.string().max(250).optional(),
  }),
  z.strictObject({
    operation: z.literal("restore"),
    ids: ids.min(1),
  }),
]);
type Mode = z.infer<typeof mode>;
type Filter = z.infer<typeof filters>;
type Candidate = {
  id: string;
  name: string;
  host: string;
  port: number;
  status: string;
  group: string | null;
};
type Plan = {
  mode: Mode;
  filter: Filter;
  candidates: string[];
  revisions: number[];
};

const maxCandidates = 50000;
const pageSize = 25;
const columns = 'id,name,host,port,status,"group"';

function eligibility(mode: Mode, filter: Filter, config: Settings) {
  const scope = where(
    filter,
    config,
    mode === "delete_offline" ? "archived" : "active",
  );
  if (mode === "delete_offline") return scope;

  // Sticky Offline status can outlive a successful check with recovery disabled.
  const offline =
    "status='Offline' and failed is not null and (success is null or failed>success)";
  if (mode === "archive_offline")
    return { sql: scope.sql + " and " + offline, values: scope.values };

  return {
    sql:
      scope.sql +
      " and enabled and " +
      reliabilitySql(scope.values.length) +
      "='Unreliable'" +
      " and (status<>'Offline' or (" +
      offline +
      "))",
    values: [...scope.values, ...reliabilityParams(config)],
  };
}

async function lockSession(c: DB, token: string) {
  const active = await c.query(
    "select token from sessions where token=$1 and expires>clock_timestamp() for key share",
    [token],
  );
  check(active.rowCount, "Sign in required", 401);
}

async function preview(
  m: Mode,
  filter: Filter,
  config: Settings,
  token: string,
) {
  const matches = eligibility(m, filter, config);
  return tx(async (c) => {
    await lockSession(c, token);
    await c.query(
      "delete from cleanup_plans where session_token=$1 and expires<=clock_timestamp()",
      [token],
    );
    const {
      rows: [snapshot],
    } = await c.query<{
      count: number;
      sample: Candidate[];
      candidates: string[];
      revisions: number[];
    }>(
      `with eligible as materialized (
        select ${columns} from inventory where ${matches.sql}
        order by name,id limit ${maxCandidates + 1}
      ), sample as (select * from eligible order by name,id limit 8)
      select count(*)::int count,
          (select coalesce(jsonb_agg(to_jsonb(sample) order by name,id),'[]') from sample) sample,
          array_agg(p.id order by p.id) candidates,
          array_agg(p.revision order by p.id) revisions
        from eligible join proxies p using (id)`,
      matches.values,
    );
    const { count, sample, candidates, revisions } = snapshot;
    check(
      count <= maxCandidates,
      "Narrow the filters to review up to 50,000 proxies at a time",
    );
    if (!count) return { count, sample };
    const result = await c.query<{ id: string }>(
      "insert into cleanup_plans(session_token,mode,filter,candidates,revisions) values($1,$2,$3,$4,$5) returning id",
      [token, m, filter, candidates, revisions],
    );
    return { id: result.rows[0].id, count, sample };
  });
}

async function execute(planId: string, confirm: number, token: string) {
  return tx(async (c) => {
    const current = await c.query(
      "select config from settings where id=1 for share",
    );
    await lockSession(c, token);
    const {
      rows: [plan],
    } = await c.query<Plan>(
      `delete from cleanup_plans
        where id=$1 and session_token=$2 and cardinality(candidates)=$3
          and expires>clock_timestamp()
        returning mode,filter,candidates,revisions`,
      [planId, token, confirm],
    );
    check(
      plan,
      "Cleanup review expired or no longer matches. Preview again.",
      409,
    );
    // Workers can hold a job row while waiting for its proxy. Follow that lock order
    // when cascading a permanent deletion, then take a fresh eligibility snapshot.
    if (plan.mode === "delete_offline")
      await c.query(
        "select id from jobs where pid=any($1::uuid[]) order by id for update",
        [plan.candidates],
      );
    await c.query(
      "select id from proxies where id=any($1::uuid[]) order by id for update",
      [plan.candidates],
    );
    const config = settings.parse(current.rows[0].config);
    const matches = eligibility(plan.mode, plan.filter, config);
    const p = matches.values.length;
    const mutation =
      plan.mode === "delete_offline"
        ? "delete from proxies"
        : plan.mode === "archive_offline"
          ? "update proxies set archived_at=now(),archived_enabled=enabled,enabled=false,updated=now(),revision=revision+1"
          : "update proxies set enabled=false,updated=now(),revision=revision+1";
    const result = await c.query(
      `with reviewed as (
        select * from unnest($${p + 1}::uuid[], $${p + 2}::int[]) as r(id,revision)
      )
      ${mutation}
      where (id,revision) in (select id,revision from reviewed)
        and id in (select id from inventory where ${matches.sql})`,
      [...matches.values, plan.candidates, plan.revisions],
    );
    const affected = result.rowCount ?? 0;
    const skipped = plan.candidates.length - affected;
    await log(
      c,
      {
        archive_offline: "Offline proxies archived",
        disable_unreliable: "Unreliable proxies disabled",
        delete_offline: "Archived proxies deleted",
      }[plan.mode],
      affected + " affected · " + skipped + " skipped",
      null,
      plan.mode === "delete_offline" ? "Notice" : "OK",
    );
    return { affected, skipped };
  });
}

async function archived(
  page: number,
  search: string | undefined,
  config: Settings,
) {
  const matches = where({ q: search }, config, "archived");
  const result = await pool.query<{
    count: number;
    items: (Candidate & { archived_at: string })[];
  }>(
    `with matching as materialized (
      select ${columns},archived_at from inventory where ${matches.sql}
    ), visible as (
      select * from matching order by archived_at desc,id limit ${pageSize}
      offset $${matches.values.length + 1}
    )
    select (select count(*)::int from matching) count,
      coalesce(jsonb_agg(to_jsonb(visible) order by archived_at desc,id),'[]') items
      from visible`,
    [...matches.values, page * pageSize],
  );
  return { ...result.rows[0], page, size: pageSize };
}

export async function cleanup(input: unknown, config: Settings, token: string) {
  const action = request.parse(input);
  switch (action.operation) {
    case "preview":
      check(
        action.scope === "all" ? action.filter === undefined : where(action.filter, config).values.length > 0,
        "Provide the current filters or select all proxies explicitly",
      );
      return preview(action.mode, action.filter ?? {}, config, token);
    case "execute":
      return execute(action.id, action.confirm, token);
    case "archived":
      return archived(action.page, action.search, config);
    case "restore":
      return tx(async (c) => {
        await lockSession(c, token);
        const result = await c.query(
          `update proxies set enabled=archived_enabled,archived_at=null,
            archived_enabled=null,due=now(),updated=now(),revision=revision+1
            where archived_at is not null and id=any($1::uuid[])`,
          [action.ids],
        );
        const affected = result.rowCount ?? 0;
        if (affected)
          await log(c, "Archived proxies restored", String(affected));
        return { affected };
      });
  }
}
