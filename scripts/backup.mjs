import "dotenv/config";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
const [mode, file] = process.argv.slice(2);
if (!file || !["backup", "restore"].includes(mode))
  throw Error("Supply a dump file path");
const native = process.env.NATIVE_PG === "yes",
  url = new URL(process.env.DATABASE_URL),
  db = native ? url.pathname.slice(1) : process.env.APP_DB_NAME || "manager";
const env = {
  ...process.env,
  PGHOST: url.hostname,
  PGPORT: url.port || "5432",
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
};
function run(tool, args, stdio = "inherit") {
  const cmd = native ? tool : "docker",
    argv = native
      ? args
      : ["compose", "exec", "-T", "db", tool, "-U", "manager", ...args];
  const r = spawnSync(cmd, argv, {
    stdio,
    env: native ? env : process.env,
    windowsHide: true,
  });
  if (r.status !== 0)
    throw Error(
      tool +
        " failed. Check PostgreSQL tools and connection. Discard any partial output.",
    );
}
if (mode === "backup") {
  const fd = fs.openSync(file, "wx", 0o600);
  try {
    run("pg_dump", ["-Fc", db], ["ignore", fd, "inherit"]);
  } finally {
    fs.closeSync(fd);
  }
  console.log("Backup written. Store MASTER_KEY separately.");
} else {
  const target = "restore_" + randomBytes(6).toString("hex"),
    fd = fs.openSync(file, "r");
  try {
    run("createdb", [target]);
    run(
      "pg_restore",
      ["--single-transaction", "--no-owner", "--no-acl", "-d", target],
      [fd, "inherit", "inherit"],
    );
    run("psql", [
      "-v",
      "ON_ERROR_STOP=1",
      "-d",
      target,
      "-c",
      "delete from sessions; update settings set heartbeat=null,config=config||'{\"monitor\":false}'; update jobs set state='cancelled',payload=null,lease=null where state in ('queued','running'); select count(*) from proxies;",
    ]);
    console.log(
      "Restored to " +
        target +
        ". Verify before switching. Monitoring is paused.",
    );
  } finally {
    fs.closeSync(fd);
  }
}
