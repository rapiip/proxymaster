import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { TestContext } from "node:test";
import type { Pool, PoolClient } from "pg";

async function assertRollups(c: PoolClient) {
  const expected = await c.query(`select pid,measurement_generation,
    sum(checks)::bigint as checks,sum(passed)::bigint as passed,
    sum(latency_sum)::bigint as latency_sum,sum(latency_n)::bigint as latency_n
    from hourly group by pid,measurement_generation order by pid,measurement_generation`);
  const actual = await c.query("select * from proxy_rollups order by pid,measurement_generation");
  assert.deepEqual(actual.rows, expected.rows);
}

export async function rollupRegression(t: TestContext, pool: Pool) {
  await t.test("rollup migration preserves the inventory and tracks grouped hourly changes", async () => {
    const c = await pool.connect();
    try {
      await c.query("begin");
      const schema = "rollup_" + randomUUID().replaceAll("-", "");
      await c.query(`create schema ${schema}; set local search_path to ${schema}`);
      for (let version = 1; version <= 10; version++) {
        await c.query(await readFile(`migrations/${String(version).padStart(3, "0")}.sql`, "utf8"));
      }

      await c.query(`insert into proxies(name,host,port,protocol,identity,measurement_generation,observed_geo,country)
        values ('Current','current.invalid',80,'http','current',1,'{"city":"Jakarta","code":"ID","country":"Indonesia"}',''),
          ('Other','other.invalid',80,'http','other',0,'{"code":"SG","country":"Singapore"}','Manual country'),
          ('Empty','empty.invalid',80,'http','empty',0,'{}','');
        insert into tests(pid,measurement_generation,at,ok,latency)
        select id,1,date_trunc('hour',now()),true,101 from proxies where name='Current'
        union all select id,1,date_trunc('hour',now()),true,102 from proxies where name='Current'
        union all select id,1,date_trunc('hour',now()),false,999 from proxies where name='Current'
        union all select id,0,date_trunc('hour',now())-interval '40 days',true,50 from proxies where name='Current'
        union all select id,0,date_trunc('hour',now()),true,null from proxies where name='Other'`);

      const before = await c.query("select * from inventory order by name");
      await c.query(await readFile("migrations/011.sql", "utf8"));
      assert.deepEqual((await c.query("select * from inventory order by name")).rows, before.rows);
      await assertRollups(c);

      // The accumulator inserts new buckets and merges into an existing bucket.
      await c.query(`insert into tests(pid,measurement_generation,at,ok,latency)
        select id,1,date_trunc('hour',now()),true,110 from proxies where name='Current'
        union all select id,1,date_trunc('hour',now())-interval '1 hour',false,null from proxies where name='Current'
        union all select id,0,date_trunc('hour',now()),true,70 from proxies where name='Other'
        union all select null,0,date_trunc('hour',now()),true,80`);
      await assertRollups(c);
      assert.deepEqual((await c.query("select checks,passed,uptime,avg_latency from inventory where name='Current'")).rows[0],
        { checks: "5", passed: "3", uptime: "60.0", avg_latency: 104 });

      // Direct grouped insert and UPDATE exercise statement transition tables.
      await c.query(`insert into hourly(pid,measurement_generation,bucket,checks,passed,latency_sum,latency_n)
        select id,measurement_generation,date_trunc('hour',now())-interval '2 hours',2,1,45,1
        from proxies where name<>'Empty';
        update hourly set checks=checks+2,passed=passed+1,latency_sum=latency_sum+60,latency_n=latency_n+1
        where bucket=date_trunc('hour',now())-interval '2 hours'`);
      await assertRollups(c);
      await c.query(`update hourly set measurement_generation=2
        where pid=(select id from proxies where name='Current')
          and bucket=date_trunc('hour',now())-interval '2 hours'`);
      await assertRollups(c);

      await c.query("savepoint rollback_sample");
      await c.query(`insert into tests(pid,measurement_generation,ok,latency)
        select id,1,true,9 from proxies where name='Current'`);
      await assertRollups(c);
      await c.query("rollback to savepoint rollback_sample");
      await assertRollups(c);

      await c.query(`delete from hourly h using (
        select pid,measurement_generation,bucket from hourly
        where bucket<date_trunc('hour',now()-interval '30 days') order by bucket limit 5000
      ) batch where (h.pid,h.measurement_generation,h.bucket)=(batch.pid,batch.measurement_generation,batch.bucket)`);
      await assertRollups(c);
      assert.equal((await c.query("select 1 from proxy_rollups r join proxies p on p.id=r.pid where p.name='Current' and r.measurement_generation=0")).rowCount, 0);

      await c.query("update proxies set archived_at=now(),archived_enabled=enabled,enabled=false where name='Current'");
      await assertRollups(c);
      await c.query("delete from proxies where name='Current'");
      await assertRollups(c);
      await c.query("truncate hourly");
      await assertRollups(c);
      assert.equal((await c.query("select count(*)::int as count from proxy_rollups")).rows[0].count, 0);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });

  await t.test("concurrent observations keep hourly and proxy counters consistent", async () => {
    const { rows: [proxy] } = await pool.query(`insert into proxies(name,host,port,protocol,identity,monitor)
      values ('Concurrent rollup','rollup.invalid',80,'http',$1,false) returning id`, [randomUUID()]);
    const pid: string = proxy.id;
    try {
      await Promise.all(Array.from({ length: 8 }, (_, i) =>
        pool.query("insert into tests(pid,ok,latency) values ($1,$2,$3)", [pid, i % 2 === 0, 100 + i])));
      assert.deepEqual((await pool.query(`select checks,passed,latency_sum,latency_n from proxy_rollups where pid=$1`, [pid])).rows,
        [{ checks: "8", passed: "4", latency_sum: "412", latency_n: "4" }]);
      await pool.query("delete from hourly where pid=$1", [pid]);
      assert.equal((await pool.query("select 1 from proxy_rollups where pid=$1", [pid])).rowCount, 0);
      await pool.query("insert into tests(pid,ok,latency) values ($1,true,27)", [pid]);
      assert.equal((await pool.query("select checks from proxy_rollups where pid=$1", [pid])).rows[0].checks, "1");
    } finally {
      await pool.query("delete from proxies where id=$1", [pid]);
    }
    assert.equal((await pool.query("select 1 from proxy_rollups where pid=$1", [pid])).rowCount, 0);
  });
}
