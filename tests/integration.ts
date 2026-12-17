import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { fixture } from "./fixture";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { testCleanup } from "./cleanup";
import { verifiedRegression } from "./verified";
import { testTransfer } from "./transfer";
import { testIntelligence } from "./intelligence";
import { inventoryScopeRegression } from "./inventory-scope";
import { rollupRegression } from "./rollups";
test("isolated PostgreSQL, API, worker and selection lifecycle", async (t) => {
  const f = await fixture();
  const { pool, tx } = await import("../lib/db"),
    { POST } = await import("../app/api/[action]/route"),
    { GET: HEALTH } = await import("../app/api/health/route"),
    { claim, runJob, tick, pruneRetention } = await import("../lib/queue"),
    { record } = await import("../lib/monitor");
  t.after(async () => {
    if (!pool.ended) await pool.end();
    await f.close();
  });
  await pool.query("select 1");
  let cookie = "";
  async function request(
    action: string,
    data: unknown = {},
    status = 200,
    origin = f.origin,
  ) {
    const r = await POST(
      new NextRequest(f.origin + "/api/" + action, {
        method: "POST",
        headers: {
          origin,
          "x-manager": "1",
          "content-type": "application/json",
          cookie,
        },
        body: JSON.stringify(data),
      }),
      { params: Promise.resolve({ action }) },
    );
    const text = await r.text();
    assert.equal(r.status, status, action + " " + text.slice(0, 120));
    if (action === "login" && status === 200) {
      const h = r.headers.get("set-cookie")!;
      assert.match(h, /HttpOnly/i);
      assert.match(h, /SameSite=strict/i);
      cookie = h.split(";")[0];
    }
    return r.headers.get("content-type")?.includes("json")
      ? JSON.parse(text)
      : text;
  }
  await t.test("authentication, CSRF, validation and session", async () => {
    await request("system", {}, 401);
    await request("login", {}, 403, "https://other.invalid");
    await request("login", { name: "test", password: "bad" }, 401);
    await request("login", { name: "test", password: f.password });
    assert.equal((await request("system")).user, "test");
    await request("save", { proxy: { host: "a", port: 0 } }, 400);
    await request(
      "settings",
      { settings: { url: "https://untrusted.invalid" } },
      400,
    );
    await request("settings", {
      settings: { monitor: false, retries: 0, provider: "off", threshold: 2 },
      key: "provider-private",
    });
    assert.doesNotMatch(
      JSON.stringify(await request("system")),
      /provider-private/,
    );
  });
  const raw =
    "socks5://owner:private-pass@example.org:1080\nexample.org:80\nexample.org:80\nbad";
  await t.test(
    "encrypted queue, duplicate summary, pagination and safe export",
    async () => {
      await request("group", { name: "West" });
      const gid = (await request("system")).groups[0].id;
      const preview = await request("preview", { raw });
      assert.equal(preview[2].duplicate, true);
      assert.ok(preview[3].error);
      assert.doesNotMatch(JSON.stringify(preview), /private-pass|owner/);
      const { id } = await request("import", { raw, gid }),
        j = await claim();
      assert.equal(j.id, id);
      assert.doesNotMatch(j.payload, /private-pass/);
      await runJob(j);
      const result = (await request("system")).jobs[0];
      assert.deepEqual(result.summary, {
        total: 4,
        processed: 4,
        imported: 2,
        duplicates: 1,
        invalid: 1,
        skipped: 2,
      });
      const list = await request("inventory", {
        filter: { gid, q: "example" },
        size: 1,
      });
      assert.equal(list.count, 2);
      assert.equal(list.items.length, 1);
      assert.doesNotMatch(
        JSON.stringify(await request("inventory")),
        /private-pass|owner|"secret"/,
      );
      await request("save", { proxy: { host: "example.org", port: 80 } }, 409);
      const options = { format: "txt", mode: "include", template: "auth" };
      await request("export", options, 403);
      await request(
        "export",
        { ...options, confirm: true, password: "bad" },
        403,
      );
      assert.match(
        await request("export", {
          ...options,
          confirm: true,
          password: f.password,
        }),
        /private-pass/,
      );
      assert.doesNotMatch(
        await request("export", { ...options, mode: "masked" }),
        /private-pass/,
      );
      assert.doesNotMatch(
        JSON.stringify(await request("events")),
        /private-pass|provider-private/,
      );
    },
  );
  await t.test(
    "credentials stay bound to the original destination on edit and copy",
    async () => {
      const item = (
        await request("inventory", { filter: { protocol: "socks5" } })
      ).items[0];
      await request("save", {
        id: item.id,
        proxy: { ...item, name: "Renamed" },
      });
      for (const change of [
        { host: "other.invalid" },
        { port: 8081 },
        { protocol: "http" },
      ]) {
        for (const key of ["id", "copy"])
          await request(
            "save",
            { [key]: item.id, proxy: { ...item, ...change } },
            400,
          );
      }
      const copy = await request("save", {
        copy: item.id,
        proxy: { ...item, host: "other.invalid", clear: true },
      });
      assert.equal((await request("detail", copy)).item.authenticated, false);
      await request("bulk", { ids: [copy.id], remove: true });
      await request(
        "export",
        {
          filter: { protcol: "https" },
          format: "txt",
          mode: "omit",
          template: "url",
        },
        400,
      );
      assert.equal(
        (await request("inventory", { filter: { q: "%" } })).count,
        0,
      );
    },
  );
  await t.test(
    "a stale settings request cannot move a provider key to another URL",
    async () => {
      const { dispatch } = await import("../lib/service");
      const stale = (await request("system")).settings;
      await request("settings", {
        settings: { ...stale, geo: "https://geo-fixture.invalid/" },
        key: "different-key",
      });
      assert.equal((await request("system")).keyed, true);
      await dispatch(
        "settings",
        { settings: stale },
        stale,
        { name: "test", hash: "", secret: null },
        "",
      );
      assert.equal((await request("system")).keyed, false);
    },
  );
  await t.test(
    "scheduled deduplication, restricted destination, threshold and recovery",
    async () => {
      const { id } = await request("save", {
        proxy: { host: "127.0.0.1", port: 80 },
      });
      await request("bulk", {
        ids: (
          await request("inventory", { filter: { q: "example" } })
        ).items.map((x: { id: string }) => x.id),
        patch: { monitor: false },
      });
      await request("settings", {
        settings: { monitor: true, retries: 0, provider: "off", threshold: 2 },
      });
      const { s } = await tick();
      await tick();
      const jobs = (await Promise.all([claim(), claim()])).filter(Boolean);
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0].pid, id);
      await runJob(jobs[0]);
      assert.equal((await request("detail", { id })).item.status, "Unstable");
      await request("test", { filter: { ids: [id] } });
      await runJob(await claim());
      assert.equal((await request("detail", { id })).item.status, "Offline");
      const r = {
        ok: true,
        ip: "8.8.8.8",
        latency: 31,
        tcp: 4,
        tls: 16,
        ttfb: 40,
        total: 41,
        http: 200,
        dns: "Resolved",
        error: null,
        geo: { country: "US", code: "US" },
      };
      await tx(async (c) => {
        assert.ok(!(await record(c, id, 99, r, s)));
        await record(c, id, 0, r, s);
        await record(c, id, 0, { ...r, ip: "1.1.1.1" }, s);
      });
      assert.equal((await request("detail", { id })).item.status, "Healthy");
      assert.ok((await request("history", { ids: [id] })).items[0].changed);
      const stats = (await request("overview")).stats;
      assert.equal(stats.total, 3);
      assert.equal(Number(stats.latency), 31);
      assert.equal(Number(stats.checks), 4);
      assert.equal(Number(stats.uptime), 50);
      await request("test", { filter: { ids: [id] } });
      const j = await claim();
      await request("cancel", { id: j.id });
      await runJob(j);
      assert.equal((await request("history", { ids: [id] })).count, 4);
    },
  );
  await t.test("rotation state locks and preview isolation", async () => {
    await pool.query(
      "update proxies set status='Healthy',enabled=true,failures=0,tested=now(),success=now()",
    );
    await request("profile", {
      name: "Round",
      strategy: "Round robin",
      gid: null,
      primary: null,
      unstable: false,
      max: 1,
      cooldown: 0,
      sticky: false,
      retries: 2,
    });
    const id = (await request("profiles"))[0].id,
      preview = await request("select", { id, preview: true });
    assert.equal(preview.choices.length, 5);
    assert.equal(preview.backups.length, 2);
    const choices = await Promise.all(
      [1, 2, 3].map(() => request("select", { id })),
    );
    assert.equal(new Set(choices.map((x) => x.choices[0].id)).size, 3);
    assert.equal(
      preview.choices[0].id,
      (await request("select", { id })).choices[0].id,
    );
  });
  await t.test(
    "encrypted configuration restore rejects tampering and revokes sessions",
    async () => {
      await request("settings", {
        settings: { monitor: false, provider: "off" },
      });
      const archived = await request("save", { proxy: { host: "backup-archive.invalid", port: 8080, monitor: false } });
      await pool.query("update proxies set status='Offline',failed=now() where id=$1", [archived.id]);
      const archive = await request("cleanup", { operation: "preview", mode: "archive_offline", scope: "filtered", filter: { ids: [archived.id] } });
      await request("cleanup", { operation: "execute", id: archive.id, confirm: 1 });
      const password = f.password,
        content = await request("backup", { password });
      assert.doesNotMatch(content, /private-pass|example.org/);
      const review = await request("restore-preview", { password, content });
      assert.equal(review.format, 1);
      assert.equal(review.backup.proxies, review.current.proxies);
      assert.equal(review.backup.profiles, 1);
      assert.equal(review.current.pending, 0);
      assert.equal((await request("system")).user, "test");
      await request(
        "restore",
        { password, confirm: "RESTORE", content: "X" + content.slice(2) },
        400,
      );
      await request("restore", { password, confirm: "RESTORE", content });
      await request("system", {}, 401);
      await request("login", { name: "test", password });
      const restoredArchive = await request("cleanup", { operation: "archived", search: "backup-archive.invalid" });
      assert.equal(restoredArchive.count, 1);
      await request("cleanup", { operation: "restore", ids: [archived.id] });
      assert.equal((await request("detail", { id: archived.id })).item.enabled, true);
      await request("bulk", { ids: [archived.id], remove: true });
      assert.equal((await request("profiles")).length, 1);
      assert.equal((await request("history")).count, 0);
      assert.equal(Number((await request("overview")).stats.checks), 0);
      assert.match(
        await request("export", {
          password,
          confirm: true,
          format: "txt",
          mode: "include",
          template: "auth",
        }),
        /private-pass/,
      );
    },
  );
  await t.test(
    "large import commits batches, paginates and discards the encrypted payload",
    async () => {
      const raw = Array.from(
        { length: 1000 },
        (_, i) => "bulk.invalid:" + (1000 + i),
      ).join("\n");
      const { id } = await request("import", { raw });
      await runJob(await claim());
      const r = await request("inventory", {
        filter: { q: "bulk.invalid" },
        offset: 975,
      });
      assert.equal(r.count, 1000);
      assert.equal(r.items.length, 25);
      assert.equal(
        (await pool.query("select payload from jobs where id=$1", [id])).rows[0]
          .payload,
        null,
      );
      await pool.query("delete from proxies where host='bulk.invalid'");
    },
  );
  await t.test(
    "expired leases cannot write over replacement jobs",
    async () => {
      const { id } = await request("import", { raw: "lease.invalid:8010" });
      const first = await claim();
      await pool.query(
        "update jobs set due=now()-interval '1 minute' where id=$1",
        [id],
      );
      const second = await claim();
      assert.notEqual(first.lease, second.lease);
      await runJob(first);
      assert.equal(
        (await request("inventory", { filter: { q: "lease.invalid" } })).count,
        0,
      );
      await runJob(second);
      assert.equal(
        (await request("inventory", { filter: { q: "lease.invalid" } })).count,
        1,
      );
      await pool.query("delete from proxies where host='lease.invalid'");
    },
  );
  await t.test(
    "failed job, edit, delete, logout and rate limiting",
    async () => {
      const group = (await pool.query("insert into groups(name) values('Temporary import target') returning id")).rows[0];
      const { id } = await request("import", {
        raw: "new.invalid:9000",
        gid: group.id,
      });
      await pool.query("delete from groups where id=$1", [group.id]);
      await runJob(await claim());
      assert.equal(
        (await pool.query("select state from jobs where id=$1", [id])).rows[0]
          .state,
        "failed",
      );
      const item = (await request("inventory")).items[0];
      await request("save", {
        id: item.id,
        proxy: { ...item, name: "Edited" },
      });
      await request("bulk", { ids: [item.id], remove: true });
      assert.equal((await request("inventory")).count, 2);
      await request("logout");
      await request("system", {}, 401);
      for (let i = 0; i < 5; i++)
        await request("login", { name: "test", password: "bad" }, 401);
      await request("login", {}, 429);
    },
  );
  await t.test(
    "password change verifies the old password and revokes both sessions",
    async () => {
      await pool.query("delete from limits where bucket='login'");
      const login = { name: "test", password: f.password };
      await request("login", login);
      const first = cookie;
      await request("login", login);
      const next = randomUUID();
      await request("password", { password: "wrong", next }, 403);
      await request("password", { password: f.password, next: "short" }, 400);
      await request("password", { password: f.password, next });
      await request("system", {}, 401);
      cookie = first;
      await request("system", {}, 401);
      await request("login", login, 401);
      await request("login", { name: "test", password: next });
      assert.ok(!JSON.stringify(await request("events")).includes(next));
    },
  );
  await t.test(
    "queue overview retains older pending work without duplicating recent jobs",
    async () => {
      const oldest = (
        await pool.query(
          "insert into jobs(kind,created) values('Import',now()-interval '2 days') returning id",
        )
      ).rows[0].id;
      await pool.query(
        "insert into jobs(kind,state) select 'Import','done' from generate_series(1,1000)",
      );
      await pool.query("insert into jobs(kind) values('Import')");
      const { jobs } = await request("system");
      assert.equal(jobs.length, 60);
      assert.equal(jobs[1].id, oldest);
      assert.equal(new Set(jobs.map((j: { id: string }) => j.id)).size, 60);
    },
  );
  await t.test(
    "activity filters use literal search with or without a result",
    async () => {
      await pool.query(
        "insert into events(event,details,result) values('Progress','50%_done!','Notice'),('Progress','50xxdone!','OK')",
      );
      assert.equal((await request("events", { q: "50%_done!" })).count, 1);
      assert.equal(
        (await request("events", { q: "Progress", result: "OK" })).count,
        1,
      );
      assert.ok((await request("events", { result: "Notice" })).count >= 1);
    },
  );
  await t.test(
    "reliability tiers, safe group promotion, verified export and reliable rotation",
    async () => {
      const s = (await request("system")).settings;
      const safe = await request("save", {
        proxy: { host: "safe.example", port: 8080, monitor: false },
      });
      const flaky = await request("save", {
        proxy: { host: "flaky.example", port: 8080, monitor: false },
      });
      const fresh = await request("save", {
        proxy: { host: "fresh.example", port: 8080, monitor: false },
      });
      const okResult = {
        ok: true,
        ip: "8.8.8.8",
        latency: 80,
        tcp: 20,
        tls: 30,
        ttfb: 70,
        total: 80,
        http: 200,
        dns: "Resolved and pinned",
        error: null,
        geo: {},
      };
      const failResult = {
        ok: false,
        ip: null,
        latency: null,
        tcp: null,
        tls: null,
        ttfb: null,
        total: 500,
        http: null,
        dns: "",
        error: "TCP connection timeout",
        geo: {},
      };
      await tx(async (c) => {
        for (let i = 0; i < 5; i++) await record(c, safe.id, 0, okResult, s);
        await record(c, flaky.id, 0, failResult, s);
        await record(c, flaky.id, 0, okResult, s);
        await record(c, flaky.id, 0, failResult, s);
        await record(c, flaky.id, 0, okResult, s);
        await record(c, flaky.id, 0, okResult, s);
        await record(c, flaky.id, 0, okResult, s);
        for (let i = 0; i < 2; i++) await record(c, fresh.id, 0, okResult, s);
      });
      const verifiedList = await request("inventory", {
        filter: { reliability: "Verified" },
      });
      assert.equal(verifiedList.count, 1);
      assert.equal(verifiedList.items[0].id, safe.id);
      assert.equal(verifiedList.items[0].reliability, "Verified");
      assert.equal(Number(verifiedList.items[0].uptime), 100);
      assert.equal(verifiedList.tiers.Verified, 1);
      const flakyDetail = await request("detail", { id: flaky.id });
      assert.equal(flakyDetail.item.status, "Healthy");
      assert.equal(flakyDetail.item.reliability, "Unreliable");
      const freshDetail = await request("detail", { id: fresh.id });
      assert.equal(freshDetail.item.reliability, "Collecting");
      const ov = await request("overview");
      assert.equal(ov.stats.verified, 1);
      const destination = { scope: "all", name: "Verified Safe" };
      const reviewed = await request("promote", { ...destination, preview: true });
      assert.equal(reviewed.moving, 1);
      const promoted = await request("promote", { ...destination, token: reviewed.token });
      assert.equal(promoted.name, "Verified Safe");
      assert.equal(promoted.moved, 1);
      assert.equal(promoted.total, 1);
      const sameGroup = { scope: "all", gid: promoted.gid };
      const reviewedAgain = await request("promote", { ...sameGroup, preview: true });
      const promotedAgain = await request("promote", { ...sameGroup, token: reviewedAgain.token });
      assert.equal(promotedAgain.moved, 0);
      assert.equal(promotedAgain.total, 1);
      const exported = await request("export", {
        filter: { reliability: "Verified" },
        format: "txt",
        mode: "omit",
        template: "url",
      });
      assert.equal(exported, "http://safe.example:8080");
      await request("profile", {
        name: "Verified Pool",
        gid: null,
        strategy: "Round robin",
        unstable: false,
        reliable: true,
        max: 0,
        cooldown: 0,
        retries: 1,
        sticky: false,
        primary: null,
      });
      const prof = (await request("profiles")).find(
        (p: { name: string }) => p.name === "Verified Pool",
      );
      const sel = await request("select", { id: prof.id, preview: true });
      assert.equal(sel.eligible, 1);
      assert.equal(sel.choices[0].id, safe.id);
      const sysAfter = await request("system");
      const safeGroup = sysAfter.groups.find(
        (g: { name: string }) => g.name === "Verified Safe",
      );
      assert.equal(safeGroup.verified, 1);
      assert.equal(Number(safeGroup.uptime), 100);
      assert.equal(typeof sysAfter.activeJobs, "number");
      const safeDetail = await request("detail", { id: safe.id });
      assert.equal(safeDetail.recent.length, 5);
      // Record an exit IP change and verify changedOnly filter
      await tx(async (c) => {
        await record(c, safe.id, 0, { ...okResult, ip: "1.1.1.1" }, s);
      });
      const changed = await request("history", {
        ids: [safe.id],
        changedOnly: true,
      });
      assert.equal(changed.count, 1);
      const evs = await request("events", { q: "safe.example" });
      assert.ok(
        evs.items.some(
          (e: { proxy_name?: string }) => e.proxy_name === "safe.example:8080",
        ),
      );
    },
  );
  await testCleanup(t, request, pool);
  await verifiedRegression(t, request);
  await rollupRegression(t, pool);
  await testTransfer(t, request, pool);
  await testIntelligence(t, request);
  await inventoryScopeRegression(t, request);
  await t.test("incidents group repeated failures, respect inbox actions, and show recovery", async () => {
    const { id } = await request("save", { proxy: { host: "incident.invalid", port: 8080, monitor: false } });
    const { settings } = await import("../lib/schema");
    const policy = settings.parse({ threshold: 1, recover: true });
    const sample = { ok: false, error: "Connection timed out", ip: null, latency: null, geo: {} } as Parameters<typeof record>[3];
    await tx(async (c) => {
      await record(c, id, 0, sample, policy);
      await record(c, id, 0, sample, policy);
    });
    const list = (closed = false) => request("incidents", { operation: "list", closed });
    type IncidentRow = { id: string; pid: string; failures: number; recovered_at: string | null };
    const mine = (items: IncidentRow[]) => items.filter((item) => item.pid === id);
    const [incident] = mine((await list()).items);
    assert.equal(mine((await list()).items).length, 1);
    assert.equal(incident.failures, 2);
    const unread = (await request("system")).unreadIncidents;
    await request("incidents", { operation: "snooze", id: incident.id });
    assert.equal((await request("system")).unreadIncidents, unread - 1);
    await request("incidents", { operation: "acknowledge", id: incident.id });
    await tx((c) => record(c, id, 0, { ...sample, ok: true, error: null, ip: "192.0.2.8", latency: 25 }, policy));
    assert.equal(mine((await list()).items).length, 0);
    const [recovered] = mine((await list(true)).items);
    assert.ok(recovered.recovered_at);
  });
  await t.test("check runs track scope, skipped work, actual results and exact retries", async () => {
    const add = (name: string, enabled = true) => request("save", {
      proxy: { host: `${name}.invalid`, port: 8080, monitor: false, enabled },
    });
    const [failed, passed, disabled, pending] = await Promise.all([add("run-failed"), add("run-passed"), add("run-disabled", false), add("run-pending")]);
    await pool.query("insert into jobs(kind,pid) values('Test',$1)", [pending.id]);
    const selected = [failed.id, passed.id, disabled.id, pending.id];
    const { id, ...scope } = await request("test", { filter: { ids: selected } });
    assert.deepEqual(scope, { matched: 4, queued: 2, disabled: 1, pending: 1 });
    const previous = await request("check-runs", { id });
    assert.equal(previous.run.waiting, 2);
    assert.ok(previous.run.oldest);
    await pool.query("update jobs set state='done',summary=jsonb_build_object('ok',pid=$1::uuid) where run_id=$2", [passed.id, id]);
    const done = await request("check-runs", { id });
    assert.equal(done.run.passed, 1);
    assert.equal(done.run.failed, 1);
    const retry = await request("test", { retryOf: id });
    assert.equal(retry.queued, 1);
    const result = await request("check-runs", { id: retry.id });
    assert.equal(result.run.retry_of, id);
    assert.deepEqual(result.results.map((item: { pid: string }) => item.pid), [failed.id]);
    await request("cancel", { all: true });
  });
  await t.test("migrations grant the runtime account the permissions needed for operational features", {
    skip: process.env.TEST_DISPOSABLE_CLUSTER !== "yes" || !process.env.TEST_DATABASE_URL,
  }, async () => {
    const password = randomBytes(24).toString("hex");
    execFileSync(process.execPath, ["--import", "tsx", "scripts/admin.ts", "migrate"], {
      windowsHide: true,
      env: { ...process.env, PROVISION_RUNTIME_PASSWORD: password },
    });
    const url = new URL(process.env.DATABASE_URL!);
    url.username = "manager_app";
    url.password = password;
    const client = new pg.Client({ connectionString: url.href });
    await client.connect();
    try {
      const { rows: [access] } = await client.query("select current_user, has_table_privilege(current_user,'inventory','select') inventory");
      assert.deepEqual(access, { current_user: "manager_app", inventory: true });
      const privileges = { cleanup_plans: ["select","insert","delete"], import_issues: ["select","insert","delete"], import_members: ["select","insert"], check_runs: ["select","insert","update","delete"], incidents: ["select","insert","update","delete"], proxy_rollups: ["select","insert","update","delete"] };
      for (const [table, operations] of Object.entries(privileges)) {
        for (const operation of operations) {
          const { rows: [result] } = await client.query("select has_table_privilege(current_user,$1,$2) allowed", [table, operation]);
          assert.equal(result.allowed, true, `${table} ${operation}`);
        }
      }
      await assert.rejects(client.query("select name from migrations"), { code: "42501" });
    } finally {
      await client.end();
    }
  });
  await t.test("readiness differentiates web, worker and missing configuration", async () => {
    const before = (await pool.query("select config,secret,heartbeat from settings where id=1")).rows[0];
    try {
      await pool.query("update settings set heartbeat=now()-interval '1 minute' where id=1");
      const hr = await HEALTH();
      assert.equal(hr.status, 200);
      assert.equal((await hr.json()).workerOnline, false);
      await pool.query("update settings set config='null'::jsonb where id=1");
      await assert.rejects(tick());
      assert.equal((await (await HEALTH()).json()).workerOnline, false);
      await pool.query("delete from settings where id=1");
      const unconfigured = await HEALTH();
      assert.equal(unconfigured.status, 503);
      assert.equal((await unconfigured.json()).database, true);
    } finally {
      await pool.query("insert into settings(id,config,secret,heartbeat) values(1,$1,$2,$3) on conflict(id) do update set config=excluded.config,secret=excluded.secret,heartbeat=excluded.heartbeat", [before.config, before.secret, before.heartbeat]);
    }
    await tick();
    assert.equal((await (await HEALTH()).json()).workerOnline, true);
  });
  await t.test("raw and hourly retention keep independently selected periods", async () => {
    const { id } = await request("save", { proxy: { host: "retention.invalid", port: 8080, monitor: false } });
    await pool.query("insert into tests(pid,at,ok,latency) values($1,now()-interval '45 days',true,10),($1,now(),true,20)", [id]);
    await pool.query("insert into events(at,event,details,result) values(now()-interval '45 days','Old','stale','OK')");
    const previous = (await request("system")).settings;
    await request("settings", { settings: { ...previous, monitor: true, retentionDays: 30, aggregateRetentionDays: 31 } });
    await pool.query("update proxies set monitor=true,due=now()-interval '2 minutes' where id=$1", [id]);
    const maintenance = (await request("system")).maintenance;
    assert.ok(maintenance.overdue >= 1);
    assert.equal(maintenance.raw_pending, true);
    assert.equal(maintenance.hourly_pending, true);
    await pool.query("update proxies set monitor=false where id=$1", [id]);
    await pruneRetention(30);
    assert.equal((await request("events", { q: "stale" })).count, 0);
    assert.equal((await request("history", { ids: [id] })).count, 1);
    assert.equal(Number((await request("detail", { id })).item.checks), 2);
    await pruneRetention(0, 31);
    assert.equal(Number((await request("detail", { id })).item.checks), 1);
    const cleaned = (await request("system")).maintenance;
    assert.equal(cleaned.raw_pending, false);
    assert.equal(cleaned.hourly_pending, false);
    await request("settings", { settings: previous });
  });
  await t.test("the performance window preserves gaps and identifies failed samples", async () => {
    const first = await request("save", { proxy: { host: "trend-1.invalid", port: 8080, monitor: false } });
    const second = await request("save", { proxy: { host: "trend-2.invalid", port: 8080, monitor: false } });
    await pool.query(`insert into tests(pid,at,ok,latency) values
      ($1,now()-interval '7 hours',true,8),($1,now()-interval '3 hours',true,10),
      ($1,now()-interval '3 hours',true,30),($1,now()-interval '1 hour',false,null),
      ($2,now()-interval '3 hours',true,15)`, [first.id, second.id]);
    const result = await request("history", { ids: [first.id, second.id], hours: 6 });
    assert.equal(result.hours, 6);
    assert.equal(Number(result.stats.checks), 4);
    assert.equal(result.trend.length, 6);
    assert.equal(Number(result.trend[1].checks), 0);
    assert.equal(result.trend[1].latency, null);
    assert.equal(Number(result.trend[4].checks), 1);
    assert.equal(Number(result.trend[4].passed), 0);
    assert.equal(result.trend[4].latency, null);
    const row = result.comparison.find((value: { id: string }) => value.id === first.id);
    assert.equal(row.checks, 3);
    assert.equal(row.p50, 20);
    assert.equal(row.p95, 29);
    assert.equal(row.latency_samples, 2);
  });
  await t.test("database outage gives a sanitized 503", async () => {
    await pool.end();
    await request("system", {}, 503);
    assert.equal((await HEALTH()).status, 503);
  });
});
