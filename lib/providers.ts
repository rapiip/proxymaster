import { z } from "zod";
import { check } from "./db";
import { canonicalIp } from "./ip";
const text = z.union([z.string(), z.number()]).optional().nullable();
const common = z.object({
  ip: z.string(),
  city: text,
  region: text,
  postal: text,
  latitude: text,
  longitude: text,
  network: text,
  prefix: text,
  isp: text,
  country: text,
  country_code: text,
  country_name: text,
  org: text,
  loc: text,
  timezone: z.union([text, z.object({ id: text })]),
  connection: z
    .object({ isp: text, org: text, asn: text, type: text })
    .optional()
    .nullable(),
  asn: z.union([text, z.object({ asn: text })]),
  success: z.boolean().optional(),
  error: z.unknown().optional(),
});
export const adapters = {
  ipwho: { key: "key", suffix: "", countryIsCode: false },
  ipinfo: { key: "token", suffix: "/json", countryIsCode: true },
};
export function normalize(
  ip: string,
  input: unknown,
  provider: keyof typeof adapters,
  key: string,
) {
  const r = common.safeParse(input);
  const expected = canonicalIp(ip);
  check(
    expected &&
      r.success &&
      r.data.success !== false &&
      !r.data.error &&
      canonicalIp(r.data.ip) === expected,
    "IP provider returned no matching result",
  );
  const v = r.data,
    loc = String(v.loc || "").split(","),
    org = v.org || v.connection?.org;
  const code = String(
    v.country_code || (adapters[provider].countryIsCode ? v.country : "") || "",
  ).toUpperCase();
  const valid = /^[A-Z]{2}$/.test(code);
  const country =
    v.country_name ||
    (!adapters[provider].countryIsCode ? v.country : undefined) ||
    (valid
      ? new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(
          code,
        )
      : undefined);
  const fields = {
    country,
    code: valid ? code : undefined,
    region: v.region,
    city: v.city,
    postal: v.postal,
    latitude: v.latitude ?? loc[0],
    longitude: v.longitude ?? loc[1],
    isp: v.connection?.isp || v.isp,
    organization: org,
    asn:
      v.connection?.asn ||
      (typeof v.asn === "object" ? v.asn?.asn : v.asn) ||
      String(org || "").match(/^AS\d+/)?.[0],
    network: v.network || v.prefix,
    timezone: typeof v.timezone === "object" ? v.timezone?.id : v.timezone,
    type: v.connection?.type,
  };
  return Object.fromEntries(
    Object.entries(fields)
      .filter(
        ([, x]) => x != null && x !== "" && (!key || !String(x).includes(key)),
      )
      .map(([k, x]) => [k, String(x).slice(0, 150)]),
  );
}
