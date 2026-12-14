import { useState } from "react";
import { api, useApp, Panel, Status } from "./common";
export function Backups() {
  const { sys, date, run } = useApp(),
    [password, pw] = useState(""),
    [file, set] = useState<File>(),
    [confirm, type] = useState("");
  return (
    <Panel title="Database and backups">
      <Status v="Connected" />
      <p>PostgreSQL · Worker heartbeat {date(sys.heartbeat)}</p>
      <h3>Encrypted configuration</h3>
      <p>
        Includes proxies, credentials, groups, rotation profiles and settings.
        Keep the server master key separately. Use a full backup for accounts,
        activity and measurements.
      </p>
      <label>
        Administrator password for backup or restore
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => pw(e.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={!password}
        onClick={() =>
          run(async () => {
            const content = await api<string>("backup", { password }, true);
            pw("");
            const a = document.createElement("a");
            a.href = URL.createObjectURL(new Blob([content]));
            a.download = "manager.mpm";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 30000);
          })
        }
      >
        Download encrypted configuration
      </button>
      <details>
        <summary>Restore configuration</summary>
        <p className="danger">
          This replaces groups, proxies, rotations and settings, clears proxy
          measurements and jobs, pauses monitoring and signs everyone out. Back
          up first. Pause monitoring and drain the queue before restoring.
        </p>
        <input
          type="file"
          accept=".mpm"
          onChange={(e) => set(e.target.files?.[0])}
        />
        <label>
          Type RESTORE to confirm
          <input value={confirm} onChange={(e) => type(e.target.value)} />
        </label>
        <button
          type="button"
          className="danger"
          disabled={!file || !password || confirm !== "RESTORE"}
          onClick={() =>
            run(async () => {
              if (!file || file.size > 8000000)
                throw Error("Choose a configuration backup up to 8 MB");
              await api("restore", {
                password,
                confirm,
                content: await file.text(),
              });
              location.reload();
            })
          }
        >
          Replace configuration
        </button>
      </details>
      <h3>Full database recovery</h3>
      <p>
        Run these commands on the host. Restore creates a separate database for
        verification.
      </p>
      <pre>
        npm run backup -- ./manager.dump{"\n"}npm run restore -- ./manager.dump
      </pre>
    </Panel>
  );
}
