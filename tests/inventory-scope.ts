import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";

type Request = (
  action: string,
  data?: unknown,
  status?: number,
) => Promise<unknown>;
type History = {
  count: number;
  items: { pid: string }[];
  stats: { checks: string };
  trend: { checks: string }[];
};

export async function inventoryScopeRegression(
  t: TestContext,
  request: Request,
) {
  await t.test(
    "filtered Tester history uses the same scope for rows, stats, and trend",
    async () => {
      const { pool } = await import("../lib/db");
      const suffix = randomUUID();
      const make = async (name: string) =>
        (await request("save", {
          proxy: {
            host: `${name}.${suffix}.invalid`,
            port: 8080,
            monitor: false,
          },
        })) as { id: string };
      const first = await make("first");
      const second = await make("second");
      try {
        await pool.query(
          "insert into tests(pid,ok,latency) values($1,true,100),($2,true,200)",
          [first.id, second.id],
        );
        const check = async (
          filter: Record<string, string>,
          expected: string[],
        ) => {
          const result = (await request("history", { filter })) as History;
          assert.deepEqual(
            result.items.map((item) => item.pid),
            expected,
          );
          assert.equal(result.count, expected.length);
          assert.equal(Number(result.stats.checks), expected.length);
          assert.equal(
            result.trend.reduce(
              (sum, bucket) => sum + Number(bucket.checks),
              0,
            ),
            expected.length,
          );
        };
        await check({ q: `first.${suffix}` }, [first.id]);
        await check({ q: `absent.${suffix}` }, []);
        await request("history", { filter: { wrong: "key" } }, 400);
      } finally {
        await pool.query("delete from proxies where id=any($1)", [
          [first.id, second.id],
        ]);
      }
    },
  );
}
