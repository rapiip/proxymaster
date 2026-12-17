import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { TestContext } from "node:test";
import type { Pool } from "pg";

type Request = (
  action: string,
  input?: unknown,
  status?: number,
) => Promise<unknown>;
type Mode = "archive_offline" | "disable_unreliable" | "delete_offline";
type Review = { id: string; count: number; sample: { id: string }[] };

export async function testCleanup(
  t: TestContext,
  request: Request,
  pool: Pool,
) {
  async function proxy(label: string, enabled = true) {
    const name = `cleanup-${label}-${randomUUID()}`;
    return (
      (await request("save", {
        proxy: {
          name,
          enabled,
          monitor: false,
          host: `${name}.invalid`,
          port: 8888,
        },
      })) as { id: string }
    ).id;
  }
  const review = (mode: Mode, filter: Record<string, unknown>) =>
    request("cleanup", {
      operation: "preview",
      mode,
      scope: "filtered",
      filter,
    }) as Promise<Review>;
  const apply = (plan: Review, status = 200, confirm = plan.count) =>
    request("cleanup", { operation: "execute", id: plan.id, confirm }, status);
  const offline = (ids: string[]) =>
    pool.query(
      "update proxies set status='Offline',failed=now(),tested=now() where id=any($1::uuid[])",
      [ids],
    );

  await t.test(
    "cleanup only archives reviewed matches, preserves history and allows restoration",
    async () => {
      const active = await proxy("active");
      const disabled = await proxy("disabled", false);
      const sticky = await proxy("sticky");
      const late = await proxy("late");
      await offline([active, disabled, sticky]);
      await pool.query(
        "update proxies set success=failed+interval '1 second' where id=$1",
        [sticky],
      );
      await pool.query("insert into tests(pid,ok) values($1,false)", [active]);

      await request("cleanup", { mode: "delete_offline" }, 400);
      await request(
        "cleanup",
        { operation: "preview", mode: "archive_offline", scope: "filtered" },
        400,
      );
      for (const filter of [{}, { q: "" }]) {
        await request("cleanup", { operation: "preview", mode: "archive_offline", scope: "filtered", filter }, 400);
      }
      await request(
        "cleanup",
        {
          operation: "preview",
          mode: "archive_offline",
          scope: "filtered",
          filter: { enabled: "true" },
        },
        400,
      );
      await request(
        "cleanup",
        {
          operation: "preview",
          mode: "archive_offline",
          scope: "all",
          filter: { ids: [active] },
        },
        400,
      );
      assert.equal(
        (await review("archive_offline", { ids: [active], status: "Healthy" }))
          .count,
        0,
      );
      assert.equal(
        (
          await review("archive_offline", {
            ids: [active],
            reliability: "Verified",
          })
        ).count,
        0,
      );
      assert.equal(
        (
          await review("disable_unreliable", {
            ids: [active, disabled],
            enabled: false,
          })
        ).count,
        0,
      );
      assert.equal(
        (await review("delete_offline", { ids: [active] })).count,
        0,
      );

      const plan = await review("archive_offline", {
        ids: [active, disabled, sticky, late],
        status: "Offline",
        enabled: true,
        reliability: "Unreliable",
      });
      assert.equal(plan.count, 1);
      assert.deepEqual(
        plan.sample.map(({ id }) => id),
        [active],
      );
      await apply(plan, 409, 2);
      await offline([late]);
      assert.deepEqual(await apply(plan), { affected: 1, skipped: 0 });
      await apply(plan, 409);

      const archived = (await request("cleanup", {
        operation: "archived",
        search: "cleanup-active",
      })) as {
        count: number;
        items: { id: string }[];
      };
      assert.equal(archived.count, 1);
      assert.deepEqual(
        archived.items.map(({ id }) => id),
        [active],
      );
      const archivedTest = await request("test", { filter: { ids: [active] } }) as { queued: number };
      assert.equal(archivedTest.queued, 0);
      assert.deepEqual(await request("bulk", { ids: [active], remove: true }), {
        affected: 0,
      });
      assert.equal(
        (
          (await request("inventory", {
            filter: { ids: [active, disabled, sticky, late] },
          })) as { count: number }
        ).count,
        3,
      );
      assert.equal(
        (await pool.query("select id from tests where pid=$1", [active]))
          .rowCount,
        1,
      );

      const obsoleteDelete = await review("delete_offline", { ids: [active] });
      assert.deepEqual(
        await request("cleanup", { operation: "restore", ids: [active] }),
        { affected: 1 },
      );
      assert.equal(
        (await pool.query("select enabled from proxies where id=$1", [active]))
          .rows[0].enabled,
        true,
      );
      assert.deepEqual(
        await apply(
          await review("archive_offline", { ids: [active, disabled] }),
        ),
        {
          affected: 2,
          skipped: 0,
        },
      );
      assert.deepEqual(await apply(obsoleteDelete), {
        affected: 0,
        skipped: 1,
      });
      assert.deepEqual(
        await request("cleanup", { operation: "restore", ids: [disabled] }),
        { affected: 1 },
      );
      assert.equal(
        (
          await pool.query("select enabled from proxies where id=$1", [
            disabled,
          ])
        ).rows[0].enabled,
        false,
      );

      const purge = await review("delete_offline", { ids: [active, disabled] });
      assert.equal(purge.count, 1);
      assert.deepEqual(await apply(purge), { affected: 1, skipped: 0 });
      assert.equal(
        (await pool.query("select id from tests where pid=$1", [active]))
          .rowCount,
        0,
      );
      assert.equal(
        (
          await pool.query("select id from proxies where id=any($1)", [
            [active, disabled, sticky, late],
          ])
        ).rowCount,
        3,
      );

      const disable = await review("disable_unreliable", {
        ids: [late],
        enabled: true,
      });
      assert.equal(disable.count, 1);
      assert.deepEqual(await apply(disable), { affected: 1, skipped: 0 });
      assert.equal(
        (await pool.query("select enabled from proxies where id=$1", [late]))
          .rows[0].enabled,
        false,
      );
    },
  );

  await t.test(
    "cleanup rechecks recovery after waiting for the proxy lock",
    async () => {
      const recovering = await proxy("recovering");
      await offline([recovering]);
      const plan = await review("archive_offline", { ids: [recovering] });
      assert.equal(plan.count, 1);
      const blocker = await pool.connect();
      let pending: Promise<unknown> | undefined;
      try {
        await blocker.query("begin");
        const {
          rows: [{ pid }],
        } = await blocker.query("select pg_backend_pid() pid");
        await blocker.query(
          "update proxies set status='Healthy',success=clock_timestamp() where id=$1",
          [recovering],
        );
        pending = apply(plan);
        void pending.catch(() => {});
        const deadline = Date.now() + 5000;
        let waiting = false;
        while (!waiting && Date.now() < deadline) {
          const result = await pool.query<{ waiting: boolean }>(
            `select exists (
            select 1 from pg_stat_activity where $1=any(pg_blocking_pids(pid))
              and query like 'select id from proxies where id=any%for update'
          ) waiting`,
            [pid],
          );
          waiting = result.rows[0].waiting;
          if (!waiting) await delay(25);
        }
        assert.ok(
          waiting,
          "cleanup reached the lock before recovery committed",
        );
        await blocker.query("commit");
        assert.deepEqual(await pending, { affected: 0, skipped: 1 });
        const result = await pool.query(
          "select status,archived_at from proxies where id=$1",
          [recovering],
        );
        assert.deepEqual(result.rows[0], {
          status: "Healthy",
          archived_at: null,
        });
      } finally {
        await blocker.query("rollback");
        blocker.release();
        await pending?.catch(() => {});
      }
    },
  );
}
