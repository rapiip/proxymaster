import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Layers3,
  Plus,
  RefreshCw,
} from "lucide-react";
import type { Settings } from "../lib/schema";
export type Data = Record<string, unknown>;
export type Item = {
  id: string;
  name: string;
  host: string;
  port: number;
  protocol: string;
  status: string;
  country: string;
  code: string;
  city: string;
  isp: string;
  asn: string;
  provider: string;
  kind: string;
  enabled: boolean;
  monitor: boolean;
  authenticated: boolean;
  tags: string[];
  gid: string | null;
  latency: number | null;
  avg_latency?: number | null;
  checks?: number | string;
  passed?: number | string;
  uptime?: number | string | null;
  reliability?: string;
  ip: string | null;
  tested: string | null;
  group: string | null;
  weight: number;
  minutes: number | null;
} & Data;
export type Group = {
  id: string;
  name: string;
  total: number;
  healthy: number;
  offline: number;
  unstable: number;
  unknown: number;
  latency: number | null;
};
export type Job = {
  id: string;
  kind: string;
  state: string;
  summary: Data | null;
  created: string;
  pid: string;
};
export type EventRow = {
  id: string;
  at: string;
  event: string;
  result: string;
  details: string;
  pid: string;
};
export type System = {
  user: string;
  online: boolean;
  heartbeat: string;
  settings: Settings;
  groups: Group[];
  jobs: Job[];
  imports: Job[];
  alerts: EventRow[];
  urls: string[];
  geoUrls: string[];
  keyed: boolean;
  loginLimit: number;
};
export type Point = { at: string; latency: number | null; checks: number };
export type Page<T> = {
  items: T[];
  count: number;
  countries: string[];
  providers: string[];
  tiers?: Record<string, number>;
  stats: Data;
  trend: Point[];
  comparison: ({ id: string; name: string; checks: number } & Data)[];
};
export type Choice = string | [string, string];
export const protocols = ["http", "https", "socks4", "socks4a", "socks5"],
  kinds = [
    "Unknown",
    "Residential",
    "Datacenter",
    "ISP",
    "Mobile",
    "Static",
    "Rotating",
  ],
  statuses = ["Healthy", "Unstable", "Offline", "Unknown"],
  reliabilities = ["Verified", "Watch", "Unreliable", "Collecting"] as const;
export const labels = [
  "Overview",
  "Proxy Manager",
  "Proxy Groups",
  "Bulk Import",
  "Proxy Tester",
  "IP Intelligence",
  "Monitoring",
  "Rotation Manager",
  "Export Center",
  "Activity Logs",
  "Settings",
];
export const paths = [
  "overview",
  "proxies",
  "groups",
  "import",
  "tester",
  "ip",
  "monitoring",
  "rotation",
  "export",
  "activity",
  "settings",
];
export const go = (n: number) => {
  location.hash = paths[n];
};
export const message = (e: unknown) =>
  e instanceof Error ? e.message : "Request failed";
export async function api<T = Data>(
  action: string,
  data: unknown = {},
  file = false,
  signal?: AbortSignal,
): Promise<T> {
  const r = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Manager": "1" },
    body: JSON.stringify(data),
    signal,
  });
  signal?.throwIfAborted();
  if (r.status === 401 && action !== "login")
    window.dispatchEvent(new Event("signedout"));
  if (!r.ok) {
    const err = await r.json().catch(() => ({}));
    throw Error(err.error || "Request failed (" + r.status + ")");
  }
  return file ? ((await r.text()) as T) : r.json();
}
export const Context = createContext<{
  t: (s: string) => string;
  sys: System;
  version: number;
  refresh: () => void;
  notify: (s: string) => void;
  run: (fn: () => Promise<unknown>, msg?: string) => Promise<void>;
  selected: string[];
  select: (v: string[]) => void;
  edit: (p?: Item, copy?: boolean) => void;
  view: (id: string) => void;
  search: string;
  setSearch: (v: string) => void;
  date: (v: unknown) => string;
}>(null!);
export const useApp = () => useContext(Context);
// Keep at most one read in flight and resume immediately when the tab returns.
export function watch(
  load: (signal: AbortSignal) => Promise<void>,
  interval: number,
  delay = 0,
) {
  const controller = new AbortController();
  let busy = false;
  async function read() {
    if (busy || controller.signal.aborted) return;
    busy = true;
    try {
      await load(
        AbortSignal.any([controller.signal, AbortSignal.timeout(40000)]),
      );
    } finally {
      busy = false;
    }
  }
  const visible = () => {
    if (!document.hidden) void read();
  };
  const initial = delay ? setTimeout(read, delay) : undefined;
  if (!delay) void read();
  const timer = interval ? setInterval(visible, interval) : undefined;
  if (interval) document.addEventListener("visibilitychange", visible);
  return () => {
    controller.abort();
    clearTimeout(initial);
    clearInterval(timer);
    document.removeEventListener("visibilitychange", visible);
  };
}
export function useData<T>(
  action: string,
  b: Data = {},
  poll = false,
  delay = 0,
) {
  const { version } = useApp(),
    key = JSON.stringify(b),
    [result, set] = useState<{ action: string; key: string; data: T }>(),
    [error, fail] = useState("");
  useEffect(() => {
    let alive = true;
    const stop = watch(
      async (signal) => {
        try {
          const v = await api<T>(action, JSON.parse(key), false, signal);
          if (alive) {
            set({ action, key, data: v });
            fail("");
          }
        } catch (e) {
          if (alive) fail(message(e));
        }
      },
      poll ? 7000 : 0,
      delay,
    );
    return () => {
      alive = false;
      stop();
    };
  }, [action, key, version, poll, delay]);
  return {
    data: result?.data,
    error,
    pending: result?.action !== action || result.key !== key,
  };
}
export function Brand({ name = "My Proxy Manager" }: { name?: string }) {
  return (
    <div className="brand">
      <span>
        <Layers3 size={22} />
      </span>
      {name}
    </div>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="empty">
      <Inbox size={25} />
      {children}
    </div>
  );
}
export function ErrorBox({ error }: { error?: string }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
export function PageHeading({
  title,
  description,
  add = false,
}: {
  title: string;
  description: string;
  add?: boolean;
}) {
  const { refresh, edit, t } = useApp();
  return (
    <header className="heading">
      <h1>{title}</h1>
      <div className="row">
        <button
          aria-label={t("Refresh")}
          title={t("Refresh")}
          onClick={refresh}
        >
          <RefreshCw size={16} />
        </button>
        {add && (
          <button className="primary" onClick={() => edit()}>
            <Plus size={18} />
            {t("Add proxy")}
          </button>
        )}
      </div>
      <p>{description}</p>
    </header>
  );
}
export function Panel({
  title,
  tools,
  children,
  wide = false,
}: {
  title: string;
  tools?: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const { t } = useApp();
  return (
    <section className={wide ? "wide" : ""}>
      <header>
        <h2>{t(title)}</h2>
        {tools}
      </header>
      {children}
    </section>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const { t } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-label={t(title)}>
      <header>
        <h2>{t(title)}</h2>
        <button aria-label={t("Close")} onClick={close}>
          <X size={17} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export const human = (s: string) =>
  s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (x) => x.toUpperCase());
export const ms = (n: unknown) => (n == null ? "—" : n + " ms");
export const pct = (n: unknown) => (n == null ? "—" : n + "%");
export const flag = (code: string) =>
  /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(
        ...code.split("").map((x) => 127397 + x.charCodeAt(0)),
      )
    : "";
export function Status({ v }: { v: string }) {
  const { t } = useApp();
  return (
    <span className={"badge " + v.replaceAll(" ", "")}>
      <i />
      {t(v)}
    </span>
  );
}
export function Facts({ data }: { data: Data }) {
  const { date } = useApp();
  return (
    <dl>
      {Object.entries(data).map(([k, v]) => (
        <React.Fragment key={k}>
          <dt>{human(k)}</dt>
          <dd>
            {v == null || v === "" ? (
              "—"
            ) : Array.isArray(v) ? (
              v.join(", ")
            ) : typeof v === "object" ? (
              <Facts data={v as Data} />
            ) : typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? (
              date(v)
            ) : (
              String(v)
            )}
          </dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
export function Select({
  label,
  value,
  options,
  set,
  blank,
}: {
  label: string;
  value: string;
  options: Choice[];
  set: (v: string) => void;
  blank?: string;
}) {
  const { t } = useApp();
  return (
    <label>
      {t(label)}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {blank !== undefined && <option value="">{blank}</option>}
        {options.map((x) =>
          Array.isArray(x) ? (
            <option key={x[0]} value={x[0]}>
              {x[1]}
            </option>
          ) : (
            <option key={x}>{x}</option>
          ),
        )}
      </select>
    </label>
  );
}
export const groupOptions = (gs: Group[]): Choice[] =>
  gs.map((g) => [g.id, g.name]);
export function Pager({
  offset,
  set,
  count,
  size = 25,
}: {
  offset: number;
  set: (n: number) => void;
  count: number;
  size?: number;
}) {
  return (
    <footer>
      <small>
        {offset < count ? offset + 1 : 0}–
        {offset < count ? Math.min(count, offset + size) : 0} of {count}
      </small>
      <div className="row">
        <button
          aria-label="Previous page"
          disabled={!offset}
          onClick={() =>
            set(
              Math.max(
                0,
                Math.min(offset - size, Math.floor((count - 1) / size) * size),
              ),
            )
          }
        >
          <ChevronLeft size={16} />
        </button>
        <button
          aria-label="Next page"
          disabled={offset + size >= count}
          onClick={() => set(offset + size)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </footer>
  );
}
export type Field = [
  string,
  string,
  (
    | "text"
    | "number"
    | "password"
    | "checkbox"
    | "textarea"
    | "email"
    | Choice[]
  )?,
  boolean?,
];
export function Fields({
  fields,
  value,
  set,
}: {
  fields: Field[];
  value: Data;
  set: (v: Data) => void;
}) {
  const { t } = useApp();
  return (
    <div className="fields">
      {fields.map(([k, label, type = "text", required]) => {
        const v = String(value[k] ?? ""),
          change = (x: unknown) => set({ ...value, [k]: x });
        if (Array.isArray(type))
          return (
            <Select
              key={k}
              label={label}
              value={v}
              options={type}
              set={change}
            />
          );
        if (type === "checkbox")
          return (
            <label className="check" key={k}>
              <input
                type="checkbox"
                checked={!!value[k]}
                onChange={(e) => change(e.target.checked)}
              />
              {t(label)}
            </label>
          );
        return (
          <label key={k}>
            {t(label)}
            {type === "textarea" ? (
              <textarea value={v} onChange={(e) => change(e.target.value)} />
            ) : (
              <input
                type={type}
                required={required}
                autoComplete={type === "password" ? "new-password" : "off"}
                value={v}
                onChange={(e) => change(e.target.value)}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}
export function Jobs({ imports = false }: { imports?: boolean }) {
  const { sys, run, date } = useApp(),
    jobs = imports ? sys.imports : sys.jobs;
  return (
    <Panel
      title={imports ? "Import results" : "Background jobs"}
      tools={
        !imports &&
        jobs.some((j) => ["queued", "running"].includes(j.state)) ? (
          <button
            onClick={() =>
              confirm("Cancel all pending jobs, including imports?") &&
              run(() => api("cancel", { all: true }))
            }
          >
            Cancel all
          </button>
        ) : null
      }
    >
      {!jobs.length ? (
        <Empty>
          {imports
            ? "Import results will appear here after you confirm a preview."
            : "Run a check to see its progress here."}
        </Empty>
      ) : (
        <div className="scroll jobs">
          {jobs.map((j) => (
            <article key={j.id}>
              <div>
                <b>{j.kind}</b>{" "}
                <small>
                  {date(j.created)} · {j.pid?.slice(0, 8) || j.id.slice(0, 8)}
                </small>
                {j.summary && (
                  <p>
                    {Object.entries(j.summary)
                      .filter(([, v]) => v != null)
                      .map(([k, v]) => human(k) + " " + v)
                      .join(" · ")}
                  </p>
                )}
              </div>
              <Status v={j.state} />
              {["queued", "running"].includes(j.state) && (
                <button onClick={() => run(() => api("cancel", { id: j.id }))}>
                  Cancel
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </Panel>
  );
}
export function ProxyPicker({
  value,
  set,
  blank = "Choose a proxy",
}: {
  value: string;
  set: (v: string) => void;
  blank?: string;
}) {
  const [q, search] = useState(""),
    { data, error } = useData<Page<Item>>("inventory", {
      filter: { q },
      size: 100,
    });
  return (
    <>
      <label>
        Find proxy
        <input
          type="search"
          value={q}
          onChange={(e) => search(e.target.value)}
          placeholder="Search name, host or tag"
        />
      </label>
      <Select
        label="Proxy"
        value={value}
        set={set}
        blank={blank}
        options={[
          ...(value && !data?.items.some((x) => x.id === value) ? [value] : []),
          ...(data?.items || []).map(
            (x) => [x.id, x.name + " · " + x.host] as Choice,
          ),
        ]}
      />
      <ErrorBox error={error} />
    </>
  );
}
