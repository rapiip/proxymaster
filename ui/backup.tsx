import { useState } from "react";
import { AlertTriangle, Copy, Download, Loader2 } from "lucide-react";
import { api, useApp, Panel, Status, PasswordField } from "./common";

const recoveryCommands =
  "npm run backup -- ./manager.dump\nnpm run restore -- ./manager.dump";

type RestoreReview = {
  format: number;
  backup: { groups: number; proxies: number; profiles: number };
  current: { groups: number; proxies: number; profiles: number; pending: number };
};

export function Backups() {
  const { sys, date, run, copyText, t } = useApp(),
    [password, pw] = useState(""),
    [file, set] = useState<File>(),
    [review, setReview] = useState<{ content: string; impact: RestoreReview }>(),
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
          disabled={!password || !!busy}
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
            disabled={!!busy}
            onChange={(e) => {
              set(e.target.files?.[0]);
              setReview(undefined);
              type("");
            }}
          />
        </label>
        <div className="row action-gap">
          <button type="button" disabled={!file || !password || !!busy} onClick={async () => {
            if (!file) return;
            setBusy("verify");
            setReview(undefined);
            type("");
            await run(async () => {
              if (file.size > 8_000_000) throw Error(t("Choose a configuration backup up to 8 MB"));
              const content = await file.text();
              const impact = await api<RestoreReview>("restore-preview", { password, content });
              setReview({ impact, content });
            });
            setBusy("");
          }}>{t(busy === "verify" ? "Verifying backup…" : "Verify backup")}</button>
        </div>
        {review && (
          <div className="stack">
            <p role="status">{t("Backup format {n} verified", { n: review.impact.format })}</p>
            <div className="scroll"><table>
              <thead><tr><th scope="col">{t("Data")}</th><th scope="col">{t("Current")}</th><th scope="col">{t("In backup")}</th></tr></thead>
              <tbody>{([["groups", "Proxy Groups"], ["proxies", "Proxies"], ["profiles", "Rotation profiles"]] as const).map(([name, label]) => (
                <tr key={name}><th scope="row">{t(label)}</th><td>{review.impact.current[name]}</td><td>{review.impact.backup[name]}</td></tr>
              ))}</tbody>
            </table></div>
            {review.impact.current.pending > 0 && <p>{t("{n} jobs are still active. Pause monitoring, wait for or cancel the jobs, then verify again.", { n: review.impact.current.pending })}</p>}
          </div>
        )}
        <label>
          {t("Type RESTORE to confirm")}
          <input
            value={confirmText}
            onChange={(e) => type(e.target.value)}
            placeholder="RESTORE"
            disabled={!review || !!busy}
          />
        </label>
        <div className="row action-gap">
          <button
            type="button"
            className="danger-solid"
            disabled={
              !review || review.impact.current.pending > 0 || !password || confirmText !== "RESTORE" || !!busy
            }
            onClick={async () => {
              if (!review) return;
              setBusy("restore");
              await run(async () => {
                await api("restore", {
                  password,
                  confirm: confirmText,
                  content: review.content,
                });
                window.dispatchEvent(new Event("signedout"));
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
