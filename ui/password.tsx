import { useState } from "react";
import { Loader2 } from "lucide-react";
import { api, ErrorBox, PasswordField, message, useApp } from "./common";

export function PasswordForm() {
  const { t, sys } = useApp();
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const next = form.get("next");
        if (next !== form.get("repeat")) {
          fail(t("The new passwords do not match."));
          return;
        }
        setBusy(true);
        fail("");
        try {
          await api("password", { password: form.get("password"), next });
          window.dispatchEvent(new Event("signedout"));
        } catch (e) {
          fail(message(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p>
        {t(
          "Use 12–256 characters. Saving signs this account out on every device. Sign in again with the new password.",
        )}
      </p>
      <input hidden readOnly value={sys.user} autoComplete="username" />
      <PasswordField
        label={t("Current password")}
        name="password"
        required
        maxLength={256}
        autoComplete="current-password"
      />
      <PasswordField
        label={t("New password")}
        name="next"
        required
        minLength={12}
        maxLength={256}
        autoComplete="new-password"
      />
      <PasswordField
        label={t("Repeat new password")}
        name="repeat"
        required
        minLength={12}
        maxLength={256}
        autoComplete="new-password"
      />
      <ErrorBox error={error} />
      <footer>
        <button className="primary" disabled={busy}>
          {busy && <Loader2 size={15} className="spin" aria-hidden="true" />}
          {t("Save password")}
        </button>
      </footer>
    </form>
  );
}
