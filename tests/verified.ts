import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { TestContext } from "node:test";
import type { Result } from "../lib/network";
import type { Settings } from "../lib/schema";

type Request = (action: string, data?: unknown, status?: number) => Promise<unknown>;
type Group = { id: string; name: string };
type Item = { id: string; reliability: string; checks: string; stale: boolean; measurement_generation: number };
type Check = { measurement_generation: number; is_current?: boolean };
type Detail = { item: Item & { gid: string | null }; stats: { checks: string }; latest?: Check; recent: Check[]; previous: Check[] };
type Selection = { eligible: number; choices: { id: string }[]; excluded: Record<string, number> };

const successful: Result = {
  ok: true, ip: "192.0.2.1", latency: 80, tcp: 20, tls: 30, ttfb: 70, total: 80,
  http: 200, dns: "", error: null, geo: {},
};

export async function verifiedRegression(t: TestContext, request: Request) {
  const { pool, tx } = await import("../lib/db");
  const { record } = await import("../lib/monitor");
  const { settings } = await import("../lib/schema");
  const get = async <T>(action: string, data?: unknown, status?: number) =>
    (await request(action, data, status)) as T;

  async function parameters() {
    return settings.parse((await get<{ settings: Settings }>("system")).settings);
  }

  async function group(name: string) {
    await request("group", { name });
    const found = (await get<{ groups: Group[] }>("system")).groups.find((g) => g.name === name);
    assert.ok(found);
    return found.id;
  }

  async function observe(pid: string, count: number, s: Settings) {
    await tx(async (c) => {
      const { rows: [proxy] } = await c.query<{ revision: number }>("select revision from proxies where id=$1", [pid]);
      for (let i = 0; i < count; i++) assert.equal(await record(c, pid, proxy.revision, successful, s), true);
    });
  }

  const baseProfile = {
    strategy: "Round robin", primary: null, unstable: false, max: 0, cooldown: 0,
    retries: 0, sticky: false, reliable: true,
  };

  await t.test("legacy migration preserves trustworthy history and isolates previous revisions", async () => {
    const connection = await pool.connect();
    try {
      await connection.query("begin");
      const isolatedSchema = "versioning_" + randomUUID().replaceAll("-", "");
      await connection.query(`create schema ${isolatedSchema}; set local search_path to ${isolatedSchema}`);
      for (const n of ["001", "002", "003", "004"])
        await connection.query(await readFile(`migrations/${n}.sql`, "utf8"));
      await connection.query(
        `insert into proxies(name,host,port,protocol,identity,revision,status,tested,success) values
          ('Untouched','first.invalid',80,'http','untouched',0,'Healthy',now(),now()),
          ('Changed','second.invalid',80,'http','changed',3,'Healthy',now(),now());
        insert into tests(pid,ok,latency) select p.id,true,10 from proxies p,generate_series(1,5)`,
      );
      await connection.query(await readFile("migrations/005.sql", "utf8"));
      assert.deepEqual((await connection.query(
        "select name,checks,measurement_generation,status from inventory order by name",
      )).rows, [
        { name: "Changed", checks: "0", measurement_generation: 1, status: "Unknown" },
        { name: "Untouched", checks: "5", measurement_generation: 0, status: "Healthy" },
      ]);
      await connection.query(
        "insert into tests(pid,ok,latency,measurement_generation) select id,true,20,1 from proxies where name='Changed'",
      );
      assert.deepEqual((await connection.query(
        "select h.measurement_generation,h.checks from hourly h join proxies p on p.id=h.pid where p.name='Changed' order by h.measurement_generation",
      )).rows, [{ measurement_generation: 0, checks: "5" }, { measurement_generation: 1, checks: "1" }]);
    } finally {
      await connection.query("rollback");
      connection.release();
    }
  });

  await t.test("metadata edits preserve history and a changed connection starts collecting again", async () => {
    const s = await parameters();
    const proxy = { host: "generation.example", port: 8080, monitor: false, username: "test", password: "first" };
    const { id } = await get<{ id: string }>("save", { proxy });
    await observe(id, s.reliableChecks, s);
    const before = await get<Detail>("detail", { id });
    assert.equal(before.item.reliability, "Verified");
    await request("save", { id, proxy: { ...proxy, notes: "Name-only operation metadata" } });
    const metadata = await get<Detail>("detail", { id });
    assert.equal(metadata.item.measurement_generation, before.item.measurement_generation);
    assert.equal(metadata.item.reliability, "Verified");

    await request("save", { id, proxy: { ...proxy, port: 8081, password: "second" } });
    const changed = await get<Detail>("detail", { id });
    assert.equal(changed.item.measurement_generation, before.item.measurement_generation + 1);
    assert.equal(changed.item.reliability, "Collecting");
    assert.equal(changed.latest, undefined);
    assert.equal(changed.previous[0].measurement_generation, before.item.measurement_generation);
    assert.equal(await tx((c) => record(c, id, 1, successful, s)), false);
    await observe(id, 1, s);
    const one = await get<Detail>("detail", { id });
    assert.equal(Number(one.stats.checks), 1);
    assert.equal(Number(one.item.checks), 1);
    assert.equal(one.item.reliability, "Collecting");
    assert.equal(one.latest?.measurement_generation, changed.item.measurement_generation);
    const history = await get<{ items: Check[]; count: number }>("history", { ids: [id] });
    assert.equal(history.count, s.reliableChecks + 1);
    assert.equal(history.items.filter((d) => d.is_current).length, 1);
    await observe(id, s.reliableChecks - 1, s);
    assert.equal((await get<Detail>("detail", { id })).item.reliability, "Verified");
  });

  await t.test("stale checks are excluded consistently and rotation previews explain the cause", async () => {
    const s = await parameters();
    const gid = await group("Freshness test pool");
    const { id } = await get<{ id: string }>("save", { proxy: { host: "age.example", port: 8080, minutes: 5, gid, monitor: false } });
    await observe(id, s.reliableChecks, s);
    await request("profile", { ...baseProfile, name: "Freshness automatic", gid });
    await request("profile", { ...baseProfile, name: "Freshness strict", gid, maxAgeMinutes: 1 });
    const profiles = await get<Group[]>("profiles");
    const defaultId = profiles.find((p) => p.name === "Freshness automatic")!.id;
    const strictId = profiles.find((p) => p.name === "Freshness strict")!.id;
    await pool.query("update proxies set tested=now()-interval '2 minutes',success=now()-interval '2 minutes' where id=$1", [id]);
    assert.equal((await get<Selection>("select", { id: defaultId, preview: true })).choices[0].id, id);
    assert.deepEqual((await get<Selection>("select", { id: strictId, preview: true })).excluded, { stale: 1 });
    await pool.query("update proxies set tested=now()-interval '16 minutes',success=now()-interval '16 minutes' where id=$1", [id]);
    const item = (await get<Detail>("detail", { id })).item;
    assert.equal(item.stale, true);
    assert.equal(item.reliability, "Watch");
    const verified = await get<{ count: number }>("inventory", { filter: { gid, reliability: "Verified" } });
    assert.equal(verified.count, 0);
    assert.deepEqual(await get<Selection>("select", { id: defaultId, preview: true }), {
      eligible: 0, choices: [], backups: [], excluded: { stale: 1 },
    });
    await request("select", { id: defaultId }, 400);
  });

  await t.test("promote previews the exact scopes and rejects a changed reviewed set", async () => {
    const s = await parameters();
    const gid = await group("Verified move source");
    const proxy = { host: "move.example", port: 8080, gid, monitor: false };
    const { id } = await get<{ id: string }>("save", { proxy });
    await observe(id, s.reliableChecks, s);
    await request("profile", { ...baseProfile, name: "Verified move profile", gid, strategy: "Failover", primary: id });
    const payload = { scope: "filtered", filter: { gid, enabled: true }, name: "Reviewed verified destination" };
    await request("promote", { ...payload, filter: {}, preview: true }, 400);
    await request("promote", { ...payload, filter: { q: "" }, preview: true }, 400);
    const empty = await get<{ total: number }>("promote", { ...payload, filter: { gid, enabled: false }, preview: true });
    assert.equal(empty.total, 0);
    const preview = () => get<{
      token: string;
      total: number;
      moving: number;
      sources: { gid: string; name: string; count: number }[];
      profiles: { name: string; primary_affected: boolean }[];
    }>("promote", { ...payload, preview: true });
    const review = await preview();
    assert.equal(review.moving, 1);
    assert.equal(review.total, 1);
    assert.deepEqual(review.sources, [{ gid, name: "Verified move source", count: 1 }]);
    assert.equal(review.profiles[0].primary_affected, true);
    await request("promote", payload, 409);
    await request("promote", { ...payload, name: "Different destination", token: review.token }, 409);
    await request("save", { id, proxy: { ...proxy, port: 8081 } });
    await request("promote", { ...payload, token: review.token }, 409);
    assert.equal((await get<Detail>("detail", { id })).item.gid, gid);
    await observe(id, s.reliableChecks, s);
    const reviewedAgain = await preview();
    const applied = await get<{ moved: number; total: number; gid: string }>("promote", { ...payload, token: reviewedAgain.token });
    assert.equal(applied.moved, 1);
    assert.equal(applied.total, 1);
    assert.equal((await get<Detail>("detail", { id })).item.gid, applied.gid);
    await request("promote", { ...payload, token: reviewedAgain.token }, 409);
  });
}
