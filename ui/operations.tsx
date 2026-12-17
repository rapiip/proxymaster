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
  Button,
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
import { useInventoryScope } from "./inventory-view-controls";
import type { InventoryScopeFilter } from "./inventory-view";
import type { StartedRun } from "./check-runs";
import { comparisonMinutes, freshIpComparison } from "./ip-comparison";

type Test = {
  id: string;
  pid: string | null;
  name: string | null;
  at: string;
  is_current?: boolean | null;
  ok: boolean;
  changed: boolean;
  error: string;
  ip: string;
  geo: Record<string, string>;
} & Data;

function HistoryTable({
  ids,
  filter,
  direct = false,
  changedOnly = false,
  analytics = true,
}: {
  ids: string[];
  filter?: InventoryScopeFilter;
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
        filter,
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

  const cell = (row: Test, key: string) => {
    if (key === "at") return (
      <div>
        <button type="button" className="link" title={date(row.at)} onClick={() => show(row)}>{relativeDate(row.at)}</button>
        {row.is_current === false && <small className="muted">{t("Previous connection")}</small>}
      </div>
    );
    if (key === "name") return row.pid && row.name ? (
      <button type="button" className="link" onClick={() => view(row.pid!)}>{row.name}</button>
    ) : row.name || t("Direct");
    if (key === "ok") return (
      <div className="result-cell">
        <Status v={row.ok ? "Passed" : "Failed"} />
        {(row.error || row.geo?.warning) && <small className="result-error">{t(row.error || row.geo.warning)}</small>}
      </div>
    );
    if (key === "ip") return (
      <div className="ip-cell">
        {row.geo?.code && <CountryTag code={row.geo.code} compact />}
        <span className="mono">{row.ip || "—"}</span>
        {row.changed && <span className="badge Notice">{t("Changed")}</span>}
      </div>
    );
    const value = row[key];
    const tone = key === "latency" || key === "total" ? latencyTone(value == null ? null : Number(value), sys.settings.slow) : "";
    return <span className={`mono ${tone}`}>{value == null ? "—" : String(value)}</span>;
  };

  return (
    <>
      <ErrorBox error={error} />
      {analytics && (
        <Panel
          title="Performance"
          busy={pending && !!data}
          tools={
            <Select
              label="Performance window"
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
          <p>{t("Hourly summaries for current connections · {n} hours · {zone}", { n: data?.hours ?? hours, zone: sys.settings.timezone })}</p>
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
        <Panel title="Selected proxies · recorded checks">
          <p>{t("Comparison uses raw checks retained within the selected {n}-hour window.", { n: data.hours ?? hours })}</p>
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
                  <th>{t("Latency samples")}</th>
                  <th>{t("Median ready (p50)")}</th>
                  <th>{t("p95 ready")}</th>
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
                    <td className="mono">{String(x.latency_samples ?? 0)}</td>
                    <td className="mono">{ms(x.p50)}</td>
                    <td className="mono">{ms(x.p95)}</td>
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
          <>
          <div
            className={
              "scroll history-table" + (pending && !!data ? " is-stale" : "")
            }
          >
            <table aria-label={t(title)}>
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
                    {Object.keys(cols).map((key) => <td key={key} data-column={key}>{cell(row, key)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="history-mobile">
            <div className="row history-mobile-sort">
              <Select label="Sort by" value={sort} options={Object.entries(cols).map(([key, name]) => [key, t(name)])} set={(key) => { order(key); move(0); }} />
              <Button variant="ghost" aria-label={t(asc ? "Sort descending" : "Sort ascending")} onClick={() => { dir(!asc); move(0); }}>
                <ArrowUpDown size={16} aria-hidden="true" />{asc ? "↑" : "↓"}
              </Button>
            </div>
            <ul className="history-list" aria-label={t(title)}>
              {data?.items.map((row) => (
                <li key={row.id}>
                  <dl>
                    {Object.entries(cols).map(([key, name]) => (
                      <div key={key}><dt>{t(name)}</dt><dd>{cell(row, key)}</dd></div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </div>
          </>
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

  const transfer = useInventoryScope("tester");
  const carried = monitoring ? { requested: false, scope: undefined } : transfer;
  const { current: carriedPreview, error: previewError } = useData<{ count: number }>(
    "export-preview", { filter: carried.scope?.filter }, false, 0, !!carried.scope,
  );

  const test = async (all: boolean) => {
    if (busyMode || (carried.requested && !carriedPreview?.count)) return;
    setBusyMode(all ? "all" : "sel");
    await run(async () => {
      const r = await api<StartedRun>(
        "test",
        carried.scope ? { all: true, filter: carried.scope.filter } : all ? { all: true } : { filter: { ids } },
      );
      notify(
        t("{n} checks queued. Disabled and pending proxies are skipped.", {
          n: r.queued,
        }),
        r.queued ? "success" : "info",
        r.id ? { label: t("Open check run"), href: `#tester?run=${r.id}` } : undefined,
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
              <small>{t("Raw history retention")}</small>
              <strong>
                {sys.settings.retentionDays > 0
                  ? t("{n} days", { n: sys.settings.retentionDays })
                  : t("Keep forever")}
              </strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Hourly summary retention")}</small>
              <strong>{sys.settings.aggregateRetentionDays > 0 ? t("{n} days", { n: sys.settings.aggregateRetentionDays }) : t("Keep forever")}</strong>
            </div>
          </div>
          <small title={date(sys.heartbeat)}>
            {t("Last successful scheduler tick")}: <b>{relativeDate(sys.heartbeat)}</b> (
            {date(sys.heartbeat)})
          </small>
          {sys.maintenance && (
            <div className="inset-panel maintenance-status">
              <div className="row">
                <strong>{t("{n} checks overdue by more than a minute", { n: sys.maintenance.overdue })}</strong>
                <small>{t("Oldest active job · {at}", { at: date(sys.oldestActiveJob) })}</small>
              </div>
              <p>{t("Oldest raw record · {at}", { at: date(sys.maintenance.oldest_raw) })}</p>
              <p>{t("Oldest hourly summary · {at}", { at: date(sys.maintenance.oldest_hourly) })}</p>
              {(sys.maintenance.raw_pending || sys.maintenance.hourly_pending) && <p role="status">{t("Expired history is waiting for the next retention batch.")}</p>}
            </div>
          )}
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
        {carried.requested ? (
          <div className="inset-panel">
            {carried.scope ? (
              <p>{t("Scope from Proxy Manager")}: <strong>{carried.scope.label}</strong></p>
            ) : (
              <ErrorBox error={t("This inventory scope has expired or belongs to another tab. Reopen it from Proxy Manager.")} />
            )}
            <ErrorBox error={previewError} />
            <div className="row">
              <Button onClick={() => go(1)}>{t("Return to Proxy Manager")}</Button>
              <Button onClick={() => go(4)}>{t("Choose another tester scope")}</Button>
              {carried.scope && <Button variant="primary" disabled={!carriedPreview?.count} busy={!!busyMode} onClick={() => void test(false)}>
                {carriedPreview ? t("Test {n} matches", { n: carriedPreview.count }) : t("Test inventory scope")}
              </Button>}
            </div>
          </div>
        ) : <>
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
        </>}
      </Panel>

      {carried.requested ? carried.scope && (
        <HistoryTable key={JSON.stringify(carried.scope.filter)}
          ids={carried.scope.mode === "selection" ? carried.scope.filter.ids as string[] : []}
          filter={carried.scope.mode === "matches" ? carried.scope.filter : undefined} />
      ) : <HistoryTable key={ids.join()} ids={ids} />}
      <Jobs />
    </div>
  );
}

export function Intelligence() {
  const { sys, run, copyText, date, notify, t } = useApp(),
    [pid, set] = useState(""),
    [ip, address] = useState(""),
    [direct, save] = useState<{ at: string; ip: string | null; ok: boolean } & Data>(),
    [geo, info] = useState<Data>(),
    [busy, setBusy] = useState(""),
    [queuedCheck, setQueuedCheck] = useState<{ id: string; tested: string | null }>(),
    { data, error } = useData<Page<Item>>(
      "inventory",
      { filter: { ids: [pid] } },
      true,
      0,
      Boolean(pid),
    ),
    p = data?.items.find((item) => item.id === pid);

  const checking = Boolean(p && queuedCheck?.id === p.id && queuedCheck.tested === p.tested);
  const comparable = Boolean(p?.enabled && direct?.ok && direct.ip && p.ip && !checking && !busy && freshIpComparison(direct.at, p.success, p.tested));
  const sameIp = comparable && direct?.ip === p?.ip;
  const diffIp = comparable && !sameIp;

  async function checkDirect() {
    await run(async () => {
      save(await api<{ at: string; ip: string | null; ok: boolean } & Data>("direct"));
    });
  }

  async function checkExit(item: Item) {
    await run(async () => {
      const result = await api<{ queued: number; pending: number; disabled: number }>("test", { filter: { ids: [item.id] } });
      if (result.queued || result.pending) setQueuedCheck({ id: item.id, tested: item.tested });
      const feedback = result.queued ? "Exit check requested"
        : result.pending ? "An exit check is already pending"
          : result.disabled ? "This proxy is disabled" : "No proxy check was queued";
      notify(t(feedback), result.queued ? "success" : "info");
    });
  }

  return (
    <div className="stack">
      <div className="cards">
        <Panel title="Direct connection">
          <p>{t("Public address of the application server.")}</p>
          <div className="row action-gap">
            <button
              type="button"
              className="primary"
              disabled={Boolean(busy)}
              onClick={async () => {
                setBusy("direct");
                await checkDirect();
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
          {direct && (
            <>
              <p>{t("Server measured at {time}", { time: date(direct.at) })}</p>
              <Facts data={Object.fromEntries(Object.entries(direct).filter(([key]) => key !== "at"))} />
            </>
          )}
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
                  disabled={Boolean(busy || !p.enabled)}
                  onClick={async () => {
                    setBusy("exit");
                    await checkExit(p);
                    setBusy("");
                  }}
                >
                  {busy === "exit" && (
                    <Loader2 size={15} className="spin" aria-hidden="true" />
                  )}
                  {t("Check exit IP")}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy || !p.enabled)}
                  onClick={async () => {
                    setBusy("both");
                    save(undefined);
                    await Promise.all([checkExit(p), checkDirect()]);
                    setBusy("");
                  }}
                >
                  {busy === "both" && <Loader2 size={15} className="spin" aria-hidden="true" />}
                  {t("Refresh both IPs")}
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
                <dt>{t("Last successful exit IP")}</dt>
                <dd className="mono">{p.ip || t("No exit recorded")}</dd>
                <dt>{t("Last success")}</dt>
                <dd>{date(p.success)}</dd>
                <dt>{t("Latest exit check")}</dt>
                <dd>{p.tested ? <>{date(p.tested)} · <Status v={p.tested === p.success ? "Passed" : "Failed"} /></> : t("No checks")}</dd>
              </dl>
              {checking && <p role="status">{t("No newer exit measurement has been recorded yet")}</p>}
              {!p.enabled && <p>{t("This proxy is disabled")}</p>}
              {p.observed_geo && Object.keys(p.observed_geo).length > 0 && (
                <details>
                  <summary>{t("Observed network information")}</summary>
                  <p>{t("Location observed at {time}", { time: date(p.observed_geo_at) })}</p>
                  <Facts data={p.observed_geo} />
                </details>
              )}
              {p.manual_geo && Object.values(p.manual_geo).some(Boolean) && (
                <details>
                  <summary>{t("Configured network information")}</summary>
                  <Facts data={Object.fromEntries(Object.entries(p.manual_geo).filter(([, value]) => value))} />
                </details>
              )}
              {!comparable && !checking && direct?.ip && p.ip && (
                <p>{t("Refresh both IPs to compare successful measurements within {n} minutes.", { n: comparisonMinutes })}</p>
              )}
              {sameIp && (
                <div className="callout callout-danger">
                  <ShieldAlert size={18} aria-hidden="true" />
                  <div>
                    <b>{t("Same public IP")}</b>
                    <small>
                      {t(
                        "The latest successful measurements recorded the same public IP.",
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
                        "The latest successful measurements recorded different public IPs.",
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
            disabled={Boolean(busy) || sys.settings.provider === "off"}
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
            <b>{t(x.event)}</b>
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
