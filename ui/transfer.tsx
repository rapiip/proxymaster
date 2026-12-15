import { useState } from "react";
import { Clipboard, Download, Copy } from "lucide-react";
import {
  api,
  useApp,
  useData,
  Panel,
  Jobs,
  Select,
  Pager,
  ErrorBox,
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
  const { sys, run } = useApp(),
    [raw, set] = useState(""),
    [gid, group] = useState(""),
    [rows, preview] = useState<Preview[]>([]),
    [offset, move] = useState(0),
    [validated, mark] = useState("");
  const update = (v: string) => {
    set(v);
    preview([]);
    move(0);
    mark("");
  };
  const invalid = rows.filter((x) => x.error).length,
    duplicates = rows.filter((x) => x.duplicate).length,
    valid = rows.length - invalid - duplicates;
  return (
    <div className="stack">
      <Panel
        title="Import source"
        tools={
          <button
            onClick={() =>
              run(async () => update(await navigator.clipboard.readText()))
            }
          >
            <Clipboard size={16} />
            Paste clipboard
          </button>
        }
      >
        <p>
          Use TXT, CSV with host and port columns, JSON or JSONL. Edit the
          source below and preview again to correct a record. Credentials in
          this editor are visible until cleared.
        </p>
        <input
          type="file"
          aria-label="Upload records"
          accept=".txt,.csv,.json,.jsonl"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f)
              void run(async () => {
                if (f.size > 8000000) throw Error("Split files over 8 MB");
                update(await f.text());
              });
          }}
        />
        <label>
          Source records
          <textarea
            rows={8}
            spellCheck={false}
            autoComplete="off"
            placeholder={"host:port\nsocks5://username:password@host:port"}
            value={raw}
            onChange={(e) => update(e.target.value)}
          />
        </label>
        <Select
          label="Target group"
          value={gid}
          blank="Ungrouped"
          options={groupOptions(sys.groups)}
          set={group}
        />
        <div className="row">
          <button
            className="primary"
            disabled={!raw.trim()}
            onClick={() =>
              run(async () => {
                preview(await api<Preview[]>("preview", { raw }));
                mark(raw);
                move(0);
              })
            }
          >
            Validate and preview
          </button>
          <button onClick={() => update("")}>Clear</button>
        </div>
      </Panel>
      {!!rows.length && validated === raw && (
        <Panel title="Preview">
          <p>
            {rows.length} total · {valid} valid · {duplicates} duplicates ·{" "}
            {invalid} invalid · {invalid + duplicates} to skip
          </p>
          {rows.slice(offset, offset + 25).map((r) => (
            <article key={r.row}>
              <b>Record {r.row}</b>
              {r.address}
              <span className={r.error ? "danger" : ""}>
                {r.error || (r.duplicate ? "Duplicate" : "Ready")}
              </span>
            </article>
          ))}
          <Pager offset={offset} set={move} count={rows.length} />
          <button
            className="primary"
            disabled={!valid}
            onClick={() =>
              run(async () => {
                await api("import", { raw, gid: gid || null });
                update("");
              }, "Import queued")
            }
          >
            Import valid records
          </button>
        </Panel>
      )}
      <Jobs imports />
    </div>
  );
}
function Multi({
  label,
  options,
  value,
  set,
}: {
  label: string;
  options: Choice[];
  value: string[];
  set: (v: string[]) => void;
}) {
  return (
    <label>
      {label}
      <select
        multiple
        value={value}
        onChange={(e) => set([...e.target.selectedOptions].map((o) => o.value))}
      >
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
export function ExportView() {
  const { sys, selected, run, notify } = useApp(),
    [format, fmt] = useState("txt"),
    [template, tpl] = useState("url"),
    [mode, mask] = useState("omit"),
    [password, pw] = useState(""),
    [scope, choose] = useState(selected.length ? "Selection" : "All"),
    [healthy, health] = useState(false),
    [reliability, setReliability] = useState(""),
    [groups, gs] = useState<string[]>([]),
    [countries, cs] = useState<string[]>([]),
    [types, ps] = useState<string[]>([]);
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
    pending || !!error || !data?.count || (mode === "include" && !password);
  const release = (copy: boolean) =>
    run(async () => {
      if (
        mode === "include" &&
        !confirm(
          "Release plaintext proxy credentials to " +
            (copy ? "the system clipboard" : "a downloaded file") +
            "?",
        )
      )
        return;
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
        notify("Copied to clipboard");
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
  return (
    <Panel title="Export configuration">
      <div className="fields">
        <Select
          label={"Scope (" + selected.length + " selected in Proxy Manager)"}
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
          Healthy only
        </label>
        <Multi
          label="Groups"
          options={groupOptions(sys.groups)}
          value={groups}
          set={gs}
        />
        <Multi
          label="Countries"
          options={data?.countries?.filter(Boolean) || []}
          value={countries}
          set={cs}
        />
        <Multi label="Protocols" options={protocols} value={types} set={ps} />
        <Select
          label="File type"
          options={["txt", "csv", "json", "jsonl"]}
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
      <p>
        Leave lists empty to include all values. Hold Ctrl or Cmd to select
        multiple. Only credential templates can include usernames and passwords.
      </p>
      {mode === "include" && (
        <label>
          Administrator password
          <input
            autoComplete="current-password"
            type="password"
            value={password}
            onChange={(e) => pw(e.target.value)}
          />
        </label>
      )}
      <ErrorBox error={error} />
      <footer>
        <b>{pending ? "…" : data?.count} matching proxies</b>
        <div className="row">
          <button disabled={disabled} onClick={() => release(true)}>
            <Copy size={16} />
            Copy
          </button>
          <button
            className="primary"
            disabled={disabled}
            onClick={() => release(false)}
          >
            <Download size={16} />
            Download
          </button>
        </div>
      </footer>
    </Panel>
  );
}
