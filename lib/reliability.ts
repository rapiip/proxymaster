import type { Settings } from "./schema";

export const reliabilities = [
  "Verified",
  "Watch",
  "Unreliable",
  "Collecting",
] as const;

export type Reliability = (typeof reliabilities)[number];

export type ReliabilityConfig = Pick<
  Settings,
  "reliableUptime" | "reliableChecks" | "watchUptime"
>;

export function classify(
  p: {
    enabled: boolean;
    status: string;
    checks: number | string | null | undefined;
    uptime: number | string | null | undefined;
  },
  s: ReliabilityConfig,
): Reliability {
  if (p.status === "Offline") return "Unreliable";
  const checks = Number(p.checks ?? 0);
  const uptime = p.uptime == null ? null : Number(p.uptime);
  if (checks < s.reliableChecks || uptime === null || Number.isNaN(uptime))
    return "Collecting";
  if (uptime < s.watchUptime) return "Unreliable";
  if (p.enabled && p.status === "Healthy" && uptime >= s.reliableUptime)
    return "Verified";
  return "Watch";
}

// Parameterized SQL expression matching classify() identically.
export function reliabilitySql(
  checksParam: string,
  verifiedParam: string,
  watchParam: string,
) {
  return `(case when status='Offline' then 'Unreliable' when checks<${checksParam} or uptime is null then 'Collecting' when uptime<${watchParam} then 'Unreliable' when enabled and status='Healthy' and uptime>=${verifiedParam} then 'Verified' else 'Watch' end)`;
}

export function reliabilityOrderSql(expr: string) {
  return `(case ${expr} when 'Verified' then 1 when 'Watch' then 2 when 'Collecting' then 3 else 4 end)`;
}
