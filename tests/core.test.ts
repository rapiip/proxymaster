import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { seal, open, verify, hash } from "../lib/db";
import { parseRows, identity, renderExport, where } from "../lib/inventory";
import { allowed, pin, trusted } from "../lib/network";
import { health } from "../lib/monitor";
import { classify } from "../lib/reliability";
import { settings, profile } from "../lib/schema";
import { choose } from "../lib/rotation";
process.env.MASTER_KEY = randomBytes(32).toString("hex");
test("text forms, IPv6, URL escaping, invalid lines retained", () => {
  const rows = parseRows(
    "host:80\nhost:80:u:p:a\nu:p@host:81\nhttps://host:443\nsocks5://u:a%40b@[2001:db8::2]:1080\nftp://host:1\nhost:70000\nbad",
  );
  assert.equal(rows.length, 8);
  assert.equal(rows[1].p?.password, "p:a");
  assert.equal(rows[4].p?.password, "a@b");
  assert.equal(rows.filter((x) => x.error).length, 3);
});
test("CSV, JSON, JSONL and malformed input", () => {
  assert.equal(
    parseRows('host,port,password,username\na,80,"a,b",u')[0].p?.password,
    "a,b",
  );
  assert.equal(parseRows('["host:80",null]').length, 2);
  assert.equal(parseRows('{"host":"a","port":1}\n{bad}')[1].p, undefined);
  assert.throws(() => parseRows('host,port\n"broken,123'));
});
test("endpoint identity allows distinct accounts, treats password changes as duplicates", () => {
  const [a, b, c] = parseRows("Host:80:u:a\nhost:80:u:b\nhost:80:v:b");
  assert.equal(identity(a.p!), identity(b.p!));
  assert.notEqual(identity(a.p!), identity(c.p!));
});
test("CSV accounts with @ and text passwords with commas retain their credentials", () => {
  assert.equal(
    parseRows("example.org,80,me@example.org,pass")[0].p?.username,
    "me@example.org",
  );
  assert.equal(parseRows("user:a,b@example.org:80")[0].p?.password, "a,b");
  assert.equal(parseRows("example.org:80:user:a,b")[0].p?.password, "a,b");
});
test("authenticated encryption binds context and rejects tampering", () => {
  const x = seal("secret", "a");
  assert.notEqual(x, seal("secret", "a"));
  assert.equal(open(x, "a"), "secret");
  assert.throws(() => open(x, "b"));
  const buf = Buffer.from(x, "base64");
  buf[15] ^= 1;
  assert.throws(() => open(buf.toString("base64"), "a"));
});
test("salted administrator hashes", async () => {
  const h = await hash("abc");
  assert.ok(await verify("abc", h));
  assert.ok(!(await verify("bad", h)));
  assert.ok(!(await verify("abc", "malformed")));
  assert.ok(!(await verify("abc", "salt.short")));
  assert.notEqual(h, await hash("abc"));
});
test("export omission, masking, opt-in roundtrip and spreadsheet escaping", () => {
  const p = parseRows("socks5://user:private%40key@example.com:1080")[0].p!,
    k = identity(p),
    row = {
      ...p,
      name: "=bad",
      identity: k,
      secret: seal({ username: p.username, password: p.password }, k),
    };
  for (const format of ["txt", "csv", "json", "jsonl"] as const) {
    for (const mode of ["omit", "masked"] as const)
      assert.doesNotMatch(
        renderExport([row], { format, mode, template: "auth" }),
        /private/,
      );
    const text = renderExport([row], {
      format,
      mode: "include",
      template: "auth",
    });
    assert.equal(parseRows(text)[0].p?.password, "private@key");
    if (format === "csv") assert.match(text, /'=bad/);
  }
});
test("SSRF blocks special addresses, mixed representations and unapproved endpoints", async () => {
  for (const ip of [
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "0.0.0.0",
    "169.254.169.254",
    "100.100.100.200",
    "168.63.129.16",
    "fd00:ec2::254",
    "fe80::1",
    "10.0.0.2",
    "192.0.2.1",
    "224.0.0.1",
  ])
    assert.equal(allowed(ip), false, ip);
  assert.ok(allowed("10.0.0.2", ["10.0.0.0/24"]));
  assert.ok(allowed("10.0.0.2", ["not-a-cidr", "10.0.0.0/24"]));
  assert.ok(!allowed("10.0.0.2", ["bad-cidr"]));
  assert.ok(!allowed("127.0.0.1", ["0.0.0.0/0"]));
  assert.ok(allowed("8.8.8.8"));
  await assert.rejects(pin("localhost"));
  await assert.rejects(pin("missing.invalid"));
  assert.throws(() => trusted("file:///etc/passwd", "CHECK_URLS"));
});
test("search stays parameterized", () => {
  const q = "x' or true --";
  assert.ok(!where({ q }).sql.includes(q));
  assert.throws(() => where({ gid: "bogus", ids: ["x"] }));
  assert.throws(() => where({ gid: "bogus" }));
  assert.throws(() => where({ protcol: "https" }));
  assert.deepEqual(where({ q: "100%_!" }).values, ["100!%!_!!"]);
});
test("threshold, latency and recovery", () => {
  const s = settings.parse({}),
    bad = { ok: false, latency: null },
    good = { ok: true, latency: 5 };
  assert.equal(health("Unknown", 0, bad, s), "Unstable");
  assert.equal(health("Unstable", 2, bad, s), "Offline");
  assert.equal(health("Offline", 3, good, s), "Healthy");
  assert.equal(health("Offline", 3, good, { ...s, recover: false }), "Offline");
  assert.equal(health("Healthy", 0, { ...good, latency: 2000 }, s), "Unstable");
});
test("selection strategies, stickiness and empty pools", () => {
  const items = [
      { id: "a", name: "a", weight: 1, latency: 90 },
      { id: "b", name: "b", weight: 4, latency: 5 },
    ],
    p = profile.parse({
      name: "pool",
      gid: null,
      primary: null,
      strategy: "Round robin",
      max: 0,
      sticky: false,
      unstable: false,
      cooldown: 0,
      retries: 1,
    });
  assert.equal(choose(items, p, 3, null).id, "b");
  assert.equal(choose(items, { ...p, sticky: true }, 1, "a").id, "a");
  for (const strategy of [
    "Lowest latency",
    "Weighted random",
    "Random",
    "Failover",
  ] as const)
    assert.equal(
      choose(items, { ...p, strategy, primary: "b" }, 0, null, () => 1).id,
      "b",
    );
  assert.throws(() => choose([], p, 0, null));
});
test("reliability classification, settings guardrails and parameterized tier filters", () => {
  const s = settings.parse({});
  assert.equal(
    classify({ enabled: true, status: "Healthy", checks: 5, uptime: 100, fresh: true }, s),
    "Verified",
  );
  assert.equal(
    classify({ enabled: true, status: "Healthy", checks: 4, uptime: 100, fresh: true }, s),
    "Collecting",
  );
  assert.equal(
    classify({ enabled: true, status: "Offline", checks: 2, uptime: 0, fresh: false }, s),
    "Unreliable",
  );
  assert.equal(
    classify({ enabled: true, status: "Healthy", checks: 8, uptime: 62.5, fresh: true }, s),
    "Unreliable",
  );
  assert.equal(
    classify({ enabled: true, status: "Unstable", checks: 8, uptime: 100, fresh: true }, s),
    "Watch",
  );
  assert.equal(
    classify({ enabled: true, status: "Healthy", checks: 8, uptime: 87.5, fresh: true }, s),
    "Watch",
  );
  assert.equal(
    classify({ enabled: false, status: "Healthy", checks: 8, uptime: 100, fresh: true }, s),
    "Watch",
  );
  assert.equal(
    classify({ enabled: true, status: "Healthy", checks: 8, uptime: 100, fresh: false }, s),
    "Watch",
  );
  assert.equal(s.retentionDays, 30);
  assert.equal(settings.parse({ retentionDays: 0 }).retentionDays, 0);
  assert.throws(() => settings.parse({ retentionDays: -1 }));
  assert.throws(() =>
    settings.parse({ reliableUptime: 80, watchUptime: 80 }),
  );
  const f = where({ reliability: "Verified", minUptime: 95, minChecks: 5 }, s);
  assert.ok(f.sql.includes("uptime>=$"));
  assert.ok(f.sql.includes("checks>=$"));
  assert.deepEqual(f.values, [95, 5, 5, 95, 70, 5, "Verified"]);
});
