import { useState } from "react";
import { AlertTriangle, Copy, Download, Loader2 } from "lucide-react";
import { api, useApp, Panel, Status, PasswordField } from "./common";

const recoveryCommands =
  "npm run backup -- ./manager.dump\nnpm run restore -- ./manager.dump";

export function Backups() {
  const { sys, date, run, copyText, t } = useApp(),
    [password, pw] = useState(""),
    [file, set] = useState<File>(),
    [confirmText, type] = useState(""),
    [busy, setBusy] = useState("");

  return (
    <Panel title="Database and backups">
      <div className="row backup-status">
        <Status v="Connected" />
        <small>
          {t("PostgreSQL · Worker heartbeat {at}", { at: date(sys.heartbeat) })}
        </small>
      </div>
      <h3>{t("Encrypted configuration")}</h3>
      <p>
        {t(
          "Includes proxies, credentials, groups, rotation profiles and settings. Keep the server master key separately. Use a full backup for accounts, activity and measurements.",
        )}
      </p>
      <PasswordField
        label={t("Administrator password for backup or restore")}
        value={password}
        onChange={pw}
        autoComplete="current-password"
      />
      <div className="row action-gap">
        <button
          type="button"
          disabled={!password || busy === "download"}
          onClick={async () => {
            setBusy("download");
            await run(async () => {
              const content = await api<string>("backup", { password }, true);
              pw("");
              const a = document.createElement("a");
              a.href = URL.createObjectURL(new Blob([content]));
              a.download = "manager.mpm";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 30000);
            });
            setBusy("");
          }}
        >
          {busy === "download" ? (
            <Loader2 size={15} className="spin" aria-hidden="true" />
          ) : (
            <Download size={15} aria-hidden="true" />
          )}
          {t(
            busy === "download"
              ? "Downloading…"
              : "Download encrypted configuration",
          )}
        </button>
      </div>

      <details>
        <summary>{t("Restore configuration")}</summary>
        <div className="callout callout-danger">
          <AlertTriangle size={18} aria-hidden="true" />
          <p>
            {t(
              "This replaces groups, proxies, rotations and settings, clears proxy measurements and jobs, pauses monitoring and signs everyone out. Back up first. Pause monitoring and drain the queue before restoring.",
            )}
          </p>
        </div>
        <label>
          {t("Configuration backup file (.mpm)")}
          <input
            type="file"
            aria-label={t("Configuration backup file (.mpm)")}
            accept=".mpm"
            onChange={(e) => set(e.target.files?.[0])}
          />
        </label>
        <label>
          {t("Type RESTORE to confirm")}
          <input
            value={confirmText}
            onChange={(e) => type(e.target.value)}
            placeholder="RESTORE"
          />
        </label>
        <div className="row action-gap">
          <button
            type="button"
            className="danger"
            disabled={
              !file || !password || confirmText !== "RESTORE" || busy === "restore"
            }
            onClick={async () => {
              setBusy("restore");
              await run(async () => {
                if (!file || file.size > 8000000)
                  throw Error(t("Choose a configuration backup up to 8 MB"));
                await api("restore", {
                  password,
                  confirm: confirmText,
                  content: await file.text(),
                });
                location.reload();
              });
              setBusy("");
            }}
          >
            {busy === "restore" && (
              <Loader2 size={15} className="spin" aria-hidden="true" />
            )}
            {t(busy === "restore" ? "Restoring…" : "Replace configuration")}
          </button>
        </div>
      </details>

      <h3>{t("Full database recovery")}</h3>
      <p>
        {t(
          "Run these commands on the host. Restore creates a separate database for verification.",
        )}
      </p>
      <div className="code-block">
        <pre>{recoveryCommands}</pre>
        <button
          type="button"
          className="copy-code-btn"
          aria-label={t("Copy commands")}
          onClick={() => void copyText(recoveryCommands)}
        >
          <Copy size={14} aria-hidden="true" />
          {t("Copy")}
        </button>
      </div>
    </Panel>
  );
}
