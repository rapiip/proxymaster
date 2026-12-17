import { adapters, normalize } from "./providers";
import { transport } from "./transport";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { check, Problem } from "./db";
import { list, type Settings } from "./schema";
import { createHash } from "node:crypto";
import { canonicalIp } from "./ip";

export type Endpoint = {
  host: string;
  port: number;
  protocol: string;
  secret?: string;
  identity: string;
};
export function allowed(ip: string, privateRanges: string[] = []) {
  if (!isIP(ip)) return false;
  const a = ipaddr.process(ip),
    range = a.range();
  if (
    a.toString() === "168.63.129.16" ||
    a.toString() === "100.100.100.200" ||
    a.toString() === "fd00:ec2::254"
  )
    return false;
  if (range === "private" || range === "uniqueLocal")
    return privateRanges.some((s) => {
      try {
        const [net, n] = ipaddr.parseCIDR(s);
        return a.kind() === net.kind() && a.match(net, n);
      } catch {
        return false;
      }
    });
  return (
    range === "unicast" &&
    (a.kind() === "ipv4" || a.match(ipaddr.parse("2000::"), 3)) &&
    !a.toString().startsWith("2001:db8:")
  );
}
export async function pin(host: string, proxy = false) {
  const addresses = await Promise.race([
    lookup(host, { all: true }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error()), 5000).unref(),
    ),
  ]).catch(() => {
    throw new Problem("DNS lookup failed");
  });
  check(
    addresses.length &&
      addresses.every((a) =>
        allowed(a.address, proxy ? list("PRIVATE_PROXY_CIDRS") : []),
      ),
    "DNS returned a restricted address",
  );
  return (addresses.find((a) => a.family === 4) || addresses[0]).address;
}
export function trusted(value: string, key: string) {
  check(
    list(key).includes(value),
    "Endpoint is outside the operator allowlist",
  );
  const u = new URL(value);
  check(
    u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.hash &&
      !u.port &&
      !isIP(u.hostname.replace(/[\[\]]/g, "")),
    "Use a trusted HTTPS hostname on port 443",
  );
  return u;
}
export type Timing = {
  tcp: number | null;
  tls: number | null;
  ttfb: number | null;
  total: number | null;
  latency: number | null;
  http: number | null;
  dns: string;
};
export type Result = Timing & {
  ok: boolean;
  ip: string | null;
  error: string | null;
  geo: Record<string, string>;
};
const blank = (): Timing => ({
  tcp: null,
  tls: null,
  ttfb: null,
  total: null,
  latency: null,
  http: null,
  dns: "Not checked",
});
const GEO_TTL_MS = 6 * 60 * 60 * 1000;
const GEO_CACHE_MAX = 5000;
const geoCache = new Map<
  string,
  { expires: number; data: Record<string, string> }
>();
export function clearGeoCache() {
  geoCache.clear();
}
export async function intel(
  ip: string,
  s: Settings,
  key: string,
  signal: AbortSignal,
  bypassCache = false,
  revision = "0",
) {
  const address = canonicalIp(ip);
  check(address && allowed(address), "A public IP is required");
  if (s.provider === "off") return {};
  const keyFingerprint = key && createHash("sha256").update(key).digest("hex");
  const cacheKey = JSON.stringify([
    s.provider,
    s.geo,
    revision,
    keyFingerprint,
    address,
  ]);
  const now = Date.now();
  if (!bypassCache) {
    const hit = geoCache.get(cacheKey);
    if (hit && hit.expires > now) return { ...hit.data };
    if (hit) geoCache.delete(cacheKey);
  }
  const adapter = adapters[s.provider],
    u = trusted(s.geo, "GEO_URLS");
  u.pathname = u.pathname.replace(/\/?$/, "/") + address + adapter.suffix;
  if (key) u.searchParams.set(adapter.key, key);
  const v = await transport(u, s, blank(), signal, undefined, pin);
  const data = { ...normalize(address, v, s.provider, key), observed_at: new Date().toISOString() };
  if (geoCache.size >= GEO_CACHE_MAX) {
    const oldest = geoCache.keys().next().value;
    if (oldest) geoCache.delete(oldest);
  }
  geoCache.set(cacheKey, { expires: now + GEO_TTL_MS, data });
  return { ...data };
}
export async function probe(
  s: Settings,
  key: string,
  signal: AbortSignal,
  p?: Endpoint,
  resolve = pin,
  ca?: Buffer,
  geoRevision = "0",
): Promise<Result> {
  const t = blank();
  try {
    const v = await transport(
        trusted(s.url, "CHECK_URLS"),
        s,
        t,
        signal,
        p,
        resolve,
        ca,
      ),
      ip = canonicalIp(typeof v === "string" ? v : v?.ip);
    check(ip && allowed(ip), "Endpoint did not return a public IP");
    const geo = await intel(ip, s, key, signal, false, geoRevision).catch(
      () => ({
        warning: "IP provider unavailable",
      }),
    );
    return { ...t, ok: true, ip, geo, error: null };
  } catch (e) {
    return {
      ...t,
      ok: false,
      ip: null,
      geo: {},
      error: e instanceof Problem ? e.message : "Network check failed",
    };
  }
}
