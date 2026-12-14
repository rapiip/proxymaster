import { setTimeout as sleep } from "node:timers/promises";
import { claim, tick, runJob } from "../lib/queue";
import { pool } from "../lib/db";
const active = new Set<AbortController>();
let stopping = false;
for (const sig of ["SIGTERM", "SIGINT"])
  process.on(sig, () => {
    stopping = true;
    for (const c of active) c.abort();
  });
let last = 0,
  config: Awaited<ReturnType<typeof tick>> | undefined;
while (!stopping) {
  try {
    if (!config || Date.now() - last > 5000) {
      config = await tick();
      last = Date.now();
    }
    while (!stopping && active.size < config.s.concurrency) {
      const j = await claim();
      if (!j) break;
      const c = new AbortController();
      active.add(c);
      void runJob(j, c)
        .catch(() => console.error("Job interrupted. Lease will expire."))
        .finally(() => active.delete(c));
    }
    await sleep(500);
  } catch {
    console.error(
      "Worker unavailable. Check database and encryption configuration. Retrying.",
    );
    await sleep(3000);
  }
}
while (active.size) await sleep(100);
await pool.end();
