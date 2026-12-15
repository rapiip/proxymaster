import { parse } from "csv-parse/sync";
import { z } from "zod";
import { check, Problem, open, seal, fingerprint, log, type DB } from "./db";
import { proxy, settings, type ProxyInput, type Settings, id, ids } from "./schema";
import { reliabilities, reliabilitySql } from "./reliability";
export type Auth = { username: string; password: string };
export const bracket = (s: string) => (s.includes(":") ? "[" + s + "]" : s);
export function line(input: string) {
  const match =
    /^(?:([a-z0-9]+):\/\/)?(?:([^@:/]*):([^@]*)@)?(\[[^\]]+\]|[^:@/\s]+):(\d+)(?::([^:]*):(.*))?\/?$/i.exec(
      input.trim(),
    );
  check(
    match && !(match[2] !== undefined && match[6] !== undefined),
    "Expected host:port or a proxy URL with optional credentials",
  );
  const [, scheme, u, p, host, port, u2, p2] = match;
  return {
    protocol: scheme?.toLowerCase(),
    host,
    port,
    username: u === undefined ? u2 : decodeURIComponent(u),
    password: p === undefined ? p2 : decodeURIComponent(p),
  };
}
function records(raw: string): unknown[] {
  const s = raw.trim();
  check(s, "Paste or upload records first");
  if (
    s.startsWith("{") ||
    (s.startsWith("[") && !/^\[[a-f\d:.]+\]:/i.test(s))
  ) {
    try {
      const v = JSON.parse(s);
      return Array.isArray(v) ? v : [v];
    } catch {
      return s.split(/\r?\n/).map((x) => {
        try {
          return JSON.parse(x);
        } catch {
          return null;
        }
      });
    }
  }
  const first = s.split("\n", 1)[0];
  const textEndpoint =
    /^[^,]*:\/\//.test(first) ||
    /^[^,]+:\d+:/.test(first) ||
    /^[^,:]+:.*@[^,]+:\d+\/?\s*$/.test(first);
  if (first.includes(",") && !textEndpoint) {
    try {
      const rows: string[][] = parse(s, {
        skip_empty_lines: true,
        relax_column_count: true,
        bom: true,
      });
      const header = rows[0].map((x) => x.trim().toLowerCase());
      const named =
        (header.includes("host") && header.includes("port")) ||
        header.includes("proxy");
      if (named) {
        check(new Set(header).size === header.length, "Duplicate CSV headers");
        rows.shift();
      }
      return rows.map((row) => {
        const keys = named
          ? header
          : ["host", "port", "username", "password", "protocol"];
        if ((named && row.length !== keys.length) || row.length > keys.length)
          return null;
        const obj = Object.fromEntries(row.map((v, i) => [keys[i], v]));
        return "host" in obj ? obj : obj.proxy;
      });
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw new Problem("Malformed CSV quoting. Fix the file and retry.");
    }
  }
  return s.split(/\r?\n/).filter((x) => x.trim());
}
export const identity = (p: ProxyInput) =>
  fingerprint(JSON.stringify([p.protocol, p.host, p.port, p.username || ""]));
export function parseRows(raw: string) {
  const rows = records(raw);
  check(
    rows.length > 0 && rows.length <= 50000,
    "Use batches of 1–50,000 records",
  );
  return rows.map((v, i) => {
    try {
      const parsed = proxy.safeParse(typeof v === "string" ? line(v) : v);
      if (!parsed.success)
        return {
          row: i + 1,
          error: parsed.error.issues
            .map((x) => x.path.join(".") + " " + x.message)
            .join(", "),
        };
      return { row: i + 1, p: parsed.data };
    } catch (e) {
      return {
        row: i + 1,
        error:
          e instanceof Problem
            ? e.message
            : "Invalid escaping or record syntax",
      };
    }
  });
}
export async function preview(c: DB, raw: string) {
  const rows = parseRows(raw),
    known = new Set(
      (
        await c.query(
          "select identity from proxies where identity=any($1::text[])",
          [rows.flatMap((r) => (r.p ? [identity(r.p)] : []))],
        )
      ).rows.map((r) => r.identity),
    );
  return rows.map(({ row, p, error }) => {
    if (!p) return { row, error };
    const key = identity(p),
      duplicate = known.has(key);
    known.add(key);
    return {
      row,
      duplicate,
      address: p.protocol + "://" + bracket(p.host) + ":" + p.port,
    };
  });
}
export async function save(
  c: DB,
  p: ProxyInput,
  edit?: string,
  copy?: string,
  skip = false,
) {
  const old =
    edit || copy
      ? (
          await c.query("select * from proxies where id=$1 for update", [
            edit || copy,
          ])
        ).rows[0]
      : null;
  check((!edit && !copy) || old, "Proxy missing");
  check(!(edit && copy), "Choose either edit or copy");
  check(
    !(p.clear && p.username),
    "Remove credentials or supply replacements, not both",
  );
  if (old?.secret && !p.clear && !p.username)
    check(
      old.host === p.host && old.port === p.port && old.protocol === p.protocol,
      "Re-enter credentials or remove them before changing the destination or protocol",
    );
  const auth = p.clear
    ? undefined
    : p.username
      ? { username: p.username, password: p.password || "" }
      : old?.secret
        ? open<Auth>(old.secret, old.identity)
        : undefined;
  check(
    !p.protocol.startsWith("socks4") || !auth?.password,
    "Clear the password for SOCKS4",
  );
  const key = identity({ ...p, username: auth?.username }),
    changed = old && (key !== old.identity || !!p.username || p.clear);
  const { username, password, clear, ...fields } = p;
  void username;
  void password;
  void clear;
  const data = {
    ...fields,
    name: p.name || bracket(p.host) + ":" + p.port,
    identity: key,
    secret: auth ? seal(auth, key) : null,
  };
  const keys = Object.keys(data),
    values = Object.values(data);
  const sql = edit
    ? "update proxies set " +
      keys.map((k, i) => k + "=$" + (i + 1)).join(",") +
      ",updated=now(),revision=revision+1,due=now()" +
      (changed
        ? ",status='Unknown',latency=null,ip=null,failures=0,tested=null,success=null,failed=null"
        : "") +
      " where id=$" +
      (keys.length + 1)
    : "insert into proxies(" +
      keys.join(",") +
      ") values(" +
      keys.map((_, i) => "$" + (i + 1)).join(",") +
      ")" +
      (skip ? " on conflict(identity) do nothing" : "");
  const pid = (
    await c.query(sql + " returning id", edit ? [...values, edit] : values)
  ).rows[0]?.id;
  if (pid && !skip)
    await log(
      c,
      edit ? "Proxy updated" : "Proxy created",
      p.protocol + " · " + p.host,
      pid,
    );
  return pid;
}
export const filters = z
  .strictObject({
    q: z.string().max(250),
    country: z.string(),
    protocol: z.string(),
    provider: z.string(),
    kind: z.string(),
    gid: id,
    status: z.string(),
    min: z.coerce.number().int().min(0).max(2147483647),
    max: z.coerce.number().int().min(0).max(2147483647),
    from: z.iso.date(),
    to: z.iso.date(),
    ids,
    countries: z.array(z.string()),
    groups: z.array(id),
    protocols: z.array(z.string()),
    enabled: z.boolean(),
    reliability: z.enum(reliabilities),
    minUptime: z.coerce.number().min(0).max(100),
    minChecks: z.coerce.number().int().min(0).max(1000000000),
  })
  .partial();
export const escapeLike = (value: string) => value.replace(/[!%_]/g, "!$&");
export function where(input: unknown, s: Settings = settings.parse({})) {
  const f = filters.parse(input ?? {}),
    values: unknown[] = [],
    parts = ["true"];
  function add(sql: string, v: unknown) {
    values.push(v);
    parts.push(sql.replaceAll("?", "$" + values.length));
  }
  if (f.q)
    add(
      "concat_ws(' ',name,host,ip,provider,country,city,array_to_string(tags,' ')) ilike '%'||?||'%' escape '!'",
      escapeLike(f.q),
    );
  for (const k of [
    "country",
    "protocol",
    "provider",
    "kind",
    "gid",
    "status",
    "enabled",
  ] as const)
    if (f[k] !== undefined) add(k + "=?", f[k]);
  for (const [k, v] of Object.entries({
    id: f.ids,
    country: f.countries,
    gid: f.groups,
    protocol: f.protocols,
  }))
    if (v) add(k + "=any(?)", v);
  if (f.min !== undefined) add("latency>=?", f.min);
  if (f.max !== undefined) add("latency<=?", f.max);
  if (f.minUptime !== undefined) add("uptime>=?", f.minUptime);
  if (f.minChecks !== undefined) add("checks>=?", f.minChecks);
  if (f.reliability) {
    const p1 = "$" + (values.length + 1),
      p2 = "$" + (values.length + 2),
      p3 = "$" + (values.length + 3),
      p4 = "$" + (values.length + 4);
    values.push(s.reliableChecks, s.reliableUptime, s.watchUptime, f.reliability);
    parts.push(reliabilitySql(p1, p2, p3) + "=" + p4);
  }
  if (f.from) add("created>=?::date", f.from);
  if (f.to) add("created<?::date+interval '1 day'", f.to);
  return { sql: parts.join(" and "), values };
}
export const exportOptions = z.object({
  format: z.enum(["txt", "csv", "json", "jsonl"]),
  template: z.enum(["host", "legacy", "url", "auth"]),
  mode: z.enum(["omit", "masked", "include"]),
});
export function renderExport(
  rows: (ProxyInput & { secret?: string; identity: string })[],
  o: z.infer<typeof exportOptions>,
) {
  const data = rows.map((r) => {
    const a =
      r.secret && o.mode !== "omit"
        ? o.mode === "masked"
          ? { username: "***", password: "***" }
          : open<Auth>(r.secret, r.identity)
        : undefined;
    const hp = bracket(r.host) + ":" + r.port,
      auth = a
        ? encodeURIComponent(a.username) +
          ":" +
          encodeURIComponent(a.password) +
          "@"
        : "";
    const value =
      o.template === "host"
        ? hp
        : o.template === "legacy"
          ? hp + (a ? ":" + a.username + ":" + a.password : "")
          : r.protocol + "://" + (o.template === "auth" ? auth : "") + hp;
    return {
      name: r.name,
      protocol: r.protocol,
      host: r.host,
      port: r.port,
      provider: r.provider,
      country: r.country,
      code: r.code,
      kind: r.kind || "Unknown",
      ...(o.template === "legacy" || o.template === "auth" ? a : {}),
      proxy: value,
    };
  });
  if (o.format === "json") return JSON.stringify(data, null, 2);
  if (o.format === "jsonl")
    return data.map((x) => JSON.stringify(x)).join("\n");
  if (o.format === "txt") return data.map((x) => x.proxy).join("\n");
  const keys = [...new Set(data.flatMap((x) => Object.keys(x)))];
  const quote = (s: string) =>
    '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"';
  return [
    keys.join(","),
    ...data.map((x) =>
      keys.map((k) => quote(String(Reflect.get(x, k) ?? ""))).join(","),
    ),
  ].join("\r\n");
}
