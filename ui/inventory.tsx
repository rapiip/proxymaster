import { useMemo, useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  SlidersHorizontal,
  Columns3,
  Ellipsis,
  Play,
  ArrowUpDown,
  Plus,
  Folder,
  ShieldCheck,
  Copy,
  Sparkles,
  Loader2,
  Eye,
  Pencil,
  CopyPlus,
  Power,
  Trash2,
  X,
  ArrowUpRight,
} from "lucide-react";
import {
  api,
  useApp,
  useData,
  Panel,
  ErrorBox,
  Empty,
  Modal,
  Fields,
  Facts,
  Select,
  Pager,
  Status,
  Skeleton,
  CountryTag,
  endpointUrl,
  latencyTone,
  groupOptions,
  kinds,
  protocols,
  statuses,
  reliabilities,
  go,
  human,
  message,
  ms,
  pct,
  type Data,
  type Item,
  type Field,
  type Page,
  type Choice,
  type RecentCheck,
} from "./common";

const parseTags = (v: unknown) =>
  String(v || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

const defaultHidden: Record<string, boolean> = {
  provider: true,
  kind: true,
  created: true,
  enabled: true,
  ip: true,
};

const editable = (
  groups: Choice[],
  t: (s: string) => string,
): Field[] => [
  ["gid", "Primary group", [["", t("Ungrouped")], ...groups]],
  ["provider", "Provider"],
  ["kind", "Proxy type", kinds],
  ["country", "Country"],
  ["code", "Country code (ISO 2)"],
  ["city", "City"],
  ["isp", "ISP"],
  ["asn", "ASN"],
  ["tags", "Tags, comma separated"],
  ["weight", "Rotation weight", "number"],
  ["minutes", "Interval in minutes (blank inherits)", "number"],
  ["enabled", "Enabled", "checkbox"],
  ["monitor", "Schedule checks", "checkbox"],
  ["notes", "Notes", "textarea"],
];

const clean = (k: string, v: unknown) =>
  k === "tags" ? parseTags(v) : ["gid", "minutes"].includes(k) && !v ? null : v;

export function Editor({
  p,
  copy,
  close,
}: {
  p?: Item;
  copy?: boolean;
  close: () => void;
}) {
  const { sys, refresh, notify, t } = useApp(),
    [v, set] = useState<Data>({
      ...p,
      name: copy ? (p?.name || "") + " copy" : p?.name,
      protocol: p?.protocol || "http",
      enabled: p?.enabled ?? true,
      monitor: p?.monitor ?? true,
      weight: p?.weight || 1,
      kind: p?.kind || "Unknown",
      tags: Array.isArray(p?.tags) ? p.tags.join(", ") : p?.tags || "",
    }),
    [busy, wait] = useState(false),
    [err, fail] = useState("");
  const clearCreds = Boolean(v.clear);
  const isSocks4 = String(v.protocol || "").startsWith("socks4");
  const allEditable = editable(groupOptions(sys.groups), t);

  return (
    <Modal
      title={copy ? "Duplicate proxy" : p ? "Edit proxy" : "Add proxy"}
      close={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          fail("");
          try {
            await api("save", {
              id: copy ? undefined : p?.id,
              copy: copy ? p?.id : undefined,
              proxy: {
                ...v,
                gid: v.gid || null,
                minutes: v.minutes || null,
                tags: parseTags(v.tags),
                username: clearCreds ? undefined : v.username || undefined,
                password:
                  clearCreds || isSocks4 ? undefined : v.password || undefined,
              },
            });
            refresh();
            notify(t("Proxy saved"), "success");
            close();
          } catch (ex) {
            fail(message(ex));
          } finally {
            wait(false);
          }
        }}
      >
        {copy && (
          <p>
            {t(
              "Change the endpoint, protocol or username to create a distinct record.",
            )}
          </p>
        )}
        {p?.authenticated && (
          <p>
            {t(
              "Keep both fields blank to reuse credentials at the same destination. If you change the host, port or protocol, enter credentials again or select Remove credentials.",
            )}
          </p>
        )}
        <Fields
          value={v}
          set={set}
          fields={[
            ["name", "Name"],
            ["protocol", "Protocol", protocols, false, { translateOptions: false }],
            ["host", "Hostname or IP", "text", true],
            ["port", "Port", "number", true, { min: 1, max: 65535 }],
            ["username", "Username", "text", false, { disabled: clearCreds }],
            [
              "password",
              "Password",
              "password",
              false,
              { disabled: clearCreds || isSocks4 },
            ],
            ...(p?.authenticated
              ? [["clear", "Remove credentials", "checkbox"] as Field]
              : []),
          ]}
        />
        {isSocks4 && (
          <p className="field-hint">
            {t("SOCKS4 only supports a user ID (leave password blank).")}
          </p>
        )}
        <h3>{t("Organization and checks")}</h3>
        <Fields
          value={v}
          set={set}
          fields={allEditable.filter(([k]) =>
            ["gid", "tags", "enabled", "monitor"].includes(k),
          )}
        />
        <details>
          <summary>{t("Location, provider and advanced settings")}</summary>
          <Fields
            value={v}
            set={set}
            fields={allEditable.filter(
              ([k]) => !["gid", "tags", "enabled", "monitor"].includes(k),
            )}
          />
        </details>
        <ErrorBox error={err} />
        <footer>
          <button type="button" onClick={close}>
            {t("Cancel")}
          </button>
          <button className="primary" disabled={busy}>
            {busy && <Loader2 size={15} className="spin" aria-hidden="true" />}
            {t("Save proxy")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function RecentSparkline({ recent }: { recent: RecentCheck[] }) {
  const { date, t } = useApp();
  if (!recent.length) return null;
  const chronological = [...recent].reverse();
  const maxLat = Math.max(
    100,
    ...chronological.map((c) => Number(c.latency || 0)),
  );
  return (
    <div className="sparkline-box">
      <div className="sparkline-head">
        <span>{t("Recent checks")}</span>
        <small>{t("Last {n} checks", { n: chronological.length })}</small>
      </div>
      <div
        className="sparkline"
        role="img"
        aria-label={t("Last {n} checks", { n: chronological.length })}
      >
        {chronological.map((c) => {
          const height = c.ok
            ? Math.max(22, Math.round(((c.latency || 50) / maxLat) * 100))
            : 100;
          const tip = `${date(c.at)} — ${
            c.ok ? ms(c.latency) : c.error || t("Failed")
          }`;
          return (
            <div
              key={c.id}
              className={"spark-bar " + (c.ok ? "spark-ok" : "spark-fail")}
              title={tip}
            >
              <span style={{ height: `${height}%` }} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Detail({ id, close }: { id: string; close: () => void }) {
  const { sys, edit, run, copyText, date, t } = useApp(),
    [busy, setBusy] = useState(""),
    { data, error, initial } = useData<{
      item: Item;
      stats: Data;
      latest?: Data;
      recent?: RecentCheck[];
    }>("detail", { id }, true);

  const item = data?.item;
  return (
    <Modal
      title={item?.name || t("Proxy details")}
      rawTitle
      close={close}
    >
      <ErrorBox error={error} />
      {initial && !error && <Skeleton rows={6} height={20} />}
      {item && (
        <>
          <div className="detail-summary">
            <div className="detail-endpoint">
              <code className="mono">{endpointUrl(item)}</code>
              <button
                type="button"
                className="icon-btn"
                title={t("Copy endpoint")}
                aria-label={t("Copy endpoint")}
                onClick={() => void copyText(endpointUrl(item))}
              >
                <Copy size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="row">
              <Status v={item.status} />
              <Status v={item.reliability || "Collecting"} />
              {!item.enabled && <Status v="Disabled" />}
            </div>
          </div>

          <div className="kpi-strip detail-kpis">
            <div className="kpi-tile">
              <small>{t("Uptime")}</small>
              <strong>{pct(item.uptime)}</strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Latency")}</small>
              <strong
                className={latencyTone(item.latency, sys.settings.slow)}
              >
                {ms(item.latency)}
              </strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Checks")}</small>
              <strong>
                {String(item.passed ?? 0)}/{String(item.checks ?? 0)}
              </strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Exit IP")}</small>
              <strong className="mono">{item.ip || "—"}</strong>
            </div>
          </div>

          {!!data.recent?.length && <RecentSparkline recent={data.recent} />}

          <div className="row detail-actions">
            <button type="button" onClick={() => edit(item)}>
              <Pencil size={15} aria-hidden="true" />
              {t("Edit")}
            </button>
            <button type="button" onClick={() => edit(item, true)}>
              <CopyPlus size={15} aria-hidden="true" />
              {t("Duplicate")}
            </button>
            <button
              type="button"
              className="primary"
              disabled={!item.enabled || busy === "test"}
              onClick={async () => {
                setBusy("test");
                await run(
                  () => api("test", { filter: { ids: [id] } }),
                  t("Check requested"),
                );
                setBusy("");
              }}
            >
              {busy === "test" ? (
                <Loader2 size={15} className="spin" aria-hidden="true" />
              ) : (
                <Play size={15} aria-hidden="true" />
              )}
              {t("Test proxy")}
            </button>
            <button
              type="button"
              disabled={busy === "toggle"}
              onClick={async () => {
                setBusy("toggle");
                await run(() =>
                  api("bulk", { ids: [id], patch: { enabled: !item.enabled } }),
                );
                setBusy("");
              }}
            >
              <Power size={15} aria-hidden="true" />
              {t(item.enabled ? "Disable" : "Enable")}
            </button>
          </div>

          <h3>{t("Connection and authentication")}</h3>
          <dl>
            <dt>{t("Protocol")}</dt>
            <dd>
              <code>{item.protocol.toUpperCase()}</code>
            </dd>
            <dt>{t("Host")}</dt>
            <dd className="mono">
              {item.host}:{item.port}
            </dd>
            <dt>{t("Authenticated")}</dt>
            <dd>{t(item.authenticated ? "Yes" : "No")}</dd>
            <dt>{t("Group")}</dt>
            <dd>{item.group || t("Ungrouped")}</dd>
            <dt>{t("Enabled")}</dt>
            <dd>{t(item.enabled ? "Yes" : "No")}</dd>
            <dt>{t("Schedule checks")}</dt>
            <dd>{t(item.monitor ? "Yes" : "No")}</dd>
            <dt>{t("Rotation weight")}</dt>
            <dd>{item.weight}</dd>
            <dt>{t("Tags")}</dt>
            <dd>{item.tags?.length ? item.tags.join(", ") : "—"}</dd>
            <dt>{t("Created")}</dt>
            <dd>{date(item.created)}</dd>
            {item.notes ? (
              <>
                <dt>{t("Notes")}</dt>
                <dd>{String(item.notes)}</dd>
              </>
            ) : null}
          </dl>

          <h3>{t("Location and provider")}</h3>
          <dl>
            <dt>{t("Country")}</dt>
            <dd>
              <CountryTag code={item.code} name={item.country} />
            </dd>
            <dt>{t("City")}</dt>
            <dd>{item.city || "—"}</dd>
            <dt>{t("Provider")}</dt>
            <dd>{item.provider || "—"}</dd>
            <dt>{t("Proxy type")}</dt>
            <dd>{t(item.kind || "Unknown")}</dd>
            <dt>{t("ISP")}</dt>
            <dd>{item.isp || "—"}</dd>
            <dt>{t("ASN")}</dt>
            <dd className="mono">{item.asn || "—"}</dd>
          </dl>

          <h3>{t("Availability")}</h3>
          <Facts data={data.stats} />

          {data.latest && (
            <>
              <h3>{t("Last measurement")}</h3>
              <Facts data={data.latest} />
            </>
          )}
        </>
      )}
    </Modal>
  );
}

function Bulk({ close }: { close: () => void }) {
  const { sys, refresh, notify, selected, t } = useApp(),
    fields = editable(groupOptions(sys.groups), t),
    [key, choose] = useState("gid"),
    [v, set] = useState<Data>({
      gid: "",
      kind: "Unknown",
      enabled: true,
      monitor: true,
      weight: 1,
    }),
    [busy, wait] = useState(false),
    [err, fail] = useState("");
  return (
    <Modal
      title={t("Edit {n} proxies", { n: selected.length })}
      rawTitle
      close={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          fail("");
          try {
            await api("bulk", {
              ids: selected,
              patch: { [key]: clean(key, v[key] ?? "") },
            });
            refresh();
            notify(t("Selection updated"), "success");
            close();
          } catch (ex) {
            fail(message(ex));
          } finally {
            wait(false);
          }
        }}
      >
        <Select
          label="Field to replace"
          value={key}
          options={fields.map(([k, l]) => [k, t(l)])}
          set={choose}
        />
        <Fields
          fields={fields.filter(([k]) => k === key)}
          value={v}
          set={set}
        />
        <ErrorBox error={err} />
        <footer>
          <button type="button" onClick={close}>
            {t("Cancel")}
          </button>
          <button className="primary" disabled={busy}>
            {busy && <Loader2 size={15} className="spin" aria-hidden="true" />}
            {t("Apply change")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function PromoteModal({
  count,
  filter,
  hasFilter,
  close,
}: {
  count: number;
  filter: Data;
  hasFilter: boolean;
  close: () => void;
}) {
  const { sys, refresh, notify, t } = useApp(),
    existing = sys.groups.find((g) => g.name.toLowerCase() === "verified safe"),
    [target, setTarget] = useState(existing ? existing.id : "__new__"),
    [groupName, setGroupName] = useState("Verified Safe"),
    [scope, setScope] = useState(hasFilter ? "filtered" : "all"),
    [busy, wait] = useState(false),
    [err, fail] = useState("");
  return (
    <Modal title="Save verified proxies" close={close}>
      <p>
        {t(
          "Criteria: Healthy, Uptime ≥ {u}%, ≥ {c} checks. Qualifying proxies ({count}) will be saved into the selected safe group for easy export and rotation.",
          {
            u: sys.settings.reliableUptime,
            c: sys.settings.reliableChecks,
            count,
          },
        )}
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          fail("");
          try {
            const payload: Data =
              target === "__new__"
                ? { name: groupName.trim() }
                : { gid: target };
            if (scope === "filtered") payload.filter = filter;
            const r = await api<{
              gid: string;
              name: string;
              moved: number;
              total: number;
            }>("promote", payload);
            refresh();
            notify(
              r.moved > 0
                ? t("{moved} moved · {total} verified saved in {name}", {
                    moved: r.moved,
                    total: r.total,
                    name: r.name,
                  })
                : t("All {total} verified proxies are already in {name}", {
                    total: r.total,
                    name: r.name,
                  }),
              "success",
            );
            close();
          } catch (ex) {
            fail(message(ex));
          } finally {
            wait(false);
          }
        }}
      >
        <Select
          label="Safe group"
          value={target}
          options={[
            ["__new__", "+ " + t("Create new group")],
            ...groupOptions(sys.groups),
          ]}
          set={setTarget}
        />
        {target === "__new__" && (
          <label>
            {t("New group name")}
            <input
              required
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Verified Safe"
            />
          </label>
        )}
        {hasFilter && (
          <Select
            label="Scope of save"
            value={scope}
            options={[
              ["filtered", t("Current filtered view") + " (" + count + ")"],
              ["all", t("All verified proxies")],
            ]}
            set={setScope}
          />
        )}
        <ErrorBox error={err} />
        <footer>
          <button type="button" onClick={close}>
            {t("Cancel")}
          </button>
          <button
            className="primary"
            disabled={busy || (target === "__new__" && !groupName.trim())}
          >
            {busy ? (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            ) : (
              <ShieldCheck size={16} aria-hidden="true" />
            )}
            {t("Save to group")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function CleanupModal({
  filter,
  hasFilter,
  close,
}: {
  filter: Data;
  hasFilter: boolean;
  close: () => void;
}) {
  const { refresh, notify, t } = useApp(),
    [mode, setMode] = useState<"disable_unreliable" | "delete_offline">(
      "disable_unreliable",
    ),
    [scope, setScope] = useState(hasFilter ? "filtered" : "all"),
    [busy, setBusy] = useState(false),
    [err, fail] = useState("");

  return (
    <Modal title="Clean up proxies" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          fail("");
          try {
            const payload: Data = { mode };
            if (scope === "filtered") payload.filter = filter;
            const r = await api<{ affected: number }>("cleanup", payload);
            refresh();
            notify(
              r.affected > 0
                ? t(
                    mode === "disable_unreliable"
                      ? "{n} unreliable proxies disabled"
                      : "{n} offline proxies deleted",
                    { n: r.affected },
                  )
                : t("No matching proxies to clean up"),
              r.affected > 0 ? "success" : "info",
            );
            close();
          } catch (ex) {
            fail(message(ex));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="cleanup-options">
          <button
            type="button"
            className={
              "cleanup-choice" +
              (mode === "disable_unreliable" ? " active" : "")
            }
            aria-pressed={mode === "disable_unreliable"}
            onClick={() => setMode("disable_unreliable")}
          >
            <b>{t("Disable unreliable proxies")}</b>
            <small>
              {t(
                "Disables all enabled proxies classified as Unreliable. Records and history are kept.",
              )}
            </small>
          </button>
          <button
            type="button"
            className={
              "cleanup-choice cleanup-danger" +
              (mode === "delete_offline" ? " active" : "")
            }
            aria-pressed={mode === "delete_offline"}
            onClick={() => setMode("delete_offline")}
          >
            <b>{t("Delete offline proxies")}</b>
            <small>
              {t(
                "Permanently removes all proxies with Offline status and their measurement history.",
              )}
            </small>
          </button>
        </div>
        {hasFilter && (
          <Select
            label="Cleanup scope"
            value={scope}
            options={[
              ["filtered", t("Current filtered view")],
              ["all", t("All matching proxies")],
            ]}
            set={setScope}
          />
        )}
        <ErrorBox error={err} />
        <footer>
          <button type="button" onClick={close}>
            {t("Cancel")}
          </button>
          <button
            className={mode === "delete_offline" ? "danger-solid" : "primary"}
            disabled={busy}
          >
            {busy ? (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            ) : (
              <Sparkles size={15} aria-hidden="true" />
            )}
            {t("Run cleanup")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

export function Inventory() {
  const {
      sys,
      selected,
      select,
      search,
      setSearch,
      view,
      edit,
      run,
      notify,
      confirmAction,
      copyText,
      consumeInventoryPreset,
      t,
      date,
      relativeDate,
    } = useApp(),
    [filters, set] = useState<Record<string, string>>(() => {
      const preset = consumeInventoryPreset();
      return preset || {};
    }),
    [page, setPage] = useState({ search, offset: 0 }),
    [size, setSize] = useState(25),
    [sort, order] = useState("created"),
    [asc, dir] = useState(false),
    [show, toggle] = useState(""),
    [menu, open] = useState<Item>(),
    [hidden, hide] = useState<Record<string, boolean>>(defaultHidden),
    [bulk, change] = useState(false),
    [promote, setPromote] = useState(false),
    [cleanup, setCleanup] = useState(false);

  const offset = page.search === search ? page.offset : 0;
  const move = (nextOffset: number) => setPage({ search, offset: nextOffset });

  const picked = useMemo(() => new Set(selected), [selected]);
  const filter = {
      ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
      q: search,
    },
    { data, error, pending, initial } = useData<Page<Item>>(
      "inventory",
      { filter, offset, size, sort, asc },
      true,
      search ? 220 : 0,
    ),
    items = data?.items || [];

  const toggleIds = (ids: string[], on: boolean) => {
    const changed = new Set(ids);
    select(
      on
        ? [...new Set([...selected, ...ids])]
        : selected.filter((x) => !changed.has(x)),
    );
  };

  const test = (ids: string[]) =>
    run(async () => {
      const r = await api<{ queued: number }>("test", { filter: { ids } });
      notify(
        t("{n} checks queued. Disabled and pending proxies are skipped.", {
          n: r.queued,
        }),
        "success",
      );
      open(undefined);
    });

  const remove = async (ids: string[]) => {
    const ok = await confirmAction({
      title: t("Delete proxies"),
      body: t("Delete {n} proxies and their measurement history?", {
        n: ids.length,
      }),
      confirmLabel: t("Delete"),
      danger: true,
    });
    if (!ok) return;
    await run(async () => {
      await api("bulk", { ids, remove: true });
      toggleIds(ids, false);
      open(undefined);
    }, t("Deleted"));
  };

  const fields = [
    "name",
    "protocol",
    "country",
    "group",
    "status",
    "reliability",
    "uptime",
    "latency",
    "tested",
    "provider",
    "kind",
    "created",
    "enabled",
    "ip",
  ];

  function cell(p: Item, k: string) {
    switch (k) {
      case "name":
        return (
          <div className="proxy-name-cell">
            <div className="proxy-name-line">
              <button
                type="button"
                className="link"
                title={p.name}
                onClick={() => view(p.id)}
              >
                {p.name}
              </button>
              <button
                type="button"
                className="copy-mini"
                title={t("Copy endpoint")}
                aria-label={`${t("Copy endpoint")} ${p.name}`}
                onClick={() => void copyText(endpointUrl(p))}
              >
                <Copy size={13} aria-hidden="true" />
              </button>
            </div>
            <small className="mono">
              {p.host}:{p.port}
              {!p.enabled ? ` · ${t("Disabled")}` : ""}
            </small>
          </div>
        );
      case "country":
        return <CountryTag code={p.code} name={p.country} compact />;
      case "group":
        return (
          <span className="cell-truncate" title={p.group || undefined}>
            {p.group || "—"}
          </span>
        );
      case "status":
        return <Status v={p.status} />;
      case "reliability":
        return <Status v={p.reliability || "Collecting"} />;
      case "uptime":
        return p.uptime == null ? (
          "—"
        ) : (
          <>
            <b>{pct(p.uptime)}</b>
            <small className="mono">
              {p.passed ?? 0}/{p.checks ?? 0}
            </small>
          </>
        );
      case "latency":
        return (
          <span className={"mono " + latencyTone(p.latency, sys.settings.slow)}>
            {ms(p.latency)}
          </span>
        );
      case "protocol":
        return <code className="mono">{p.protocol.toUpperCase()}</code>;
      case "tested":
        return (
          <span title={date(p.tested)}>{relativeDate(p.tested)}</span>
        );
      case "created":
        return <span title={date(p.created)}>{relativeDate(p.created)}</span>;
      case "enabled":
        return t(p.enabled ? "Yes" : "No");
      case "kind":
        return t(p.kind || "Unknown");
      case "ip":
        return <span className="mono">{p.ip || "—"}</span>;
      default:
        return String(p[k] ?? "—");
    }
  }

  const columns: ColumnDef<Item>[] = [
    {
      id: "pick",
      header: () => (
        <input
          aria-label={t("Select page")}
          type="checkbox"
          checked={!!items.length && items.every((x) => picked.has(x.id))}
          onChange={(e) =>
            toggleIds(
              items.map((x) => x.id),
              e.target.checked,
            )
          }
        />
      ),
      cell: ({ row: { original: p } }) => (
        <input
          type="checkbox"
          aria-label={t("Select {name}", { name: p.name })}
          checked={picked.has(p.id)}
          onChange={(e) => toggleIds([p.id], e.target.checked)}
        />
      ),
    },
    ...fields.map((k) => ({
      id: k,
      header: () =>
        k === "group" ? (
          t("Group")
        ) : (
          <button
            type="button"
            className="sort"
            onClick={() => {
              dir(sort === k ? !asc : true);
              order(k);
              move(0);
            }}
          >
            {t(human(k))}{" "}
            {sort === k ? (
              <span aria-hidden="true">{asc ? "↑" : "↓"}</span>
            ) : (
              <ArrowUpDown size={12} aria-hidden="true" />
            )}
          </button>
        ),
      cell: ({ row: { original: p } }: { row: { original: Item } }) =>
        cell(p, k),
    })),
    {
      id: "actions",
      header: "",
      cell: ({ row: { original: p } }) => (
        <button
          type="button"
          className="action-trigger"
          aria-label={t("Actions for {name}", { name: p.name })}
          onClick={() => open(p)}
        >
          <Ellipsis size={18} aria-hidden="true" />
        </button>
      ),
    },
  ];

  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    state: {
      columnVisibility: Object.fromEntries(
        Object.entries(hidden).map(([k, v]) => [k, !v]),
      ),
    },
  });

  const update = (k: string, v: string) => {
    set({ ...filters, [k]: v });
    move(0);
  };

  const tiers = data?.tiers;
  const verifiedCount = tiers?.Verified ?? 0;
  const unreliableCount = tiers?.Unreliable ?? 0;
  const hasBaseFilter =
    !!search ||
    Object.entries(filters).some(([k, v]) => k !== "reliability" && !!v);

  const activeFilters = Object.entries(filters).filter(
    ([k, v]) => k !== "reliability" && Boolean(v),
  );

  const filterChipLabel = (k: string, v: string) => {
    const labelMap: Record<string, string> = {
      gid: t("Group"),
      minUptime: t("Min uptime (%)"),
      minChecks: t("Min checks"),
      min: t("Min latency (ms)"),
      max: t("Max latency (ms)"),
      from: t("Created from"),
      to: t("Created through"),
    };
    const keyLabel = labelMap[k] || t(human(k));
    const valLabel =
      k === "gid"
        ? sys.groups.find((g) => g.id === v)?.name || v
        : k === "status" || k === "kind" || k === "reliability"
          ? t(v)
          : v;
    return `${keyLabel}: ${valLabel}`;
  };

  return (
    <Panel
      title={t("Inventory") + (!data ? "" : " (" + data.count + ")")}
      rawTitle
      busy={pending && !!data}
      tools={
        <div className="row">
          <button
            type="button"
            className="primary"
            disabled={!verifiedCount}
            onClick={() => setPromote(true)}
          >
            <ShieldCheck size={16} aria-hidden="true" />
            {t("Save verified")} ({verifiedCount})
          </button>
          <button
            type="button"
            disabled={!data?.count && !unreliableCount}
            onClick={() => setCleanup(true)}
          >
            <Sparkles size={15} aria-hidden="true" />
            {t("Cleanup")}
          </button>
          <button type="button" onClick={() => go(3)}>
            {t("Bulk import")}
          </button>
        </div>
      }
    >
      <div className="tiers" role="group" aria-label={t("Reliability tiers")}>
        <button
          type="button"
          className={!filters.reliability ? "tier active" : "tier"}
          aria-pressed={!filters.reliability}
          onClick={() => update("reliability", "")}
        >
          {t("All")} <span>{tiers?.total ?? data?.count ?? 0}</span>
        </button>
        {reliabilities.map((k) => (
          <button
            key={k}
            type="button"
            className={
              "tier " + k + (filters.reliability === k ? " active" : "")
            }
            aria-pressed={filters.reliability === k}
            onClick={() =>
              update("reliability", filters.reliability === k ? "" : k)
            }
          >
            <i aria-hidden="true" />
            {t(k)} <span>{tiers?.[k] ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="toolbar">
        <input
          type="search"
          placeholder={t("Filter proxies…")}
          aria-label={t("Filter proxies")}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            move(0);
          }}
        />
        <button
          type="button"
          aria-expanded={show === "filters"}
          onClick={() => toggle(show === "filters" ? "" : "filters")}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          {t("Filters")}
          {activeFilters.length > 0 && (
            <span className="btn-badge">{activeFilters.length}</span>
          )}
        </button>
        <button
          type="button"
          disabled={initial || !!error || !data?.count}
          onClick={() =>
            run(async () => {
              const r = await api<{ queued: number }>("test", {
                filter,
                all: true,
              });
              notify(
                t("{n} matching checks queued", { n: r.queued }),
                "success",
              );
            })
          }
        >
          {t("Test matching")}
        </button>
        <button
          type="button"
          aria-expanded={show === "columns"}
          onClick={() => toggle(show === "columns" ? "" : "columns")}
        >
          <Columns3 size={16} aria-hidden="true" />
          {t("Columns")}
        </button>
      </div>

      {activeFilters.length > 0 && (
        <div className="active-chips" aria-label={t("Active filters")}>
          {activeFilters.map(([k, v]) => (
            <button
              key={k}
              type="button"
              className="chip active"
              onClick={() => update(k, "")}
            >
              {filterChipLabel(k, v)}
              <X size={13} aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            className="link"
            onClick={() => {
              set(filters.reliability ? { reliability: filters.reliability } : {});
              move(0);
            }}
          >
            {t("Reset filters")}
          </button>
        </div>
      )}

      {show === "columns" && (
        <div className="inset-panel">
          <div className="inset-head">
            <b>{t("Columns")}</b>
            <button
              type="button"
              className="link"
              onClick={() => hide(defaultHidden)}
            >
              {t("Reset defaults")}
            </button>
          </div>
          <div className="row column-checks">
            {fields.map((k) => (
              <label className="check" key={k}>
                <input
                  type="checkbox"
                  checked={!hidden[k]}
                  onChange={() => hide({ ...hidden, [k]: !hidden[k] })}
                />
                {t(human(k))}
              </label>
            ))}
          </div>
        </div>
      )}

      {show === "filters" && (
        <div className="inset-panel">
          <div className="fields filter-grid">
            {(
              [
                ["country", data?.countries?.filter(Boolean) || [], false],
                ["protocol", protocols, false],
                ["provider", data?.providers?.filter(Boolean) || [], false],
                ["kind", kinds, true],
                ["gid", groupOptions(sys.groups), true],
                ["status", statuses, true],
                ["reliability", [...reliabilities], true],
              ] as [string, Choice[], boolean][]
            ).map(([k, options, translateOptions]) => (
              <Select
                key={k}
                label={k === "gid" ? "Group" : human(k)}
                value={filters[k] || ""}
                options={options}
                blank="Any"
                translateOptions={translateOptions}
                set={(v) => update(k, v)}
              />
            ))}
            {Object.entries({
              minUptime: "Min uptime (%)",
              minChecks: "Min checks",
              min: "Min latency (ms)",
              max: "Max latency (ms)",
              from: "Created from",
              to: "Created through",
            }).map(([k, l]) => (
              <label key={k}>
                {t(l)}
                <input
                  type={
                    ["min", "max", "minUptime", "minChecks"].includes(k)
                      ? "number"
                      : "date"
                  }
                  value={filters[k] || ""}
                  onChange={(e) => update(k, e.target.value)}
                />
              </label>
            ))}
          </div>
          <div className="row filter-actions">
            <button
              type="button"
              onClick={() => {
                set({});
                setSearch("");
                move(0);
              }}
            >
              {t("Reset filters")}
            </button>
          </div>
        </div>
      )}

      {!!selected.length && (
        <div className="selection-bar">
          <b>{t("{n} selected", { n: selected.length })}</b>
          <div className="row">
            <button type="button" onClick={() => test(selected)}>
              <Play size={14} aria-hidden="true" />
              {t("Test")}
            </button>
            <button type="button" onClick={() => change(true)}>
              {t("Bulk edit / move")}
            </button>
            <button type="button" onClick={() => go(8)}>
              {t("Export")}
            </button>
            <button
              type="button"
              className="danger"
              onClick={() => void remove(selected)}
            >
              {t("Delete")}
            </button>
            <button type="button" onClick={() => select([])}>
              {t("Clear")}
            </button>
          </div>
        </div>
      )}

      <ErrorBox error={error} />

      {!!items.length && (
        <div className="inventory-mobile">
          <label className="check">
            <input
              type="checkbox"
              checked={items.every((p) => picked.has(p.id))}
              onChange={(e) =>
                toggleIds(
                  items.map((p) => p.id),
                  e.target.checked,
                )
              }
            />
            {t("Select page")}
          </label>
          <div className="row">
            <select
              aria-label={t("Sort by")}
              value={sort}
              onChange={(e) => {
                order(e.target.value);
                move(0);
              }}
            >
              {fields
                .filter((k) => k !== "group")
                .map((k) => (
                  <option key={k} value={k}>
                    {t(human(k))}
                  </option>
                ))}
            </select>
            <button
              type="button"
              aria-label={t(asc ? "Sort descending" : "Sort ascending")}
              onClick={() => {
                dir(!asc);
                move(0);
              }}
            >
              <span aria-hidden="true">{asc ? "↑" : "↓"}</span>
            </button>
          </div>
        </div>
      )}

      {initial && !error ? (
        <div className="table-skeleton">
          <Skeleton rows={6} height={36} />
        </div>
      ) : (
        <div
          className={
            "scroll inventory-table" + (pending && !!data ? " is-stale" : "")
          }
        >
          <table aria-label={t("Inventory")}>
            <thead>
              {table.getHeaderGroups().map((g) => (
                <tr key={g.id}>
                  {g.headers.map((h) => (
                    <th
                      key={h.id}
                      scope="col"
                      data-column={h.column.id}
                      aria-sort={
                        sort === h.column.id
                          ? asc
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                    >
                      {flexRender(h.column.columnDef.header, h.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((r) => (
                <tr key={r.id}>
                  {r.getVisibleCells().map((c) => (
                    <td
                      key={c.id}
                      data-column={c.column.id}
                      data-label={t(human(c.column.id))}
                    >
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!error && !initial && !items.length && (
        <Empty>
          {search || Object.values(filters).some(Boolean)
            ? t("No matches. Try another search or reset your filters.")
            : t("Add a proxy or import a list to fill your inventory.")}
        </Empty>
      )}

      {!initial && (
        <Pager
          offset={offset}
          set={move}
          count={data?.count || 0}
          size={size}
          setSize={setSize}
        />
      )}

      {bulk && <Bulk close={() => change(false)} />}
      {promote && (
        <PromoteModal
          count={verifiedCount}
          filter={filter}
          hasFilter={hasBaseFilter}
          close={() => setPromote(false)}
        />
      )}
      {cleanup && (
        <CleanupModal
          filter={filter}
          hasFilter={hasBaseFilter}
          close={() => setCleanup(false)}
        />
      )}
      {menu && (
        <Modal title={menu.name} rawTitle close={() => open(undefined)}>
          <div className="action-modal-head">
            <code className="mono">{endpointUrl(menu)}</code>
            <div className="row">
              <Status v={menu.status} />
              <Status v={menu.reliability || "Collecting"} />
            </div>
          </div>
          <div className="account-actions">
            <button
              type="button"
              onClick={() => {
                view(menu.id);
                open(undefined);
              }}
            >
              <Eye size={16} aria-hidden="true" />
              {t("Details")}
            </button>
            <button
              type="button"
              onClick={() => {
                edit(menu);
                open(undefined);
              }}
            >
              <Pencil size={16} aria-hidden="true" />
              {t("Edit")}
            </button>
            <button
              type="button"
              onClick={() => {
                edit(menu, true);
                open(undefined);
              }}
            >
              <CopyPlus size={16} aria-hidden="true" />
              {t("Duplicate")}
            </button>
            <button
              type="button"
              onClick={() => {
                void copyText(endpointUrl(menu));
                open(undefined);
              }}
            >
              <Copy size={16} aria-hidden="true" />
              {t("Copy endpoint")}
            </button>
            <button
              type="button"
              disabled={!menu.enabled}
              onClick={() => test([menu.id])}
            >
              <Play size={16} aria-hidden="true" />
              {t("Test")}
            </button>
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  await api("bulk", {
                    ids: [menu.id],
                    patch: { enabled: !menu.enabled },
                  });
                  open(undefined);
                })
              }
            >
              <Power size={16} aria-hidden="true" />
              {t(menu.enabled ? "Disable" : "Enable")}
            </button>
            <button
              type="button"
              className="danger"
              onClick={() => void remove([menu.id])}
            >
              <Trash2 size={16} aria-hidden="true" />
              {t("Delete")}
            </button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}

export function Groups() {
  const { sys, run, notify, confirmAction, openInventoryFilter, view, t } =
      useApp(),
    [name, set] = useState(""),
    [gid, edit] = useState(""),
    [q, search] = useState(""),
    [offset, move] = useState(0),
    [testingGid, setTestingGid] = useState(""),
    { data, error, pending, initial } = useData<Page<Item>>(
      "inventory",
      { filter: { q }, offset },
      false,
      q ? 220 : 0,
    );

  return (
    <div className="stack">
      <Panel title={gid ? "Rename group" : "Create group"}>
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            const isEdit = Boolean(gid);
            void run(
              async () => {
                await api("group", { id: gid || undefined, name });
                set("");
                edit("");
              },
              t(isEdit ? "Group updated" : "Group created"),
            );
          }}
        >
          <input
            required
            placeholder={t("Group name")}
            aria-label={t("Group name")}
            value={name}
            onChange={(e) => set(e.target.value)}
          />
          <button className="primary">
            <Plus size={16} aria-hidden="true" />
            {t(gid ? "Save" : "Create group")}
          </button>
          {gid && (
            <button
              type="button"
              onClick={() => {
                edit("");
                set("");
              }}
            >
              {t("Cancel")}
            </button>
          )}
        </form>
      </Panel>

      {sys.groups.length > 0 ? (
        <div className="cards">
          {sys.groups.map((g) => {
            const total = Math.max(1, g.total);
            return (
              <Panel
                key={g.id}
                title={g.name}
                rawTitle
                tools={
                  <div className="row">
                    {g.verified > 0 && (
                      <span className="badge Verified">
                        <i aria-hidden="true" />
                        {t("{n} verified", { n: g.verified })}
                      </span>
                    )}
                    <Folder size={18} aria-hidden="true" />
                  </div>
                }
              >
                <div className="kpi-strip group-kpis">
                  <div className="kpi-tile">
                    <small>{t("Proxies")}</small>
                    <strong>{g.total}</strong>
                  </div>
                  <div className="kpi-tile">
                    <small>{t("Uptime")}</small>
                    <strong>{pct(g.uptime)}</strong>
                  </div>
                  <div className="kpi-tile">
                    <small>{t("Latency")}</small>
                    <strong
                      className={latencyTone(g.latency, sys.settings.slow)}
                    >
                      {ms(g.latency)}
                    </strong>
                  </div>
                </div>

                {g.total > 0 && (
                  <div
                    className="health-bar"
                    role="img"
                    aria-label={`${t("Healthy")}: ${g.healthy}, ${t("Unstable")}: ${g.unstable}, ${t("Offline")}: ${g.offline}, ${t("Untested")}: ${g.unknown}`}
                  >
                    {g.healthy > 0 && (
                      <span
                        className="seg-green"
                        style={{ width: `${(g.healthy / total) * 100}%` }}
                      />
                    )}
                    {g.unstable > 0 && (
                      <span
                        className="seg-amber"
                        style={{ width: `${(g.unstable / total) * 100}%` }}
                      />
                    )}
                    {g.offline > 0 && (
                      <span
                        className="seg-red"
                        style={{ width: `${(g.offline / total) * 100}%` }}
                      />
                    )}
                    {g.unknown > 0 && (
                      <span
                        className="seg-muted"
                        style={{ width: `${(g.unknown / total) * 100}%` }}
                      />
                    )}
                  </div>
                )}

                <div className="group-breakdown">
                  <span>
                    <i className="dot-green" aria-hidden="true" />
                    {g.healthy} {t("Healthy")}
                  </span>
                  <span>
                    <i className="dot-amber" aria-hidden="true" />
                    {g.unstable} {t("Unstable")}
                  </span>
                  <span>
                    <i className="dot-red" aria-hidden="true" />
                    {g.offline} {t("Offline")}
                  </span>
                  <span>
                    <i className="dot-muted" aria-hidden="true" />
                    {g.unknown} {t("Untested")}
                  </span>
                </div>

                <div className="row group-actions">
                  <button
                    type="button"
                    onClick={() => openInventoryFilter({ gid: g.id })}
                  >
                    {t("View proxies")}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={!g.total || testingGid === g.id}
                    onClick={async () => {
                      setTestingGid(g.id);
                      await run(async () => {
                        const r = await api<{ queued: number }>("test", {
                          filter: { gid: g.id },
                        });
                        notify(
                          t(
                            "{n} checks queued. Disabled and pending proxies are skipped.",
                            { n: r.queued },
                          ),
                          "success",
                        );
                      });
                      setTestingGid("");
                    }}
                  >
                    {testingGid === g.id ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <Play size={14} aria-hidden="true" />
                    )}
                    {t("Test group")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      edit(g.id);
                      set(g.name);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    {t("Rename")}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={async () => {
                      const ok = await confirmAction({
                        title: t("Delete group"),
                        body: t(
                          "Ungroup members and delete this group and its rotation profiles?",
                        ),
                        confirmLabel: t("Delete"),
                        danger: true,
                      });
                      if (!ok) return;
                      await run(
                        () => api("group", { id: g.id, remove: true }),
                        t("Group deleted"),
                      );
                    }}
                  >
                    {t("Delete")}
                  </button>
                </div>
              </Panel>
            );
          })}
        </div>
      ) : (
        <section>
          <Empty>
            {t(
              "No groups yet. Create a group above to organize proxies and compare group health.",
            )}
          </Empty>
        </section>
      )}

      <Panel title="Assign or move proxies" busy={pending && !!data}>
        <input
          type="search"
          placeholder={t("Search inventory")}
          aria-label={t("Search inventory")}
          value={q}
          onChange={(e) => {
            search(e.target.value);
            move(0);
          }}
        />
        <ErrorBox error={error} />
        {initial && !error && <Skeleton rows={4} height={42} />}
        {data?.items.map((p) => (
          <article key={p.id} className="assign-row">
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
              <Status v={p.status} />
              <select
                className="inline-select"
                aria-label={`${t("Group")} — ${p.name}`}
                value={p.gid || ""}
                onChange={(e) =>
                  void run(() =>
                    api("bulk", {
                      ids: [p.id],
                      patch: { gid: e.target.value || null },
                    }),
                  )
                }
              >
                <option value="">{t("Ungrouped")}</option>
                {sys.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </article>
        ))}
        {data && !data.items.length && (
          <Empty>
            {t(
              q
                ? "No matching proxies. Try another search."
                : "Add proxies in Proxy Manager to assign them to groups.",
            )}
          </Empty>
        )}
        <Pager offset={offset} set={move} count={data?.count || 0} />
      </Panel>
    </div>
  );
}
