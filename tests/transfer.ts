import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import type { Pool } from "pg";

type Request = (
  action: string,
  data?: unknown,
  status?: number,
) => Promise<unknown>;
type Id = { id: string };

export async function testTransfer(
  t: TestContext,
  request: Request,
  pool: Pool,
) {
  await t.test(
    "import preserves source positions, reports skipped records and checks only inserted members",
    async () => {
      const { runJob } = await import("../lib/queue");
      const prefix = "transfer-" + randomUUID().slice(0, 8);
      const source = [
        "",
        JSON.stringify({
          host: prefix + "-new.invalid",
          port: 8000,
          monitor: false,
        }),
        "",
        JSON.stringify({ host: prefix + "-known.invalid", port: 8000 }),
        JSON.stringify({
          host: prefix + "-invalid.invalid",
          port: 8000,
          clear: true,
          username: "fixture-user",
          password: "fixture-secret",
        }),
        "{malformed}",
        "",
      ].join("\n");
      const related = {
        host: prefix + "-unrelated.invalid",
        port: 8000,
        monitor: false,
      };
      const existing = {
        host: prefix + "-known.invalid",
        port: 8000,
        monitor: false,
      };
      await request("save", { proxy: existing });
      await request("save", { proxy: related });

      const preview = (await request("preview", { raw: source })) as {
        row: number;
        duplicate?: boolean;
        error?: string;
      }[];
      assert.deepEqual(
        preview.map((row) => row.row),
        [2, 4, 5, 6],
      );
      assert.equal(preview[1].duplicate, true);
      assert.match(preview[2].error ?? "", /Remove credentials/);
      assert.equal(preview[3].error, "Invalid JSONL record");
      assert.doesNotMatch(
        JSON.stringify(preview),
        /fixture-user|fixture-secret/,
      );
      const csv = [
        "",
        "host,port,notes",
        "",
        'transfer-csv.invalid,8000,"bölüm',
        'baris dua"',
        "",
        "transfer-csv.invalid,8001,b",
      ].join("\r\n");
      const csvPreview = (await request("preview", { raw: csv })) as {
        row: number;
      }[];
      assert.deepEqual(
        csvPreview.map((row) => row.row),
        [4, 7],
      );

      await request("import", { raw: source, gid: randomUUID() }, 404);
      await request("import", { raw: "invalid" }, 400);
      const imported = (await request("import", { raw: source })) as Id;
      await request("check-import", imported, 404);
      await request("import-report", imported, 404);
      const reserved = await pool.query(
        "update jobs set state='running',lease=gen_random_uuid(),attempt=1 where id=$1 returning *",
        [imported.id],
      );
      await runJob(reserved.rows[0]);
      const report = (await request("import-report", imported)) as string;
      assert.match(report, /record,status,reason/);
      assert.match(report, /"4","duplicate","Endpoint already exists"/);
      assert.match(report, /"5","invalid"/);
      assert.match(report, /"6","invalid","Invalid JSONL record"/);
      assert.doesNotMatch(report, /fixture-user|fixture-secret|\.invalid/);

      const {
        rows: [job],
      } = await pool.query(
        "select state,payload,summary from jobs where id=$1",
        [imported.id],
      );
      assert.equal(job.state, "done");
      assert.equal(job.payload, null);
      assert.deepEqual(job.summary, {
        total: 4,
        processed: 4,
        imported: 1,
        duplicates: 1,
        invalid: 2,
        skipped: 3,
      });

      const run = (await request("check-import", imported)) as Id & {
        queued: number;
        pending: number;
      };
      assert.equal(run.queued, 1);
      const { rows: pending } = await pool.query(
        "select p.host from jobs j join proxies p on p.id=j.pid where j.run_id=$1",
        [run.id],
      );
      assert.deepEqual(pending, [{ host: prefix + "-new.invalid" }]);
      const again = (await request("check-import", imported)) as Id & {
        queued: number;
        pending: number;
      };
      assert.equal(again.queued, 0);
      assert.equal(again.pending, 1);
      await request("cancel", {
        id: (await pool.query("select id from jobs where run_id=$1", [run.id]))
          .rows[0].id,
      });
    },
  );

  await t.test(
    "export preview uses the download filter and the shared file format",
    async () => {
      const { exportSample } = await import("../lib/transfer-format");
      const proxy = {
        name: "Transfer format fixture",
        host: "transfer-export-" + randomUUID().slice(0, 8) + ".invalid",
        port: 8000,
        provider: "Fixture network",
        country: "Indonesia",
        code: "ID",
        kind: "Datacenter",
        monitor: false,
      };
      const { id } = (await request("save", { proxy })) as Id;
      const filter = { ids: [id], countries: ["Indonesia"] };
      const preview = (await request("export-preview", { filter })) as {
        count: number;
        countries: string[];
      };
      assert.equal(preview.count, 1);
      assert.ok(preview.countries.includes("Indonesia"));
      const json = { format: "json", mode: "omit", template: "url" } as const;
      const text = (await request("export", { ...json, filter })) as string;
      const [row] = JSON.parse(text);
      const [sample] = JSON.parse(exportSample(json));
      assert.deepEqual(Object.keys(row), Object.keys(sample));
      assert.equal(row.provider, proxy.provider);
      assert.equal(row.proxy, `http://${proxy.host}:${proxy.port}`);
      const csv = { ...json, format: "csv" } as const;
      const exported = (await request("export", { ...csv, filter })) as string;
      assert.equal(
        exported.split("\r\n")[0],
        exportSample(csv).split("\r\n")[0],
      );
      await request("export", { ...json, mode: "masked", filter }, 400);
      assert.equal(
        (
          (await request("export-preview", {
            filter: { ...filter, countries: ["Nepal"] },
          })) as { count: number }
        ).count,
        0,
      );
    },
  );
}
