import { Backups } from "./backup";
import { useState } from "react";
import {
  api,
  useApp,
  useData,
  Panel,
  Empty,
  ErrorBox,
  Fields,
  Status,
  ProxyPicker,
  groupOptions,
  human,
  type Data,
  type Field,
} from "./common";
const initial = {
  name: "",
  gid: "",
  strategy: "Round robin",
  unstable: false,
  reliable: false,
  max: 0,
  cooldown: 0,
  retries: 1,
  sticky: false,
  primary: "",
};
export function Rotation() {
  const { sys, run, t } = useApp(),
    { data, error } =
      useData<{ id: string; name: string; config: Data }[]>("profiles"),
    [v, set] = useState<Data>(initial),
    [id, edit] = useState(""),
    [result, show] = useState<Data>();
  const fields: Field[] = [
    ["name", "Profile name", "text", true],
    ["gid", "Group", [["", "All groups"], ...groupOptions(sys.groups)]],
    [
      "strategy",
      "Strategy",
      [
        "Round robin",
        "Random",
        "Lowest latency",
        "Failover",
        "Weighted random",
      ],
    ],
    ["max", "Maximum current failures", "number"],
    ["cooldown", "Cooldown after failure (seconds)", "number"],
    ["retries", "Alternative selections (retries)", "number"],
    ["reliable", "Verified stable only (high uptime)", "checkbox"],
    ["unstable", "Also allow unstable proxies", "checkbox"],
    ["sticky", "Keep selection while eligible", "checkbox"],
  ];
  const updateProfile = (next: Data) => {
    if (next.reliable && !v.reliable) next.unstable = false;
    else if (next.unstable && !v.unstable) next.reliable = false;
    set(next);
  };
  return (
    <div className="stack">
      <Panel title={id ? "Edit rotation" : "New rotation"}>
        <p>
          Only enabled, healthy proxies qualify by default. Enable Verified
          stable only to restrict selection to proxies meeting your Settings
          reliability thresholds (≥{sys.settings.reliableUptime}% uptime, ≥
          {sys.settings.reliableChecks} checks).
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api("profile", {
                ...v,
                id: id || undefined,
                gid: v.gid || null,
                primary: v.strategy === "Failover" ? v.primary || null : null,
              });
              edit("");
              set(initial);
              show(undefined);
            }, "Profile saved");
          }}
        >
          <Fields fields={fields} value={v} set={updateProfile} />
          {v.strategy === "Failover" && (
            <ProxyPicker
              value={String(v.primary || "")}
              set={(primary) => set({ ...v, primary })}
              blank="Oldest eligible first"
            />
          )}
          <button className="primary">Save rotation</button>
          {id && (
            <button
              type="button"
              onClick={() => {
                edit("");
                set(initial);
              }}
            >
              Cancel
            </button>
          )}
        </form>
      </Panel>
      <Panel title="Selection simulator">
        <ErrorBox error={error} />
        {data?.map((p) => (
          <article key={p.id}>
            <div>
              <b>{p.name}</b>
              <small>
                {String(p.config.strategy)}
                {p.config.reliable ? " · " + t("Verified only") : ""}
              </small>
            </div>
            <div className="row">
              {["Preview five", "Select next", "Release and select"].map(
                (label, i) => (
                  <button
                    key={label}
                    onClick={() =>
                      run(async () =>
                        show({
                          profile: p.name,
                          ...(await api("select", {
                            id: p.id,
                            preview: i === 0,
                            release: i === 2,
                          })),
                        }),
                      )
                    }
                  >
                    {label}
                  </button>
                ),
              )}
              <button
                onClick={() => {
                  edit(p.id);
                  set({ ...initial, ...p.config });
                  window.scrollTo(0, 0);
                }}
              >
                Edit
              </button>
              <button
                className="danger"
                onClick={() =>
                  confirm("Remove profile?") &&
                  run(() => api("profile", { id: p.id, remove: true }))
                }
              >
                Delete
              </button>
            </div>
          </article>
        ))}
        {data && !data.length && (
          <Empty>
            Save a rotation profile to preview which proxies it selects.
          </Empty>
        )}
        {result && <pre>{JSON.stringify(result, null, 2)}</pre>}
      </Panel>
    </div>
  );
}
export function SettingsView() {
  const { sys, run, t } = useApp(),
    [v, set] = useState<Data>({ ...sys.settings }),
    [key, secret] = useState(""),
    [clear, remove] = useState(false);
  const parts: Record<string, Field[]> = {
    general: [
      ["app", "Application name"],
      ["timezone", "IANA timezone"],
      ["theme", "Default theme", ["dark", "light"]],
      [
        "language",
        "Language and locale",
        [
          ["en", "English"],
          ["id", "Bahasa Indonesia"],
        ],
      ],
    ],
    network: [
      ["url", "Trusted check URL", sys.urls],
      ["connect", "Connection timeout (seconds)", "number"],
      ["timeout", "Request timeout (seconds)", "number"],
      ["retries", "Retries per check", "number"],
      ["concurrency", "Concurrent jobs", "number"],
    ],
    monitoring: [
      ["monitor", "Enable scheduled checks", "checkbox"],
      ["recover", "Recover offline proxies on success", "checkbox"],
      ["minutes", "Interval (minutes, 1–43200)", "number"],
      ["threshold", "Failures before offline", "number"],
      ["slow", "Slow connection threshold (ms)", "number"],
    ],
    reliability: [
      ["reliableUptime", "Verified minimum uptime (%)", "number"],
      ["reliableChecks", "Minimum checks before classifying", "number"],
      ["watchUptime", "Watch minimum uptime (%)", "number"],
    ],
    security: [["hours", "New session lifetime (hours)", "number"]],
    intelligence: [
      ["provider", "Provider adapter", ["off", "ipwho", "ipinfo"]],
      ["geo", "Allowed provider base URL", sys.geoUrls],
    ],
  };
  return (
    <form
      className="stack settings"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api("settings", { settings: v, key, clear });
          secret("");
          remove(false);
          localStorage.removeItem("theme");
          location.reload();
        });
      }}
    >
      {Object.entries(parts).map(([title, fields]) => (
        <Panel title={human(title)} key={title}>
          <Fields fields={fields} value={v} set={set} />
          {title === "security" && (
            <p>
              AES-256-GCM · External MASTER_KEY · {sys.loginLimit} login
              attempts per minute. Manage the key and login limit in the server
              environment.
            </p>
          )}
          {title === "reliability" && (
            <p>
              Verified requires enabled + Healthy status, uptime at or above the
              Verified minimum, and at least the minimum check count. Proxies
              below the Watch minimum or Offline are marked Unreliable.
            </p>
          )}
          {title === "monitoring" && (
            <div className="row">
              {[1, 5, 15, 30, 60].map((n) => (
                <button
                  type="button"
                  aria-pressed={Number(v.minutes) === n}
                  key={n}
                  onClick={() => set({ ...v, minutes: n })}
                >
                  {n} min
                </button>
              ))}
            </div>
          )}
          {title === "intelligence" && (
            <>
              <label>
                Provider API key ({sys.keyed ? "stored" : "unset"}, changing URL
                clears it)
                <input
                  type="password"
                  autoComplete="new-password"
                  value={key}
                  onChange={(e) => secret(e.target.value)}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={clear}
                  onChange={(e) => remove(e.target.checked)}
                />
                Clear saved key
              </label>
            </>
          )}
        </Panel>
      ))}
      <Backups />
      <div className="save-bar">
        <button className="primary">{t("Save settings")}</button>
      </div>
    </form>
  );
}
