import "dotenv/config";
import pg from "pg";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
export async function fixture() {
  const admin = new pg.Client({
    connectionString: process.env.TEST_DATABASE_URL || process.env.DATABASE_URL,
  });
  await admin.connect();
  const name = "mpm_test_" + randomBytes(8).toString("hex");
  await admin.query("create database " + name);
  const url = new URL(
    process.env.TEST_DATABASE_URL || process.env.DATABASE_URL!,
  );
  url.pathname = "/" + name;
  const password = randomBytes(20).toString("hex");
  const runtime = process.env.TEST_RUNTIME_ACCOUNT === "yes";
  if (runtime && (process.env.TEST_DISPOSABLE_CLUSTER !== "yes" || !process.env.TEST_DATABASE_URL)) {
    await admin.query("drop database " + name + " with (force)");
    await admin.end();
    throw Error("Runtime-account tests require TEST_DATABASE_URL on a disposable PostgreSQL cluster.");
  }
  const runtimePassword = runtime ? randomBytes(24).toString("hex") : "";
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    MASTER_KEY: randomBytes(32).toString("hex"),
    APP_ORIGIN: "http://127.0.0.1:34891",
    ADMIN_NAME: "test",
    LOGIN_LIMIT: "8",
    CHECK_URLS: "https://api.ipify.org?format=json",
    GEO_URLS: "https://ipwho.is/,https://geo-fixture.invalid/",
    PRIVATE_PROXY_CIDRS: "",
    PROVISION_RUNTIME_PASSWORD: runtimePassword,
  });
  async function close() {
    try {
      await admin.query("drop database " + name + " with (force)");
    } finally {
      await admin.end();
    }
  }
  try {
    for (const cmd of ["migrate", "migrate", "admin"])
      execFileSync(
        process.execPath,
        ["--import", "tsx", "scripts/admin.ts", cmd],
        {
          input: password,
          windowsHide: true,
          env: { ...process.env, ADMIN_PASSWORD: "" },
        },
      );
    if (runtime) {
      url.username = "manager_app";
      url.password = runtimePassword;
      process.env.DATABASE_URL = url.href;
    }
    process.env.PROVISION_RUNTIME_PASSWORD = "";
  } catch (e) {
    await close();
    throw e;
  }
  return { password, close, origin: process.env.APP_ORIGIN! };
}
