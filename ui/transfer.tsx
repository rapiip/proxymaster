import { useMemo, useRef, useState } from "react";
import {
  Clipboard,
  Download,
  Copy,
  Upload,
  AlertTriangle,
} from "lucide-react";
import {
  api,
  useApp,
  useData,
  Panel,
  Button,
  Jobs,
  Select,
  Pager,
  ErrorBox,
  Status,
  go,
  PasswordField,
  groupOptions,
  protocols,
  reliabilities,
  type Choice,
} from "./common";
import {
  exportFormats,
  exportSample,
  maxRequestBytes,
  maxTransferRecords,
  renderImportIssues,
  type ExportOptions,
  type ImportIssue,
} from "../lib/transfer-format";
import { useInventoryScope } from "./inventory-view-controls";

type Preview = {
  row: number;
  error?: string;
  duplicate?: boolean;
  address?: string;
};

function downloadFile(content: string, filename: string, type: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([content], { type }));
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function ImportView() {
  const { sys, run, notify, openCheckRun, t } = useApp(),
    [raw, set] = useState(""),
    [gid, group] = useState(""),
    [rows, preview] = useState<Preview[]>([]),
    [tab, setTab] = useState<"all" | "valid" | "duplicates" | "invalid">("all"),
    [offset, move] = useState(0),
    [validated, mark] = useState(false),
    [dragging, setDragging] = useState(false),
    [sourceLoading, setSourceLoading] = useState(false),
    [busy, setBusy] = useState(""),
    [report, setReport] = useState(""),
    [checking, setChecking] = useState("");
  const revision = useRef(0);
  const sourceRequest = useRef(0);

  const update = (v: string) => {
    revision.current++;
    sourceRequest.current++;
    setSourceLoading(false);
    set(v);
    preview([]);
    setTab("all");
    move(0);
    mark(false);
  };

  const readSource = (load: () => Promise<string>) => {
    const request = ++sourceRequest.current;
    setSourceLoading(true);
    void run(async () => {
      const value = await load();
      if (sourceRequest.current === request) update(value);
    }).finally(() => {
      if (sourceRequest.current === request) setSourceLoading(false);
    });
  };

  const readFile = (f?: File) => {
    if (!f) return;
    readSource(async () => {
      if (f.size > maxRequestBytes) throw Error(t("Split requests larger than 8 MiB"));
      return f.text();
    });
  };

  const invalid = rows.filter((x) => x.error).length,
    duplicates = rows.filter((x) => x.duplicate).length,
    valid = rows.length - invalid - duplicates;

  function checkSize(input: { raw: string; gid?: string | null }) {
    if (new Blob([JSON.stringify(input)]).size > maxRequestBytes)
      throw Error(t("Split requests larger than 8 MiB"));
  }

  async function validateSource() {
    const source = { raw, revision: revision.current, request: sourceRequest.current };
    setBusy("preview");
    await run(async () => {
      checkSize({ raw: source.raw });
      const result = await api<Preview[]>("preview", { raw: source.raw });
      if (revision.current !== source.revision || sourceRequest.current !== source.request) return;
      preview(result);
      mark(true);
      setTab("all");
      move(0);
    });
    setBusy("");
  }

  async function enqueueImport() {
    const source = { raw, gid: gid || null, revision: revision.current, request: sourceRequest.current };
    setBusy("import");
    await run(async () => {
      checkSize({ raw: source.raw, gid: source.gid });
      await api("import", { raw: source.raw, gid: source.gid });
      if (revision.current === source.revision && sourceRequest.current === source.request) update("");
    }, t("Import queued"));
    setBusy("");
  }

  function downloadPreviewIssues() {
    const issues: ImportIssue[] = rows.flatMap((row): ImportIssue[] => {
      if (row.error)
        return [{ row: row.row, status: "invalid", reason: t(row.error) }];
      if (row.duplicate)
        return [{ row: row.row, status: "duplicate", reason: t("Endpoint already exists or repeats in the source") }];
      return [];
    });
    downloadFile(renderImportIssues(issues), "import-preview-issues.csv", "text/csv;charset=utf-8");
  }

  async function downloadImportIssues(id: string) {
    setReport(id);
    await run(async () => {
      const csv = await api<string>("import-report", { id }, true);
      downloadFile(csv, "import-" + id.slice(0, 8) + "-issues.csv", "text/csv;charset=utf-8");
    });
    setReport("");
  }

  async function checkImported(id: string) {
    setChecking(id);
    await run(async () => {
      const result = await api<{ id: string | null }>("check-import", { id });
      if (result.id) openCheckRun(result.id);
      else notify(t("No imported proxies are available to check"), "info");
    });
    setChecking("");
  }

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
          <Button onClick={() => readSource(() => navigator.clipboard.readText())}>
            <Clipboard size={16} aria-hidden="true" />
            {t("Paste clipboard")}
          </Button>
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
        {sourceLoading && <small role="status">{t("Reading source…")}</small>}
        <div className="row">
          <Button
            variant="primary"
            busy={busy === "preview"}
            disabled={!raw.trim() || busy === "import" || sourceLoading}
            onClick={() => void validateSource()}
          >
            {t(busy === "preview" ? "Validating records…" : "Validate and preview")}
          </Button>
          <Button variant="ghost" disabled={!raw} onClick={() => update("")}>
            {t("Clear")}
          </Button>
        </div>
      </Panel>

      {!!rows.length && validated && (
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
                <span className="badge Failed">{t(r.error)}</span>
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
          {!!valid && (
            <Select
              label="Target group"
              value={gid}
              blank="Ungrouped"
              options={groupOptions(sys.groups)}
              set={group}
            />
          )}
          <div className="row action-gap">
            <Button
              variant="primary"
              busy={busy === "import"}
              disabled={!valid || busy === "preview" || sourceLoading}
              onClick={() => void enqueueImport()}
            >
              {t(busy === "import" ? "Queueing import…" : "Import valid records")}
            </Button>
            {(invalid > 0 || duplicates > 0) && (
              <Button onClick={downloadPreviewIssues}>
                <Download size={16} aria-hidden="true" />
                {t("Download preview issues")}
              </Button>
            )}
          </div>
        </Panel>
      )}
      <Jobs
        imports
        actions={(job) => (
          <>
            {job.report_available && !["queued", "running"].includes(job.state) && (
              <Button
                size="compact"
                busy={report === job.id}
                disabled={!!report}
                onClick={() => void downloadImportIssues(job.id)}
              >
                {t(report === job.id ? "Downloading report…" : "Download import issues")}
              </Button>
            )}
            {job.state === "done" && job.check_available && (
              <Button
                size="compact"
                busy={checking === job.id}
                disabled={!!checking}
                onClick={() => void checkImported(job.id)}
              >
                {t("Check imported proxies")}
              </Button>
            )}
          </>
        )}
      />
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

export function ExportView() {
  const { sys, selected, run, notify, confirmAction, t } = useApp(),
    [format, fmt] = useState<ExportOptions["format"]>("txt"),
    [template, tpl] = useState<ExportOptions["template"]>("url"),
    [mode, mask] = useState<ExportOptions["mode"]>("omit"),
    [password, pw] = useState(""),
    [scope, choose] = useState(selected.length ? "Selection" : "All"),
    [healthy, health] = useState(false),
    [reliability, setReliability] = useState(""),
    [groups, gs] = useState<string[]>([]),
    [countries, cs] = useState<string[]>([]),
    [types, ps] = useState<string[]>([]),
    [busy, setBusy] = useState("");

  const carried = useInventoryScope("export");
  const scopeUnavailable = carried.requested && !carried.scope;
  const filter = carried.scope?.filter ?? {
    ids: scope === "Selection" ? selected : undefined,
    status: healthy ? "Healthy" : undefined,
    reliability: reliability || undefined,
    groups: groups.length ? groups : undefined,
    countries: countries.length ? countries : undefined,
    protocols: types.length ? types : undefined,
  };

  const { data, current, error, pending } = useData<{
    count: number;
    countries: string[];
  }>("export-preview", { filter }, false, 0, !scopeUnavailable);

  const templateMismatch =
    mode !== "omit" && template !== "auth" && template !== "legacy";
  const overLimit = (current?.count ?? 0) > maxTransferRecords;
  const disabled =
    scopeUnavailable || !current?.count || overLimit || templateMismatch ||
    (mode === "include" && !password) || Boolean(busy);

  const sample = useMemo(
    () => exportSample({ format, template, mode }),
    [format, template, mode],
  );

  const release = async (copy: boolean) => {
    if (disabled) return;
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
        downloadFile(content, "proxies." + format, "application/octet-stream");
      }
    });
    setBusy("");
  };

  return (
    <Panel title="Export configuration" busy={pending && !!data}>
      {carried.requested ? (
        <div className="inset-panel">
          {carried.scope ? (
            <p>{t("Scope from Proxy Manager")}: <strong>{carried.scope.label}</strong></p>
          ) : (
            <ErrorBox error={t("This inventory scope has expired or belongs to another tab. Reopen it from Proxy Manager.")} />
          )}
          <div className="row">
            <Button onClick={() => go(1)}>{t("Return to Proxy Manager")}</Button>
            <Button onClick={() => go(8)}>{t("Use export filters")}</Button>
          </div>
        </div>
      ) : <>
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
      </>}

      <div className="fields">
        <Select
          label="File type"
          options={[...exportFormats]}
          translateOptions={false}
          value={format}
          set={(value) => fmt(value as ExportOptions["format"])}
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
          set={(value) => tpl(value as ExportOptions["template"])}
        />
        <Select
          label="Credentials"
          value={mode}
          options={["omit", "masked", "include"]}
          set={(v) => {
            mask(v as ExportOptions["mode"]);
            pw("");
            if (v !== "omit" && template !== "auth" && template !== "legacy") tpl("auth");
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

      {overLimit && (
        <div className="callout callout-warn" role="status">
          <AlertTriangle size={17} aria-hidden="true" />
          <span>{t("Filter to {n} proxies or fewer before exporting.", { n: maxTransferRecords.toLocaleString(sys.settings.language) })}</span>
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
            n: current?.count ?? (error ? "—" : "…"),
          })}
        </b>
        <div className="row">
          <Button
            busy={busy === "copy"}
            disabled={disabled}
            onClick={() => void release(true)}
          >
            {busy !== "copy" && <Copy size={16} aria-hidden="true" />}
            {t("Copy")}
          </Button>
          <Button
            variant="primary"
            busy={busy === "download"}
            disabled={disabled}
            onClick={() => void release(false)}
          >
            {busy !== "download" && <Download size={16} aria-hidden="true" />}
            {t("Download")}
          </Button>
        </div>
      </footer>
    </Panel>
  );
}
