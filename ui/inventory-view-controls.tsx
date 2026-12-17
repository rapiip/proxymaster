import { useState, useSyncExternalStore } from "react";
import { Button, ErrorBox, Modal, Select, useApp } from "./common";
import {
  inventoryScopeFromHash,
  inventoryShareHash,
  loadSavedInventoryViews,
  storeSavedInventoryViews,
  type InventoryView,
  type SavedView,
} from "./inventory-view";

const subscribe = (callback: () => void) => {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
};

export function useRouteHash() {
  return useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
}

export function useInventoryScope(destination: "tester" | "export") {
  const { sys } = useApp();
  const hash = useRouteHash();
  if (typeof window === "undefined") return { requested: false };
  try {
    return inventoryScopeFromHash(
      hash,
      window.sessionStorage,
      sys.user,
      destination,
    );
  } catch {
    return {
      requested:
        hash.startsWith(`#${destination}?`) &&
        new URLSearchParams(hash.split("?")[1]).has("scope"),
    };
  }
}

export function SavedInventoryViews({
  view,
  apply,
  close,
}: {
  view: InventoryView;
  apply: (view: SavedView) => void;
  close: () => void;
}) {
  const { sys, copyText, t } = useApp();
  const [saved, setSaved] = useState<SavedView[]>(() => {
    try {
      return loadSavedInventoryViews(window.localStorage, sys.user);
    } catch {
      return [];
    }
  });
  const [active, setActive] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const picked = saved.find((entry) => entry.id === active);

  const store = (views: SavedView[]) => {
    try {
      storeSavedInventoryViews(window.localStorage, sys.user, views);
      setSaved(views);
      setError("");
      return true;
    } catch {
      setError(t("Saved views are unavailable in this browser."));
      return false;
    }
  };

  return (
    <Modal title="Saved views" close={close}>
      <div className="stack">
        <div>
          <Select
            label="Saved view"
            value={active}
            blank="Choose a view"
            set={setActive}
            options={saved.map((entry) => [entry.id, entry.name])}
            translateOptions={false}
          />
          <div className="row">
            <Button disabled={!picked} onClick={() => picked && apply(picked)}>
              {t("Apply view")}
            </Button>
            <Button
              disabled={!picked}
              onClick={() =>
                picked &&
                store(
                  saved.map((entry) =>
                    entry.id === picked.id ? { ...entry, view } : entry,
                  ),
                )
              }
            >
              {t("Update view")}
            </Button>
            <Button
              disabled={!picked}
              onClick={() =>
                picked &&
                store(saved.filter((entry) => entry.id !== picked.id)) &&
                setActive("")
              }
            >
              {t("Remove view")}
            </Button>
          </div>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = name.trim();
            if (!trimmed || saved.length >= 40) return;
            if (
              saved.some(
                (item) => item.name.toLowerCase() === trimmed.toLowerCase(),
              )
            ) {
              setError(t("A view with this name already exists."));
              return;
            }
            if (!crypto.randomUUID) {
              setError(t("Saved views are unavailable in this browser."));
              return;
            }
            const id = crypto.randomUUID();
            if (store([...saved, { id, name: trimmed, view }])) {
              setActive(id);
              setName("");
            }
          }}
        >
          <label>
            {t("New view name")}
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={70}
              required
            />
          </label>
          <Button
            variant="primary"
            type="submit"
            disabled={!name.trim() || saved.length >= 40}
          >
            {t("Save current view")}
          </Button>
        </form>
        <ErrorBox error={error} />
        <div>
          <p>
            {t(
              "Saved views stay in this browser. A shared link includes supported filters, sorting and columns. Search text, country, provider and selections stay private.",
            )}
          </p>
          <Button
            onClick={() => {
              const url = new URL(window.location.href);
              url.search = "";
              url.hash = inventoryShareHash(view);
              void copyText(url.toString(), t("Inventory view link copied"));
            }}
          >
            {t("Copy view link")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
