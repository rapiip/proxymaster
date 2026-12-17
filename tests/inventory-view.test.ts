import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  inventoryScopeFromHash,
  inventoryScopeHash,
  inventoryShareHash,
  inventoryViewFromHash,
  invalidInventoryShare,
  loadSavedInventoryViews,
  storeSavedInventoryViews,
  type InventoryView,
} from "../ui/inventory-view";

const storage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
};

const view: InventoryView = {
  filters: {
    reliability: "Verified",
    minChecks: "4",
    country: "private-country",
    provider: "private-provider",
  },
  search: "secret-term",
  sort: "tested",
  asc: true,
  hidden: { protocol: true },
  size: 50,
};

test("share links round-trip safe view fields and drop free text and row selections", () => {
  const hash = inventoryShareHash(view);
  assert.doesNotMatch(hash, /secret|private|country=|provider=/);
  assert.deepEqual(
    inventoryViewFromHash(
      hash + "&q=forged&status=forged&ids=xxx&to=2027-02-31",
    ),
    {
      ...view,
      filters: { reliability: "Verified", minChecks: "4" },
      search: "",
    },
  );
  assert.equal(inventoryViewFromHash("#proxies"), undefined);
  assert.deepEqual(inventoryViewFromHash("#proxies?view=1&hide=")?.hidden, {});
  assert.equal(invalidInventoryShare(hash + "&status=forged"), true);
  assert.equal(invalidInventoryShare(hash + "&to=2027-02-31"), true);
  assert.equal(invalidInventoryShare(hash + "&q=private"), false);
});

test("browser-local saved views retain private filters for the same account only", () => {
  const browser = storage();
  const saved = { id: randomUUID(), name: "Morning checks", view };
  storeSavedInventoryViews(browser, "alice", [saved]);
  assert.deepEqual(loadSavedInventoryViews(browser, "alice"), [saved]);
  assert.deepEqual(loadSavedInventoryViews(browser, "bob"), []);
});

test("opaque scoped links preserve exact filters and reject missing, expired or foreign storage", () => {
  const browser = storage();
  const exact = {
    mode: "matches" as const,
    label: "Matches",
    filter: { ...view.filters, q: view.search },
  };
  const link = inventoryScopeHash(browser, "alice", "tester", exact);
  assert.doesNotMatch(link, /secret|private/);
  assert.deepEqual(inventoryScopeFromHash(link, browser, "alice", "tester"), {
    requested: true,
    scope: exact,
  });
  assert.deepEqual(inventoryScopeFromHash(link, browser, "bob", "tester"), {
    requested: true,
  });
  assert.deepEqual(inventoryScopeFromHash(link, storage(), "alice", "tester"), {
    requested: true,
  });
  assert.deepEqual(
    inventoryScopeFromHash(
      link.replace("tester", "export"),
      browser,
      "alice",
      "export",
    ),
    { requested: true },
  );
  const key = "proxymaster:inventory-scope:tester";
  browser.setItem(
    key,
    JSON.stringify({
      ...JSON.parse(browser.getItem(key)!),
      expires: Date.now() - 1,
    }),
  );
  assert.deepEqual(inventoryScopeFromHash(link, browser, "alice", "tester"), {
    requested: true,
  });
  const selection = {
    mode: "selection" as const,
    label: "Selection",
    filter: { ids: [randomUUID()] },
  };
  const selectedLink = inventoryScopeHash(
    browser,
    "alice",
    "export",
    selection,
  );
  assert.deepEqual(
    inventoryScopeFromHash(selectedLink, browser, "alice", "export"),
    { requested: true, scope: selection },
  );
});
