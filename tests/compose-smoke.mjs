// Run inside the web container only on a disposable empty installation.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";

assert.equal(process.env.DISPOSABLE_INSTALL, "yes");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  assert.equal(
    (await db.query("select current_user")).rows[0].current_user,
    "manager_app",
  );
  assert.equal(
    (await db.query("select count(*) from users")).rows[0].count,
    "0",
  );
  const password = randomBytes(24).toString("hex");
  execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/admin.ts", "admin"],
    { input: password },
  );
  let cookie = "";
  async function api(action, body = {}, status = 200) {
    const r = await fetch("http://127.0.0.1:3000/api/" + action, {
      method: "POST",
      headers: {
        origin: process.env.APP_ORIGIN,
        "x-manager": "1",
        "content-type": "application/json",
        cookie,
      },
      body: JSON.stringify(body),
    });
    assert.equal(r.status, status, action + " status " + r.status);
    if (action === "login") cookie = r.headers.get("set-cookie").split(";")[0];
    return r.headers.get("content-type").includes("json") ? r.json() : r.text();
  }
  await api("system", {}, 401);
  await api("login", { name: process.env.ADMIN_NAME || "admin", password });
  assert.equal((await api("system")).online, true);
  await api("settings", {
    settings: { monitor: false, provider: "off", retries: 0, threshold: 1 },
  });
  const { id } = await api("save", {
    proxy: {
      name: "Compose check",
      host: "127.0.0.1",
      port: 8080,
      monitor: false,
      username: "fixture",
      password: randomBytes(16).toString("hex"),
    },
  });
  assert.equal((await api("test", { filter: { ids: [id] } })).queued, 1);
  for (let i = 0; i < 30; i++) {
    if ((await api("detail", { id })).latest) break;
    await sleep(1000);
  }
  const d = await api("detail", { id });
  assert.equal(d.item.status, "Offline");
  assert.match(d.latest.error, /restricted/);
  assert.equal(Number((await api("overview")).stats.checks), 1);
  const cleanup = await api("cleanup", {
    operation: "preview",
    scope: "filtered",
    filter: { ids: [id] },
    mode: "archive_offline",
  });
  assert.equal(cleanup.count, 1);
  assert.equal((await api("cleanup", { operation: "execute", id: cleanup.id, confirm: 1 })).affected, 1);
  assert.equal((await api("inventory", { filter: { ids: [id] } })).count, 0);
  await api("cleanup", { operation: "restore", ids: [id] });
  assert.equal((await api("inventory", { filter: { ids: [id] } })).count, 1);
  const content = await api("backup", { password });
  await api("restore", { password, confirm: "RESTORE", content });
  await api("system", {}, 401);
  assert.equal(
    (await db.query("select count(*) from proxies")).rows[0].count,
    "1",
  );
  console.log(
    "Compose passed authentication, worker, SSRF, rollups, encrypted restore and session revocation.",
  );
} finally {
  await db.end();
}
