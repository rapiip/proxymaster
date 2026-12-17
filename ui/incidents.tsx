import { useState } from "react";
import { api, Empty, ErrorBox, Status, useApp, useData } from "./common";

type Incident = {
  id: string;
  pid: string;
  name: string;
  opened_at: string;
  last_failure_at: string;
  recovered_at: string | null;
  acknowledged_at: string | null;
  snoozed_until: string | null;
  snoozed: boolean;
  last_error: string | null;
  failures: number;
  active: boolean;
};

export function IncidentInbox({ close }: { close: () => void }) {
  const { date, run, view, t } = useApp();
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState("");
  const { data, pending, error, current } = useData<{ items: Incident[] }>(
    "incidents", { operation: "list", closed }, true,
  );
  return (
    <>
      <div className="row">
        <button type="button" aria-pressed={!closed} onClick={() => setClosed(false)}>{t("Open incidents")}</button>
        <button type="button" aria-pressed={closed} onClick={() => setClosed(true)}>{t("Closed incidents")}</button>
      </div>
      <ErrorBox error={error} />
      {!pending && !error && !data?.items.length && <Empty>{t("No incidents in this view")}</Empty>}
      {current && data?.items.map((item) => (
        <article className="incident-item" key={item.id}>
          <div>
            <div className="row">
              <button type="button" className="link" onClick={() => { close(); view(item.pid); }}>{item.name}</button>
              <Status v={item.active ? "Failed" : item.recovered_at ? "Recovered" : "Closed"} />
            </div>
            <p>{t("{n} failures · first {first} · latest {last}", { n: item.failures, first: date(item.opened_at), last: date(item.last_failure_at) })}</p>
            {item.last_error && <p>{t(item.last_error)}</p>}
            {item.recovered_at && <small>{t("Recovered at {at}", { at: date(item.recovered_at) })}</small>}
            {item.acknowledged_at && <small>{t("Acknowledged at {at}", { at: date(item.acknowledged_at) })}</small>}
            {item.snoozed && <small>{t("Snoozed until {at}", { at: date(item.snoozed_until) })}</small>}
            {item.active && !item.acknowledged_at && (
              <div className="row action-gap">
                {([ ["acknowledge", "Acknowledge"], ["snooze", "Snooze for 1 hour"] ] as const).map(([operation, label]) => (
                  <button type="button" key={operation} disabled={busy === item.id} onClick={async () => {
                    setBusy(item.id);
                    await run(() => api("incidents", { operation, id: item.id }));
                    setBusy("");
                  }}>{t(label)}</button>
                ))}
              </div>
            )}
          </div>
        </article>
      ))}
    </>
  );
}
