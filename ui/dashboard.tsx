import { RouteMap } from "./route-map";
import dynamic from "next/dynamic";
import {
  Server,
  Activity,
  Timer,
  Globe,
  ArrowUpRight,
  Radio,
  Plus,
  Import,
} from "lucide-react";
import {
  useApp,
  useData,
  Panel,
  PageHeading,
  Empty,
  ErrorBox,
  Status,
  ms,
  pct,
  flag,
  go,
  statuses,
  reliabilities,
  type Item,
  type Point,
  type EventRow,
} from "./common";
const Trend = dynamic(() => import("./chart"), { ssr: false });
export function Graph({
  data,
  linkToTester = false,
}: {
  data: Point[];
  linkToTester?: boolean;
}) {
  const { t } = useApp();
  return data.some((x) => x.latency != null) ? (
    <Trend data={data} />
  ) : (
    <div className="plot">
      <Radio size={28} />
      <b>{t("No latency samples")}</b>
      <small>{t("Run a successful check to see connection times here.")}</small>
      {linkToTester && (
        <button onClick={() => go(4)}>
          {t("Open tester")} <ArrowUpRight size={14} />
        </button>
      )}
    </div>
  );
}
type Summary = {
  stats: Record<string, number | string | null>;
  health: { status: string; n: number }[];
  reliability?: { tier: string; n: number }[];
  countries: { country: string; code: string; n: number }[];
  recent: Item[];
  events: EventRow[];
  trend: Point[];
};
export function Overview(heading: { title: string; description: string }) {
  const { sys, date, edit, view, t } = useApp(),
    { data: d, error } = useData<Summary>("overview", {}, true);
  if (error || !d)
    return (
      <>
        <PageHeading {...heading} /> <ErrorBox error={error} />
        {!error && "Loading overview…"}
      </>
    );
  const s = d.stats,
    empty = Number(s.total) === 0,
    id = sys.settings.language === "id",
    colors = ["var(--green)", "var(--amber)", "var(--red)", "var(--muted)"],
    counts = statuses.map((k) => d.health.find((x) => x.status === k)?.n || 0);
  let start = 0;
  const gradient = counts
    .map((n, i) => {
      const a = start;
      start += (n / (Number(s.total) || 1)) * 100;
      return colors[i] + " " + a + "% " + start + "%";
    })
    .join(",");
  return (
    <>
      <PageHeading {...heading} add={!empty} />
      {empty && (
        <section className="welcome">
          <div>
            <h2>{t("Add your first proxy")}</h2>
            <p>
              {t(
                "Connect one endpoint or import a list to start tracking availability, latency and exit IPs.",
              )}
            </p>
            <div className="row">
              <button className="primary" onClick={() => edit()}>
                <Plus size={17} />
                {t("Add proxy")}
              </button>
              <button onClick={() => go(3)}>
                <Import size={17} />
                {t("Bulk import")}
              </button>
            </div>
          </div>
          <RouteMap />
        </section>
      )}
      <div className="metrics">
        {(
          [
            [
              Server,
              "Total proxies",
              s.total,
              s.active + t(" enabled, ") + s.inactive + t(" inactive"),
            ],
            [
              Activity,
              "Average uptime",
              pct(s.uptime),
              (s.verified ?? 0) +
                t(" verified, ") +
                s.failed +
                t(" offline, ") +
                s.unknown +
                t(" untested"),
            ],
            [
              Timer,
              "Average latency",
              ms(s.latency),
              s.checks +
                (id
                  ? " pemeriksaan"
                  : Number(s.checks) === 1
                    ? " recorded check"
                    : " recorded checks"),
            ],
            [
              Globe,
              "Countries",
              s.countries,
              sys.groups.length +
                (id
                  ? " grup proxy"
                  : sys.groups.length === 1
                    ? " proxy group"
                    : " proxy groups"),
            ],
          ] as const
        ).map(([Icon, label, value, sub]) => (
          <div key={label} className="reading">
            <div className="metric">
              <span>
                <Icon size={19} />
              </span>
              {t(label)}
            </div>
            <strong>{value}</strong>
            <small>{sub}</small>
          </div>
        ))}
      </div>
      <div className="dashboard">
        {!empty && (
          <>
            <Panel
              wide
              title="Reliability classification"
              tools={
                <button
                  className="link"
                  onClick={() => {
                    sessionStorage.setItem("mpm_reliability", "Verified");
                    go(1);
                  }}
                >
                  {t("View verified")} <ArrowUpRight size={14} />
                </button>
              }
            >
              <div className="reliability-grid">
                {reliabilities.map((tier) => {
                  const n =
                    d.reliability?.find((x) => x.tier === tier)?.n ?? 0;
                  const note =
                    tier === "Verified"
                      ? `Healthy · ≥${sys.settings.reliableUptime}% · ≥${sys.settings.reliableChecks}x`
                      : tier === "Watch"
                        ? `≥${sys.settings.watchUptime}% / slow`
                        : tier === "Unreliable"
                          ? `<${sys.settings.watchUptime}% / Offline`
                          : `<${sys.settings.reliableChecks} checks`;
                  return (
                    <button
                      key={tier}
                      type="button"
                      className={"reliability-card " + tier}
                      onClick={() => {
                        sessionStorage.setItem("mpm_reliability", tier);
                        go(1);
                      }}
                    >
                      <Status v={tier} />
                      <strong>{n}</strong>
                      <small>{note}</small>
                    </button>
                  );
                })}
              </div>
            </Panel>
            <Panel
              title="Latency overview"
              tools={<small>{t("Last 24 hours")}</small>}
            >
              <Graph data={d.trend} linkToTester />
            </Panel>
            <Panel title="Proxy health">
              <div className="health">
                <div
                  className="ring"
                  style={{
                    background: s.total
                      ? "conic-gradient(" + gradient + ")"
                      : "var(--border)",
                  }}
                >
                  <div>
                    <strong>{s.total}</strong>
                    <small>
                      {t(Number(s.total) === 1 ? "Proxy" : "Proxies")}
                    </small>
                  </div>
                </div>
                <div>
                  {statuses.map((k, i) => (
                    <article key={k}>
                      <span>
                        <i style={{ background: colors[i] }} />
                        {t(i === 3 ? "Untested" : k)}
                      </span>
                      <b>{counts[i]}</b>
                    </article>
                  ))}
                </div>
              </div>
            </Panel>
            <Panel
              title="Recently added"
              tools={
                <button className="link" onClick={() => go(1)}>
                  {t("View all")} <ArrowUpRight size={14} />
                </button>
              }
            >
              {d.recent.map((p) => (
                <article key={p.id}>
                  <button className="link" onClick={() => view(p.id)}>
                    {p.name}
                  </button>
                  <small>{p.protocol.toUpperCase()}</small>
                  <Status v={p.status} />
                </article>
              ))}
            </Panel>
            <Panel title="Countries">
              {d.countries.length ? (
                <div className="scroll jobs">
                  {d.countries.map((x) => (
                    <article key={x.country + x.code}>
                      <span>
                        {flag(x.code)} {x.country || x.code || "Unassigned"}
                      </span>
                      <meter min={0} max={Number(s.total)} value={x.n} />
                      <b>{x.n}</b>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="map-empty">
                  <RouteMap routes={false} />
                  <small>{t("Add a country to a proxy to see it here.")}</small>
                </div>
              )}
            </Panel>
          </>
        )}
        <Panel
          title="Recent activity"
          tools={
            <button className="link" onClick={() => go(9)}>
              {t("View log")} <ArrowUpRight size={14} />
            </button>
          }
        >
          {d.events.map((x) => (
            <article key={x.id}>
              <div>
                <b>{x.event}</b>
                <small>{x.details}</small>
              </div>
              <small>{date(x.at)}</small>
            </article>
          ))}
          {!d.events.length && <Empty>{t("No activity yet")}</Empty>}
        </Panel>
        <Panel
          title="Monitoring"
          tools={<Status v={sys.settings.monitor ? "Enabled" : "Paused"} />}
        >
          <article>
            {t("Monitored proxies")}
            <b>{sys.settings.monitor ? s.monitored : 0}</b>
          </article>
          <article>
            {t("Last check")}
            <small>{date(s.tested)}</small>
          </article>
          <article>
            {t("Last success")}
            <small>{date(s.success)}</small>
          </article>
          <button className="link history-link" onClick={() => go(6)}>
            {t("Monitoring history")}
            <ArrowUpRight size={14} />
          </button>
        </Panel>
      </div>
    </>
  );
}
