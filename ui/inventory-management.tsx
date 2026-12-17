import { useEffect, useRef, useState } from "react";
import {
  api,
  Button,
  ErrorBox,
  groupOptions,
  message,
  Modal,
  Pager,
  Select,
  useApp,
  useData,
  type Data,
  type Item,
  type Page,
} from "./common";

type Scope = "all" | "filtered";
type ScopedModal = { filter: Data; hasFilter: boolean; close: () => void };
type CleanupMode = "archive_offline" | "disable_unreliable" | "delete_offline";
type ArchiveItem = {
  id: string;
  name: string;
  host: string;
  port: number;
  group: string | null;
  status: string;
  archived_at?: string;
};
type CleanupPreview = { id?: string; count: number; sample: ArchiveItem[] };

function ScopeSelect({
  scope,
  set,
}: {
  scope: Scope;
  set: (scope: Scope) => void;
}) {
  const { t } = useApp();
  return (
    <Select
      label="Scope"
      value={scope}
      options={[
        ["filtered", t("Current filtered view")],
        ["all", t("All proxies")],
      ]}
      set={(value) => set(value === "filtered" ? "filtered" : "all")}
    />
  );
}

function PreviewHeading({ text }: { text: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <h3 ref={heading} tabIndex={-1}>
      {text}
    </h3>
  );
}

function EndpointList({ items }: { items: ArchiveItem[] }) {
  const { t } = useApp();
  return (
    <ul className="inventory-review-list">
      {items.map((item) => (
        <li key={item.id}>
          <strong>{item.name}</strong>
          <small className="mono">
            {item.host}:{item.port}
          </small>
          <small>{item.group || t("Ungrouped")}</small>
        </li>
      ))}
    </ul>
  );
}

export function CleanupModal({ filter, hasFilter, close }: ScopedModal) {
  const { refresh, notify, t } = useApp();
  const [mode, setMode] = useState<CleanupMode>("archive_offline");
  const [scope, setScope] = useState<Scope>(hasFilter ? "filtered" : "all");
  const [preview, setPreview] = useState<CleanupPreview>();
  const [busy, setBusy] = useState(false);
  const [err, fail] = useState("");

  return (
    <Modal title="Clean up proxies" close={close}>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          fail("");
          try {
            if (!preview) {
              setPreview(
                await api<CleanupPreview>("cleanup", {
                  operation: "preview",
                  mode,
                  scope,
                  ...(scope === "filtered" ? { filter } : {}),
                }),
              );
            } else if (preview.id) {
              const result = await api<{ affected: number; skipped: number }>(
                "cleanup",
                {
                  operation: "execute",
                  id: preview.id,
                  confirm: preview.count,
                },
              );
              refresh();
              notify(
                t(
                  mode === "archive_offline"
                    ? "{n} proxies archived"
                    : "{n} unreliable proxies disabled",
                  { n: result.affected },
                ) +
                  (result.skipped
                    ? ` · ${t("{n} skipped because eligibility changed", { n: result.skipped })}`
                    : ""),
                result.affected ? "success" : "info",
              );
              close();
            }
          } catch (error) {
            setPreview(undefined);
            fail(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="inventory-form" disabled={busy}>
          <Select
            label="Cleanup action"
            value={mode}
            options={[
              ["archive_offline", t("Archive offline proxies")],
              ["disable_unreliable", t("Disable unreliable proxies")],
            ]}
            set={(value) => {
              setMode(
                value === "disable_unreliable" ? value : "archive_offline",
              );
              setPreview(undefined);
              fail("");
            }}
          />
          <p>
            {t(
              mode === "archive_offline"
                ? "Archive removes inactive endpoints from inventory and rotation. Their measurements are kept and you can restore them."
                : "Disable pauses checks and removes the matching proxies from rotation. You can enable them again.",
            )}
          </p>
          {hasFilter && (
            <ScopeSelect
              scope={scope}
              set={(value) => {
                setScope(value);
                setPreview(undefined);
                fail("");
              }}
            />
          )}
        </fieldset>
        {preview && (
          <div className="inset-panel">
            <PreviewHeading
              text={t("{n} matching proxies", { n: preview.count })}
            />
            {preview.count ? (
              <EndpointList items={preview.sample} />
            ) : (
              <p>{t("No matching proxies to clean up")}</p>
            )}
            {preview.count > preview.sample.length && (
              <p>
                {t("Showing {n} of {total} proxies", {
                  n: preview.sample.length,
                  total: preview.count,
                })}
              </p>
            )}
          </div>
        )}
        <ErrorBox error={err} />
        <footer>
          <Button onClick={close}>{t("Cancel")}</Button>
          {preview && !preview.id ? (
            <Button onClick={() => setPreview(undefined)}>
              {t("Review again")}
            </Button>
          ) : (
            <Button type="submit" variant="primary" busy={busy}>
              {preview
                ? t(
                    mode === "archive_offline"
                      ? preview.count === 1
                        ? "Archive 1 proxy"
                        : "Archive {n} proxies"
                      : preview.count === 1
                        ? "Disable 1 proxy"
                        : "Disable {n} proxies",
                    { n: preview.count },
                  )
                : t("Review cleanup")}
            </Button>
          )}
        </footer>
      </form>
    </Modal>
  );
}

export function ArchiveModal({ close }: { close: () => void }) {
  const { refresh, date, notify, t } = useApp();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState("");
  const [err, fail] = useState("");
  const [review, setReview] = useState<CleanupPreview>();
  const [target, setTarget] = useState<ArchiveItem>();
  const { data, current, error, initial } = useData<{
    items: ArchiveItem[];
    count: number;
    page: number;
    size: number;
  }>(
    "cleanup",
    { operation: "archived", page, search },
    false,
    search ? 180 : 0,
  );

  async function restore(item: ArchiveItem) {
    setBusy(item.id);
    fail("");
    try {
      const result = await api<{ affected: number }>("cleanup", {
        operation: "restore",
        ids: [item.id],
      });
      refresh();
      if (page && data?.items.length === 1) setPage(page - 1);
      notify(
        t("{n} proxies restored", { n: result.affected }),
        result.affected ? "success" : "info",
      );
    } catch (error) {
      fail(message(error));
    } finally {
      setBusy("");
    }
  }

  async function deleteArchived(item: ArchiveItem) {
    setBusy(item.id);
    fail("");
    try {
      if (!review) {
        const preview = await api<CleanupPreview>("cleanup", {
          operation: "preview",
          mode: "delete_offline",
          scope: "filtered",
          filter: { ids: [item.id] },
        });
        if (!preview.id) {
          refresh();
          notify(t("No matching proxies to clean up"), "info");
        } else {
          setTarget(item);
          setReview(preview);
        }
      } else if (review.id) {
        const result = await api<{ affected: number; skipped: number }>(
          "cleanup",
          {
            operation: "execute",
            id: review.id,
            confirm: review.count,
          },
        );
        setReview(undefined);
        setTarget(undefined);
        refresh();
        if (page && data?.items.length === 1) setPage(page - 1);
        notify(
          t("{n} archived proxies deleted", { n: result.affected }),
          result.affected ? "success" : "info",
        );
      }
    } catch (error) {
      setReview(undefined);
      setTarget(undefined);
      fail(message(error));
    } finally {
      setBusy("");
    }
  }

  return (
    <Modal title="Archived proxies" close={close}>
      {review && target ? (
        <div className="callout callout-danger">
          <div>
            <PreviewHeading
              text={t("Permanently delete {n} proxies", { n: review.count })}
            />
            <p>
              {t(
                "The endpoint and its measurement history will be permanently deleted.",
              )}
            </p>
            <EndpointList items={review.sample} />
            <div className="row">
              <Button
                disabled={!!busy}
                onClick={() => {
                  setReview(undefined);
                  setTarget(undefined);
                }}
              >
                {t("Cancel")}
              </Button>
              <Button
                variant="danger"
                busy={!!busy}
                onClick={() => void deleteArchived(target)}
              >
                {t(
                  review.count === 1 ? "Delete 1 proxy" : "Delete {n} proxies",
                  { n: review.count },
                )}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <label>
            {t("Search archived proxies")}
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </label>
          {initial && !error && <p role="status">{t("Loading archive…")}</p>}
          {current && !current.count && <p>{t("No archived proxies found")}</p>}
          {!!data?.items.length && (
            <ul className="inventory-review-list">
              {data.items.map((item) => (
                <li key={item.id}>
                  <strong>{item.name}</strong>
                  <small className="mono">
                    {item.host}:{item.port}
                  </small>
                  <small>
                    {t("Archived on {date}", { date: date(item.archived_at) })}
                  </small>
                  <div className="row">
                    <Button
                      disabled={!current || !!busy}
                      onClick={() => void restore(item)}
                    >
                      {t("Restore proxy")}
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={!current || !!busy}
                      onClick={() => void deleteArchived(item)}
                    >
                      {t("Review permanent deletion")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!!data?.count && (
            <Pager
              offset={page * data.size}
              size={data.size}
              count={data.count}
              set={(offset) => setPage(offset / data.size)}
            />
          )}
        </>
      )}
      <ErrorBox error={err || error} />
    </Modal>
  );
}

type PromotePreview = {
  token: string;
  total: number;
  moving: number;
  sources: { gid: string | null; name: string | null; count: number }[];
  profiles: {
    id: string;
    name: string;
    gid: string | null;
    primary_affected: boolean;
  }[];
  destination: { id: string | null; name: string } | null;
};

export function PromoteModal({ filter, hasFilter, close }: ScopedModal) {
  const { sys, refresh, notify, t } = useApp();
  const [target, setTarget] = useState("__new__");
  const [groupName, setGroupName] = useState("");
  const [scope, setScope] = useState<Scope>(hasFilter ? "filtered" : "all");
  const [preview, setPreview] = useState<PromotePreview>();
  const [busy, setBusy] = useState(false);
  const [err, fail] = useState("");

  function resetPreview() {
    setPreview(undefined);
    fail("");
  }

  return (
    <Modal title="Move verified proxies" close={close}>
      <p>
        {t(
          "This changes the primary group of matching proxies and can change existing rotation pools.",
        )}
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || (target === "__new__" && !groupName.trim())) return;
          setBusy(true);
          fail("");
          const payload = {
            ...(target === "__new__"
              ? { name: groupName.trim() }
              : { gid: target }),
            scope,
            ...(scope === "filtered" ? { filter } : {}),
          };
          try {
            if (!preview)
              setPreview(
                await api<PromotePreview>("promote", {
                  ...payload,
                  preview: true,
                }),
              );
            else if (preview.moving > 0) {
              const result = await api<{ name: string; moved: number }>(
                "promote",
                { ...payload, token: preview.token },
              );
              refresh();
              notify(
                t("{n} proxies moved to {name}", {
                  n: result.moved,
                  name: result.name,
                }),
                "success",
              );
              close();
            }
          } catch (error) {
            setPreview(undefined);
            fail(message(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="inventory-form" disabled={busy}>
          <Select
            label="Destination group"
            value={target}
            options={[
              ["__new__", t("Create new group")],
              ...groupOptions(sys.groups),
            ]}
            set={(value) => {
              setTarget(value);
              resetPreview();
            }}
          />
          {target === "__new__" && (
            <label>
              {t("New group name")}
              <input
                required
                value={groupName}
                onChange={(event) => {
                  setGroupName(event.target.value);
                  resetPreview();
                }}
              />
            </label>
          )}
          {hasFilter && (
            <ScopeSelect
              scope={scope}
              set={(value) => {
                setScope(value);
                resetPreview();
              }}
            />
          )}
        </fieldset>
        {preview && (
          <div className="inset-panel">
            <PreviewHeading
              text={t("{moving} of {total} verified proxies will move", {
                moving: preview.moving,
                total: preview.total,
              })}
            />
            {!!preview.sources.length && (
              <>
                <h4>{t("Source groups")}</h4>
                <ul>
                  {preview.sources.map((group) => (
                    <li key={group.gid || "ungrouped"}>
                      {group.name || t("Ungrouped")} ({group.count})
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!!preview.profiles.length && (
              <>
                <h4>{t("Affected rotation profiles")}</h4>
                <ul>
                  {preview.profiles.map((profile) => (
                    <li key={profile.id}>
                      {profile.name}
                      {profile.primary_affected &&
                        ` · ${t("Primary proxy is moving")}`}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        <ErrorBox error={err} />
        <footer>
          <Button onClick={close}>{t("Cancel")}</Button>
          {preview && !preview.moving ? (
            <Button onClick={resetPreview}>{t("Review again")}</Button>
          ) : (
            <Button
              variant="primary"
              type="submit"
              busy={busy}
              disabled={target === "__new__" && !groupName.trim()}
            >
              {preview
                ? t(
                    preview.moving === 1
                      ? "Move 1 verified proxy"
                      : "Move {n} verified proxies",
                    { n: preview.moving },
                  )
                : t("Review group move")}
            </Button>
          )}
        </footer>
      </form>
    </Modal>
  );
}

export function ReviewSelection({
  ids,
  visible,
  remove,
  onDelete,
  close,
}: {
  ids: string[];
  visible?: Set<string>;
  remove: (id: string) => void;
  onDelete: (ids: string[]) => Promise<boolean>;
  close: () => void;
}) {
  const { t } = useApp();
  const size = 25;
  const [offset, setOffset] = useState(0);
  const { data, current, error, initial } = useData<Page<Item>>(
    "inventory",
    { filter: { ids }, offset, size, sort: "name", asc: true },
    false,
    0,
    !!ids.length,
  );
  const count = current?.count;
  return (
    <Modal title="Review selected proxies" close={close}>
      {initial && <p role="status">{t("Loading selection…")}</p>}
      {count != null && count < ids.length && (
        <p>
          {t("{n} selected proxies are unavailable", { n: ids.length - count })}
        </p>
      )}
      {!!data?.items.length && (
        <ul className="inventory-review-list">
          {data.items.map((item) => (
            <li key={item.id}>
              <strong>{item.name}</strong>
              <small className="mono">
                {item.host}:{item.port}
              </small>
              {visible && !visible.has(item.id) && (
                <small>{t("Outside current page")}</small>
              )}
              <Button
                disabled={!current}
                variant="ghost"
                size="compact"
                aria-label={t("Remove {name} from selection", {
                  name: item.name,
                })}
                onClick={() => {
                  remove(item.id);
                  if (offset && data.items.length === 1)
                    setOffset(offset - size);
                }}
              >
                {t("Remove from selection")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ErrorBox error={error} />
      {!!data?.count && (
        <Pager offset={offset} size={size} count={data.count} set={setOffset} />
      )}
      <footer>
        <Button onClick={close}>{t("Close")}</Button>
        <Button
          variant="ghost"
          disabled={!count || count !== ids.length}
          onClick={async () => {
            if (await onDelete(ids)) close();
          }}
        >
          {t("Review deletion of {n} proxies", { n: ids.length })}
        </Button>
      </footer>
    </Modal>
  );
}
