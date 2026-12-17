import { useEffect, useMemo, useState } from "react";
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
  Archive,
} from "lucide-react";
import {
  api,
  Button,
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
import {
  ArchiveModal,
  CleanupModal,
  PromoteModal,
  ReviewSelection,
} from "./inventory-management";
import { SavedInventoryViews, useRouteHash } from "./inventory-view-controls";
import type { StartedRun } from "./check-runs";
import {
  inventoryColumns,
  inventoryDefaultHidden,
  inventoryScopeHash,
  inventoryViewFromHash,
  invalidInventoryShare,
  type InventoryScope,
  type InventoryView,
} from "./inventory-view";

const parseTags = (v: unknown) =>
  String(v || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

const editable = (groups: Choice[], t: (s: string) => string): Field[] => [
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
      ...p?.manual_geo,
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
            [
              "protocol",
              "Protocol",
              protocols,
              false,
              { translateOptions: false },
            ],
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
          <p className="field-hint">{t("Configured location and network values take precedence over observations in inventory.")}</p>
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
      previous?: RecentCheck[];
    }>("detail", { id }, true);

  const item = data?.item;
  return (
    <Modal title={item?.name || t("Proxy details")} rawTitle close={close}>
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
              {item.stale && (
                <span className="inventory-stale">{t("Stale data")}</span>
              )}
            </div>
          </div>

          {item.max_age_minutes != null && (
            <p className="inventory-measurement-age">
              {t("Last successful check {at} · freshness limit {n} min", {
                at: date(item.success),
                n: item.max_age_minutes,
              })}
            </p>
          )}
          <div className="kpi-strip detail-kpis">
            <div className="kpi-tile">
              <small>{t("Uptime")}</small>
              <strong>{pct(item.uptime)}</strong>
            </div>
            <div className="kpi-tile">
              <small>{t("Latency")}</small>
              <strong className={latencyTone(item.latency, sys.settings.slow)}>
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
          {!!data.previous?.length && (
            <details>
              <summary>{t("Previous connection history")}</summary>
              <p>
                {t(
                  "These checks belong to past connection settings and do not count toward the current reliability tier.",
                )}
              </p>
              <ul className="inventory-review-list">
                {data.previous.map((check) => (
                  <li key={check.id}>
                    <strong>{date(check.at)}</strong>
                    <small>
                      {t(check.ok ? "Succeeded" : "Failed")} ·{" "}
                      {ms(check.latency)}
                    </small>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Modal>
  );
}

function Bulk({
  ids,
  outside,
  close,
}: {
  ids: string[];
  outside: number;
  close: () => void;
}) {
  const { sys, refresh, notify, t } = useApp(),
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
      title={t("Edit {n} proxies", { n: ids.length })}
      rawTitle
      close={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          fail("");
          try {
            const result = await api<{ affected: number }>("bulk", {
              ids,
              patch: { [key]: clean(key, v[key] ?? "") },
            });
            refresh();
            notify(
              t("{n} selected proxies updated", { n: result.affected }),
              result.affected ? "success" : "info",
            );
            close();
          } catch (ex) {
            fail(message(ex));
          } finally {
            wait(false);
          }
        }}
      >
        {outside > 0 && (
          <p>{t("{n} selected outside this page", { n: outside })}</p>
        )}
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
          <Button onClick={close}>{t("Cancel")}</Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t("Apply change")}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}

function InventoryCheckbox({
  label,
  checked,
  mixed,
  disabled,
  caption,
  change,
}: {
  label: string;
  checked: boolean;
  mixed?: boolean;
  disabled?: boolean;
  caption?: string;
  change: (checked: boolean) => void;
}) {
  return (
    <label className="inventory-checkbox">
      <input
        type="checkbox"
        ref={(input) => {
          if (input) input.indeterminate = Boolean(mixed);
        }}
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => change(event.target.checked)}
      />
      {caption && <span>{caption}</span>}
    </label>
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
      refresh,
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
    [hidden, hide] = useState<Record<string, boolean>>(inventoryDefaultHidden),
    [savedViews, setSavedViews] = useState(false),
    [appliedView, setAppliedView] = useState<{ name: string; view: InventoryView }>(),
    [bulk, change] = useState<{ ids: string[]; outside: number }>(),
    [promote, setPromote] = useState(false),
    [cleanup, setCleanup] = useState(false),
    [archive, setArchive] = useState(false),
    [review, setReview] = useState(false),
    [testing, setTesting] = useState("");

  const hash = useRouteHash();
  const invalidLink = invalidInventoryShare(hash);
  useEffect(() => {
    if (invalidInventoryShare(hash)) return;
    const shared = inventoryViewFromHash(hash);
    if (!shared) return;
    set(shared.filters);
    setSearch(shared.search);
    setPage({ search: shared.search, offset: 0 });
    setSize(shared.size);
    order(shared.sort);
    dir(shared.asc);
    hide(shared.hidden);
    setAppliedView(undefined);
  }, [hash, setSearch]);

  const inventoryView = { filters, search, sort, asc, size, hidden };
  const viewName = appliedView && JSON.stringify(appliedView.view) === JSON.stringify(inventoryView) ? appliedView.name : "";
  const applyView = (view: InventoryView, name: string) => {
    set(view.filters);
    setSearch(view.search);
    setPage({ search: view.search, offset: 0 });
    setSize(view.size);
    order(view.sort);
    dir(view.asc);
    hide(view.hidden);
    setAppliedView({ view, name });
    setSavedViews(false);
    toggle("");
  };

  const transferScope = (destination: "tester" | "export", scope: InventoryScope) => {
    try {
      location.hash = inventoryScopeHash(window.sessionStorage, sys.user, destination, scope);
    } catch {
      notify(t("The browser could not transfer this inventory scope."), "error");
    }
  };

  const offset = page.search === search ? page.offset : 0;
  const move = (nextOffset: number) => setPage({ search, offset: nextOffset });

  const picked = useMemo(() => new Set(selected), [selected]);
  const filter = {
      ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
      q: search,
    },
    { data, current, error, pending, initial } = useData<Page<Item>>(
      "inventory",
      { filter, offset, size, sort, asc },
      true,
      search ? 220 : 0,
    ),
    items = data?.items || [];
  const visible = current ? new Set(items.map((item) => item.id)) : undefined;
  const visibleSelected = visible
    ? selected.filter((id) => visible.has(id)).length
    : 0;
  const outside = selected.length - visibleSelected;
  const paginatedSelection =
    visibleSelected > 0 && visibleSelected === items.length;

  const toggleIds = (ids: string[], on: boolean) => {
    const changed = new Set(ids);
    select(
      on
        ? [...new Set([...selected, ...ids])]
        : selected.filter((x) => !changed.has(x)),
    );
  };

  const test = async (ids: string[]) => {
    if (!ids.length || testing) return;
    setTesting("selection");
    await run(async () => {
      const r = await api<{ queued: number; id: string | null }>("test", { filter: { ids } });
      notify(
        t("{n} checks queued. Disabled and pending proxies are skipped.", {
          n: r.queued,
        }),
        r.queued ? "success" : "info",
        r.id ? { label: t("Open check run"), href: `#tester?run=${r.id}` } : undefined,
      );
      open(undefined);
    });
    setTesting("");
  };

  const remove = async (ids: string[]) => {
    const ok = await confirmAction({
      title: t("Delete proxies"),
      body: t("Delete {n} proxies and their measurement history?", {
        n: ids.length,
      }),
      confirmLabel: t(
        ids.length === 1 ? "Delete 1 proxy" : "Delete {n} proxies",
        { n: ids.length },
      ),
      danger: true,
    });
    if (!ok) return false;
    try {
      const result = await api<{ affected: number }>("bulk", {
        ids,
        remove: true,
      });
      toggleIds(ids, false);
      open(undefined);
      refresh();
      notify(
        t("{n} proxies deleted", { n: result.affected }),
        result.affected ? "success" : "info",
      );
      return true;
    } catch (error) {
      notify(message(error), "error");
      return false;
    }
  };

  const fields = inventoryColumns;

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
        return (
          <span className="inventory-health">
            <Status v={p.status} />
            {p.stale && (
              <span className="inventory-stale">{t("Stale data")}</span>
            )}
          </span>
        );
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
        return <span title={date(p.tested)}>{relativeDate(p.tested)}</span>;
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

  const pickPage = (caption?: string) => (
    <InventoryCheckbox
      label={t("Select page")}
      caption={caption}
      checked={paginatedSelection}
      mixed={visibleSelected > 0 && !paginatedSelection}
      disabled={!current || !items.length}
      change={(checked) =>
        toggleIds(
          items.map((item) => item.id),
          checked,
        )
      }
    />
  );
  const pickItem = (item: Item) => (
    <InventoryCheckbox
      label={t("Select {name}", { name: item.name })}
      checked={picked.has(item.id)}
      disabled={!current}
      change={(checked) => toggleIds([item.id], checked)}
    />
  );
  const rowActions = (item: Item) => (
    <Button
      size="icon"
      variant="ghost"
      className="action-trigger"
      aria-label={t("Actions for {name}", { name: item.name })}
      disabled={!current}
      onClick={() => open(item)}
    >
      <Ellipsis size={18} aria-hidden="true" />
    </Button>
  );

  const columns: ColumnDef<Item>[] = [
    {
      id: "pick",
      header: () => pickPage(),
      cell: ({ row: { original: p } }) => pickItem(p),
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
      cell: ({ row: { original: p } }) => rowActions(p),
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
  const hasFilter = !!search || Object.values(filters).some(Boolean);

  const activeFilters = Object.entries(filters).filter(([, value]) =>
    Boolean(value),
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

  const testMatching = (className?: string) => (
    <Button
      className={className}
      disabled={!current?.count || !!testing}
      busy={testing === "matching"}
      onClick={async () => {
        if (!current?.count || testing) return;
        setTesting("matching");
        await run(async () => {
          const result = await api<StartedRun>("test", {
            filter,
            all: true,
          });
          notify(
            t("{n} matching checks queued", { n: result.queued }),
            result.queued ? "success" : "info",
            result.id ? { label: t("Open check run"), href: `#tester?run=${result.id}` } : undefined,
          );
        });
        setTesting("");
      }}
    >
      {current?.count
        ? t("Test {n} matches", { n: current.count })
        : t("Test matching")}
    </Button>
  );

  if (invalidLink) return (
    <Panel title="Inventory">
      <ErrorBox error={t("This shared inventory view has an invalid filter. Open Inventory again to review the default view.")} />
      <a href="#proxies" onClick={() => applyView({ filters: {}, search: "", sort: "created", asc: false, size: 25, hidden: inventoryDefaultHidden }, "")}>{t("Return to Proxy Manager")}</a>
    </Panel>
  );

  return (
    <Panel
      title={t("Inventory") + (!data ? "" : " (" + data.count + ")")}
      rawTitle
      busy={!current && !!data && !error}
      tools={
        <Button
          variant="ghost"
          className="inventory-manage"
          aria-label={t("Manage inventory")}
          aria-expanded={show === "manage" || show === "columns"}
          aria-controls="inventory-management"
          onClick={() =>
            toggle(show === "manage" || show === "columns" ? "" : "manage")
          }
        >
          <Ellipsis size={17} aria-hidden="true" />
          <span>{t("Manage inventory")}</span>
        </Button>
      }
    >
      {(show === "manage" || show === "columns") && (
        <div
          id="inventory-management"
          className="inset-panel inventory-management"
        >
          <Button onClick={() => setSavedViews(true)}>{t("Saved views")}</Button>
          <Button disabled={!current?.count} onClick={() => transferScope("tester", { mode: "matches", filter, label: viewName || t("Inventory filter") })}>
            {t("Open matches in Tester")}
          </Button>
          <Button disabled={!current?.count} onClick={() => transferScope("export", { mode: "matches", filter, label: viewName || t("Inventory filter") })}>
            {t("Open matches in Export")}
          </Button>
          <Button disabled={!current} onClick={() => setPromote(true)}>
            <ShieldCheck size={16} aria-hidden="true" />
            {t("Move verified proxies")}
          </Button>
          <Button disabled={!current} onClick={() => setCleanup(true)}>
            <Sparkles size={16} aria-hidden="true" />
            {t("Cleanup")}
          </Button>
          <Button onClick={() => setArchive(true)}>
            <Archive size={16} aria-hidden="true" />
            {t("Archived proxies")}
          </Button>
          <Button onClick={() => go(3)}>{t("Bulk import")}</Button>
          <Button
            aria-expanded={show === "columns"}
            aria-controls="inventory-columns"
            onClick={() => toggle(show === "columns" ? "manage" : "columns")}
          >
            <Columns3 size={16} aria-hidden="true" />
            {t("Desktop columns")}
          </Button>
          {testMatching("inventory-mobile-only")}
        </div>
      )}

      <div
        className="tiers inventory-tiers"
        role="group"
        aria-label={t("Reliability tiers")}
      >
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

      {savedViews && <SavedInventoryViews view={inventoryView} apply={(entry) => applyView(entry.view, entry.name)} close={() => setSavedViews(false)} />}

      <div className="toolbar inventory-toolbar">
        <input
          type="search"
          maxLength={250}
          placeholder={t("Filter proxies…")}
          aria-label={t("Filter proxies")}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            move(0);
          }}
        />
        <Button
          aria-expanded={show === "filters"}
          aria-controls="inventory-filters"
          onClick={() => toggle(show === "filters" ? "" : "filters")}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          {t("Filters")}
          {activeFilters.length > 0 && (
            <span className="btn-badge">{activeFilters.length}</span>
          )}
        </Button>
        {testMatching("inventory-desktop-only")}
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
              set({});
              move(0);
            }}
          >
            {t("Reset filters")}
          </button>
        </div>
      )}

      {show === "columns" && (
        <div id="inventory-columns" className="inset-panel">
          <div className="inset-head">
            <b>{t("Desktop columns")}</b>
            <button
              type="button"
              className="link"
              onClick={() => hide(inventoryDefaultHidden)}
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
                  disabled={k === "name"}
                  onChange={() => hide({ ...hidden, [k]: !hidden[k] })}
                />
                {t(human(k))}
              </label>
            ))}
          </div>
        </div>
      )}

      {show === "filters" && (
        <div id="inventory-filters" className="inset-panel">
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
          <div className="selection-summary" role="status">
            <b>{t("{n} selected", { n: selected.length })}</b>
            {visible && (
              <small>
                {t("{visible} on this page · {outside} elsewhere", {
                  visible: visibleSelected,
                  outside,
                })}
              </small>
            )}
          </div>
          <div className="row selection-actions">
            <Button
              variant="primary"
              disabled={!current || !!testing}
              busy={testing === "selection"}
              onClick={() => void test(selected)}
            >
              {testing !== "selection" && <Play size={14} aria-hidden="true" />}
              {t("Test {n} selected", { n: selected.length })}
            </Button>
            <Button onClick={() => setReview(true)}>
              {t("Review selection")}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("More selection actions")}
              aria-expanded={show === "selection"}
              aria-controls="inventory-selection-actions"
              onClick={() => toggle(show === "selection" ? "" : "selection")}
            >
              <Ellipsis size={17} aria-hidden="true" />
            </Button>
          </div>
          {show === "selection" && (
            <div
              id="inventory-selection-actions"
              className="row selection-options"
            >
              <Button
                disabled={!current}
                onClick={() => change({ ids: selected, outside })}
              >
                {t("Edit selected")}
              </Button>
              <Button disabled={!current} onClick={() => transferScope("export", { mode: "selection", filter: { ids: selected }, label: t("Inventory selection") })}>
                {t("Export selected")}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  select([]);
                  toggle("");
                }}
              >
                {t("Clear selection")}
              </Button>
            </div>
          )}
        </div>
      )}

      <ErrorBox error={error} />

      {!!items.length && (
        <div className="inventory-mobile">
          {pickPage(t("Select page"))}
          <div className="row inventory-order">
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
            <Button
              variant="ghost"
              size="icon"
              aria-label={t(asc ? "Sort descending" : "Sort ascending")}
              onClick={() => {
                dir(!asc);
                move(0);
              }}
            >
              <span aria-hidden="true">{asc ? "↑" : "↓"}</span>
            </Button>
          </div>
        </div>
      )}

      {initial && !error ? (
        <div className="table-skeleton">
          <Skeleton rows={6} height={36} />
        </div>
      ) : (
        !!items.length && (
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
                        aria-label={
                          h.column.id === "actions" ? t("Actions") : undefined
                        }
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
                      <td key={c.id} data-column={c.column.id}>
                        {flexRender(c.column.columnDef.cell, c.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {!!items.length && (
        <ul className="inventory-cards" role="list" aria-label={t("Inventory")}>
          {items.map((item) => (
            <li
              key={item.id}
              className={
                picked.has(item.id)
                  ? "inventory-card is-selected"
                  : "inventory-card"
              }
            >
              <div className="inventory-card-head">
                {pickItem(item)}
                {cell(item, "name")}
                {rowActions(item)}
              </div>
              <dl className="inventory-card-facts">
                {["status", "reliability", "latency", "tested"].map((key) => (
                  <div key={key}>
                    <dt>{t(human(key))}</dt>
                    <dd>{cell(item, key)}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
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

      {bulk && (
        <Bulk
          ids={bulk.ids}
          outside={bulk.outside}
          close={() => change(undefined)}
        />
      )}
      {review && (
        <ReviewSelection
          ids={selected}
          visible={visible}
          remove={(id) => toggleIds([id], false)}
          onDelete={remove}
          close={() => setReview(false)}
        />
      )}
      {promote && (
        <PromoteModal
          filter={filter}
          hasFilter={hasFilter}
          close={() => setPromote(false)}
        />
      )}
      {cleanup && (
        <CleanupModal
          filter={filter}
          hasFilter={hasFilter}
          close={() => setCleanup(false)}
        />
      )}
      {archive && <ArchiveModal close={() => setArchive(false)} />}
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
              disabled={!menu.enabled || !!testing}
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
              <button type="button" className="link" onClick={() => view(p.id)}>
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
