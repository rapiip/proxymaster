import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { fixture } from "./fixture";

const proxyCount = Number(process.env.BENCHMARK_PROXIES || 10_000);
const bucketCount = Number(process.env.BENCHMARK_BUCKETS || 112);
assert.ok(Number.isInteger(proxyCount) && proxyCount > 0 && proxyCount <= 10_000);
assert.ok(Number.isInteger(bucketCount) && bucketCount > 0 && bucketCount <= 336);
const db = await fixture();
const { pool } = await import("../lib/db");
const { system, overview } = await import("../lib/read");
const { settings } = await import("../lib/schema");
const policy = settings.parse({});

try {
  console.log(`Preparing ${proxyCount} synthetic endpoints and ${proxyCount * bucketCount} hourly summaries`);
  const seed = await pool.connect();
  try {
    await seed.query("set statement_timeout='180s'");
    await seed.query("insert into groups(name) select 'Benchmark '||n from generate_series(1,20) n");
    await seed.query(`insert into proxies(name,host,port,protocol,identity,gid,status,tested,success,monitor)
    select 'Endpoint '||n,'benchmark-'||n||'.invalid',8080,'http','benchmark-'||n,
      (select id from groups where name='Benchmark '||((n-1)%20+1)),'Healthy',now(),now(),false
    from generate_series(1,$1::int) n`, [proxyCount]);
    await seed.query(`insert into hourly(pid,measurement_generation,bucket,checks,passed,latency_sum,latency_n,low,high,lastok,lastfail)
    select p.id,0,date_trunc('hour',now())-interval '3 hours'*n,12,11,1100,11,80,120,
      date_trunc('hour',now())-interval '3 hours'*n,null
    from proxies p cross join generate_series(0,$1::int-1) n`, [bucketCount]);
    await seed.query("analyze proxies; analyze hourly; analyze groups");
    await seed.query("set statement_timeout='30s'");
  } finally {
    seed.release();
  }
  console.log("Synthetic inventory prepared, measuring queries");

  const measure = async (read: () => Promise<unknown>) => {
    await read();
    const samples: number[] = [];
    for (let i = 0; i < 12; i++) {
      const start = performance.now();
      await read();
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    return { medianMs: Math.round((samples[5] + samples[6]) / 2), p95Ms: Math.round(samples[Math.ceil(samples.length * .95) - 1]) };
  };

  const initial = await system(policy) as { groups?: { total: number | string }[] };
  assert.equal(initial.groups?.reduce((total, group) => total + Number(group.total), 0), proxyCount);
  const plan = await pool.query(`explain (analyze,buffers,format json) select g.id,count(i.id),sum(i.checks),sum(i.passed)
    from groups g left join inventory i on i.gid=g.id and i.archived_at is null group by g.id`);
  const result = {
    proxies: proxyCount,
    hourlySummaries: proxyCount * bucketCount,
    timeWindowDays: bucketCount * 3 / 24,
    groupQueryExecutionMs: plan.rows[0]["QUERY PLAN"][0]["Execution Time"],
    fullSystem: await measure(() => system(policy)),
    lightweightSystem: await measure(() => system(policy, true)),
    dashboard: await measure(() => overview(policy)),
  };
  console.log(JSON.stringify(result, null, 2));
} finally {
  await pool.end();
  await db.close();
}
