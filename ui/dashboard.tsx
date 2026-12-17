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
  Skeleton,
  CountryTag,
  latencyTone,
  ms,
  pct,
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
  const { date, t } = useApp();
  const checks = data.reduce((total, point) => total + Number(point.checks), 0);
  const missing = data.filter((point) => Number(point.checks) === 0).length;
  return (
    <>
      {data.some((point) => point.latency != null) ? (
        <Trend data={data} />
      ) : (
        <div className="plot">
          <Radio size={28} aria-hidden="true" />
          <b>{t(checks ? "No successful latency samples" : "No checks in this period")}</b>
          <small>{t("Run a successful check to see connection times here.")}</small>
          {linkToTester && (
            <button type="button" onClick={() => go(4)}>
              {t("Open tester")} <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      {checks > 0 && (
        <details className="chart-data">
          <summary>{t("View chart data · {n} checks, {missing} empty intervals", { n: checks, missing })}</summary>
          <div className="scroll">
            <table>
              <thead><tr><th scope="col">{t("Time")}</th><th scope="col">{t("Checks")}</th><th scope="col">{t("Passed")}</th><th scope="col">{t("Average latency")}</th></tr></thead>
              <tbody>{data.map((point) => (
                <tr key={point.at}>
                  <th scope="row">{date(point.at)}</th>
                  <td>{point.checks}</td>
                  <td>{point.passed ?? "—"}</td>
                  <td>{point.latency == null ? t(Number(point.checks) ? "No successful latency samples" : "No checks") : ms(point.latency)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
    </>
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
  const { sys, date, edit, view, openInventoryFilter, t } = useApp(),
    { data: d, error, initial } = useData<Summary>("overview", {}, true);

  if (!d)
    return (
      <>
        <PageHeading {...heading} />
        <ErrorBox error={error} />
        {initial && !error && (
          <>
            <div className="metrics">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="reading">
                  <Skeleton rows={3} height={18} />
                </div>
              ))}
            </div>
            <div className="dashboard">
              <section>
                <Skeleton rows={6} height={20} />
              </section>
              <section>
                <Skeleton rows={6} height={20} />
              </section>
            </div>
          </>
        )}
      </>
    );

  const s = d.stats,
    total = Number(s.total) || 0,
    empty = total === 0,
    colors = ["var(--green)", "var(--amber)", "var(--red)", "var(--muted)"],
    counts = statuses.map((k) => d.health.find((x) => x.status === k)?.n || 0);

  let start = 0;
  const gradient = counts
    .map((n, i) => {
      const a = start;
      start += (n / (total || 1)) * 100;
      return colors[i] + " " + a + "% " + start + "%";
    })
    .join(",");

  const healthAria = statuses
    .map((k, i) => `${t(i === 3 ? "Untested" : k)}: ${counts[i]}`)
    .join(", ");

  const checksCount = Number(s.checks ?? 0);
  const groupCount = sys.groups.length;

  return (
    <>
      <PageHeading {...heading} add={!empty} />
      <ErrorBox error={error} />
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
              <button type="button" className="primary" onClick={() => edit()}>
                <Plus size={17} aria-hidden="true" />
                {t("Add proxy")}
              </button>
              <button type="button" onClick={() => go(3)}>
                <Import size={17} aria-hidden="true" />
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
              t("{n} enabled, {inactive} inactive", {
                n: String(s.active ?? 0),
                inactive: String(s.inactive ?? 0),
              }),
            ],
            [
              Activity,
              "Average uptime",
              pct(s.uptime),
              t("Current endpoints · retained summaries"),
            ],
            [
              Timer,
              "Average latency",
              ms(s.latency),
              t(
                checksCount === 1
                  ? "{n} check in retained summaries"
                  : "{n} checks in retained summaries",
                { n: checksCount },
              ),
            ],
            [
              Globe,
              "Countries",
              s.countries,
              t(groupCount === 1 ? "{n} proxy group" : "{n} proxy groups", {
                n: groupCount,
              }),
            ],
          ] as const
        ).map(([Icon, label, value, sub]) => (
          <div key={label} className="reading">
            <div className="metric">
              <span>
                <Icon size={19} aria-hidden="true" />
              </span>
              {t(label)}
            </div>
            <strong>{value}</strong>
            <small>{sub}</small>
          </div>
        ))}
      </div>
      {!empty && (
        <Panel title="Needs attention">
          <div className="row ops-triage">
            <button type="button" onClick={() => openInventoryFilter({ status: "Offline" })}>
              {t("{n} offline proxies", { n: Number(s.failed ?? 0) })}
            </button>
            <button type="button" onClick={() => go(6)}>
              {t("{n} active jobs", { n: sys.activeJobs })}
            </button>
            {!sys.online && <Status v="Worker offline" />}
            {sys.oldestActiveJob && <small>{t("Oldest active job · {at}", { at: date(sys.oldestActiveJob) })}</small>}
            <small>{t("Last check · {at}", { at: date(s.tested) })}</small>
          </div>
        </Panel>
      )}
      <div className="dashboard">
        {!empty && (
          <>
            <Panel
              wide
              title="Reliability classification"
              tools={
                <button
                  type="button"
                  className="link"
                  onClick={() => openInventoryFilter({ reliability: "Verified" })}
                >
                  {t("View verified")} <ArrowUpRight size={14} aria-hidden="true" />
                </button>
              }
            >
              <div className="reliability-grid">
                {reliabilities.map((tier) => {
                  const n =
                    d.reliability?.find((x) => x.tier === tier)?.n ?? 0;
                  const note =
                    tier === "Verified"
                      ? t("Healthy, ≥{u}% uptime, ≥{c} checks", {
                          u: sys.settings.reliableUptime,
                          c: sys.settings.reliableChecks,
                        })
                      : tier === "Watch"
                        ? t("≥{u}% uptime or slow", {
                            u: sys.settings.watchUptime,
                          })
                        : tier === "Unreliable"
                          ? t("<{u}% uptime or offline", {
                              u: sys.settings.watchUptime,
                            })
                          : t("<{c} checks recorded", {
                              c: sys.settings.reliableChecks,
                            });
                  return (
                    <button
                      key={tier}
                      type="button"
                      className={"reliability-card " + tier}
                      onClick={() => openInventoryFilter({ reliability: tier })}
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
                  role="img"
                  aria-label={healthAria}
                  style={{
                    background: total
                      ? "conic-gradient(" + gradient + ")"
                      : "var(--border)",
                  }}
                >
                  <div>
                    <strong>{total}</strong>
                    <small>{t(total === 1 ? "Proxy" : "Proxies")}</small>
                  </div>
                </div>
                <div className="health-legend">
                  {statuses.map((k, i) => (
                    <button
                      type="button"
                      key={k}
                      className="health-row"
                      onClick={() => openInventoryFilter({ status: k })}
                    >
                      <span>
                        <i style={{ background: colors[i] }} aria-hidden="true" />
                        {t(i === 3 ? "Untested" : k)}
                      </span>
                      <b>{counts[i]}</b>
                    </button>
                  ))}
                </div>
              </div>
            </Panel>
            <Panel
              title="Recently added"
              tools={
                <button type="button" className="link" onClick={() => go(1)}>
                  {t("View all")} <ArrowUpRight size={14} aria-hidden="true" />
                </button>
              }
            >
              {d.recent.map((p) => (
                <article key={p.id}>
                  <div>
                    <button
                      type="button"
                      className="link"
                      onClick={() => view(p.id)}
                    >
                      {p.name}
                    </button>
                    <small className="mono">
                      {p.host}:{p.port}
                    </small>
                  </div>
                  <div className="row">
                    <code>{p.protocol.toUpperCase()}</code>
                    {p.latency != null && (
                      <small
                        className={
                          "mono " + latencyTone(p.latency, sys.settings.slow)
                        }
                      >
                        {ms(p.latency)}
                      </small>
                    )}
                    <Status v={p.status} />
                  </div>
                </article>
              ))}
            </Panel>
            <Panel title="Countries">
              {d.countries.length ? (
                <div className="scroll jobs">
                  {d.countries.map((x) => {
                    const share = total
                      ? Math.round((x.n / total) * 100)
                      : 0;
                    const label = x.country || x.code || t("Unassigned");
                    const clickable = Boolean(x.country);
                    return (
                      <div
                        key={x.country + x.code}
                        className="country-bar-row"
                      >
                        {clickable ? (
                          <button
                            type="button"
                            className="link country-bar-name"
                            onClick={() =>
                              openInventoryFilter({ country: x.country })
                            }
                          >
                            <CountryTag code={x.code} name={label} compact />
                          </button>
                        ) : (
                          <span className="country-bar-name">
                            <CountryTag code={x.code} name={label} compact />
                          </span>
                        )}
                        <div
                          className="bar-track"
                          role="progressbar"
                          aria-label={label}
                          aria-valuenow={x.n}
                          aria-valuemin={0}
                          aria-valuemax={total}
                        >
                          <div
                            className="bar-fill"
                            style={{ width: `${share}%` }}
                          />
                        </div>
                        <span className="country-bar-val mono">
                          <b>{x.n}</b> <small>{share}%</small>
                        </span>
                      </div>
                    );
                  })}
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
            <button type="button" className="link" onClick={() => go(9)}>
              {t("View log")} <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          }
        >
          {d.events.map((x) => (
            <article key={x.id}>
              <div>
                <div className="row">
                  <b>{t(x.event)}</b>
                  {x.result !== "OK" && <Status v={x.result} />}
                </div>
                <small>
                  {x.details}
                  {x.pid && (
                    <>
                      {x.details ? " · " : ""}
                      <button
                        type="button"
                        className="link inline-link"
                        onClick={() => view(x.pid!)}
                      >
                        {x.proxy_name || x.pid.slice(0, 8)}
                      </button>
                    </>
                  )}
                </small>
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
            {t("Active queue")}
            <b>{sys.activeJobs}</b>
          </article>
          <article>
            {t("Last check")}
            <small>{date(s.tested)}</small>
          </article>
          <article>
            {t("Last success")}
            <small>{date(s.success)}</small>
          </article>
          <button
            type="button"
            className="link history-link"
            onClick={() => go(6)}
          >
            {t("Monitoring history")}
            <ArrowUpRight size={14} aria-hidden="true" />
          </button>
        </Panel>
      </div>
    </>
  );
}
