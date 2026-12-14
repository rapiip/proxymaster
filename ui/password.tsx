import { useState } from "react";
import { api, ErrorBox, message, useApp } from "./common";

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
      <label>
        {t("Current password")}
        <input
          name="password"
          type="password"
          required
          maxLength={256}
          autoComplete="current-password"
        />
      </label>
      <label>
        {t("New password")}
        <input
          name="next"
          type="password"
          required
          minLength={12}
          maxLength={256}
          autoComplete="new-password"
        />
      </label>
      <label>
        {t("Repeat new password")}
        <input
          name="repeat"
          type="password"
          required
          minLength={12}
          maxLength={256}
          autoComplete="new-password"
        />
      </label>
      <ErrorBox error={error} />
      <footer>
        <button className="primary" disabled={busy}>
          {t("Save password")}
        </button>
      </footer>
    </form>
  );
}
