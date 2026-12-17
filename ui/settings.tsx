import { Backups } from "./backup";
import { translate } from "./locale";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Loader2,
  RotateCcw,
} from "lucide-react";
import {
  api,
  useApp,
  useData,
  Panel,
  Empty,
  ErrorBox,
  Fields,
  ProxyPicker,
  PasswordField,
  endpointUrl,
  latencyTone,
  groupOptions,
  human,
  ms,
  type Data,
  type Field,
  type System,
} from "./common";

const initial = {
  name: "",
  gid: "",
  strategy: "Round robin",
  unstable: false,
  reliable: false,
  max: 0,
  maxAgeMinutes: 0,
  cooldown: 0,
  retries: 1,
  sticky: false,
  primary: "",
};

const strategyHelp: Record<string, string> = {
  "Round robin":
    "Cycles sequentially through eligible proxies for even distribution.",
  Random: "Picks uniformly at random from eligible proxies.",
  "Lowest latency":
    "Always prefers the eligible proxy with the lowest measured latency.",
  Failover:
    "Uses the primary proxy while healthy and falls back automatically when unavailable.",
  "Weighted random":
    "Randomly selects proxies proportional to their configured rotation weight.",
};

type Candidate = {
  id: string;
  name: string;
  weight: number;
  latency: number | null;
  host: string;
  port: number;
  protocol: string;
  success: string | null;
  tested: string | null;
};

type SimResult = {
  profile: string;
  choices: Candidate[];
  backups: Candidate[];
  eligible: number;
  excluded: Record<string, number>;
};

const exclusionLabels = {
  disabled: "Disabled",
  untested: "No check yet",
  stale: "Measurement expired",
  health: "Health is outside this profile's limits",
  failures: "Too many consecutive failures",
  cooldown: "Waiting for cooldown",
  reliability: "Verified criteria not met",
} as const;

export function Rotation() {
  const { sys, run, confirmAction, copyText, view, date, t } = useApp(),
    { data, error } =
      useData<{ id: string; name: string; config: Data }[]>("profiles"),
    [v, set] = useState<Data>(initial),
    [id, edit] = useState(""),
    [result, show] = useState<SimResult>(),
    [busy, setBusy] = useState("");

  const fields: Field[] = [
    ["name", "Profile name", "text", true],
    ["gid", "Group", [["", t("All groups")], ...groupOptions(sys.groups)]],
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
    ["max", "Maximum current failures", "number", false, { min: 0, max: 100 }],
    [
      "maxAgeMinutes",
      "Result age cap (minutes, 0 = automatic)",
      "number",
      false,
      { min: 0, max: 129600 },
    ],
    [
      "cooldown",
      "Cooldown after failure (seconds)",
      "number",
      false,
      { min: 0, max: 86400 },
    ],
    [
      "retries",
      "Alternative selections (retries)",
      "number",
      false,
      { min: 0, max: 20 },
    ],
    ["reliable", "Verified stable only (high uptime)", "checkbox"],
    ["unstable", "Also allow unstable proxies", "checkbox"],
    ["sticky", "Keep selection while eligible", "checkbox"],
  ];

  const updateProfile = (next: Data) => {
    if (next.reliable && !v.reliable) next.unstable = false;
    else if (next.unstable && !v.unstable) next.reliable = false;
    set(next);
  };

  const groupNameMap = useMemo(
    () => new Map(sys.groups.map((g) => [g.id, g.name])),
    [sys.groups],
  );

  return (
    <div className="stack">
      <Panel title={id ? "Edit rotation" : "New rotation"}>
        <p>
          {t(
            "Enabled, healthy proxies qualify while their latest result is within three check intervals. Set an age cap to choose a shorter limit. Verified also requires ≥{u}% uptime and ≥{c} checks on the current connection.",
            {
              u: sys.settings.reliableUptime,
              c: sys.settings.reliableChecks,
            },
          )}
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy("save");
            await run(async () => {
              await api("profile", {
                ...v,
                id: id || undefined,
                gid: v.gid || null,
                primary: v.strategy === "Failover" ? v.primary || null : null,
              });
              edit("");
              set(initial);
              show(undefined);
            }, t("Profile saved"));
            setBusy("");
          }}
        >
          <Fields fields={fields} value={v} set={updateProfile} />
          {strategyHelp[String(v.strategy)] && (
            <p className="field-hint">
              {t(strategyHelp[String(v.strategy)])}
            </p>
          )}
          {v.strategy === "Failover" && (
            <div className="fields">
              <ProxyPicker
                value={String(v.primary || "")}
                set={(primary) => set({ ...v, primary })}
                blank="Oldest eligible first"
              />
            </div>
          )}
          <div className="row action-gap">
            <button className="primary" disabled={busy === "save"}>
              {busy === "save" && (
                <Loader2 size={15} className="spin" aria-hidden="true" />
              )}
              {t("Save rotation")}
            </button>
            {id && (
              <button
                type="button"
                onClick={() => {
                  edit("");
                  set(initial);
                }}
              >
                {t("Cancel")}
              </button>
            )}
          </div>
        </form>
      </Panel>

      <Panel title="Selection simulator">
        <ErrorBox error={error} />
        {data?.map((p) => {
          const cfg = p.config;
          const gLabel = cfg.gid
            ? groupNameMap.get(String(cfg.gid)) || t("Group")
            : t("All groups");
          return (
            <article key={p.id} className="profile-row">
              <div>
                <b>{p.name}</b>
                <div className="row profile-chips">
                  <span className="pill-meta">
                    {t(String(cfg.strategy || "Round robin"))}
                  </span>
                  <span className="pill-meta">{gLabel}</span>
                  {Boolean(cfg.reliable) && (
                    <span className="badge Verified">{t("Verified only")}</span>
                  )}
                  {Boolean(cfg.unstable) && !cfg.reliable && (
                    <span className="badge Watch">
                      {t("Includes unstable")}
                    </span>
                  )}
                  {Boolean(cfg.sticky) && (
                    <span className="pill-meta">{t("Sticky")}</span>
                  )}
                  {Number(cfg.max ?? 0) > 0 && (
                    <span className="pill-meta">
                      {t("Max fail {n}", { n: Number(cfg.max) })}
                    </span>
                  )}
                  {Number(cfg.maxAgeMinutes ?? 0) > 0 && (
                    <span className="pill-meta">
                      {t("Age cap {n} min", { n: Number(cfg.maxAgeMinutes) })}
                    </span>
                  )}
                  {Number(cfg.cooldown ?? 0) > 0 && (
                    <span className="pill-meta">
                      {t("Cooldown {n}s", { n: Number(cfg.cooldown) })}
                    </span>
                  )}
                  {Number(cfg.retries ?? 0) > 0 && (
                    <span className="pill-meta">
                      {t("Retries {n}", { n: Number(cfg.retries) })}
                    </span>
                  )}
                </div>
              </div>
              <div className="row">
                {(
                  ["Preview five", "Select next", "Release and select"] as const
                ).map((label, i) => {
                  const key = `${p.id}:${i}`;
                  return (
                    <button
                      type="button"
                      key={label}
                      disabled={busy === key}
                      onClick={async () => {
                        setBusy(key);
                        await run(async () => {
                          const res = await api<Omit<SimResult, "profile">>("select", {
                            id: p.id,
                            preview: i === 0,
                            release: i === 2,
                          });
                          show({ profile: p.name, ...res });
                        });
                        setBusy("");
                      }}
                    >
                      {busy === key && (
                        <Loader2
                          size={14}
                          className="spin"
                          aria-hidden="true"
                        />
                      )}
                      {t(label)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    edit(p.id);
                    set({ ...initial, ...p.config });
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  {t("Edit")}
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={async () => {
                    const ok = await confirmAction({
                      title: t("Remove profile"),
                      body: t("Remove rotation profile {name}?", {
                        name: p.name,
                      }),
                      confirmLabel: t("Delete"),
                      danger: true,
                    });
                    if (!ok) return;
                    await run(() =>
                      api("profile", { id: p.id, remove: true }),
                    );
                  }}
                >
                  {t("Delete")}
                </button>
              </div>
            </article>
          );
        })}
        {data && !data.length && (
          <Empty>
            {t("Save a rotation profile to preview which proxies it selects.")}
          </Empty>
        )}

        {result && (
          <div className="sim-result">
            <div className="sim-head">
              <div>
                <b>
                  {t("Simulation result")} — {result.profile}
                </b>
              </div>
              <span className={`badge ${result.eligible ? "Verified" : "Watch"}`}>
                {t("{n} eligible", { n: result.eligible })}
              </span>
            </div>

            {result.choices.length > 0 && <div className="sim-section">
              <small>{t("Selected proxies")}</small>
              <div className="sim-list">
                {result.choices.map((c, idx) => (
                  <div key={`${c.id}-${idx}`} className="sim-item">
                    <span className="sim-rank mono">#{idx + 1}</span>
                    <div className="sim-info">
                      <button
                        type="button"
                        className="link"
                        onClick={() => view(c.id)}
                      >
                        {c.name}
                      </button>
                      <small className="mono">{endpointUrl(c)}</small>
                      {c.tested && <small>{t("Last checked {at}", { at: date(c.tested) })}</small>}
                    </div>
                    <div className="row">
                      <span
                        className={
                          "mono " + latencyTone(c.latency, sys.settings.slow)
                        }
                      >
                        {ms(c.latency)}
                      </span>
                      <span className="pill-meta">
                        {t("Weight {n}", { n: c.weight })}
                      </span>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`${t("Copy endpoint")} ${c.name}`}
                        title={t("Copy endpoint")}
                        onClick={() => void copyText(endpointUrl(c))}
                      >
                        <Copy size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>}

            {!result.eligible && (
              <p>{t(Object.keys(result.excluded).length > 0
                ? "No proxies match this profile yet. Review the reasons and run fresh checks where needed."
                : "No proxies belong to this pool yet.")}</p>
            )}
            {Object.keys(result.excluded).length > 0 && (
              <div className="sim-section">
                <small>{t("Why proxies were excluded")}</small>
                <ul>
                  {Object.entries(exclusionLabels).filter(([key]) => result.excluded[key] > 0)
                    .map(([key, label]) => (
                      <li key={key}>{t(label)} · {result.excluded[key]}</li>
                    ))}
                </ul>
              </div>
            )}

            {result.backups.length > 0 && (
              <div className="sim-section">
                <small>{t("Fallback candidates")}</small>
                <div className="sim-list">
                  {result.backups.map((c, idx) => (
                    <div key={`${c.id}-b-${idx}`} className="sim-item">
                      <span className="sim-rank mono">B{idx + 1}</span>
                      <div className="sim-info">
                        <button
                          type="button"
                          className="link"
                          onClick={() => view(c.id)}
                        >
                          {c.name}
                        </button>
                        <small className="mono">{endpointUrl(c)}</small>
                      </div>
                      <div className="row">
                        <span
                          className={
                            "mono " +
                            latencyTone(c.latency, sys.settings.slow)
                          }
                        >
                          {ms(c.latency)}
                        </span>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`${t("Copy endpoint")} ${c.name}`}
                          title={t("Copy endpoint")}
                          onClick={() => void copyText(endpointUrl(c))}
                        >
                          <Copy size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <details>
              <summary>{t("Raw JSON")}</summary>
              <pre>{JSON.stringify(result, null, 2)}</pre>
            </details>
          </div>
        )}
      </Panel>
    </div>
  );
}

export function SettingsView() {
  const { sys, run, notify, t, settingsDraft, setSettingsDraft, applySettings } = useApp();
  const [saving, setSaving] = useState(false);
  const { values, key, clear } = settingsDraft;
  const v = { ...sys.settings, ...values };
  const set = (next: Data) => {
    const changed = Object.fromEntries(Object.entries(sys.settings).flatMap(([name, original]) =>
      String(next[name] ?? "") !== String(original ?? "") ? [[name, next[name]]] : [],
    ));
    setSettingsDraft((draft) => ({ ...draft, values: changed }));
  };

  const timezones = useMemo(() => {
    try {
      if (typeof Intl.supportedValuesOf === "function") {
        return Intl.supportedValuesOf("timeZone");
      }
    } catch {
      // ignore unsupported environments
    }
    return ["UTC"];
  }, []);

  const invalidReliability =
    Number(v.watchUptime) >= Number(v.reliableUptime);

  const isDirty = Boolean(key || clear || Object.keys(values).length);

  const parts: Record<string, Field[]> = {
    general: [
      ["app", "Application name"],
      ["timezone", "IANA timezone", "text", false, { list: "iana-timezones" }],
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
      [
        "url",
        "Trusted check URL",
        sys.urls,
        false,
        { translateOptions: false },
      ],
      [
        "connect",
        "Connection timeout (seconds)",
        "number",
        false,
        { min: 1, max: 30 },
      ],
      [
        "timeout",
        "Request timeout (seconds)",
        "number",
        false,
        { min: 1, max: 90 },
      ],
      ["retries", "Retries per check", "number", false, { min: 0, max: 4 }],
      ["concurrency", "Concurrent jobs", "number", false, { min: 1, max: 32 }],
    ],
    monitoring: [
      ["monitor", "Enable scheduled checks", "checkbox"],
      ["recover", "Recover offline proxies on success", "checkbox"],
      [
        "minutes",
        "Interval (minutes, 1–43200)",
        "number",
        false,
        { min: 1, max: 43200 },
      ],
      [
        "threshold",
        "Failures before offline",
        "number",
        false,
        { min: 1, max: 20 },
      ],
      [
        "slow",
        "Slow connection threshold (ms)",
        "number",
        false,
        { min: 1, max: 60000 },
      ],
      [
        "retentionDays",
        "Raw history retention (days, 0 = keep forever)",
        "number",
        false,
        { min: 0, max: 3650 },
      ],
      ["aggregateRetentionDays", "Hourly summary retention (days, 0 = keep forever)", "number", false, { min: 0, max: 3650 }],
    ],
    reliability: [
      [
        "reliableUptime",
        "Verified minimum uptime (%)",
        "number",
        false,
        { min: 50, max: 100 },
      ],
      [
        "reliableChecks",
        "Minimum checks before classifying",
        "number",
        false,
        { min: 1, max: 1000 },
      ],
      [
        "watchUptime",
        "Watch minimum uptime (%)",
        "number",
        false,
        { min: 1, max: 99 },
      ],
    ],
    security: [
      [
        "hours",
        "New session lifetime (hours)",
        "number",
        false,
        { min: 1, max: 168 },
      ],
    ],
    intelligence: [
      ["provider", "Provider adapter", ["off", "ipwho", "ipinfo"]],
      [
        "geo",
        "Allowed provider base URL",
        sys.geoUrls,
        false,
        { translateOptions: false },
      ],
    ],
  };

  return (
    <div className="stack">
      <datalist id="iana-timezones">
        {timezones.map((tz) => (
          <option key={tz} value={tz} />
        ))}
      </datalist>

      <form
        className="stack settings"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!isDirty || saving || invalidReliability) return;
          setSaving(true);
          await run(async () => {
            const saved = await api<{ settings: System["settings"]; keyed: boolean }>("settings", { settings: v, key, clear });
            applySettings(saved.settings, saved.keyed);
            setSettingsDraft((draft) => draft === settingsDraft ? { values: {}, key: "", clear: false } : draft);
            notify(translate(saved.settings.language, "Settings saved"), "success");
          });
          setSaving(false);
        }}
      >
        <fieldset className="settings-fields" disabled={saving}>
        {Object.entries(parts).map(([title, fields]) => (
          <Panel title={human(title)} key={title}>
            <Fields fields={fields} value={v} set={set} />
            {title === "security" && (
              <p>
                {t(
                  "AES-256-GCM · External MASTER_KEY · {n} login attempts per minute. Manage the key and login limit in the server environment.",
                  { n: sys.loginLimit },
                )}
              </p>
            )}
            {title === "reliability" && (
              <>
                {invalidReliability && (
                  <div className="callout callout-danger">
                    <AlertTriangle size={17} aria-hidden="true" />
                    <span>
                      {t(
                        "Watch minimum uptime must be lower than Verified minimum uptime.",
                      )}
                    </span>
                  </div>
                )}
                <p>
                  {t(
                    "Verified requires enabled + Healthy status, uptime at or above the Verified minimum, and at least the minimum check count. Proxies below the Watch minimum or Offline are marked Unreliable.",
                  )}
                </p>
              </>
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
                    {t("{n} min", { n })}
                  </button>
                ))}
              </div>
            )}
            {title === "intelligence" && (
              <div className="intel-key-block">
                <PasswordField
                  label={t(
                    "Provider API key ({state}, changing URL clears it)",
                    { state: t(sys.keyed ? "stored" : "unset") },
                  )}
                  value={key}
                  onChange={(value) => setSettingsDraft((draft) => ({ ...draft, key: value }))}
                  autoComplete="new-password"
                />
                <label className="check">
                  <input
                    type="checkbox"
                    checked={clear}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setSettingsDraft((draft) => ({ ...draft, clear: checked }));
                    }}
                  />
                  {t("Clear saved key")}
                </label>
              </div>
            )}
          </Panel>
        ))}
        </fieldset>

        <div className="save-bar">
          {isDirty && (
            <div className="row save-bar-status">
              <span className="badge Notice">
                <i aria-hidden="true" />
                {t("Unsaved changes")}
              </span>
              <button
                type="button"
                onClick={() => setSettingsDraft({ values: {}, key: "", clear: false })}
                disabled={saving}
              >
                <RotateCcw size={14} aria-hidden="true" />
                {t("Reset")}
              </button>
            </div>
          )}
          <button
            className="primary"
            disabled={!isDirty || saving || invalidReliability}
          >
            {saving && <Loader2 size={15} className="spin" aria-hidden="true" />}
            {t("Save settings")}
          </button>
        </div>
      </form>

      <Backups />
    </div>
  );
}
