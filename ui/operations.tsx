import { useState } from "react";
import {
  ArrowUpDown,
  Copy,
  Loader2,
  Play,
  ShieldAlert,
  ShieldCheck,
  Settings,
  Info,
} from "lucide-react";
import {
  api,
  useApp,
  useData,
  Panel,
  Empty,
  ErrorBox,
  Jobs,
  Select,
  Facts,
  Modal,
  Pager,
  Status,
  Skeleton,
  CountryTag,
  ProxyPicker,
  latencyTone,
  go,
  ms,
  pct,
  type Data,
  type EventRow,
  type Page,
  type Item,
} from "./common";
import { Graph } from "./dashboard";

type Test = {
  id: string;
  pid: string | null;
  name: string | null;
  at: string;
  ok: boolean;
  changed: boolean;
  error: string;
  ip: string;
  geo: Record<string, string>;
} & Data;

function HistoryTable({
  ids,
  direct = false,
  changedOnly = false,
  analytics = true,
}: {
  ids: string[];
  direct?: boolean;
  changedOnly?: boolean;
  analytics?: boolean;
}) {
  const { sys, date, relativeDate, view, t } = useApp(),
    [offset, move] = useState(0),
    [size, setSize] = useState(25),
    [sort, order] = useState("at"),
    [asc, dir] = useState(false),
    [hours, range] = useState("24"),
    [detail, show] = useState<Test>();

  const { data, error, pending, initial } = useData<Page<Test>>(
      "history",
      {
        ids,
        direct,
        changedOnly: changedOnly || undefined,
        offset,
        size,
        sort,
        asc,
        hours: Number(hours),
      },
      true,
    ),
    s = data?.stats || {};

  const cols: Record<string, string> = {
    at: "Time",
    name: "Proxy",
    ok: "Result",
    ip: "Exit IP",
    latency: "Ready",
    tcp: "TCP",
    tls: "Target TLS",
    ttfb: "TTFB",
    total: "Total",
    http: "HTTP",
  };

  const title = direct
    ? "Server IP history"
    : changedOnly
      ? "Recent exit IP changes"
      : "Measurement history";

  return (
    <>
      <ErrorBox error={error} />
      {analytics && (
        <Panel
          title="Performance"
          busy={pending && !!data}
          tools={
            <Select
              label="Chart window"
              options={[
                ["24", t("24 hours")],
                ["168", t("7 days")],
                ["720", t("30 days")],
              ]}
              value={hours}
              set={range}
            />
          }
        >
          <div className="kpi-strip perf-kpis">
            <div className="kpi-tile">
              <small>{t("Total checks")}</small>
              <strong>{String(s.checks ?? 0)}</strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Uptime")}</small>
              <strong>{pct(s.uptime)}</strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Failure rate")}</small>
              <strong>{pct(s.failure)}</strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Min latency")}</small>
              <strong className="mono">{ms(s.min)}</strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Avg latency")}</small>
              <strong
                className={
                  "mono " +
                  latencyTone(
                    s.latency == null ? null : Number(s.latency),
                    sys.settings.slow,
                  )
                }
              >
                {ms(s.latency)}
              </strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Max latency")}</small>
              <strong className="mono">{ms(s.max)}</strong>
            </div>
          </div>
          <div className="row perf-timestamps">
            <small>
              {t("Last success")}: <b>{date(s.lastok)}</b>
            </small>
            <small>
              {t("Last failure")}: <b>{date(s.lastfail)}</b>
            </small>
          </div>
          <Graph data={data?.trend || []} />
        </Panel>
      )}

      {!!data?.comparison?.length && (
        <Panel title="Selected proxies · all history">
          <div className="scroll jobs">
            <table>
              <thead>
                <tr>
                  <th>{t("Proxy")}</th>
                  <th>{t("Checks")}</th>
                  <th>{t("Uptime")}</th>
                  <th>{t("Mean ready")}</th>
                  <th>{t("Mean TTFB")}</th>
                  <th>{t("Mean total")}</th>
                </tr>
              </thead>
              <tbody>
                {data.comparison.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <button
                        type="button"
                        className="link"
                        onClick={() => view(x.id)}
                      >
                        {x.name}
                      </button>
                    </td>
                    <td className="mono">{x.checks}</td>
                    <td className="mono">{pct(x.uptime)}</td>
                    <td
                      className={
                        "mono " +
                        latencyTone(
                          x.latency == null ? null : Number(x.latency),
                          sys.settings.slow,
                        )
                      }
                    >
                      {ms(x.latency)}
                    </td>
                    <td className="mono">{ms(x.ttfb)}</td>
                    <td className="mono">{ms(x.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel title={title} busy={pending && !!data}>
        <p>
          {t(
            "Times are in milliseconds. Ready includes negotiation. Open a timestamp for DNS, errors and IP details.",
          )}
        </p>
        {initial && !error ? (
          <Skeleton rows={5} height={34} />
        ) : (
          <div
            className={
              "scroll history-table" + (pending && !!data ? " is-stale" : "")
            }
          >
            <table>
              <thead>
                <tr>
                  {Object.entries(cols).map(([k, l]) => (
                    <th
                      key={k}
                      scope="col"
                      data-column={k}
                      aria-sort={
                        k === sort
                          ? asc
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        className="sort"
                        onClick={() => {
                          order(k);
                          dir(sort === k ? !asc : true);
                          move(0);
                        }}
                      >
                        {t(l)}{" "}
                        {k === sort ? (
                          <span aria-hidden="true">{asc ? "↑" : "↓"}</span>
                        ) : (
                          <ArrowUpDown size={12} aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data?.items.map((row) => (
                  <tr key={row.id}>
                    <td data-column="at" data-label={t("Time")}>
                      <button
                        type="button"
                        className="link"
                        title={date(row.at)}
                        onClick={() => show(row)}
                      >
                        {relativeDate(row.at)}
                      </button>
                    </td>
                    <td data-column="name" data-label={t("Proxy")}>
                      {row.pid && row.name ? (
                        <button
                          type="button"
                          className="link"
                          onClick={() => view(row.pid!)}
                        >
                          {row.name}
                        </button>
                      ) : (
                        row.name || t("Direct")
                      )}
                    </td>
                    <td data-column="ok" data-label={t("Result")}>
                      <div className="result-cell">
                        <Status v={row.ok ? "Passed" : "Failed"} />
                        {(row.error || row.geo?.warning) && (
                          <small className="result-error">
                            {row.error || row.geo.warning}
                          </small>
                        )}
                      </div>
                    </td>
                    <td data-column="ip" data-label={t("Exit IP")}>
                      <div className="ip-cell">
                        {row.geo?.code && (
                          <CountryTag code={row.geo.code} compact />
                        )}
                        <span className="mono">{row.ip || "—"}</span>
                        {row.changed && (
                          <span className="badge Notice">{t("Changed")}</span>
                        )}
                      </div>
                    </td>
                    {(["latency", "tcp", "tls", "ttfb", "total", "http"] as const).map(
                      (k) => {
                        const val = row[k];
                        const tone =
                          k === "latency" || k === "total"
                            ? latencyTone(
                                val == null ? null : Number(val),
                                sys.settings.slow,
                              )
                            : "";
                        return (
                          <td
                            key={k}
                            data-column={k}
                            data-label={t(cols[k])}
                            className={"mono " + tone}
                          >
                            {val == null ? "—" : String(val)}
                          </td>
                        );
                      },
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && !data.items.length && (
          <Empty>
            {t(
              direct
                ? "Check the server IP to record its public address."
                : changedOnly
                  ? "No exit IP changes recorded yet."
                  : "No measurements yet. Run a check or change the selection.",
            )}
          </Empty>
        )}
        <Pager
          offset={offset}
          set={move}
          count={data?.count || 0}
          size={size}
          setSize={setSize}
        />
      </Panel>

      {detail && (
        <Modal title="Measurement" close={() => show(undefined)}>
          <div className="kpi-strip detail-kpis">
            <div className="kpi-tile">
              <small>{t("Result")}</small>
              <Status v={detail.ok ? "Passed" : "Failed"} />
            </div>
            <div className="kpi-tile">
              <small>{t("Ready")}</small>
              <strong className="mono">{ms(detail.latency)}</strong>
            </div>
            <div className="kpi-tile">
              <small>{t("TTFB")}</small>
              <strong className="mono">{ms(detail.ttfb)}</strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Total")}</small>
              <strong className="mono">{ms(detail.total)}</strong>
            </div>
          </div>
          <Facts data={detail} />
        </Modal>
      )}
    </>
  );
}

export function HistoryView({ monitoring = false }: { monitoring?: boolean }) {
  const { sys, selected, select, run, notify, date, relativeDate, t } =
      useApp(),
    [pid, set] = useState(""),
    [busyMode, setBusyMode] = useState(""),
    ids = pid ? [pid] : selected;

  const test = async (all: boolean) => {
    setBusyMode(all ? "all" : "sel");
    await run(async () => {
      const r = await api<{ queued: number }>(
        "test",
        all ? { all: true } : { filter: { ids } },
      );
      notify(
        t("{n} checks queued. Disabled and pending proxies are skipped.", {
          n: r.queued,
        }),
        "success",
      );
    });
    setBusyMode("");
  };

  return (
    <div className="stack">
      {monitoring && (
        <Panel
          title="Worker and scheduler"
          tools={
            <div className="row">
              <Status v={sys.online ? "Worker online" : "Worker offline"} />
              <button type="button" onClick={() => go(10)}>
                <Settings size={15} aria-hidden="true" />
                {t("Network settings")}
              </button>
            </div>
          }
        >
          <div className="kpi-strip worker-kpis">
            <div className="kpi-tile">
              <small>{t("Scheduled checks")}</small>
              <Status v={sys.settings.monitor ? "Enabled" : "Paused"} />
            </div>
            <div className="kpi-tile">
              <small>{t("Active queue")}</small>
              <strong>{sys.activeJobs}</strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Check interval")}</small>
              <strong>
                {t("Every {n} min", { n: sys.settings.minutes })}
              </strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Concurrency")}</small>
              <strong>
                {t("{n} parallel", { n: sys.settings.concurrency })}
              </strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Offline threshold")}</small>
              <strong>
                {t("{n} failures", { n: sys.settings.threshold })}
              </strong>
            </div>
            <div className="kpi-tile">
              <small>{t("History retention")}</small>
              <strong>
                {sys.settings.retentionDays > 0
                  ? t("{n} days", { n: sys.settings.retentionDays })
                  : t("Keep forever")}
              </strong>
            </div>
          </div>
          <small title={date(sys.heartbeat)}>
            {t("Worker heartbeat")}: <b>{relativeDate(sys.heartbeat)}</b> (
            {date(sys.heartbeat)})
          </small>
        </Panel>
      )}

      <Panel
        title={monitoring ? "Monitoring scope" : "Test and compare"}
        tools={
          !monitoring ? (
            <button type="button" onClick={() => go(10)}>
              <Settings size={15} aria-hidden="true" />
              {t("Network settings")}
            </button>
          ) : undefined
        }
      >
        {!monitoring && (
          <div className="row scope-pills">
            <Status v={sys.settings.monitor ? "Enabled" : "Paused"} />
            <span className="pill-meta">
              {t("Every {n} min", { n: sys.settings.minutes })}
            </span>
            <span className="pill-meta">
              {t("{n} parallel", { n: sys.settings.concurrency })}
            </span>
            <span className="pill-meta">
              {t("Slow threshold")}: {ms(sys.settings.slow)}
            </span>
          </div>
        )}
        <div className="fields">
          <ProxyPicker
            value={pid}
            set={set}
            blank={
              selected.length
                ? t("{n} selected in Proxy Manager", { n: selected.length })
                : "All proxies"
            }
          />
        </div>
        <p>
          {t(
            "Choose one proxy here or select multiple in Proxy Manager to compare their measurements.",
          )}
        </p>
        <div className="row">
          <button type="button" onClick={() => go(1)}>
            {t("Select in manager")}
          </button>
          {!!selected.length && (
            <button type="button" onClick={() => select([])}>
              {t("Clear selection")}
            </button>
          )}
          <button
            type="button"
            className="primary"
            disabled={!ids.length || busyMode === "sel"}
            onClick={() => void test(false)}
          >
            {busyMode === "sel" ? (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            ) : (
              <Play size={14} aria-hidden="true" />
            )}
            {t("Test selection ({n})", { n: ids.length })}
          </button>
          <button
            type="button"
            disabled={busyMode === "all"}
            onClick={() => void test(true)}
          >
            {busyMode === "all" && (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            )}
            {t("Test all enabled")}
          </button>
        </div>
      </Panel>

      <HistoryTable key={ids.join()} ids={ids} />
      <Jobs />
    </div>
  );
}

export function Intelligence() {
  const { sys, run, copyText, t } = useApp(),
    [pid, set] = useState(""),
    [ip, address] = useState(""),
    [direct, save] = useState<Data>(),
    [geo, info] = useState<Data>(),
    [busy, setBusy] = useState(""),
    { data, error } = useData<Page<Item>>(
      "inventory",
      { filter: { ids: [pid] } },
      true,
      0,
      Boolean(pid),
    ),
    p = data?.items.find((item) => item.id === pid);

  const sameIp = Boolean(direct?.ip && p?.ip && direct.ip === p.ip);
  const diffIp = Boolean(direct?.ip && p?.ip && direct.ip !== p.ip);

  return (
    <div className="stack">
      <div className="cards">
        <Panel title="Direct connection">
          <p>{t("Public address of the application server.")}</p>
          <div className="row action-gap">
            <button
              type="button"
              className="primary"
              disabled={busy === "direct"}
              onClick={async () => {
                setBusy("direct");
                await run(async () => save(await api("direct")));
                setBusy("");
              }}
            >
              {busy === "direct" && (
                <Loader2 size={15} className="spin" aria-hidden="true" />
              )}
              {t(busy === "direct" ? "Checking…" : "Check server IP")}
            </button>
            {direct?.ip ? (
              <button
                type="button"
                onClick={() => void copyText(String(direct.ip))}
              >
                <Copy size={14} aria-hidden="true" />
                {t("Copy IP")}
              </button>
            ) : null}
          </div>
          {direct && <Facts data={direct} />}
        </Panel>

        <Panel title="Proxy exit">
          <ProxyPicker value={pid} set={set} />
          <ErrorBox error={error} />
          {p && (
            <div className="exit-card">
              <div className="row action-gap">
                <button
                  type="button"
                  className="primary"
                  disabled={busy === "exit"}
                  onClick={async () => {
                    setBusy("exit");
                    await run(
                      () => api("test", { filter: { ids: [p.id] } }),
                      t("Exit check requested"),
                    );
                    setBusy("");
                  }}
                >
                  {busy === "exit" && (
                    <Loader2 size={15} className="spin" aria-hidden="true" />
                  )}
                  {t("Check exit IP")}
                </button>
                {p.ip && (
                  <button
                    type="button"
                    onClick={() => void copyText(p.ip!)}
                  >
                    <Copy size={14} aria-hidden="true" />
                    {t("Copy IP")}
                  </button>
                )}
              </div>
              <dl>
                <dt>{t("Exit IP")}</dt>
                <dd className="mono">{p.ip || t("No exit recorded")}</dd>
                <dt>{t("Country")}</dt>
                <dd>
                  <CountryTag code={p.code} name={p.country} />
                </dd>
                <dt>{t("City")}</dt>
                <dd>{p.city || "—"}</dd>
                <dt>{t("ISP")}</dt>
                <dd>{p.isp || "—"}</dd>
                <dt>{t("ASN")}</dt>
                <dd className="mono">{p.asn || "—"}</dd>
              </dl>
              {sameIp && (
                <div className="callout callout-danger">
                  <ShieldAlert size={18} aria-hidden="true" />
                  <div>
                    <b>{t("Same public IP")}</b>
                    <small>
                      {t(
                        "Proxy traffic exits through the same public IP as this server.",
                      )}
                    </small>
                  </div>
                </div>
              )}
              {diffIp && (
                <div className="callout callout-success">
                  <ShieldCheck size={18} aria-hidden="true" />
                  <div>
                    <b>{t("Different public IPs")}</b>
                    <small>
                      {t(
                        "Proxy exit IP is distinct from the server's direct public address.",
                      )}
                    </small>
                  </div>
                </div>
              )}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Public IP lookup">
        {sys.settings.provider === "off" && (
          <div className="callout callout-warn">
            <Info size={18} aria-hidden="true" />
            <div className="row">
              <span>
                {t(
                  "IP intelligence provider is turned off. Enable a provider in Settings to run lookups.",
                )}
              </span>
              <button type="button" onClick={() => go(10)}>
                {t("Open settings")}
              </button>
            </div>
          </div>
        )}
        <form
          className="toolbar"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy("lookup");
            await run(async () => info(await api("lookup", { ip })));
            setBusy("");
          }}
        >
          <input
            required
            placeholder={t("IPv4 or IPv6")}
            aria-label={t("Public IP")}
            value={ip}
            onChange={(e) => address(e.target.value)}
          />
          <button
            className="primary"
            disabled={busy === "lookup" || sys.settings.provider === "off"}
          >
            {busy === "lookup" && (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            )}
            {t(busy === "lookup" ? "Looking up…" : "Look up")}
          </button>
          {p?.ip && (
            <button type="button" onClick={() => address(p.ip!)}>
              {t("Use exit IP")}
            </button>
          )}
        </form>
        {geo && <Facts data={geo} />}
      </Panel>

      <HistoryTable
        key={"changed-" + pid}
        ids={pid ? [pid] : []}
        changedOnly
        analytics={false}
      />
      <HistoryTable key={"all-" + pid} ids={pid ? [pid] : []} analytics={false} />
      <HistoryTable ids={[]} direct analytics={false} />
    </div>
  );
}

export function Logs() {
  const { date, view, t } = useApp(),
    [q, set] = useState(""),
    [result, filter] = useState(""),
    [offset, move] = useState(0),
    [size, setSize] = useState(25),
    { data, error, pending, initial } = useData<Page<EventRow>>(
      "events",
      { q, result, offset, size },
      true,
      q ? 220 : 0,
    );

  const resultTabs = ["", "OK", "Failed", "Notice", "Denied"];

  return (
    <Panel title="Activity history" busy={pending && !!data}>
      <div className="tiers" role="group" aria-label={t("Result")}>
        {resultTabs.map((r) => (
          <button
            key={r || "all"}
            type="button"
            className={
              "tier " + (r || "") + (result === r ? " active" : "")
            }
            aria-pressed={result === r}
            onClick={() => {
              filter(r);
              move(0);
            }}
          >
            {r && <i aria-hidden="true" />}
            {t(r || "All")}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <input
          type="search"
          placeholder={t("Search event, proxy or details")}
          aria-label={t("Search activity")}
          value={q}
          onChange={(e) => {
            set(e.target.value);
            move(0);
          }}
        />
      </div>
      <ErrorBox error={error} />
      {initial && !error && <Skeleton rows={5} height={44} />}
      {data?.items.map((x) => (
        <article key={x.id}>
          <div>
            <b>{x.event}</b>
            {x.details && <p>{x.details}</p>}
            <small>
              {date(x.at)}
              {x.pid && (
                <>
                  {" · "}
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
          <Status v={x.result} />
        </article>
      ))}
      {data && !data.items.length && (
        <Empty>
          {t(
            q || result
              ? "No matching activity. Change the search or result filter."
              : "Changes and check results will appear here.",
          )}
        </Empty>
      )}
      <Pager
        offset={offset}
        set={move}
        count={data?.count || 0}
        size={size}
        setSize={setSize}
      />
    </Panel>
  );
}
