import { useState } from "react";
import { api, Empty, ErrorBox, Panel, Status, useApp, useData } from "./common";

export type StartedRun = { id: string | null; matched: number; queued: number; disabled: number; pending: number };
type Run = StartedRun & {
  id: string;
  created: string;
  waiting: number;
  running: number;
  passed: number;
  failed: number;
  skipped: number;
  removed: number;
  oldest: string | null;
};
type Result = { id: string; pid: string | null; name: string | null; state: string; ok: "true" | "false" | null; error?: string };

export function CheckRuns() {
  const { checkRunId, openCheckRun, relativeDate, date, t, view, run, notify } = useApp();
  const [retrying, retry] = useState(false);
  const { data, current, pending, error } = useData<{ runs?: Run[]; run?: Run; results?: Result[] }>(
    "check-runs", checkRunId ? { id: checkRunId } : {}, true,
  );
  const runs = data?.run ? [data.run] : data?.runs ?? [];
  return (
    <Panel title={checkRunId ? "Check run details" : "Recent check runs"} busy={pending && !!data}>
      <ErrorBox error={error} />
      {checkRunId && <p><a href="#tester">{t("Back to all check runs")}</a></p>}
      {!runs.length && !pending && !error && <Empty>{t("Run a check to see its progress here.")}</Empty>}
      {runs.map((item) => {
        const active = item.waiting + item.running;
        const completed = item.queued - active;
        return (
          <article className="check-run" key={item.id}>
            <div>
              {checkRunId ? <b>{t("Run {id}", { id: item.id.slice(0, 8) })}</b> : (
                <a href={`#tester?run=${item.id}`}>{t("Run {id}", { id: item.id.slice(0, 8) })}</a>
              )}
              <small>{date(item.created)}</small>
              <p>{t("{done}/{queued} finished · {pass} passed · {fail} failed", { done: completed, queued: item.queued, pass: item.passed, fail: item.failed })}</p>
              {active > 0 && <p>{t("{queue} waiting · {running} running · oldest {time}", { queue: item.waiting, running: item.running, time: relativeDate(item.oldest) })}</p>}
              {(item.disabled + item.pending + item.skipped + item.removed) > 0 && (
                <p>{t("{disabled} disabled · {pending} already queued · {skipped} skipped or unavailable", { disabled: item.disabled, pending: item.pending, skipped: item.skipped + item.removed })}</p>
              )}
            </div>
            {checkRunId && !!item.failed && !active && (
              <button type="button" className="primary" disabled={retrying || !current} onClick={async () => {
                retry(true);
                await run(async () => {
                  const next = await api<StartedRun>("test", { retryOf: item.id });
                  if (next.id) openCheckRun(next.id);
                  else notify(t("No matching failed checks remain"), "info");
                });
                retry(false);
              }}>{t(retrying ? "Queuing checks…" : "Retry failed checks")}</button>
            )}
          </article>
        );
      })}
      {!!data?.results?.length && (
        <ul className="check-run-results">
          {data.results.map((result) => (
            <li key={result.id}>
              <div className="row">
                {result.pid && <button type="button" className="link" onClick={() => view(result.pid!)}>{result.name ?? result.pid.slice(0, 8)}</button>}
                <Status v={result.ok === "false" ? "Failed" : result.ok === "true" ? "Passed" : result.state} />
              </div>
              {result.error && <small>{t(result.error)}</small>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
