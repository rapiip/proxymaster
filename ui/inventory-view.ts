export const inventoryColumns = [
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
] as const;

export const inventoryDefaultHidden: Record<string, boolean> = {
  provider: true,
  kind: true,
  created: true,
  enabled: true,
  ip: true,
};

export type InventoryView = {
  filters: Record<string, string>;
  search: string;
  sort: string;
  asc: boolean;
  size: number;
  hidden: Record<string, boolean>;
};

export type InventoryScopeFilter = Record<string, string | string[]>;
export type InventoryScope = {
  filter: InventoryScopeFilter;
  label: string;
  mode: "matches" | "selection";
};
type ScopeDestination = "tester" | "export";
export type SavedView = { id: string; name: string; view: InventoryView };
type ViewStorage = Pick<Storage, "getItem" | "setItem">;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const enums: Record<string, readonly string[]> = {
  protocol: ["http", "https", "socks4", "socks4a", "socks5"],
  kind: [
    "Unknown",
    "Residential",
    "Datacenter",
    "ISP",
    "Mobile",
    "Static",
    "Rotating",
  ],
  status: ["Healthy", "Unstable", "Offline", "Unknown"],
  reliability: ["Verified", "Watch", "Unreliable", "Collecting"],
};
const numericLimits: Record<string, number> = {
  min: 2147483647,
  max: 2147483647,
  minUptime: 100,
  minChecks: 1000000000,
};
const shareable = [
  ...Object.keys(enums),
  ...Object.keys(numericLimits),
  "gid",
  "from",
  "to",
];
const supportedFields: readonly string[] = [...inventoryColumns];
const supportedSort = supportedFields.filter((field) => field !== "group");

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

function allows(key: string, value: string) {
  if (key === "gid") return uuid.test(value);
  if (key === "from" || key === "to") {
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      value.slice(0, 4) !== "0000" &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value
    );
  }
  if (Object.hasOwn(numericLimits, key)) {
    const pattern = key === "minUptime" ? /^\d+(\.\d+)?$/ : /^\d+$/;
    return pattern.test(value) && Number(value) <= numericLimits[key];
  }
  return Object.hasOwn(enums, key) && enums[key].includes(value);
}

function cleanFilters(source: unknown, privateFields = false) {
  const filters = record(source);
  const keys = privateFields
    ? [...shareable, "country", "provider"]
    : shareable;
  return Object.fromEntries(
    keys.flatMap((key) => {
      const value = filters[key];
      const valid =
        typeof value === "string" &&
        value.length <= 250 &&
        value &&
        (key === "country" || key === "provider" || allows(key, value));
      return valid ? [[key, value]] : [];
    }),
  ) as Record<string, string>;
}

function cleanView(input: unknown, privateFields = false): InventoryView {
  const view = record(input);
  const hidden = record(view.hidden ?? inventoryDefaultHidden);
  const size = Number(view.size);
  return {
    filters: cleanFilters(view.filters, privateFields),
    search:
      privateFields && typeof view.search === "string"
        ? view.search.slice(0, 250)
        : "",
    sort:
      typeof view.sort === "string" && supportedSort.includes(view.sort)
        ? view.sort
        : "created",
    asc: view.asc === true,
    size: [25, 50, 100].includes(size) ? size : 25,
    hidden: Object.fromEntries(
      supportedFields
        .filter((key) => key !== "name" && hidden[key] === true)
        .map((key) => [key, true]),
    ),
  };
}

export function inventoryShareHash(input: InventoryView) {
  const { filters, hidden, sort, asc, size } = cleanView(input);
  const params = new URLSearchParams({
    view: "1",
    ...filters,
    sort,
    dir: asc ? "asc" : "desc",
    rows: String(size),
    hide: Object.keys(hidden).join(","),
  });
  return `#proxies?${params}`;
}

export function inventoryViewFromHash(hash: string) {
  const [path, query] = hash.split("?", 2);
  const params = new URLSearchParams(query);
  if (path !== "#proxies" || params.get("view") !== "1") return undefined;
  const hidden = params.get("hide");
  return cleanView({
    filters: Object.fromEntries(shareable.map((key) => [key, params.get(key)])),
    sort: params.get("sort"),
    asc: params.get("dir") === "asc",
    size: params.get("rows"),
    hidden:
      hidden === null
        ? undefined
        : Object.fromEntries(hidden.split(",").map((key) => [key, true])),
  });
}

export function invalidInventoryShare(hash: string) {
  const [path, query] = hash.split("?", 2);
  const params = new URLSearchParams(query);
  if (path !== "#proxies" || params.get("view") !== "1") return false;
  return shareable.some((key) => params.has(key) && (
    params.getAll(key).length !== 1 || !allows(key, params.get(key) ?? "")
  ));
}

const savedKey = (user: string) =>
  `proxymaster:saved-views:1:${encodeURIComponent(user)}`;

export function loadSavedInventoryViews(
  storage: ViewStorage,
  user: string,
): SavedView[] {
  try {
    const saved: unknown = JSON.parse(storage.getItem(savedKey(user)) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved
      .flatMap((item) => {
        const { id, name, view } = record(item);
        return typeof id === "string" &&
          uuid.test(id) &&
          typeof name === "string" &&
          name.trim()
          ? [
              {
                id,
                name: name.trim().slice(0, 70),
                view: cleanView(view, true),
              },
            ]
          : [];
      })
      .slice(0, 40);
  } catch {
    return [];
  }
}

export function storeSavedInventoryViews(
  storage: ViewStorage,
  user: string,
  views: SavedView[],
) {
  storage.setItem(
    savedKey(user),
    JSON.stringify(
      views.map((item) => ({ ...item, view: cleanView(item.view, true) })),
    ),
  );
}

export function inventoryScopeHash(
  storage: ViewStorage,
  user: string,
  destination: ScopeDestination,
  scope: InventoryScope,
) {
  const token = crypto.randomUUID();
  storage.setItem(
    `proxymaster:inventory-scope:${destination}`,
    JSON.stringify({ token, user, scope, expires: Date.now() + 30 * 60_000 }),
  );
  return `#${destination}?scope=${token}`;
}

export function inventoryScopeFromHash(
  hash: string,
  storage: ViewStorage,
  user: string,
  destination: ScopeDestination,
): { requested: boolean; scope?: InventoryScope } {
  const [path, query] = hash.split("?", 2);
  const token =
    path === `#${destination}` ? new URLSearchParams(query).get("scope") : null;
  if (token === null) return { requested: false };
  if (!uuid.test(token)) return { requested: true };
  try {
    const payload = record(
      JSON.parse(
        storage.getItem(`proxymaster:inventory-scope:${destination}`) ?? "null",
      ),
    );
    const scope = record(payload.scope);
    if (
      payload.token !== token ||
      payload.user !== user ||
      typeof payload.expires !== "number" ||
      payload.expires < Date.now() ||
      typeof scope.label !== "string"
    )
      return { requested: true };
    const raw = record(scope.filter);
    if (
      scope.mode === "selection" &&
      Array.isArray(raw.ids) &&
      raw.ids.length &&
      raw.ids.length <= 50000 &&
      raw.ids.every((value) => typeof value === "string" && uuid.test(value))
    ) {
      return {
        requested: true,
        scope: {
          mode: "selection",
          label: scope.label,
          filter: { ids: raw.ids },
        },
      };
    }
    if (
      scope.mode !== "matches" ||
      typeof raw.q !== "string" ||
      raw.q.length > 250
    )
      return { requested: true };
    const filter = cleanFilters(raw, true);
    filter.q = raw.q;
    if (Object.keys(filter).length !== Object.keys(raw).length)
      return { requested: true };
    return {
      requested: true,
      scope: { mode: "matches", label: scope.label, filter },
    };
  } catch {
    return { requested: true };
  }
}
