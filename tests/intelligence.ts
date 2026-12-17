import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import type { Result } from "../lib/network";
import { freshIpComparison } from "../ui/ip-comparison";

type Request = (
  action: string,
  input?: unknown,
  status?: number,
) => Promise<unknown>;
const compact = "2001:db8::5";
const expanded = "2001:0db8:0000:0000:0000:0000:0000:0005";
const observed = "2026-12-16T03:22:00.000Z";
const passed: Result = {
  ip: expanded,
  ok: true,
  error: null,
  geo: { country: "Observed", code: "GB", city: "Observed city", observed_at: observed },
  tcp: null,
  tls: null,
  ttfb: null,
  total: null,
  latency: 8,
  http: null,
  dns: "fixture",
};

export async function testIntelligence(t: TestContext, request: Request) {
  const { pool, tx, fingerprint, seal } = await import("../lib/db");
  const { record, recordDirect } = await import("../lib/monitor");
  const { normalize } = await import("../lib/providers");
  const { settings } = await import("../lib/schema");

  await t.test(
    "IPv6 variants share a provider match and retain existing endpoint credentials",
    async () => {
      assert.equal(
        normalize(compact, { ip: expanded, country: "Fixture" }, "ipwho", "")
          .country,
        "Fixture",
      );
      assert.throws(
        () => normalize(compact, { ip: "2001:db8::6" }, "ipwho", ""),
        /no matching result/,
      );
      const legacy = randomUUID();
      const auth = { username: "legacy", password: "fixture" };
      const priorIdentity = fingerprint(
        JSON.stringify(["http", expanded, 31289, auth.username]),
      );
      await pool.query(
        "insert into proxies(id,name,host,port,protocol,identity,secret,monitor) values($1,'Legacy IPv6',$2,31289,'http',$3,$4,false)",
        [legacy, expanded, priorIdentity, seal(auth, priorIdentity)],
      );
      const preview = (await request("preview", {
        raw: `http://legacy:fixture@[${compact}]:31289`,
      })) as { duplicate?: boolean }[];
      assert.equal(preview[0]?.duplicate, true);
      await request(
        "save",
        { proxy: { host: compact, port: 31289, username: auth.username } },
        409,
      );
      await request("save", {
        id: legacy,
        proxy: { host: compact, port: 31289 },
      });
      const saved = (
        await pool.query(
          "select measurement_generation,host,secret is not null as authenticated from proxies where id=$1",
          [legacy],
        )
      ).rows[0];
      assert.deepEqual(saved, {
        measurement_generation: 0,
        host: compact,
        authenticated: true,
      });
      const duplicates = (await request("preview", {
        raw: `http://[${compact}]:31290\nhttp://[${expanded}]:31290`,
      })) as { duplicate?: boolean }[];
      assert.deepEqual(
        duplicates.map((row) => row.duplicate),
        [false, true],
      );
    },
  );

  await t.test(
    "observations preserve manual metadata and equivalent IPs do not create change events",
    async () => {
      const id = randomUUID();
      await pool.query(
        "insert into proxies(id,name,host,port,protocol,identity,country,code,monitor) values($1::uuid,'Geo fixture','geo-test.invalid',32198,'http',($1::uuid)::text,'Expected','ID',false)",
        [id],
      );
      const config = settings.parse({ provider: "ipwho" });
      const current = (
        await pool.query("select geo_revision from settings where id=1")
      ).rows[0].geo_revision;
      await tx((c) => record(c, id, 0, passed, config, current));
      await tx((c) =>
        record(c, id, 0, { ...passed, ip: compact }, config, current),
      );
      await recordDirect(passed);
      await recordDirect({ ...passed, ip: compact });
      const proxy = (
        await pool.query(
          "select country,code,city,ip,observed_geo,observed_geo_at,manual_geo from inventory where id=$1",
          [id],
        )
      ).rows[0];
      assert.deepEqual(
        {
          country: proxy.country,
          code: proxy.code,
          city: proxy.city,
          ip: proxy.ip,
        },
        { country: "Expected", code: "ID", city: "Observed city", ip: compact },
      );
      assert.equal(proxy.manual_geo.city, "");
      assert.equal(proxy.observed_geo.country, "Observed");
      assert.equal(proxy.observed_geo.source, "ipwho");
      assert.equal(proxy.observed_geo_at.toISOString(), observed);
      const changes = await pool.query(
        "select changed from tests where ip=$1 and (pid=$2 or pid is null) order by id desc limit 3",
        [compact, id],
      );
      assert.deepEqual(changes.rows, [
        { changed: false },
        { changed: false },
        { changed: false },
      ]);

      await tx((c) =>
        record(
          c,
          id,
          0,
          {
            ...passed,
            ip: "2001:db8::99",
            geo: { warning: "fixture unavailable" },
          },
          config,
          current,
        ),
      );
      const replaced = (
        await pool.query(
          "select country,observed_geo,observed_geo_at from proxies where id=$1",
          [id],
        )
      ).rows[0];
      assert.deepEqual(replaced, {
        country: "Expected",
        observed_geo: {},
        observed_geo_at: null,
      });
    },
  );

  await t.test(
    "provider changes advance cache revision and fence an in-flight observation",
    async () => {
      const id = randomUUID();
      await pool.query(
        "insert into proxies(id,name,host,port,protocol,identity,monitor) values($1::uuid,'Cache fixture','geo-cache-test.invalid',32198,'http',($1::uuid)::text,false)",
        [id],
      );
      const previous = (
        await pool.query(
          "select config,secret,geo_revision from settings where id=1",
        )
      ).rows[0];
      try {
        await pool.query(
          "update settings set config=config||'{\"connect\":8}'::jsonb where id=1",
        );
        const before = (
          await pool.query("select geo_revision from settings where id=1")
        ).rows[0];
        assert.equal(before.geo_revision, previous.geo_revision);
        await pool.query(
          "update settings set secret='new-synthetic-ciphertext' where id=1",
        );
        const after = (
          await pool.query("select geo_revision from settings where id=1")
        ).rows[0];
        assert.equal(
          BigInt(after.geo_revision),
          BigInt(previous.geo_revision) + 1n,
        );
        await tx((c) =>
          record(
            c,
            id,
            0,
            passed,
            settings.parse({ provider: "ipwho" }),
            previous.geo_revision,
          ),
        );
        const current = (
          await pool.query("select ip,observed_geo from proxies where id=$1", [
            id,
          ])
        ).rows[0];
        assert.deepEqual(current, { ip: compact, observed_geo: {} });
      } finally {
        await pool.query("update settings set config=$1,secret=$2 where id=1", [
          previous.config,
          previous.secret,
        ]);
      }
    },
  );

  await t.test(
    "IP comparison requires recent successes on both connection paths",
    () => {
      const now = Date.parse("2026-12-16T12:00:00Z");
      const time = (minutes: number) =>
        new Date(now + minutes * 60000).toISOString();
      assert.ok(freshIpComparison(time(-2), time(-1), time(-1), now));
      assert.ok(!freshIpComparison(time(-2), time(-16), time(-16), now));
      assert.ok(!freshIpComparison(time(-2), time(-10), time(-1), now));
      assert.ok(!freshIpComparison(time(-16), time(-2), time(-2), now));
    },
  );
}
