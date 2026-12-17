import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Page } from "playwright";

export async function verifyImportJobActions(page: Page) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download import issues" }).click();
  const report = await pending;
  assert.match(report.suggestedFilename(), /^import-.*-issues\.csv$/);
  const contents = await readFile((await report.path())!, "utf8");
  assert.match(contents, /"2","duplicate"/);
  assert.match(contents, /"3","invalid"/);
  assert.doesNotMatch(contents, /127\.0\.0\.1/);

  await page.getByRole("button", { name: "Check imported proxies" }).click();
  await page.waitForURL(/#tester\?run=[a-f\d-]+$/i);
  await page
    .getByRole("heading", { name: "Check run details", exact: true })
    .waitFor();
}

export async function verifyExportLimit(page: Page) {
  await page.route("**/api/export-preview", async (route) => {
    await route.fulfill({ json: { count: 50001, countries: [] } });
  });
  try {
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page
      .getByText("Filter to 50,000 proxies or fewer before exporting.")
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Download", exact: true })
        .isDisabled(),
      true,
    );
    assert.equal(
      await page
        .getByRole("button", { name: "Copy", exact: true })
        .isDisabled(),
      true,
    );
  } finally {
    await page.unroute("**/api/export-preview");
  }
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page
    .getByText("Filter to 50,000 proxies or fewer before exporting.")
    .waitFor({ state: "hidden" });
}
