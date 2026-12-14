import { useState } from "react";
import {
  api,
  useApp,
  useData,
  Panel,
  Empty,
  ErrorBox,
  Jobs,
  Select,
  Fields,
  Facts,
  Modal,
  Pager,
  Status,
  ProxyPicker,
  go,
  flag,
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
  pid: string;
  name: string;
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
  analytics = true,
}: {
  ids: string[];
  direct?: boolean;
  analytics?: boolean;
}) {
  const { date } = useApp(),
    [offset, move] = useState(0),
    [sort, order] = useState("at"),
    [asc, dir] = useState(false),
    [hours, range] = useState("24"),
    [detail, show] = useState<Test>();
  const { data, error } = useData<Page<Test>>(
      "history",
      { ids, direct, offset, sort, asc, hours: Number(hours) },
      true,
    ),
    s = data?.stats || {};
  const cols = {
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
  return (
    <>
      <ErrorBox error={error} />
      {analytics && (
        <Panel
          title="Performance"
          tools={
            <Select
              label="Chart window"
              options={[
                ["24", "24 hours"],
                ["168", "7 days"],
                ["720", "30 days"],
              ]}
              value={hours}
              set={range}
            />
          }
        >
          <p>
            All history · {String(s.checks ?? 0)} checks · {pct(s.uptime)}{" "}
            uptime · {pct(s.failure)} failures
          </p>
          <p>
            Connection time · {ms(s.min)} minimum · {ms(s.latency)} average ·{" "}
            {ms(s.max)} maximum
          </p>
          <small>
            Last success {date(s.lastok)} · Last failure {date(s.lastfail)}
          </small>
          <Graph data={data?.trend || []} />
        </Panel>
      )}
      {!!data?.comparison?.length && (
        <Panel title="Selected proxies · all history">
          <div className="scroll jobs">
            <table>
              <thead>
                <tr>
                  <th>Proxy</th>
                  <th>Checks</th>
                  <th>Uptime</th>
                  <th>Mean ready</th>
                  <th>Mean TTFB</th>
                  <th>Mean total</th>
                </tr>
              </thead>
              <tbody>
                {data.comparison.map((x) => (
                  <tr key={x.id}>
                    <td>{x.name}</td>
                    <td>{x.checks}</td>
                    <td>{pct(x.uptime)}</td>
                    <td>{ms(x.latency)}</td>
                    <td>{ms(x.ttfb)}</td>
                    <td>{ms(x.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      <Panel title={direct ? "Server IP history" : "Measurement history"}>
        <p>
          Times are in milliseconds. Ready includes negotiation. Open a
          timestamp for DNS, errors and IP details.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {Object.entries(cols).map(([k, l]) => (
                  <th
                    key={k}
                    scope="col"
                    aria-sort={
                      k === sort
                        ? asc
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                  >
                    <button
                      className="sort"
                      onClick={() => {
                        order(k);
                        dir(sort === k ? !asc : true);
                        move(0);
                      }}
                    >
                      {l} {k === sort ? (asc ? "↑" : "↓") : "↕"}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data?.items.map((t) => (
                <tr key={t.id}>
                  <td>
                    <button className="link" onClick={() => show(t)}>
                      {date(t.at)}
                    </button>
                  </td>
                  <td>{t.name || "Direct"}</td>
                  <td>
                    <Status v={t.ok ? "Passed" : "Failed"} />
                    <small>{t.error || t.geo.warning}</small>
                  </td>
                  <td>
                    {flag(t.geo.code || "")} {t.ip || "—"}{" "}
                    {t.changed && " · Changed"}
                  </td>
                  {["latency", "tcp", "tls", "ttfb", "total", "http"].map(
                    (k) => (
                      <td key={k}>{String(t[k] ?? "—")}</td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && !data.items.length && (
          <Empty>
            {direct
              ? "Check the server IP to record its public address."
              : "No measurements yet. Run a check or change the selection."}
          </Empty>
        )}
        <Pager offset={offset} set={move} count={data?.count || 0} />
      </Panel>
      {detail && (
        <Modal title="Measurement" close={() => show(undefined)}>
          <Facts data={detail} />
        </Modal>
      )}
    </>
  );
}
export function HistoryView({ monitoring = false }: { monitoring?: boolean }) {
  const { sys, selected, select, run, notify } = useApp(),
    [pid, set] = useState(""),
    ids = pid ? [pid] : selected;
  const test = (all: boolean) =>
    run(async () => {
      const r = await api("test", all ? { all: true } : { filter: { ids } });
      notify(
        r.queued + " checks queued. Disabled and pending proxies are skipped.",
      );
    });
  return (
    <div className="stack">
      <Panel
        title={monitoring ? "Monitoring scope" : "Test and compare"}
        tools={<button onClick={() => go(10)}>Network settings</button>}
      >
        <p>
          Scheduled checks {sys.settings.monitor ? "enabled" : "paused"} · Every{" "}
          {sys.settings.minutes} min by default · {sys.settings.concurrency}{" "}
          concurrent · {sys.settings.threshold} failures before offline
        </p>
        <div className="fields">
          <ProxyPicker
            value={pid}
            set={set}
            blank={
              selected.length
                ? selected.length + " selected in Proxy Manager"
                : "All proxies"
            }
          />
        </div>
        <p>
          Choose one proxy here or select multiple in Proxy Manager to compare
          their measurements.
        </p>
        <div className="row">
          <button onClick={() => go(1)}>Select in manager</button>
          {!!selected.length && (
            <button onClick={() => select([])}>Clear selection</button>
          )}
          <button
            className="primary"
            disabled={!ids.length}
            onClick={() => test(false)}
          >
            Test selection ({ids.length})
          </button>
          <button onClick={() => test(true)}>Test all enabled</button>
        </div>
      </Panel>
      <HistoryTable key={ids.join()} ids={ids} />
      <Jobs />
    </div>
  );
}
export function Intelligence() {
  const { run } = useApp(),
    [pid, set] = useState(""),
    [ip, address] = useState(""),
    [direct, save] = useState<Data>(),
    [geo, info] = useState<Data>(),
    { data, error } = useData<Page<Item>>(
      "inventory",
      { filter: { ids: pid ? [pid] : [] } },
      true,
    ),
    p = data?.items.find((item) => item.id === pid);
  return (
    <div className="stack">
      <div className="cards">
        <Panel title="Direct connection">
          <p>Public address of the application server.</p>
          <button onClick={() => run(async () => save(await api("direct")))}>
            Check server IP
          </button>
          {direct && <Facts data={direct} />}
        </Panel>
        <Panel title="Proxy exit">
          <ProxyPicker value={pid} set={set} />
          <ErrorBox error={error} />
          {p && (
            <>
              <button
                onClick={() =>
                  run(
                    () => api("test", { filter: { ids: [p.id] } }),
                    "Exit check requested",
                  )
                }
              >
                Check exit IP
              </button>
              <p>
                {flag(p.code)} {p.ip || "No exit recorded"} · {p.city}{" "}
                {p.country} {p.isp} {p.asn}
              </p>
              {direct?.ip && p.ip ? (
                <b>
                  {direct.ip === p.ip
                    ? "Same public IP"
                    : "Different public IPs"}
                </b>
              ) : null}
            </>
          )}
        </Panel>
      </div>
      <Panel title="Public IP lookup">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => info(await api("lookup", { ip })));
          }}
        >
          <input
            required
            placeholder="IPv4 or IPv6"
            aria-label="Public IP"
            value={ip}
            onChange={(e) => address(e.target.value)}
          />
          <button>Look up</button>
          {p?.ip && (
            <button type="button" onClick={() => address(p.ip!)}>
              Use exit IP
            </button>
          )}
        </form>
        {geo && <Facts data={geo} />}
      </Panel>
      <HistoryTable key={pid} ids={pid ? [pid] : []} analytics={false} />
      <HistoryTable ids={[]} direct analytics={false} />
    </div>
  );
}
export function Logs() {
  const { date } = useApp(),
    [q, set] = useState(""),
    [result, filter] = useState(""),
    [offset, move] = useState(0),
    { data, error } = useData<Page<EventRow>>(
      "events",
      { q, result, offset },
      true,
    );
  return (
    <Panel title="Activity history">
      <div className="toolbar">
        <input
          placeholder="Search event, proxy ID or details"
          aria-label="Search activity"
          value={q}
          onChange={(e) => {
            set(e.target.value);
            move(0);
          }}
        />
        <Select
          label="Result"
          value={result}
          options={["OK", "Failed", "Notice", "Denied"]}
          blank="All"
          set={(v) => {
            filter(v);
            move(0);
          }}
        />
      </div>
      <ErrorBox error={error} />
      {data?.items.map((x) => (
        <article key={x.id}>
          <div>
            <b>{x.event}</b>
            <p>{x.details}</p>
            <small>
              {date(x.at)} {x.pid}
            </small>
          </div>
          <Status v={x.result} />
        </article>
      ))}
      {data && !data.items.length && (
        <Empty>
          {q || result
            ? "No matching activity. Change the search or result filter."
            : "Changes and check results will appear here."}
        </Empty>
      )}
      <Pager offset={offset} set={move} count={data?.count || 0} />
    </Panel>
  );
}
