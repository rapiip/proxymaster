import assert from "node:assert/strict";
import type { Page, Route } from "playwright";

export async function verifyIntelligenceUi(page: Page) {
  await page
    .getByRole("link", { name: "IP Intelligence", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "IP Intelligence", level: 1 })
    .waitFor();
  const proxy = page.locator("select").filter({ has: page.locator("option").filter({ hasText: /^Test endpoint · / }) });
  const option = proxy.locator("option").filter({ hasText: /^Test endpoint · / });
  await option.waitFor({ state: "attached" });
  const proxyId = await option.getAttribute("value");
  assert.ok(proxyId);
  const now = new Date().toISOString();
  const older = new Date(Date.now() - 20 * 60_000).toISOString();
  const inventory = async (route: Route) => {
    const requested = route.request().postDataJSON()?.filter?.ids;
    if (!requested?.includes(proxyId)) return route.continue();
    return route.fulfill({
      json: {
        items: [
          {
            id: proxyId,
            enabled: true,
            tested: older,
            success: older,
            ip: "2001:db8::5",
            manual_geo: { country: "Expected" },
            observed_geo: { country: "Observed", source: "ipwho" },
            observed_geo_at: older,
          },
        ],
      },
    });
  };
  const direct = (route: Route) =>
    route.fulfill({ json: { ok: true, at: now, ip: "192.0.2.5" } });
  const test = (route: Route) =>
    route.fulfill({ json: { matched: 1, queued: 0, disabled: 0, pending: 1 } });
  await page.route("**/api/inventory", inventory);
  await page.route("**/api/direct", direct);
  await page.route("**/api/test", test);
  try {
    await proxy.selectOption(proxyId);
    await page.getByText("2001:db8::5", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Check server IP" }).click();
    await page.getByText(/Refresh both IPs to compare/).waitFor();
    assert.equal(
      await page.getByText("Different public IPs", { exact: true }).count(),
      0,
    );
    await page
      .getByText("Observed network information", { exact: true })
      .click();
    await page.getByText("Observed", { exact: true }).waitFor();
    await page
      .getByText("Configured network information", { exact: true })
      .click();
    await page.getByText("Expected", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Refresh both IPs" }).click();
    await page
      .getByText("An exit check is already pending", { exact: true })
      .waitFor();
    assert.equal(
      await page.getByText("Exit check requested", { exact: true }).count(),
      0,
    );
  } finally {
    await page.unroute("**/api/inventory", inventory);
    await page.unroute("**/api/direct", direct);
    await page.unroute("**/api/test", test);
  }
}
