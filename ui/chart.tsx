import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { useApp, type Point } from "./common";
export default function Trend({ data }: { data: Point[] }) {
  const { sys, date } = useApp();
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 12, right: 14, left: 0, bottom: 0 }}
        >
          <defs>
            <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="var(--accent)" stopOpacity=".38" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity=".01" />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="var(--border)"
            strokeDasharray="4 4"
          />
          <XAxis
            tick={{ fill: "var(--muted)" }}
            dataKey="at"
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
          <Tooltip
            itemStyle={{ color: "var(--accent)" }}
            labelFormatter={date}
            contentStyle={{
              background: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: 8,
            }}
          />
          <Area
            dataKey="latency"
            name="Latency"
            unit=" ms"
            type="linear"
            stroke="var(--accent)"
            strokeWidth={2.5}
            fill="url(#area)"
            dot={{ r: 3 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
