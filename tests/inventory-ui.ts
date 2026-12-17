import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import type { Page, Route } from "playwright";

async function openInventory(page: Page) {
  await page.getByRole("link", { name: "Proxy Manager", exact: true }).click();
  await page
    .getByRole("heading", { name: "Proxy Manager", level: 1 })
    .waitFor();
}

export async function verifyInventoryUi(page: Page) {
  await openInventory(page);
  const filter = page.getByRole("searchbox", {
    name: "Filter proxies",
    exact: true,
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const row = page.getByRole("checkbox", {
    name: "Select Test endpoint",
    exact: true,
  });
  await row.waitFor();
  assert.ok(await row.isChecked());
  await button("Test 1 matches").waitFor();
  const query = "no results for the held request";
  const wait = Promise.withResolvers<void>();
  const hold = async (route: Route) => {
    if (route.request().postDataJSON()?.filter?.q === query) await wait.promise;
    await route.continue();
  };
  await page.route("**/api/inventory", hold);
  try {
    const pending = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/inventory") &&
        request.postDataJSON()?.filter?.q === query,
    );
    await filter.fill(query);
    await pending;
    assert.ok(await button("Test matching").isDisabled());
    assert.ok(await button("Test 1 selected").isDisabled());
    assert.ok(await row.isDisabled());
  } finally {
    wait.resolve();
    await page.unrouteAll({ behavior: "wait" });
  }
  await page
    .getByText("0 on this page · 1 elsewhere", { exact: true })
    .waitFor();
  await button("Review selection").click();
  const review = page.getByRole("dialog", { name: "Review selected proxies" });
  await review.getByText("Test endpoint", { exact: true }).waitFor();
  await review.getByText("Outside current page", { exact: true }).waitFor();
  await review
    .getByRole("button", { name: "Close", exact: true })
    .first()
    .click();
  await filter.fill("");
  await row.waitFor();

  const initial = page.viewportSize()!;
  try {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.getByRole("list", { name: "Inventory", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("table", { name: "Inventory", exact: true }).count(),
      0,
    );
    const target = await row.locator("..").boundingBox();
    assert.ok(target && target.width >= 44 && target.height >= 44);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  } finally {
    await page.setViewportSize(initial);
  }
}

export async function verifyInventoryManagement(page: Page) {
  const database = new pg.Client({
    connectionString: process.env.DATABASE_URL,
  });
  await database.connect();
  const verified = randomUUID(),
    offline = randomUUID(),
    elsewhere = randomUUID();
  try {
    await database.query(
      `insert into proxies(id,name,host,port,protocol,identity,gid,monitor,status,tested,success,failed)
      values ($1::uuid,'Browser verified fixture','browser-verified.invalid',18081,'http',($1::uuid)::text,(select id from groups where name='Lab'),false,'Healthy',now(),now(),null),
      ($2::uuid,'Browser offline fixture','browser-offline.invalid',18081,'http',($2::uuid)::text,null,false,'Offline',now(),null,now()),
      ($3::uuid,'Other offline fixture','other-offline.invalid',18081,'http',($3::uuid)::text,null,false,'Offline',now(),null,now())`,
      [verified, offline, elsewhere],
    );
    await database.query(
      "insert into tests(pid,ok,latency) select $1::uuid,true,35 from generate_series(1,5) union all select $2::uuid,false,null::integer",
      [verified, offline],
    );

    await openInventory(page);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const filter = page.getByRole("searchbox", {
      name: "Filter proxies",
      exact: true,
    });
    await filter.fill("Browser verified fixture");
    await button("Test 1 matches").waitFor();
    await button("Manage inventory").click();
    await button("Move verified proxies").click();
    const promote = page.getByRole("dialog", { name: "Move verified proxies" });
    await promote
      .getByLabel("New group name")
      .fill("Browser verified destination");
    await promote.getByRole("button", { name: "Review group move" }).click();
    await promote
      .getByRole("heading", { name: "1 of 1 verified proxies will move" })
      .waitFor();
    await promote.getByText("Lab (1)", { exact: true }).waitFor();
    await promote
      .getByRole("button", { name: "Move 1 verified proxy" })
      .click();
    await promote.waitFor({ state: "hidden" });
    assert.equal(
      (
        await database.query(
          "select g.name from proxies p join groups g on g.id=p.gid where p.id=$1",
          [verified],
        )
      ).rows[0].name,
      "Browser verified destination",
    );

    await filter.fill("Browser offline fixture");
    const row = page.getByRole("checkbox", {
      name: "Select Browser offline fixture",
      exact: true,
    });
    await row.waitFor();
    await button("Cleanup").click();
    const cleanup = page.getByRole("dialog", { name: "Clean up proxies" });
    await cleanup.getByRole("button", { name: "Review cleanup" }).click();
    await cleanup
      .getByRole("heading", { name: "1 matching proxies" })
      .waitFor();
    await cleanup
      .getByText("Browser offline fixture", { exact: true })
      .waitFor();
    await cleanup.getByRole("button", { name: "Archive 1 proxy" }).click();
    await cleanup.waitFor({ state: "hidden" });
    await row.waitFor({ state: "hidden" });
    assert.ok(
      (
        await database.query("select archived_at from proxies where id=$1", [
          offline,
        ])
      ).rows[0].archived_at,
    );
    assert.equal(
      (
        await database.query("select archived_at from proxies where id=$1", [
          elsewhere,
        ])
      ).rows[0].archived_at,
      null,
    );

    await button("Archived proxies").click();
    const archive = page.getByRole("dialog", { name: "Archived proxies" });
    await archive
      .getByText("Browser offline fixture", { exact: true })
      .waitFor();
    await archive.getByRole("button", { name: "Restore proxy" }).click();
    await archive
      .getByText("No archived proxies found", { exact: true })
      .waitFor();
    await archive.getByRole("button", { name: "Close", exact: true }).click();
    await row.waitFor();
    assert.equal(
      (
        await database.query(
          "select count(*)::int count from tests where pid=$1",
          [offline],
        )
      ).rows[0].count,
      1,
    );
    await filter.fill("");
  } finally {
    await database.end();
  }
}

export async function verifySavedInventoryViews(page: Page) {
  await openInventory(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const search = page.getByRole("searchbox", { name: "Filter proxies", exact: true });
  const name = "Saved morning scope";
  const manage = async () => {
    const toggle = button("Manage inventory");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  };
  await search.fill("Test endpoint");
  await button("Test 1 matches").waitFor();
  await manage();
  await button("Saved views").click();
  const views = page.getByRole("dialog", { name: "Saved views" });
  await views.getByLabel("New view name").fill(name);
  await views.getByRole("button", { name: "Save current view" }).click();
  await views.getByRole("button", { name: "Close", exact: true }).click();
  await search.fill("");
  await button("Saved views").click();
  await views.getByLabel("Saved view").selectOption({ label: name });
  await views.getByRole("button", { name: "Apply view" }).click();
  await views.waitFor({ state: "hidden" });
  assert.equal(await search.inputValue(), "Test endpoint");
  await button("Test 1 matches").waitFor();
  await manage();

  const history = page.waitForRequest((request) => request.url().endsWith("/api/history") &&
    request.postDataJSON()?.filter?.q === "Test endpoint");
  await button("Open matches in Tester").click();
  await history;
  await page.getByText(name, { exact: true }).waitFor();
  await button("Test 1 matches").waitFor();
  assert.match(new URL(page.url()).hash, /^#tester\?scope=[\da-f-]+$/i);
  assert.equal(await button("Test all enabled").count(), 0);
  await button("Return to Proxy Manager").click();
  await search.waitFor();
  await button("Test 1 matches").waitFor();
  await manage();
  await button("Open matches in Export").click();
  await page.getByText("1 matching proxies", { exact: true }).waitFor();
  assert.match(new URL(page.url()).hash, /^#export\?scope=[\da-f-]+$/i);

  await page.evaluate((hash) => { window.location.hash = hash; }, `#export?scope=${randomUUID()}`);
  await page.getByText("This inventory scope has expired or belongs to another tab. Reopen it from Proxy Manager.").waitFor();
  assert.ok(await button("Download").isDisabled());

  await page.evaluate(() => { window.location.hash = "#proxies?view=1&protocol=socks5&q=private&sort=name&dir=asc&rows=25&hide="; });
  await search.waitFor();
  await page.getByRole("button", { name: "Protocol: socks5", exact: true }).waitFor();
  assert.equal(await search.inputValue(), "");
}
