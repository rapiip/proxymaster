import { useMemo, useState } from "react";
import {
  Clipboard,
  Download,
  Copy,
  Upload,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import {
  api,
  useApp,
  useData,
  Panel,
  Jobs,
  Select,
  Pager,
  ErrorBox,
  Status,
  PasswordField,
  groupOptions,
  protocols,
  reliabilities,
  type Choice,
  type Page,
  type Item,
} from "./common";

type Preview = {
  row: number;
  error?: string;
  duplicate?: boolean;
  address?: string;
};

export function ImportView() {
  const { sys, run, t } = useApp(),
    [raw, set] = useState(""),
    [gid, group] = useState(""),
    [rows, preview] = useState<Preview[]>([]),
    [tab, setTab] = useState<"all" | "valid" | "duplicates" | "invalid">("all"),
    [offset, move] = useState(0),
    [validated, mark] = useState(""),
    [dragging, setDragging] = useState(false),
    [busy, setBusy] = useState("");

  const update = (v: string) => {
    set(v);
    preview([]);
    setTab("all");
    move(0);
    mark("");
  };

  const readFile = (f?: File) => {
    if (!f) return;
    void run(async () => {
      if (f.size > 8000000) throw Error(t("Split files over 8 MB"));
      update(await f.text());
    });
  };

  const invalid = rows.filter((x) => x.error).length,
    duplicates = rows.filter((x) => x.duplicate).length,
    valid = rows.length - invalid - duplicates;

  const filtered = useMemo(() => {
    if (tab === "valid") return rows.filter((x) => !x.error && !x.duplicate);
    if (tab === "duplicates") return rows.filter((x) => x.duplicate);
    if (tab === "invalid") return rows.filter((x) => x.error);
    return rows;
  }, [rows, tab]);

  const isId = sys.settings.language === "id";
  const summaryLine = isId
    ? `${rows.length} total · ${valid} valid · ${duplicates} duplikat · ${invalid} tidak valid · ${invalid + duplicates} dilewati`
    : `${rows.length} total · ${valid} valid · ${duplicates} duplicates · ${invalid} invalid · ${invalid + duplicates} to skip`;

  return (
    <div className="stack">
      <Panel
        title="Import source"
        tools={
          <button
            type="button"
            onClick={() =>
              run(async () => update(await navigator.clipboard.readText()))
            }
          >
            <Clipboard size={16} aria-hidden="true" />
            {t("Paste clipboard")}
          </button>
        }
      >
        <p>
          {t(
            "Use TXT, CSV with host and port columns, JSON or JSONL. Edit the source below and preview again to correct a record. Credentials in this editor are visible until cleared.",
          )}
        </p>
        <div
          className={"dropzone" + (dragging ? " dragging" : "")}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            readFile(e.dataTransfer.files?.[0]);
          }}
        >
          <Upload size={18} aria-hidden="true" />
          <small>
            {t("Drop a TXT, CSV, JSON, or JSONL file here, or choose a file")}
          </small>
          <input
            type="file"
            aria-label={t("Upload records")}
            accept=".txt,.csv,.json,.jsonl"
            onChange={(e) => readFile(e.target.files?.[0])}
          />
        </div>
        <label>
          {t("Source records")}
          <textarea
            rows={8}
            spellCheck={false}
            autoComplete="off"
            placeholder={"host:port\nsocks5://username:password@host:port"}
            value={raw}
            onChange={(e) => update(e.target.value)}
          />
        </label>
        <details className="format-hints">
          <summary>{t("Supported formats")}</summary>
          <pre>{`TXT:   203.0.113.10:8080\n       socks5://user:pass@203.0.113.10:1080\nCSV:   host,port,protocol,username,password\nJSON:  [{"host":"203.0.113.10","port":8080,"protocol":"http"}]\nJSONL: {"host":"203.0.113.10","port":8080}`}</pre>
        </details>
        <Select
          label="Target group"
          value={gid}
          blank="Ungrouped"
          options={groupOptions(sys.groups)}
          set={group}
        />
        <div className="row">
          <button
            type="button"
            className="primary"
            disabled={!raw.trim() || busy === "preview"}
            onClick={async () => {
              setBusy("preview");
              await run(async () => {
                preview(await api<Preview[]>("preview", { raw }));
                mark(raw);
                setTab("all");
                move(0);
              });
              setBusy("");
            }}
          >
            {busy === "preview" && (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            )}
            {t("Validate and preview")}
          </button>
          <button
            type="button"
            disabled={!raw}
            onClick={() => update("")}
          >
            {t("Clear")}
          </button>
        </div>
      </Panel>

      {!!rows.length && validated === raw && (
        <Panel title="Preview">
          <p className="preview-summary">{summaryLine}</p>
          <div className="tiers" role="group" aria-label={t("Preview")}>
            {(
              [
                ["all", "All", rows.length, ""],
                ["valid", "Valid", valid, "Verified"],
                ["duplicates", "Duplicates", duplicates, "Watch"],
                ["invalid", "Invalid", invalid, "Unreliable"],
              ] as const
            ).map(([key, label, count, cls]) => (
              <button
                key={key}
                type="button"
                className={
                  "tier " + cls + (tab === key ? " active" : "")
                }
                aria-pressed={tab === key}
                onClick={() => {
                  setTab(key);
                  move(0);
                }}
              >
                {cls && <i aria-hidden="true" />}
                {t(label)} <span>{count}</span>
              </button>
            ))}
          </div>
          {filtered.slice(offset, offset + 25).map((r) => (
            <article key={r.row} className="preview-row">
              <div>
                <b>
                  {t("Record")} #{r.row}
                </b>
                {r.address && (
                  <small className="mono">{r.address}</small>
                )}
              </div>
              {r.error ? (
                <span className="badge Failed">{r.error}</span>
              ) : r.duplicate ? (
                <Status v="Duplicate" />
              ) : (
                <span className="badge Healthy">
                  <i aria-hidden="true" />
                  {t("Ready")}
                </span>
              )}
            </article>
          ))}
          {!filtered.length && (
            <p>{t("No rows match this preview filter.")}</p>
          )}
          <Pager offset={offset} set={move} count={filtered.length} />
          <div className="row action-gap">
            <button
              type="button"
              className="primary"
              disabled={!valid || busy === "import"}
              onClick={async () => {
                setBusy("import");
                await run(async () => {
                  await api("import", { raw, gid: gid || null });
                  update("");
                }, t("Import queued"));
                setBusy("");
              }}
            >
              {busy === "import" && (
                <Loader2 size={15} className="spin" aria-hidden="true" />
              )}
              {t("Import valid records")}
            </button>
          </div>
        </Panel>
      )}
      <Jobs imports />
    </div>
  );
}

function ChipGroup({
  label,
  options,
  value,
  set,
  uppercase = false,
}: {
  label: string;
  options: Choice[];
  value: string[];
  set: (v: string[]) => void;
  uppercase?: boolean;
}) {
  const { t } = useApp();
  const selected = new Set(value);
  const toggle = (k: string) =>
    set(selected.has(k) ? value.filter((x) => x !== k) : [...value, k]);
  return (
    <div className="chip-field">
      <div className="chip-field-head">
        <span>{t(label)}</span>
        <div className="row">
          <small>
            {value.length ? t("{n} selected", { n: value.length }) : t("All")}
          </small>
          {value.length > 0 && (
            <button
              type="button"
              className="link"
              onClick={() => set([])}
            >
              {t("Clear")}
            </button>
          )}
        </div>
      </div>
      {options.length ? (
        <div className="chip-group" role="group" aria-label={t(label)}>
          {options.map((x) => {
            const k = Array.isArray(x) ? x[0] : x;
            const text = Array.isArray(x)
              ? x[1]
              : uppercase
                ? x.toUpperCase()
                : x;
            const active = selected.has(k);
            return (
              <button
                key={k}
                type="button"
                className={"chip" + (active ? " active" : "")}
                aria-pressed={active}
                onClick={() => toggle(k)}
              >
                {text}
              </button>
            );
          })}
        </div>
      ) : (
        <small className="chip-empty">{t("No options available")}</small>
      )}
    </div>
  );
}

function renderSample(format: string, template: string, mode: string) {
  const auth =
    mode === "omit"
      ? undefined
      : mode === "masked"
        ? { username: "***", password: "***" }
        : { username: "alice", password: "secret" };
  const hp = "203.0.113.10:8080";
  const prefix = auth ? `${auth.username}:${auth.password}@` : "";
  const proxy =
    template === "host"
      ? hp
      : template === "legacy"
        ? hp + (auth ? `:${auth.username}:${auth.password}` : "")
        : "http://" + (template === "auth" ? prefix : "") + hp;

  const row: Record<string, unknown> = {
    name: "US-Edge-01",
    protocol: "http",
    host: "203.0.113.10",
    port: 8080,
    ...(template === "legacy" || template === "auth" ? auth || {} : {}),
    proxy,
  };
  if (format === "txt") return proxy;
  if (format === "json") return JSON.stringify([row], null, 2);
  if (format === "jsonl") return JSON.stringify(row);
  const keys = Object.keys(row);
  return (
    keys.join(",") +
    "\n" +
    keys.map((k) => `"${String(row[k])}"`).join(",")
  );
}

export function ExportView() {
  const { sys, selected, run, notify, confirmAction, t } = useApp(),
    [format, fmt] = useState("txt"),
    [template, tpl] = useState("url"),
    [mode, mask] = useState("omit"),
    [password, pw] = useState(""),
    [scope, choose] = useState(selected.length ? "Selection" : "All"),
    [healthy, health] = useState(false),
    [reliability, setReliability] = useState(""),
    [groups, gs] = useState<string[]>([]),
    [countries, cs] = useState<string[]>([]),
    [types, ps] = useState<string[]>([]),
    [busy, setBusy] = useState("");

  const filter = {
    ids: scope === "Selection" ? selected : undefined,
    status: healthy ? "Healthy" : undefined,
    reliability: reliability || undefined,
    groups: groups.length ? groups : undefined,
    countries: countries.length ? countries : undefined,
    protocols: types.length ? types : undefined,
  };

  const { data, error, pending } = useData<Page<Item>>("inventory", {
    filter,
    size: 1,
  });

  const disabled =
    pending ||
    !!error ||
    !data?.count ||
    (mode === "include" && !password) ||
    Boolean(busy);

  const templateMismatch =
    mode !== "omit" && template !== "auth" && template !== "legacy";

  const sample = useMemo(
    () => renderSample(format, template, mode),
    [format, template, mode],
  );

  const release = async (copy: boolean) => {
    if (mode === "include") {
      const ok = await confirmAction({
        title: t("Release credentials"),
        body: t(
          copy
            ? "Release plaintext proxy credentials to the system clipboard?"
            : "Release plaintext proxy credentials to a downloaded file?",
        ),
        confirmLabel: t(copy ? "Copy" : "Download"),
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(copy ? "copy" : "download");
    await run(async () => {
      const content = await api<string>(
        "export",
        {
          filter,
          format,
          template,
          mode,
          password,
          confirm: mode === "include",
        },
        true,
      );
      pw("");
      if (copy) {
        await navigator.clipboard.writeText(content);
        notify(t("Copied to clipboard"), "success");
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(
          new Blob([content], { type: "application/octet-stream" }),
        );
        a.download = "proxies." + format;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      }
    });
    setBusy("");
  };

  return (
    <Panel title="Export configuration" busy={pending && !!data}>
      <div className="fields">
        <Select
          label={t("Scope ({n} selected in Proxy Manager)", {
            n: selected.length,
          })}
          rawLabel
          options={["All", "Selection"]}
          value={scope}
          set={choose}
        />
        <Select
          label="Reliability"
          value={reliability}
          blank="Any"
          options={[...reliabilities]}
          set={setReliability}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={healthy}
            onChange={(e) => health(e.target.checked)}
          />
          {t("Healthy only")}
        </label>
      </div>

      <div className="chip-fields-stack">
        <ChipGroup
          label="Groups"
          options={groupOptions(sys.groups)}
          value={groups}
          set={gs}
        />
        <ChipGroup
          label="Countries"
          options={data?.countries?.filter(Boolean) || []}
          value={countries}
          set={cs}
        />
        <ChipGroup
          label="Protocols"
          options={protocols}
          value={types}
          set={ps}
          uppercase
        />
      </div>
      <p className="field-hint">
        {t(
          "Leave groups, countries or protocols empty to include all values.",
        )}
      </p>

      <div className="fields">
        <Select
          label="File type"
          options={["txt", "csv", "json", "jsonl"]}
          translateOptions={false}
          value={format}
          set={fmt}
        />
        <Select
          label="Proxy template"
          value={template}
          options={[
            ["host", "host:port"],
            ["legacy", "host:port:username:password"],
            ["url", "protocol://host:port"],
            ["auth", "protocol://username:password@host:port"],
          ]}
          set={tpl}
        />
        <Select
          label="Credentials"
          value={mode}
          options={["omit", "masked", "include"]}
          set={(v) => {
            mask(v);
            pw("");
            if (v !== "omit") tpl("auth");
          }}
        />
      </div>

      {templateMismatch && (
        <div className="callout callout-warn">
          <AlertTriangle size={17} aria-hidden="true" />
          <span>
            {t(
              "Selected template omits credentials. Switch to an auth or legacy template to include them.",
            )}
          </span>
        </div>
      )}

      <div className="preview-box">
        <small>{t("Format preview")}</small>
        <pre>{sample}</pre>
      </div>

      {mode === "include" && (
        <PasswordField
          label={t("Administrator password")}
          value={password}
          onChange={pw}
          autoComplete="current-password"
        />
      )}

      <ErrorBox error={error} />
      <footer>
        <b>
          {t("{n} matching proxies", {
            n: pending && !data ? "…" : data?.count ?? 0,
          })}
        </b>
        <div className="row">
          <button
            type="button"
            disabled={disabled}
            onClick={() => void release(true)}
          >
            {busy === "copy" ? (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            ) : (
              <Copy size={16} aria-hidden="true" />
            )}
            {t("Copy")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={disabled}
            onClick={() => void release(false)}
          >
            {busy === "download" ? (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            ) : (
              <Download size={16} aria-hidden="true" />
            )}
            {t("Download")}
          </button>
        </div>
      </footer>
    </Panel>
  );
}
