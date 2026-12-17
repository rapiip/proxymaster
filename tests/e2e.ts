import { chromium, firefox, webkit } from "playwright";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fixture } from "./fixture";
import { verifyInventoryUi, verifyInventoryManagement, verifySavedInventoryViews } from "./inventory-ui";
import { verifyIntelligenceUi } from "./intelligence-ui";
import { verifyExportLimit, verifyImportJobActions } from "./transfer-ui";
const f = await fixture();
const web = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    "34891",
  ],
  { windowsHide: true, stdio: "inherit" },
);
const worker = spawn(
  process.execPath,
  ["--import", "tsx", "scripts/worker.ts"],
  { windowsHide: true, stdio: "inherit" },
);
const engine = process.env.BROWSER_ENGINE === "firefox" ? firefox : process.env.BROWSER_ENGINE === "webkit" ? webkit : chromium;
const artifacts = process.env.E2E_ARTIFACTS || "test-results/proxymaster";
const browser = await engine
  .launch({
    channel:
      process.env.BROWSER_CHANNEL ||
      (engine === chromium && process.platform === "win32" ? "msedge" : undefined),
    headless: true,
  })
  .catch(async (e) => {
    web.kill();
    worker.kill();
    await f.close();
    throw e;
  });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
const page = await context.newPage();
await context.tracing.start({ screenshots: true, snapshots: true });
try {
  for (let i = 0; i < 60; i++) {
    const ready = await fetch(f.origin + "/api/health").catch(() => null);
    if (ready?.ok && (await ready.json()).workerOnline) break;
    if (i === 59) throw Error("Web and worker readiness timed out");
    await sleep(500);
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && r.status() !== 401)
      errors.push(r.status() + " " + r.url());
  });
  page.setDefaultTimeout(18000);
  const button = (name: string) =>
      page.getByRole("button", { name, exact: true }),
    nav = async (name: string) => {
      await page.getByRole("link", { name, exact: true }).click();
      await page
        .getByRole("heading", { name, exact: true, level: 1 })
        .waitFor();
    };
  fs.mkdirSync(artifacts, { recursive: true });
  await page.goto(f.origin);
  await page.getByLabel("Username").fill("test");
  await page.getByLabel("Password", { exact: true }).fill(f.password);
  await button("Sign in").click();
  await page.getByText("Add your first proxy").waitFor();
  await page.screenshot({ path: path.join(artifacts, "desktop.png"), fullPage: true });
  await nav("Proxy Groups");
  await page.getByLabel("Group name").fill("Lab");
  await page.route("**/api/system", (route) => route.abort());
  await button("Refresh").click();
  await page.getByText(/Displayed data may be outdated/).waitFor();
  assert.equal(await page.getByLabel("Group name").inputValue(), "Lab");
  await page.unroute("**/api/system");
  await button("Refresh").click();
  await page
    .getByText(/Displayed data may be outdated/)
    .waitFor({ state: "hidden" });
  await button("Create group").click();
  await page.getByRole("heading", { name: "Lab" }).waitFor();
  await nav("Proxy Manager");
  await button("Add proxy").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Test endpoint");
  await dialog.getByLabel("Hostname or IP").fill("127.0.0.1");
  await dialog.getByLabel("Port", { exact: true }).fill("8080");
  await dialog.getByLabel("Username").fill("fixture");
  await dialog.getByLabel("Password", { exact: true }).fill("private-example");
  await dialog.getByLabel("Primary group").selectOption({ label: "Lab" });
  await dialog.getByLabel("Schedule checks").uncheck();
  await button("Save proxy").click();
  await page.getByRole("checkbox", { name: "Select Test endpoint", exact: true }).check();
  await button("Test 1 selected").click();
  await nav("Proxy Tester");
  await page
    .getByText("DNS returned a restricted address", { exact: true })
    .first()
    .waitFor({ timeout: 45000 });
  await page.getByRole("link", { name: /^Run [a-f\d]{8}$/i }).first().click();
  await page.getByRole("heading", { name: "Check run details", exact: true }).waitFor();
  const earlierRun = new URL(page.url()).hash;
  await button("Retry failed checks").click();
  await page.waitForFunction((old) => location.hash !== old && location.hash.startsWith("#tester?run="), earlierRun);
  await button("Notifications").click();
  const inbox = page.getByRole("dialog", { name: "Notifications" });
  await inbox.getByRole("button", { name: "Test endpoint", exact: true }).waitFor();
  await inbox.getByRole("button", { name: "Acknowledge", exact: true }).click();
  await inbox.getByText(/Acknowledged at/).waitFor();
  await inbox.getByRole("button", { name: "Close", exact: true }).click();
  await verifyInventoryUi(page);
  console.log("Inventory filters, selection and mobile targets passed");
  await verifyIntelligenceUi(page);
  console.log("IP Intelligence freshness and pending feedback passed");
  await nav("Bulk Import");
  await page
    .getByLabel("Source records")
    .fill("127.0.0.1:8090\n127.0.0.1:8090\ninvalid");
  await button("Validate and preview").click();
  await page.getByText(/1 duplicates · 1 invalid/).waitFor();
  await button("Import valid records").click();
  await page.getByText(/Imported 1/).waitFor({ timeout: 45000 });
  await verifyImportJobActions(page);
  console.log("Import report and batch check run passed");
  await nav("Export Center");
  await verifyExportLimit(page);
  const download = page.waitForEvent("download");
  await button("Download").click();
  const file = await (await download).path();
  assert.equal(fs.readFileSync(file, "utf8"), "http://127.0.0.1:8080");
  await verifyInventoryManagement(page);
  await verifySavedInventoryViews(page);
  console.log("Cleanup, archive restore, group move and saved views passed");
  for (const n of [
    "IP Intelligence",
    "Monitoring",
    "Rotation Manager",
    "Activity Logs",
    "Settings",
  ])
    await nav(n);
  await nav("Overview");
  await page.getByText("Test endpoint", { exact: true }).first().waitFor();
  await button("Switch theme").click();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await nav("Settings");
  const backupPassword = page.getByLabel("Administrator password for backup or restore");
  await backupPassword.fill(f.password);
  const configDownload = page.waitForEvent("download");
  await button("Download encrypted configuration").click();
  const configFile = await (await configDownload).path();
  await backupPassword.fill(f.password);
  await page.getByText("Restore configuration", { exact: true }).click();
  await page.getByLabel("Configuration backup file (.mpm)").setInputFiles(configFile!);
  await button("Verify backup").click();
  await page.getByText("Backup format 1 verified", { exact: true }).waitFor();
  assert.ok(await button("Replace configuration").isDisabled());
  await backupPassword.fill("");
  await page.getByLabel("Application name").fill("ProxyMaster Test");
  await page.getByText("Unsaved changes").waitFor();
  await nav("Overview");
  await nav("Settings");
  assert.equal(await page.getByLabel("Application name").inputValue(), "ProxyMaster Test");
  await button("Save settings").click();
  await page.getByRole("status").filter({ hasText: "Settings saved" }).waitFor();
  assert.equal(await page.title(), "ProxyMaster Test");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await nav("Overview");
  await nav("Settings");
  await page.getByLabel("Language and locale").selectOption("id");
  await button("Save settings").click();
  await page.waitForFunction(() => document.documentElement.lang === "id");
  const localizedModules = ["Ringkasan", "Pengelola Proxy", "Grup Proxy", "Impor Massal", "Penguji Proxy", "Informasi IP", "Pemantauan", "Pengaturan Rotasi", "Pusat Ekspor", "Log Aktivitas", "Pengaturan"];
  for (const width of [390, 720]) {
    await page.setViewportSize({ width, height: 844 });
    for (const moduleName of localizedModules) {
      await button("Navigasi").click();
      await nav(moduleName);
      await page.locator(".route-loading").waitFor({ state: "hidden" });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${moduleName}, ${width}px`);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Navigasi").click();
  await nav("Pengelola Proxy");
  await page.getByRole("list", { name: "Inventaris" }).waitFor();
  const colors = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return { line: root.getPropertyValue("--line"), control: root.getPropertyValue("--control"), amber: root.getPropertyValue("--amber"), amberForeground: root.getPropertyValue("--amber-fill-fg") };
  });
  const luminance = (value: string) => {
    const hex = value.trim().replace("#", "");
    const rgb = (hex.length === 3 ? [...hex].map((letter) => letter + letter) : hex.match(/../g)!).map((pair) => parseInt(pair, 16) / 255);
    const [r, g, b] = rgb.map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return .2126 * r + .7152 * g + .0722 * b;
  };
  const ratio = (a: string, b: string) => {
    const values = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (values[1] + .05) / (values[0] + .05);
  };
  assert.ok(ratio(colors.line, colors.control) >= 3);
  assert.ok(ratio(colors.amber, colors.amberForeground) >= 4.5);
  if (await button("Tutup pesan").isVisible()) await button("Tutup pesan").click();
  await page.screenshot({ path: path.join(artifacts, "inventory-id-390-light.png") });
  await button("Navigasi").click();
  await nav("Pengaturan");
  await page.getByLabel("Bahasa dan format lokal").selectOption("en");
  await button("Simpan pengaturan").click();
  await page.waitForFunction(() => document.documentElement.lang === "en");
  console.log("Indonesian navigation and responsive layouts passed");
  await page.setViewportSize({ width: 1440, height: 960 });
  await nav("Overview");
  await button("Switch theme").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(artifacts, "mobile.png"), fullPage: true });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await button("Navigation").click();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Navigation");
  await button("Navigation").click();
  await nav("Proxy Tester");
  await page.getByRole("list", { name: "Measurement history", exact: true }).waitFor();
  assert.equal(await page.getByRole("table", { name: "Measurement history", exact: true }).count(), 0);
  await button("Navigation").click();
  await nav("Proxy Manager");
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Proxy Manager" && document.activeElement?.tagName === "H1");
  const beforeSkip = new URL(page.url()).hash;
  await page.getByRole("link", { name: "Skip to main content" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "main-content");
  assert.equal(new URL(page.url()).hash, beforeSkip);
  await page.setViewportSize({ width: 320, height: 720 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (await button("Dismiss message").isVisible()) await button("Dismiss message").click();
  await page.screenshot({ path: path.join(artifacts, "inventory-320.png") });
  await button("Actions for Test endpoint").click();
  await button("Details").click();
  await dialog.getByText("Authenticated", { exact: true }).waitFor();
  assert.ok(!(await dialog.innerText()).includes("private-example"));
  await dialog.getByRole("button", { name: "Copy endpoint", exact: true }).click();
  await dialog.getByRole("button", { name: "Dismiss message", exact: true }).click();
  await button("Close").click();
  await button("Account").click();
  await button("Change password").click();
  const next = randomUUID();
  await page.getByLabel("Current password").fill(f.password);
  await page.getByLabel("New password", { exact: true }).fill(next);
  await page.getByLabel("Repeat new password").fill(next);
  await button("Save password").click();
  await page.getByLabel("Username").fill("test");
  await page.getByLabel("Password", { exact: true }).fill(next);
  await button("Sign in").click();
  await button("Account").click();
  await button("Sign out").click();
  await button("Sign in").waitFor();
  assert.deepEqual(errors, []);
  await context.tracing.stop();
  console.log("Production browser flow passed on desktop and mobile widths");
} catch (error) {
  fs.mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: path.join(artifacts, "failure.png"), fullPage: true }).catch(() => {});
  await context.tracing.stop({ path: path.join(artifacts, "trace.zip") }).catch(() => {});
  throw error;
} finally {
  await browser.close();
  web.kill();
  worker.kill();
  await sleep(600);
  await f.close();
}
