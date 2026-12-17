export const comparisonMinutes = 15;

export function freshIpComparison(
  directAt: string | undefined,
  exitAt: string | null | undefined,
  latestTest: string | null | undefined,
  now = Date.now(),
) {
  const direct = Date.parse(directAt ?? ""),
    exit = Date.parse(exitAt ?? "");
  const earliest = now - comparisonMinutes * 60000;
  const latest = now + 60_000;
  return Boolean(
    latestTest &&
    exit >= Date.parse(latestTest) &&
    direct >= earliest &&
      direct <= latest &&
      exit >= earliest &&
      exit <= latest,
  );
}
