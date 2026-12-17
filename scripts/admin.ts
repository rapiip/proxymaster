import fs from "node:fs";
import { pool, tx, hash, check, digest, log } from "../lib/db";
async function run() {
  switch (process.argv[2]) {
    case "migrate":
      return tx(async (c) => {
        await c.query("select pg_advisory_xact_lock(529002)");
        await c.query(
          "create table if not exists migrations(name text primary key, checksum text not null)",
        );
        for (const file of fs
          .readdirSync("migrations")
          .filter((x) => x.endsWith(".sql"))
          .sort()) {
          const sql = fs
              .readFileSync("migrations/" + file, "utf8")
              .replaceAll("\r\n", "\n"),
            prev = (
              await c.query("select checksum from migrations where name=$1", [
                file,
              ])
            ).rows[0];
          if (prev) {
            check(prev.checksum === digest(sql), "Migration changed");
            continue;
          }
          await c.query(sql);
          await c.query("insert into migrations values($1,$2)", [
            file,
            digest(sql),
          ]);
        }
        const pw = process.env.PROVISION_RUNTIME_PASSWORD;
        if (pw) {
          check(
            /^[a-f0-9]{48,64}$/.test(pw),
            "Invalid runtime password format",
          );
          await c.query("select set_config('mpm.runtime_password',$1,true)", [
            pw,
          ]);
          await c.query(`do $$ begin
 if not exists(select 1 from pg_roles where rolname='manager_app') then create role manager_app login; end if;
 execute format('alter role manager_app nosuperuser nocreatedb nocreaterole noreplication password %L',current_setting('mpm.runtime_password'));
end $$;
grant usage on schema public to manager_app;
grant select,insert,update,delete on users,sessions,limits,settings,groups,proxies,tests,profiles,events,jobs,hourly to manager_app;
grant select,insert,delete on cleanup_plans to manager_app;
grant select,insert,delete on import_issues to manager_app;
grant select,insert on import_members to manager_app;
grant select,insert,update,delete on check_runs to manager_app;
grant select,insert,update,delete on incidents to manager_app;
grant select,insert,update,delete on proxy_rollups to manager_app;
grant select on inventory to manager_app;
grant usage,select on all sequences in schema public to manager_app`);
        }
      });
    case "admin": {
      const pw =
        process.env.ADMIN_PASSWORD || fs.readFileSync(0, "utf8").trimEnd();
      check(
        pw.length >= 12 && pw.length <= 256,
        "Supply 12–256 characters on stdin or ADMIN_PASSWORD",
      );
      const h = await hash(pw);
      return tx(async (c) => {
        await c.query(
          "insert into users(name,hash) values($1,$2) on conflict(name) do update set hash=excluded.hash",
          [process.env.ADMIN_NAME || "admin", h],
        );
        await c.query("delete from sessions");
        await log(c, "Administrator provisioned");
      });
    }
    case "seed":
      check(
        process.env.NODE_ENV !== "production" &&
          process.env.ALLOW_DEV_SEED === "yes",
        "Development only. Set ALLOW_DEV_SEED=yes",
      );
      return pool.query(
        "insert into groups(name) values('Development'),('Staging') on conflict do nothing",
      );
    default:
      throw Error("Unknown operation");
  }
}
run()
  .then(() => console.log("Done"))
  .catch((e) => {
    console.error(e.code || e.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
