import { z } from "zod";
import { check, pool, type DB } from "./db";
import { id } from "./schema";

const currentIncident = "i.recovered_at is null and p.archived_at is null and p.measurement_generation=i.measurement_generation";
const unreadIncident = `${currentIncident} and i.acknowledged_at is null and coalesce(i.snoozed_until<=now(),true)`;

export async function trackIncident(c: DB, pid: string, generation: number, failure: string | null) {
  if (failure !== null) {
    await c.query(
      `insert into incidents(pid,measurement_generation,last_error) values($1,$2,$3)
       on conflict(pid,measurement_generation) where recovered_at is null do update set
         last_failure_at=now(),failures=incidents.failures+1,last_error=excluded.last_error`,
      [pid, generation, failure],
    );
  } else {
    await c.query(
      `update incidents set recovered_at=now(),snoozed_until=null
       where pid=$1 and measurement_generation=$2 and recovered_at is null`,
      [pid, generation],
    );
  }
}

export async function incidentCount() {
  const { rows: [result] } = await pool.query<{ n: number }>(
    `select count(*)::int n from incidents i join proxies p on p.id=i.pid where ${unreadIncident}`,
  );
  return result.n;
}

const incidentRequest = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("list"), closed: z.boolean().optional() }),
  z.strictObject({ operation: z.literal("acknowledge"), id }),
  z.strictObject({ operation: z.literal("snooze"), id }),
]);

export async function incidents(body: unknown) {
  const request = incidentRequest.parse(body);
  if (request.operation === "list") {
    const { rows } = await pool.query(
      `select i.*,p.name,(${currentIncident}) active,coalesce(i.snoozed_until>now(),false) snoozed
       from incidents i join proxies p on p.id=i.pid where ${request.closed ? `not (${currentIncident})` : currentIncident}
       order by i.last_failure_at desc,i.id desc limit 50`,
    );
    return { items: rows };
  }
  const update = request.operation === "acknowledge"
    ? "acknowledged_at=now(),snoozed_until=null"
    : "snoozed_until=now()+interval '1 hour'";
  const result = await pool.query(
    `update incidents i set ${update} from proxies p where i.id=$1 and p.id=i.pid and ${currentIncident}`,
    [request.id],
  );
  check(result.rowCount, "Incident is already closed", 409);
  return { updated: result.rowCount };
}
