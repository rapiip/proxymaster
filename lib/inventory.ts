import { parse } from "csv-parse/sync";
import { z } from "zod";
import { check, Problem, open, seal, fingerprint, log, type DB } from "./db";
import { proxy, settings, type ProxyInput, type Settings, id, ids } from "./schema";
import { reliabilities, reliabilityParams, reliabilitySql } from "./reliability";
import { canonicalHost } from "./ip";
import {
  bracket,
  exportFormats,
  exportModes,
  exportTemplates,
  formatExport,
  maxTransferRecords,
  type Auth,
} from "./transfer-format";
export { bracket, type Auth };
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
type SourceRecord = { row: number; value?: unknown; error?: string };

function csvRecords(source: string, legacyProgress: boolean) {
  // csv-parse's headerless overload does not model the record wrapper for info.
  const parsed = parse(source, {
    skip_empty_lines: true,
    relax_column_count: true,
    bom: true,
    info: true,
    ...(legacyProgress ? {} : { record_delimiter: ["\r\n", "\n", "\r"] }),
  }) as unknown as { record: string[]; info: { bytes: number } }[];
  const bytes = Buffer.from(source);
  const countLines = (text: string) => text.match(/\r\n|[\r\n]/g)?.length ?? 0;
  let offset = 0;
  let line = 1;
  return parsed.flatMap(({ record, info }) => {
    // Parser line counters count CR and LF separately inside quoted fields.
    // Byte offsets keep record positions correct for multiline and UTF-8 input.
    const chunk = bytes.subarray(offset, info.bytes).toString("utf8");
    const row = line + countLines(chunk.match(/^(?:\r\n|[\r\n])+/)?.[0] ?? "");
    offset = info.bytes;
    line += countLines(chunk);
    return legacyProgress || chunk.trim() ? [{ record, row }] : [];
  });
}

function records(raw: string, legacyProgress: boolean): SourceRecord[] {
  const s = raw.trim();
  check(s, "Paste or upload records first");
  const source = legacyProgress ? s : raw.replace(/^\uFEFF/, "");
  const lines = (keepBlank = false) =>
    source
      .split(legacyProgress ? /\r?\n/ : /\r\n|\n|\r/)
      .map((value, i) => ({ row: i + 1, value }))
      .filter(({ value }) => keepBlank || value.trim());
  if (
    s.startsWith("{") ||
    (s.startsWith("[") && !/^\[[a-f\d:.]+\]:/i.test(s))
  ) {
    try {
      const v = JSON.parse(s);
      return Array.isArray(v)
        ? v.map((value, i) => ({ row: i + 1, value }))
        : [{ row: source.slice(0, source.search(/\S/)).split(/\r\n|\n|\r/).length, value: v }];
    } catch {
      return lines(legacyProgress).map(({ row, value }) => {
        try {
          return { row, value: JSON.parse(value) };
        } catch {
          return { row, error: "Invalid JSONL record" };
        }
      });
    }
  }
  const first = s.split(legacyProgress ? /\n/ : /\r\n|\n|\r/, 1)[0];
  const textEndpoint =
    /^[^,]*:\/\//.test(first) ||
    /^[^,]+:\d+:/.test(first) ||
    /^[^,:]+:.*@[^,]+:\d+\/?\s*$/.test(first);
  if (first.includes(",") && !textEndpoint) {
    try {
      const rows = csvRecords(source, legacyProgress);
      const header = rows[0]?.record.map((x) => x.trim().toLowerCase()) || [];
      const named =
        (header.includes("host") && header.includes("port")) ||
        header.includes("proxy");
      if (named) {
        check(new Set(header).size === header.length, "Duplicate CSV headers");
        rows.shift();
      }
      return rows.map(({ record, row }) => {
        const keys = named
          ? header
          : ["host", "port", "username", "password", "protocol"];
        if ((named && record.length !== keys.length) || record.length > keys.length)
          return { row, error: "Unexpected number of CSV columns" };
        const obj = Object.fromEntries(record.map((v, i) => [keys[i], v]));
        return { row, value: "host" in obj ? obj : obj.proxy };
      });
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw new Problem("Malformed CSV quoting. Fix the file and retry.");
    }
  }
  return lines();
}
export const identity = (p: ProxyInput) =>
  fingerprint(JSON.stringify([p.protocol, canonicalHost(p.host), p.port, p.username || ""]));

async function legacyIpv6Identities(c: DB, wanted: ProxyInput[], exclude?: string) {
  const ipv6 = wanted.filter((row) => row.host.includes(":") && !row.host.includes("%"));
  if (!ipv6.length) return [];
  const { rows } = await c.query<ProxyInput & { identity: string; secret: string | null }>(
    `select distinct p.host,p.port,p.protocol,p.identity,p.secret
     from unnest($1::text[],$2::integer[],$3::text[]) as wanted(host,port,protocol)
     join proxies p on p.port=wanted.port and p.protocol=wanted.protocol
       and strpos(p.host,':')>0 and proxy_ipv6_address(p.host)=proxy_ipv6_address(wanted.host)
       and p.host<>wanted.host
     where p.id is distinct from $4::uuid`,
    [ipv6.map((p) => canonicalHost(p.host)), ipv6.map((p) => p.port), ipv6.map((p) => p.protocol), exclude ?? null],
  );
  return rows.map((row) => identity({
    ...row,
    username: row.secret ? open<Auth>(row.secret, row.identity).username : undefined,
  }));
}
export function parseRows(raw: string, legacyProgress = false) {
  const rows = records(raw, legacyProgress);
  check(
    rows.length > 0 && rows.length <= maxTransferRecords,
    "Use batches of 1–50,000 records",
  );
  return rows.map(({ row, value, error }) => {
    if (error) return { row, error };
    try {
      const parsed = proxy.safeParse(typeof value === "string" ? line(value) : value);
      if (!parsed.success)
        return {
          row,
          error: parsed.error.issues
            .map((x) => x.path.join(".") + " " + x.message)
            .join(", "),
        };
      return { row, p: parsed.data };
    } catch (e) {
      return {
        row,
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
    inputs = rows.flatMap((row) => row.p ? [row.p] : []),
    known = new Set(
      (
        await c.query(
          "select identity from proxies where identity=any($1::text[])",
          [inputs.map(identity)],
        )
      ).rows.map((r) => r.identity),
    );
  for (const alias of await legacyIpv6Identities(c, inputs)) known.add(alias);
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
          await c.query(
            "select * from proxies where id=$1 and archived_at is null for update",
            [edit || copy],
          )
        ).rows[0]
      : null;
  check((!edit && !copy) || old, "Proxy missing");
  check(!(edit && copy), "Choose either edit or copy");
  const sameDestination = old && canonicalHost(old.host) === canonicalHost(p.host) && old.port === p.port && old.protocol === p.protocol;
  if (old?.secret && !p.clear && !p.username)
    check(
      sameDestination,
      "Re-enter credentials or remove them before changing the destination or protocol",
    );
  const oldAuth = old?.secret ? open<Auth>(old.secret, old.identity) : undefined;
  const auth = p.clear
    ? undefined
    : p.username
      ? { username: p.username, password: p.password || "" }
      : oldAuth;
  check(
    !p.protocol.startsWith("socks4") || !auth?.password,
    "Clear the password for SOCKS4",
  );
  const key = identity({ ...p, username: auth?.username }),
    changed =
      old &&
      (!sameDestination ||
        auth?.username !== oldAuth?.username ||
        auth?.password !== oldAuth?.password);
  if (p.host.includes(":") && (await legacyIpv6Identities(c, [p], edit)).includes(key)) {
    if (skip) return undefined;
    throw new Problem("Duplicate proxy endpoint and credentials", 409);
  }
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
        ? ",measurement_generation=measurement_generation+1,status='Unknown',latency=null,ip=null,failures=0,tested=null,success=null,failed=null,observed_geo='{}',observed_geo_at=null"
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
export function where(
  input: unknown,
  s: Settings = settings.parse({}),
  archive: "active" | "archived" = "active",
) {
  const f = filters.parse(input ?? {}),
    values: unknown[] = [],
    parts = [archive === "archived" ? "archived_at is not null" : "archived_at is null"];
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
    const p = values.length;
    values.push(...reliabilityParams(s), f.reliability);
    parts.push(reliabilitySql(p) + "=$" + (p + 5));
  }
  if (f.from) add("created>=?::date", f.from);
  if (f.to) add("created<?::date+interval '1 day'", f.to);
  return { sql: parts.join(" and "), values };
}
export const exportOptions = z
  .object({
    format: z.enum(exportFormats),
    template: z.enum(exportTemplates),
    mode: z.enum(exportModes),
  })
  .refine(
    ({ template, mode }) => mode === "omit" || template === "auth" || template === "legacy",
    "Choose an authentication template to export credentials",
  );
export function renderExport(
  rows: (ProxyInput & { secret?: string; identity: string })[],
  o: z.infer<typeof exportOptions>,
) {
  return formatExport(
    rows.map(({ secret, identity, ...row }) => ({
      ...row,
      authenticated: !!secret,
      auth: secret && o.mode === "include" ? open<Auth>(secret, identity) : undefined,
    })),
    o,
  );
}
