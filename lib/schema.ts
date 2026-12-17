import { z } from "zod";
import { isIP } from "node:net";
import { productName } from "./brand";
import { canonicalHost } from "./ip";
export const protocols = [
    "http",
    "https",
    "socks4",
    "socks4a",
    "socks5",
  ] as const,
  kinds = [
    "Unknown",
    "Residential",
    "Datacenter",
    "ISP",
    "Mobile",
    "Static",
    "Rotating",
  ] as const;
const str = z.string().trim().max(150).regex(/^[^\x00]*$/, "Cannot contain a null character"),
  num = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
export const id = z.uuid(),
  ids = z.array(id).max(50000),
  name = str.min(1);
export const address = z
  .string()
  .trim()
  .toLowerCase()
  .transform((s) => s.replace(/^\[([^\]]+)\]$/, "$1"))
  .refine(
    (s) =>
      !!isIP(s) ||
      /^(?=.{1,253}$)(?![\d.]+$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
        s,
      ),
    "Invalid hostname or IP",
  )
  .transform(canonicalHost);
export const bulk = z
  .object({
    gid: id.nullable(),
    provider: str,
    kind: z.enum(kinds),
    country: str,
    code: z
      .string()
      .regex(/^([A-Za-z]{2})?$/)
      .toUpperCase(),
    city: str,
    isp: str,
    asn: str,
    notes: z.string().max(4000).regex(/^[^\x00]*$/, "Cannot contain a null character"),
    tags: z.array(name).max(64),
    weight: num(1, 10000),
    enabled: z.boolean(),
    monitor: z.boolean(),
    minutes: num(1, 43200).nullable(),
  })
  .partial();
const secret = z
  .string()
  .max(255)
  .regex(/^[^\x00-\x1f\x7f]*$/);
export const proxy = bulk
  .extend({
    name: str.optional(),
    host: address,
    protocol: z.enum(protocols).default("http"),
    port: num(1, 65535),
    username: secret.refine((s) => !s.includes(":")).optional(),
    password: secret.optional(),
    clear: z.boolean().optional(),
  })
  .refine((p) => !(p.clear && p.username), "Remove credentials or supply replacements, not both")
  .refine((p) => !p.password || p.username, "A password requires a username")
  .refine(
    (p) => !p.protocol.startsWith("socks4") || !p.password,
    "SOCKS4 only supports a user ID",
  );
export type ProxyInput = z.infer<typeof proxy>;
export const settings = z.object({
  app: name.default(productName),
  timezone: name
    .refine((v) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: v });
        return true;
      } catch {
        return false;
      }
    }, "Unknown timezone")
    .default("UTC"),
  theme: z.enum(["dark", "light"]).default("dark"),
  language: z.enum(["en", "id"]).default("en"),
  url: z.url().default("https://api.ipify.org?format=json"),
  connect: num(1, 30).default(6),
  timeout: num(1, 90).default(15),
  retries: num(0, 4).default(1),
  concurrency: num(1, 32).default(6),
  monitor: z.boolean().default(true),
  minutes: num(1, 43200).default(5),
  threshold: num(1, 20).default(3),
  slow: num(1, 60000).default(1500),
  recover: z.boolean().default(true),
  retentionDays: num(0, 3650).default(30),
  aggregateRetentionDays: num(0, 3650).default(0),
  hours: num(1, 168).default(12),
  reliableUptime: num(50, 100).default(95),
  reliableChecks: num(1, 1000).default(5),
  watchUptime: num(1, 99).default(70),
  provider: z.enum(["off", "ipwho", "ipinfo"]).default("ipwho"),
  geo: z.url().default("https://ipwho.is/"),
}).refine((s) => s.watchUptime < s.reliableUptime, {
  path: ["watchUptime"],
  message: "Must be lower than verified uptime",
});
export type Settings = z.infer<typeof settings>;
export const profile = z.object({
  name,
  gid: id.nullable(),
  strategy: z.enum([
    "Round robin",
    "Random",
    "Lowest latency",
    "Failover",
    "Weighted random",
  ]),
  unstable: z.boolean(),
  reliable: z.boolean().default(false),
  max: num(0, 100),
  maxAgeMinutes: num(0, 129600).default(0),
  cooldown: num(0, 86400),
  retries: num(0, 20),
  sticky: z.boolean(),
  primary: id.nullable(),
});
export type Profile = z.infer<typeof profile>;
export const list = (key: string) =>
  (process.env[key] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
