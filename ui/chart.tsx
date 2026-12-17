import { useId } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from "recharts";
import { ms, useApp, type Point } from "./common";

type TooltipPayloadItem = {
  value?: unknown;
  payload?: Point;
};

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: readonly TooltipPayloadItem[];
}) {
  const { date, t } = useApp();
  if (!active || !payload?.length) return null;
  const item = payload[0];
  const point = item?.payload;
  const checks = Number(point?.checks ?? 0);
  const latency =
    point?.latency ??
    (typeof item?.value === "number" || typeof item?.value === "string"
      ? item.value
      : null);
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-time">{date(point?.at)}</div>
      <div className="chart-tooltip-row">
        <span>{t("Latency")}</span>
        <strong className="mono">{ms(latency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span>{t("Checks")}</span>
        <span className="mono">{t("{n} checks", { n: checks })}</span>
      </div>
    </div>
  );
}

export default function Trend({ data }: { data: Point[] }) {
  const { sys, t } = useApp();
  const gradId = useId();
  const plotted = data.map((point) => ({ ...point, time: Date.parse(point.at) }));
  const maxLat = data.reduce(
    (acc, x) => (x.latency != null && x.latency > acc ? x.latency : acc),
    0,
  );
  const slow = sys.settings.slow;
  const showSlowLine = slow > 0 && maxLat >= slow * 0.6;
  const showDots = data.length <= 14;
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={plotted}
          margin={{ top: 12, right: 14, left: 0, bottom: 0 }}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="var(--accent)" stopOpacity=".36" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity=".02" />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="var(--border)"
            strokeDasharray="4 4"
          />
          <XAxis
            tick={{ fill: "var(--muted)" }}
            dataKey="time"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(x) =>
              new Date(x).toLocaleString(sys.settings.language, {
                timeZone: sys.settings.timezone,
                month: "short",
                day: "numeric",
                hour: "2-digit",
              })
            }
            minTickGap={32}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: "var(--muted)" }}
            width="auto"
            unit=" ms"
            axisLine={false}
            tickLine={false}
          />
          <Tooltip content={(props) => <ChartTooltip {...props} />} />
          {showSlowLine && (
            <ReferenceLine
              y={slow}
              stroke="var(--amber)"
              strokeDasharray="4 4"
              strokeOpacity={0.75}
              label={{
                value: `${t("Slow threshold")} ${slow} ms`,
                position: "insideTopRight",
                fill: "var(--amber)",
                fontSize: 11,
              }}
            />
          )}
          <Area
            dataKey="latency"
            name={t("Latency")}
            unit=" ms"
            type="linear"
            connectNulls={false}
            stroke="var(--accent)"
            strokeWidth={2.25}
            fill={`url(#${gradId})`}
            dot={showDots ? { r: 3, fill: "var(--accent)", strokeWidth: 0 } : false}
            activeDot={{ r: 5, fill: "var(--accent)", stroke: "var(--card)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
