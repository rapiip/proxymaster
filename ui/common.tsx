import React, {
  createContext,
  useContext,
  useEffect,
  useId,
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
  Eye,
  EyeOff,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import type { Settings } from "../lib/schema";
import { productName } from "../lib/brand";
import { translate } from "./locale";

export type Data = Record<string, unknown>;
export type ToastTone = "info" | "success" | "error";
export type ToastAction = { label: string; href: string };
export type SettingsDraft = { values: Data; key: string; clear: boolean };

export type ConfirmOptions = {
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
};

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
  stale?: boolean;
  max_age_minutes?: number;
  measurement_generation?: number;
  success?: string | null;
  failed?: string | null;
  observed_geo?: Record<string, string>;
  observed_geo_at?: string | null;
  manual_geo?: Record<string, string>;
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
  verified: number;
  uptime: number | string | null;
  latency: number | null;
};

export type Job = {
  id: string;
  kind: string;
  state: string;
  summary: Data | null;
  created: string;
  pid: string | null;
  proxy_name?: string | null;
  report_available?: boolean;
  check_available?: boolean;
};

export type EventRow = {
  id: string;
  at: string;
  event: string;
  result: string;
  details: string;
  pid: string | null;
  proxy_name?: string | null;
};

export type RecentCheck = {
  id: string;
  at: string;
  ok: boolean;
  latency: number | null;
  error: string | null;
  measurement_generation?: number | null;
};

export type System = {
  user: string;
  online: boolean;
  heartbeat: string;
  activeJobs: number;
  oldestActiveJob: string | null;
  unreadIncidents: number;
  maintenance?: { overdue: number; oldest_raw: string | null; oldest_hourly: string | null; raw_pending: boolean; hourly_pending: boolean };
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

export type Point = { at: string; latency: number | null; checks: number | string; passed?: number | string };

export type Page<T> = {
  items: T[];
  count: number;
  countries: string[];
  providers: string[];
  tiers?: Record<string, number>;
  hours?: number;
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

export const endpointUrl = (p: {
  protocol: string;
  host: string;
  port: number;
}) => {
  const host = p.host.includes(":") ? `[${p.host}]` : p.host;
  return `${p.protocol}://${host}:${p.port}`;
};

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
    const fallback = "Request failed (" + r.status + ")";
    const error = typeof err.error === "string" ? err.error : fallback;
    if (err.code === "invalid_input") {
      throw Error(translate(document.documentElement.lang, "Invalid input. Check the affected fields.") + " " + error);
    }
    throw Error(error);
  }
  return file ? ((await r.text()) as T) : r.json();
}

export const Context = createContext<{
  t: (s: string, vars?: Record<string, string | number>) => string;
  sys: System;
  version: number;
  refresh: () => void;
  notify: (s: string, tone?: ToastTone, action?: ToastAction) => void;
  registerToastHost: (host: HTMLDivElement) => () => void;
  confirmAction: (opts: ConfirmOptions) => Promise<boolean>;
  run: (fn: () => Promise<unknown>, msg?: string) => Promise<boolean>;
  copyText: (text: string, label?: string) => Promise<void>;
  openInventoryFilter: (preset: Record<string, string>) => void;
  consumeInventoryPreset: () => Record<string, string> | null;
  selected: string[];
  select: (v: string[]) => void;
  edit: (p?: Item, copy?: boolean) => void;
  view: (id: string) => void;
  search: string;
  setSearch: (v: string) => void;
  settingsDraft: SettingsDraft;
  setSettingsDraft: React.Dispatch<React.SetStateAction<SettingsDraft>>;
  applySettings: (settings: System["settings"], keyed: boolean) => void;
  checkRunId: string;
  openCheckRun: (id: string) => void;
  date: (v: unknown) => string;
  relativeDate: (v: unknown) => string;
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
  enabled = true,
) {
  const { version } = useApp(),
    key = JSON.stringify(b),
    [result, set] = useState<{
      action: string;
      key: string;
      version: number;
      data: T;
    }>(),
    [error, fail] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const stop = watch(
      async (signal) => {
        try {
          const v = await api<T>(action, JSON.parse(key), false, signal);
          if (alive) {
            set({ action, key, version, data: v });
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
  }, [action, key, version, poll, delay, enabled]);
  const pending =
    enabled && (result?.action !== action || result?.key !== key);
  const current = enabled && !pending && !error && result?.version === version;
  return {
    data: enabled ? result?.data : undefined,
    current: current ? result?.data : undefined,
    error: enabled ? error : "",
    pending,
    initial: enabled && !result,
  };
}

export function Button({
  variant = "secondary",
  size = "regular",
  busy = false,
  type = "button",
  disabled,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "regular" | "compact" | "icon";
  busy?: boolean;
}) {
  const classes = [
    "button",
    `button-${size}`,
    variant === "danger" ? "danger-solid" : variant === "ghost" ? "button-ghost" : variant,
    className,
  ].filter(Boolean).join(" ");
  return (
    <button
      {...props}
      type={type}
      className={classes}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy && <Loader2 size={15} className="spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Brand({ name = productName }: { name?: string }) {
  return (
    <div className="brand">
      <span>
        <Layers3 size={22} aria-hidden="true" />
      </span>
      {name}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="empty">
      <Inbox size={25} aria-hidden="true" />
      {children}
    </div>
  );
}

export function ErrorBox({ error }: { error?: string }) {
  const context = useContext(Context);
  return error ? (
    <p className="error" role="alert">
      {context?.t(error) ?? error}
    </p>
  ) : null;
}

export function UpdatingBar({ active }: { active: boolean }) {
  const { t } = useApp();
  if (!active) return null;
  return (
    <div className="updating-bar" role="status" aria-label={t("Updating")}>
      <span />
    </div>
  );
}

export function Skeleton({
  rows = 4,
  height = 18,
}: {
  rows?: number;
  height?: number;
}) {
  return (
    <div className="skeleton-stack" aria-busy="true" role="status">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="skeleton"
          style={{
            height,
            width: i === rows - 1 && rows > 1 ? "68%" : "100%",
          }}
        />
      ))}
    </div>
  );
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
      <h1 tabIndex={-1}>{title}</h1>
      <div className="row">
        <button
          aria-label={t("Refresh")}
          title={t("Refresh")}
          onClick={refresh}
        >
          <RefreshCw size={16} aria-hidden="true" />
        </button>
        {add && (
          <button className="primary" onClick={() => edit()}>
            <Plus size={18} aria-hidden="true" />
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
  rawTitle = false,
  tools,
  children,
  wide = false,
  busy = false,
}: {
  title: string;
  rawTitle?: boolean;
  tools?: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
  busy?: boolean;
}) {
  const { t } = useApp();
  return (
    <section
      className={wide ? "wide" : undefined}
      aria-busy={busy || undefined}
    >
      <UpdatingBar active={busy} />
      <header>
        <h2>{rawTitle ? title : t(title)}</h2>
        {tools}
      </header>
      {children}
    </section>
  );
}

export function Modal({
  title,
  rawTitle = false,
  close,
  children,
}: {
  title: string;
  rawTitle?: boolean;
  close: () => void;
  children: React.ReactNode;
}) {
  const { t, registerToastHost } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  const toastHost = useRef<HTMLDivElement>(null);
  const label = rawTitle ? title : t(title);
  useEffect(() => {
    const d = ref.current;
    const host = toastHost.current;
    if (!d || !host) return;
    if (!d.open) d.showModal();
    const unregister = registerToastHost(host);
    return () => {
      unregister();
      if (d.open) d.close();
    };
  }, [registerToastHost]);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      aria-label={label}
    >
      <div className="dialog-inner">
        <header>
          <h2>{label}</h2>
          <button type="button" aria-label={t("Close")} onClick={close}>
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        <div ref={toastHost} className="dialog-toast-host" />
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmModal({
  title,
  body,
  confirmLabel,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmOptions & {
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useApp();
  return (
    <Modal title={title} rawTitle close={onCancel}>
      <div className={danger ? "callout callout-danger" : "callout"}>
        {danger && <AlertTriangle size={18} aria-hidden="true" />}
        <p>{body}</p>
      </div>
      <footer>
        <button type="button" onClick={onCancel}>
          {t("Cancel")}
        </button>
        <button
          type="button"
          className={danger ? "danger-solid" : "primary"}
          onClick={onConfirm}
        >
          {confirmLabel || t("Confirm")}
        </button>
      </footer>
    </Modal>
  );
}

const humanMap: Record<string, string> = {
  avg_latency: "Avg latency",
  lastok: "Last success",
  lastfail: "Last failure",
  gid: "Group ID",
  pid: "Proxy ID",
  ip: "IP",
  isp: "ISP",
  asn: "ASN",
  ttfb: "TTFB",
  tcp: "TCP",
  tls: "Target TLS",
  http: "HTTP",
  dns: "DNS",
  ok: "Passed",
  proxy_name: "Proxy",
};

export const human = (s: string) =>
  humanMap[s] ||
  s
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (x) => x.toUpperCase());

export const ms = (n: unknown) => (n == null ? "—" : n + " ms");
export const pct = (n: unknown) => (n == null ? "—" : n + "%");

export function latencyTone(
  value: number | null | undefined,
  slowThreshold: number,
) {
  if (value == null) return "";
  if (value >= slowThreshold) return "lat-slow";
  if (value <= Math.min(350, slowThreshold * 0.35)) return "lat-fast";
  return "";
}

export function CountryTag({
  code,
  name,
  compact = false,
}: {
  code?: string | null;
  name?: string | null;
  compact?: boolean;
}) {
  const cleanCode = (code || "").trim().toUpperCase();
  const validIso = /^[A-Z]{2}$/.test(cleanCode);
  const label = (name || "").trim();
  if (!validIso && !label) return <span className="muted">—</span>;
  return (
    <span className="country-tag" title={label || cleanCode}>
      {validIso && <span className="iso">{cleanCode}</span>}
      {label && (
        <span className={compact ? "country-name compact" : "country-name"}>
          {label}
        </span>
      )}
    </span>
  );
}

export function Status({ v }: { v: string }) {
  const { t } = useApp();
  const active = v === "queued" || v === "running";
  return (
    <span
      className={
        "badge " + v.replaceAll(" ", "") + (active ? " badge-live" : "")
      }
    >
      <i aria-hidden="true" />
      {t(v)}
    </span>
  );
}

const msKeys = new Set([
  "latency",
  "avg_latency",
  "min",
  "max",
  "tcp",
  "tls",
  "ttfb",
  "total",
  "dns",
]);
const pctKeys = new Set(["uptime", "failure"]);

export function Facts({ data }: { data: Data }) {
  const { date, t } = useApp();
  return (
    <dl>
      {Object.entries(data).map(([k, v]) => {
        const label = t(human(k));
        let rendered: React.ReactNode;
        if (v == null || v === "") {
          rendered = "—";
        } else if (Array.isArray(v)) {
          rendered = v.length ? v.join(", ") : "—";
        } else if (typeof v === "boolean") {
          rendered = t(v ? "Yes" : "No");
        } else if (typeof v === "object") {
          rendered = <Facts data={v as Data} />;
        } else if (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v)) {
          rendered = date(v);
        } else if (msKeys.has(k) && !Number.isNaN(Number(v))) {
          rendered = ms(v);
        } else if (pctKeys.has(k) && !Number.isNaN(Number(v))) {
          rendered = pct(v);
        } else {
          rendered = String(v);
        }
        return (
          <React.Fragment key={k}>
            <dt>{label}</dt>
            <dd>{rendered}</dd>
          </React.Fragment>
        );
      })}
    </dl>
  );
}

export function PasswordField({
  id,
  label,
  value,
  onChange,
  name,
  autoComplete = "current-password",
  required = false,
  disabled = false,
  minLength,
  maxLength,
  placeholder,
}: {
  id?: string;
  label: string;
  value?: string;
  onChange?: (v: string) => void;
  name?: string;
  autoComplete?: string;
  required?: boolean;
  disabled?: boolean;
  minLength?: number;
  maxLength?: number;
  placeholder?: string;
}) {
  const { t } = useApp();
  const autoId = useId();
  const inputId = id || autoId;
  const [visible, setVisible] = useState(false);
  return (
    <div className="field-group">
      <label htmlFor={inputId}>{label}</label>
      <span className="password-field">
        <input
          id={inputId}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required={required}
          disabled={disabled}
          minLength={minLength}
          maxLength={maxLength}
          placeholder={placeholder}
          value={value}
          onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={t(visible ? "Hide password" : "Show password")}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? (
            <EyeOff size={17} aria-hidden="true" />
          ) : (
            <Eye size={17} aria-hidden="true" />
          )}
        </button>
      </span>
    </div>
  );
}

export function Select({
  label,
  value,
  options,
  set,
  blank,
  translateOptions = true,
  rawLabel = false,
}: {
  label: string;
  value: string;
  options: Choice[];
  set: (v: string) => void;
  blank?: string;
  translateOptions?: boolean;
  rawLabel?: boolean;
}) {
  const { t } = useApp();
  return (
    <label>
      {rawLabel ? label : t(label)}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {blank !== undefined && <option value="">{t(blank)}</option>}
        {options.map((x) =>
          Array.isArray(x) ? (
            <option key={x[0]} value={x[0]}>
              {x[1]}
            </option>
          ) : (
            <option key={x} value={x}>
              {translateOptions ? t(x) : x}
            </option>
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
  setSize,
}: {
  offset: number;
  set: (n: number) => void;
  count: number;
  size?: number;
  setSize?: (n: number) => void;
}) {
  const { t } = useApp();
  const from = offset < count ? offset + 1 : 0;
  const to = offset < count ? Math.min(count, offset + size) : 0;
  const pages = Math.max(1, Math.ceil(count / size));
  const current = Math.min(pages, Math.floor(offset / size) + 1);
  return (
    <footer className="pager">
      <div className="row pager-meta">
        <small>{t("{from}–{to} of {count}", { from, to, count })}</small>
        {count > 0 && (
          <small className="pager-page">
            {t("Page {page} of {pages}", { page: current, pages })}
          </small>
        )}
      </div>
      <div className="row">
        {setSize && (
          <select
            className="size-select"
            aria-label={t("Rows per page")}
            value={String(size)}
            onChange={(e) => {
              setSize(Number(e.target.value));
              set(0);
            }}
          >
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          aria-label={t("Previous page")}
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
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={t("Next page")}
          disabled={offset + size >= count}
          onClick={() => set(offset + size)}
        >
          <ChevronRight size={16} aria-hidden="true" />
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
  {
    disabled?: boolean;
    list?: string;
    translateOptions?: boolean;
    min?: number;
    max?: number;
  }?,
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
      {fields.map(([k, label, type = "text", required, opts]) => {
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
              translateOptions={opts?.translateOptions ?? true}
            />
          );
        if (type === "checkbox")
          return (
            <label className="check" key={k}>
              <input
                type="checkbox"
                checked={!!value[k]}
                disabled={opts?.disabled}
                onChange={(e) => change(e.target.checked)}
              />
              {t(label)}
            </label>
          );
        if (type === "password")
          return (
            <PasswordField
              key={k}
              label={t(label)}
              value={v}
              onChange={change}
              autoComplete="new-password"
              required={required}
              disabled={opts?.disabled}
            />
          );
        return (
          <label key={k}>
            {t(label)}
            {type === "textarea" ? (
              <textarea
                value={v}
                disabled={opts?.disabled}
                onChange={(e) => change(e.target.value)}
              />
            ) : (
              <input
                type={type}
                required={required}
                disabled={opts?.disabled}
                list={opts?.list}
                min={opts?.min}
                max={opts?.max}
                autoComplete="off"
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

export function Jobs({ imports = false, actions }: {
  imports?: boolean;
  actions?: (job: Job) => React.ReactNode;
}) {
  const { sys, run, date, view, confirmAction, t } = useApp(),
    jobs = imports ? sys.imports : sys.jobs,
    hasPending = jobs.some((j) => ["queued", "running"].includes(j.state)),
    [busyId, setBusyId] = useState("");
  return (
    <Panel
      title={imports ? "Import results" : "Background jobs"}
      tools={
        !imports && (sys.activeJobs > 0 || hasPending) ? (
          <div className="row">
            {sys.activeJobs > 0 && (
              <span className="pill-count">
                {t("{n} active", { n: sys.activeJobs })}
              </span>
            )}
            {hasPending && (
              <button
                type="button"
                disabled={busyId === "all"}
                onClick={async () => {
                  const ok = await confirmAction({
                    title: t("Cancel all pending jobs"),
                    body: t("Cancel all pending jobs, including imports?"),
                    confirmLabel: t("Cancel all"),
                    danger: true,
                  });
                  if (!ok) return;
                  setBusyId("all");
                  await run(() => api("cancel", { all: true }));
                  setBusyId("");
                }}
              >
                {busyId === "all" && (
                  <Loader2 size={14} className="spin" aria-hidden="true" />
                )}
                {t("Cancel all")}
              </button>
            )}
          </div>
        ) : null
      }
    >
      {!jobs.length ? (
        <Empty>
          {t(
            imports
              ? "Import results will appear here after you confirm a preview."
              : "Run a check to see its progress here.",
          )}
        </Empty>
      ) : (
        <div className="scroll jobs">
          {jobs.map((j) => (
            <article key={j.id}>
              <div>
                <div className="row job-title-row">
                  <b>{t(j.kind)}</b>
                  {j.pid ? (
                    <button
                      type="button"
                      className="link"
                      onClick={() => view(j.pid!)}
                    >
                      {j.proxy_name || j.pid.slice(0, 8)}
                    </button>
                  ) : null}
                </div>
                <small>
                  {date(j.created)}
                  {!j.pid ? ` · ${j.id.slice(0, 8)}` : ""}
                </small>
                {j.summary && (
                  <p className="job-summary">
                    {Object.entries(j.summary)
                      .filter(([, v]) => v != null)
                      .map(([k, v]) => human(k) + " " + v)
                      .join(" · ")}
                  </p>
                )}
              </div>
              <div className="row">
                <Status v={j.state} />
                {actions?.(j)}
                {["queued", "running"].includes(j.state) && (
                  <button
                    type="button"
                    disabled={busyId === j.id}
                    onClick={async () => {
                      setBusyId(j.id);
                      await run(() => api("cancel", { id: j.id }));
                      setBusyId("");
                    }}
                  >
                    {busyId === j.id && (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    )}
                    {t("Cancel")}
                  </button>
                )}
              </div>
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
  const { t } = useApp(),
    [q, search] = useState(""),
    { data, error } = useData<Page<Item>>(
      "inventory",
      { filter: { q }, size: 100 },
      false,
      q ? 220 : 0,
    );
  return (
    <>
      <label>
        {t("Find proxy")}
        <input
          type="search"
          value={q}
          onChange={(e) => search(e.target.value)}
          placeholder={t("Search name, host or tag")}
        />
      </label>
      <Select
        label="Proxy"
        value={value}
        set={set}
        blank={blank}
        translateOptions={false}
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
