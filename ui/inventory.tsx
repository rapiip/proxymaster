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
  groupOptions,
  kinds,
  protocols,
  statuses,
  reliabilities,
  go,
  human,
  ms,
  pct,
  flag,
  type Data,
  type Item,
  type Field,
  type Page,
  type Choice,
} from "./common";
const tags = (v: unknown) =>
  String(v || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const editable = (groups: Choice[]): Field[] => [
  ["gid", "Primary group", [["", "Ungrouped"], ...groups]],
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
  k === "tags" ? tags(v) : ["gid", "minutes"].includes(k) && !v ? null : v;
export function Editor({
  p,
  copy,
  close,
}: {
  p?: Item;
  copy?: boolean;
  close: () => void;
}) {
  const { sys, run, t } = useApp(),
    [v, set] = useState<Data>({
      ...p,
      name: copy ? p?.name + " copy" : p?.name,
      protocol: p?.protocol || "http",
      enabled: p?.enabled ?? true,
      monitor: p?.monitor ?? true,
      weight: p?.weight || 1,
      kind: p?.kind || "Unknown",
    }),
    [busy, wait] = useState(false);
  return (
    <Modal
      title={copy ? "Duplicate proxy" : p ? "Edit proxy" : "Add proxy"}
      close={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          wait(true);
          void run(async () => {
            await api("save", {
              id: copy ? undefined : p?.id,
              copy: copy ? p?.id : undefined,
              proxy: {
                ...v,
                gid: v.gid || null,
                minutes: v.minutes || null,
                tags: tags(v.tags),
              },
            });
            close();
          }, "Proxy saved").finally(() => wait(false));
        }}
      >
        {copy && (
          <p>
            Change the endpoint, protocol or username to create a distinct
            record.
          </p>
        )}
        {p?.authenticated && (
          <p>
            Keep both fields blank to reuse credentials at the same destination.
            If you change the host, port or protocol, enter credentials again or
            select Remove credentials.
          </p>
        )}
        <Fields
          value={v}
          set={set}
          fields={[
            ["name", "Name"],
            ["protocol", "Protocol", protocols],
            ["host", "Hostname or IP", "text", true],
            ["port", "Port", "number", true],
            ["username", "Username"],
            ["password", "Password", "password"],
            ...(p?.authenticated
              ? [["clear", "Remove credentials", "checkbox"] as Field]
              : []),
          ]}
        />
        <h3>{t("Organization and checks")}</h3>
        <Fields
          value={v}
          set={set}
          fields={editable(groupOptions(sys.groups)).filter(([k]) =>
            ["gid", "tags", "enabled", "monitor"].includes(k),
          )}
        />
        <details>
          <summary>{t("Location, provider and advanced settings")}</summary>
          <Fields
            value={v}
            set={set}
            fields={editable(groupOptions(sys.groups)).filter(
              ([k]) => !["gid", "tags", "enabled", "monitor"].includes(k),
            )}
          />
        </details>
        <footer>
          <button type="button" onClick={close}>
            {t("Cancel")}
          </button>
          <button className="primary" disabled={busy}>
            {t("Save proxy")}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
export function Detail({ id, close }: { id: string; close: () => void }) {
  const { edit, run } = useApp(),
    { data, error } = useData<{ item: Item; stats: Data; latest: Data }>(
      "detail",
      { id },
      true,
    );
  return (
    <Modal title={data?.item?.name || "Proxy details"} close={close}>
      <ErrorBox error={error} />
      {data?.item && (
        <>
          <div className="row">
            <button onClick={() => edit(data.item)}>Edit</button>
            <button
              onClick={() =>
                run(
                  () => api("test", { filter: { ids: [id] } }),
                  "Check requested",
                )
              }
            >
              Test proxy
            </button>
          </div>
          <Facts data={data.item} />
          <h2>Availability</h2>
          <Facts data={data.stats} />
          {data.latest && (
            <>
              <h2>Last measurement</h2>
              <Facts data={data.latest} />
            </>
          )}
        </>
      )}
    </Modal>
  );
}
function Bulk({ close }: { close: () => void }) {
  const { sys, run, selected } = useApp(),
    fields = editable(groupOptions(sys.groups)),
    [key, choose] = useState("gid"),
    [v, set] = useState<Data>({
      gid: "",
      kind: "Unknown",
      enabled: true,
      monitor: true,
      weight: 1,
    });
  return (
    <Modal title={"Edit " + selected.length + " proxies"} close={close}>
      <Select
        label="Field to replace"
        value={key}
        options={fields.map(([k, l]) => [k, l])}
        set={choose}
      />
      <Fields fields={fields.filter(([k]) => k === key)} value={v} set={set} />
      <button
        onClick={() =>
          run(async () => {
            await api("bulk", {
              ids: selected,
              patch: { [key]: clean(key, v[key] ?? "") },
            });
            close();
          }, "Selection updated")
        }
      >
        Apply change
      </button>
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
  const { sys, run, notify, t } = useApp(),
    existing = sys.groups.find((g) => g.name.toLowerCase() === "verified safe"),
    [target, setTarget] = useState(existing ? existing.id : "__new__"),
    [groupName, setGroupName] = useState("Verified Safe"),
    [scope, setScope] = useState(hasFilter ? "filtered" : "all"),
    [busy, wait] = useState(false);
  return (
    <Modal title="Save verified proxies" close={close}>
      <p>
        Criteria: Healthy · Uptime ≥ {sys.settings.reliableUptime}% · ≥{" "}
        {sys.settings.reliableChecks} checks. Qualifying proxies ({count}) will
        be saved into the selected safe group for easy export and rotation.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          wait(true);
          void run(async () => {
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
            notify(
              r.moved > 0
                ? `${r.moved} moved · ${r.total} verified saved in ${r.name}`
                : `All ${r.total} verified proxies are already in ${r.name}`,
            );
            close();
          }).finally(() => wait(false));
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
        <footer>
          <button type="button" onClick={close}>
            {t("Cancel")}
          </button>
          <button
            className="primary"
            disabled={busy || (target === "__new__" && !groupName.trim())}
          >
            <ShieldCheck size={16} />
            {t("Save to group")}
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
      t,
      date,
    } = useApp(),
    [filters, set] = useState<Record<string, string>>((): Record<string, string> => {
      if (typeof window === "undefined") return {};
      const preset = sessionStorage.getItem("mpm_reliability");
      if (preset) {
        sessionStorage.removeItem("mpm_reliability");
        return { reliability: preset };
      }
      return {};
    }),
    [page, setPage] = useState({ search, offset: 0 }),
    [sort, order] = useState("created"),
    [asc, dir] = useState(false),
    [show, toggle] = useState(""),
    [menu, open] = useState<Item>(),
    [hidden, hide] = useState<Record<string, boolean>>({
      provider: true,
      kind: true,
      created: true,
      enabled: true,
      ip: true,
    }),
    [bulk, change] = useState(false),
    [promote, setPromote] = useState(false);
  const move = (offset: number) => setPage({ search, offset });
  if (page.search !== search) move(0);
  const offset = page.offset;
  const picked = useMemo(() => new Set(selected), [selected]);
  const filter = {
      ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
      q: search,
    },
    { data, error, pending } = useData<Page<Item>>(
      "inventory",
      { filter, offset, sort, asc },
      true,
      search ? 220 : 0,
    ),
    items = pending ? [] : data?.items || [];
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
      const r = await api("test", { filter: { ids } });
      notify(
        r.queued + " checks queued. Disabled and pending proxies are skipped.",
      );
      open(undefined);
    });
  const remove = (ids: string[]) =>
    confirm(
      "Delete " + ids.length + " proxies and their measurement history?",
    ) &&
    run(async () => {
      await api("bulk", { ids, remove: true });
      toggleIds(ids, false);
      open(undefined);
    }, "Deleted");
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
          <>
            <button className="link" onClick={() => view(p.id)}>
              {p.name}
            </button>
            <small>
              {p.host}:{p.port}
              {!p.enabled ? " · Disabled" : ""}
            </small>
          </>
        );
      case "country":
        return flag(p.code) + " " + (p.country || p.code || "—");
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
            <small>
              {p.passed ?? 0}/{p.checks ?? 0}
            </small>
          </>
        );
      case "latency":
        return ms(p.latency);
      case "protocol":
        return <code>{p.protocol.toUpperCase()}</code>;
      case "tested":
      case "created":
        return date(p[k]);
      default:
        return String(p[k] ?? "—");
    }
  }
  const columns: ColumnDef<Item>[] = [
    {
      id: "pick",
      header: () => (
        <input
          aria-label="Select page"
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
          aria-label={"Select " + p.name}
          checked={picked.has(p.id)}
          onChange={(e) => toggleIds([p.id], e.target.checked)}
        />
      ),
    },
    ...fields.map((k) => ({
      id: k,
      header: () =>
        k === "group" ? (
          "Group"
        ) : (
          <button
            className="sort"
            onClick={() => {
              dir(sort === k ? !asc : true);
              order(k);
              move(0);
            }}
          >
            {human(k)}{" "}
            {sort === k ? asc ? "↑" : "↓" : <ArrowUpDown size={12} />}
          </button>
        ),
      cell: ({ row: { original: p } }: { row: { original: Item } }) =>
        cell(p, k),
    })),
    {
      id: "actions",
      header: "",
      cell: ({ row: { original: p } }) => (
        <button aria-label={"Actions for " + p.name} onClick={() => open(p)}>
          <Ellipsis size={18} />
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
  const hasBaseFilter =
    !!search ||
    Object.entries(filters).some(([k, v]) => k !== "reliability" && !!v);
  return (
    <Panel
      title={t("Inventory") + (pending || !data ? "" : " (" + data.count + ")")}
      tools={
        <div className="row">
          <button
            className="primary"
            disabled={!verifiedCount}
            onClick={() => setPromote(true)}
          >
            <ShieldCheck size={16} />
            {t("Save verified")} ({verifiedCount})
          </button>
          <button onClick={() => go(3)}>{t("Bulk import")}</button>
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
            <i />
            {t(k)} <span>{tiers?.[k] ?? 0}</span>
          </button>
        ))}
      </div>
      <div className="toolbar">
        <input
          type="search"
          placeholder="Filter proxies…"
          aria-label="Filter proxies"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            move(0);
          }}
        />
        <button
          aria-expanded={show === "filters"}
          onClick={() => toggle(show === "filters" ? "" : "filters")}
        >
          <SlidersHorizontal size={16} />
          Filters
        </button>
        <button
          disabled={pending || !!error || !data?.count}
          onClick={() =>
            run(async () => {
              const r = await api("test", { filter, all: true });
              notify(r.queued + " matching checks queued");
            })
          }
        >
          Test matching
        </button>
        <button
          aria-expanded={show === "columns"}
          onClick={() => toggle(show === "columns" ? "" : "columns")}
        >
          <Columns3 size={16} />
          Columns
        </button>
      </div>
      {show === "columns" && (
        <div className="row">
          {fields.map((k) => (
            <label className="check" key={k}>
              <input
                type="checkbox"
                checked={!hidden[k]}
                onChange={() => hide({ ...hidden, [k]: !hidden[k] })}
              />
              {human(k)}
            </label>
          ))}
        </div>
      )}
      {show === "filters" && (
        <>
          <div className="fields">
            {Object.entries({
              country: data?.countries?.filter(Boolean) || [],
              protocol: protocols,
              provider: data?.providers?.filter(Boolean) || [],
              kind: kinds,
              gid: groupOptions(sys.groups),
              status: statuses,
              reliability: [...reliabilities],
            }).map(([k, options]) => (
              <Select
                key={k}
                label={k === "gid" ? "Group" : human(k)}
                value={filters[k] || ""}
                options={options}
                blank="Any"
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
          <button
            onClick={() => {
              set({});
              setSearch("");
              move(0);
            }}
          >
            Reset filters
          </button>
        </>
      )}
      {!!selected.length && (
        <div className="toolbar">
          <b>{selected.length} selected</b>
          <button onClick={() => test(selected)}>
            <Play size={14} />
            Test
          </button>
          <button onClick={() => change(true)}>Bulk edit / move</button>
          <button onClick={() => go(8)}>Export</button>
          <button className="danger" onClick={() => remove(selected)}>
            Delete
          </button>
          <button onClick={() => select([])}>Clear</button>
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
              aria-label={t(asc ? "Sort descending" : "Sort ascending")}
              onClick={() => {
                dir(!asc);
                move(0);
              }}
            >
              {asc ? "↑" : "↓"}
            </button>
          </div>
        </div>
      )}
      <div className="scroll inventory-table">
        <table aria-label={t("Inventory")}>
          <thead>
            {table.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                {g.headers.map((h) => (
                  <th
                    key={h.id}
                    scope="col"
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
      {!error && pending && <p role="status">Loading…</p>}
      {!error && !pending && !items.length && (
        <Empty>
          {search || Object.values(filters).some(Boolean)
            ? t("No matches. Try another search or reset your filters.")
            : t("Add a proxy or import a list to fill your inventory.")}
        </Empty>
      )}
      {!pending && (
        <Pager offset={offset} set={move} count={data?.count || 0} />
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
      {menu && (
        <Modal title={menu.name} close={() => open(undefined)}>
          <div className="row">
            <button
              onClick={() => {
                view(menu.id);
                open(undefined);
              }}
            >
              Details
            </button>
            <button
              onClick={() => {
                edit(menu);
                open(undefined);
              }}
            >
              Edit
            </button>
            <button
              onClick={() => {
                edit(menu, true);
                open(undefined);
              }}
            >
              Duplicate
            </button>
            <button disabled={!menu.enabled} onClick={() => test([menu.id])}>
              Test
            </button>
            <button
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
              {menu.enabled ? "Disable" : "Enable"}
            </button>
            <button className="danger" onClick={() => remove([menu.id])}>
              Delete
            </button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}
export function Groups() {
  const { sys, run } = useApp(),
    [name, set] = useState(""),
    [gid, edit] = useState(""),
    [q, search] = useState(""),
    [offset, move] = useState(0),
    { data, error } = useData<Page<Item>>("inventory", {
      filter: { q },
      offset,
    });
  return (
    <div className="stack">
      <Panel title={gid ? "Rename group" : "Create group"}>
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api("group", { id: gid || undefined, name });
              set("");
              edit("");
            });
          }}
        >
          <input
            required
            placeholder="Group name"
            aria-label="Group name"
            value={name}
            onChange={(e) => set(e.target.value)}
          />
          <button className="primary">
            <Plus size={16} />
            {gid ? "Save" : "Create group"}
          </button>
          {gid && (
            <button
              type="button"
              onClick={() => {
                edit("");
                set("");
              }}
            >
              Cancel
            </button>
          )}
        </form>
      </Panel>
      {sys.groups.length > 0 && (
        <div className="cards">
          {sys.groups.map((g) => (
            <Panel key={g.id} title={g.name} tools={<Folder size={18} />}>
              <p>
                {g.total} proxies · {ms(g.latency)} average
              </p>
              <p>
                {g.healthy} healthy · {g.unstable} unstable · {g.offline}{" "}
                offline · {g.unknown} untested
              </p>
              <button
                onClick={() => {
                  edit(g.id);
                  set(g.name);
                  window.scrollTo(0, 0);
                }}
              >
                Rename
              </button>{" "}
              <button
                className="danger"
                onClick={() =>
                  confirm(
                    "Ungroup members and delete this group and its rotation profiles?",
                  ) && run(() => api("group", { id: g.id, remove: true }))
                }
              >
                Delete
              </button>
            </Panel>
          ))}
        </div>
      )}
      <Panel title="Assign or move proxies">
        <input
          placeholder="Search inventory"
          aria-label="Search inventory"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            move(0);
          }}
        />
        <ErrorBox error={error} />
        {data?.items.map((p) => (
          <article key={p.id}>
            <b>{p.name}</b>
            <Select
              label="Group"
              value={p.gid || ""}
              blank="Ungrouped"
              options={groupOptions(sys.groups)}
              set={(v) =>
                run(() =>
                  api("bulk", { ids: [p.id], patch: { gid: v || null } }),
                )
              }
            />
          </article>
        ))}
        {data && !data.items.length && (
          <Empty>
            {q
              ? "No matching proxies. Try another search."
              : "Add proxies in Proxy Manager to assign them to groups."}
          </Empty>
        )}
        <Pager offset={offset} set={move} count={data?.count || 0} />
      </Panel>
    </div>
  );
}
