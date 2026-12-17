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
    fresh: boolean;
  },
  s: ReliabilityConfig,
): Reliability {
  if (p.status === "Offline") return "Unreliable";
  const checks = Number(p.checks ?? 0);
  const uptime = p.uptime == null ? null : Number(p.uptime);
  if (checks < s.reliableChecks || uptime === null || Number.isNaN(uptime))
    return "Collecting";
  if (uptime < s.watchUptime) return "Unreliable";
  if (p.enabled && p.status === "Healthy" && p.fresh && uptime >= s.reliableUptime)
    return "Verified";
  return "Watch";
}

export const reliabilityParams = (s: Settings) => [
  s.reliableChecks,
  s.reliableUptime,
  s.watchUptime,
  s.minutes,
];

export const maxAgeMinutesSql = (interval: string, alias = "") =>
  `(3*coalesce(${alias}minutes,${interval}::int))`;

// Same criteria as classify(). Arguments are bound starting after `offset`.
export function reliabilitySql(offset = 0, alias = "") {
  const age = maxAgeMinutesSql(`$${offset + 4}`, alias);
  return `(case when ${alias}status='Offline' then 'Unreliable'
    when ${alias}checks<$${offset + 1} or ${alias}uptime is null then 'Collecting'
    when ${alias}uptime<$${offset + 3} then 'Unreliable'
    when ${alias}enabled and ${alias}status='Healthy' and ${alias}uptime>=$${offset + 2}
      and ${alias}success>=statement_timestamp()-${age}*interval '1 minute' then 'Verified'
    else 'Watch' end)`;
}

export function reliabilityColumns(offset = 0) {
  const age = maxAgeMinutesSql(`$${offset + 4}`);
  return `${reliabilitySql(offset)} as reliability,${age} as max_age_minutes,
    (success is not null and success<statement_timestamp()-${age}*interval '1 minute') as stale`;
}

export function reliabilityOrderSql(expr: string) {
  return `(case ${expr} when 'Verified' then 1 when 'Watch' then 2 when 'Collecting' then 3 else 4 end)`;
}
