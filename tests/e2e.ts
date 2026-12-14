import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fixture } from "./fixture";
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
const browser = await chromium
  .launch({
    channel:
      process.env.BROWSER_CHANNEL ||
      (process.platform === "win32" ? "msedge" : undefined),
    headless: true,
  })
  .catch(async (e) => {
    web.kill();
    worker.kill();
    await f.close();
    throw e;
  });
try {
  for (let i = 0; i < 60; i++) {
    if ((await fetch(f.origin).catch(() => null))?.ok) break;
    await sleep(500);
  }
  const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
    }),
    errors: string[] = [];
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
  fs.mkdirSync(".local", { recursive: true });
  await page.goto(f.origin);
  await page.getByLabel("Username").fill("test");
  await page.getByLabel("Password", { exact: true }).fill(f.password);
  await button("Sign in").click();
  await page.getByText("Add your first proxy").waitFor();
  await page.screenshot({ path: ".local/desktop.png", fullPage: true });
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
  await page.getByLabel("Select Test endpoint").check();
  await button("Test").click();
  await nav("Proxy Tester");
  await page
    .getByText("DNS returned a restricted address", { exact: true })
    .first()
    .waitFor({ timeout: 45000 });
  await nav("Bulk Import");
  await page
    .getByLabel("Source records")
    .fill("127.0.0.1:8090\n127.0.0.1:8090\ninvalid");
  await button("Validate and preview").click();
  await page.getByText(/1 duplicates · 1 invalid/).waitFor();
  await button("Import valid records").click();
  await page.getByText(/Imported 1/).waitFor({ timeout: 45000 });
  await nav("Export Center");
  const download = page.waitForEvent("download");
  await button("Download").click();
  const file = await (await download).path();
  assert.equal(fs.readFileSync(file, "utf8"), "http://127.0.0.1:8080");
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
  await button("Switch theme").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: ".local/mobile.png", fullPage: true });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await button("Navigation").click();
  await nav("Proxy Manager");
  await button("Actions for Test endpoint").click();
  await button("Details").click();
  await dialog.getByText("Authenticated", { exact: true }).waitFor();
  assert.ok(!(await dialog.innerText()).includes("private-example"));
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
  console.log("Production browser flow passed on desktop and mobile widths");
} finally {
  await browser.close();
  web.kill();
  worker.kill();
  await sleep(600);
  await f.close();
}
