import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const port = Number(process.env.PROFILE_SYNC_TEST_PORT || 3219);
const target = process.env.PROFILE_SYNC_TEST_URL?.replace(/\/$/, "") || `http://127.0.0.1:${port}`;
const chromePath = process.env.CHROME_PATH || (process.platform === "win32" ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" : undefined);
let server;
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForServer() {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try { if ((await fetch(target)).status < 500) return; } catch {}
    await wait(400);
  }
  throw new Error(`Timed out waiting for ${target}`);
}

if (!process.env.PROFILE_SYNC_TEST_URL) {
  const nextBin = import.meta.resolve("next/dist/bin/next").replace(/^file:\/\//, "").replace(/^\/(.:\/)/, "$1");
  server = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: process.cwd(), env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" }, stdio: "ignore" });
  await waitForServer();
}

const comparison = {
  ok: true, confirmed: true, providerMode: "synthetic-staging", consentVersion: "negosyodepot-profile-sync-v1",
  purpose: "Use selected FLAME PH profile fields to complete the member's NegosyoDepot profile.", consent: null, lastRun: null,
  rows: [
    { name: "display_name", label: "Display name", reason: "Shows who people are connecting with.", sourceValue: "Synthetic Member", currentValue: null, proposedValue: "Synthetic Member", visibilities: ["private", "members", "public"], visibility: "private", expectedSyncedAt: null, readOnlySource: true },
    { name: "verified_email", label: "Verified email", reason: "Supports verified contact.", sourceValue: "member@example.invalid", currentValue: null, proposedValue: "member@example.invalid", visibilities: ["private"], visibility: "private", expectedSyncedAt: null, readOnlySource: true },
  ],
};

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    const page = await context.newPage();
    let writeCount = 0;
    await page.route("**/api/me", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, signedIn: true, member: { name: "Test Member" } }) }));
    await page.route("**/api/profile-sync", async route => {
      if (route.request().method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(comparison) });
      writeCount += 1;
      await wait(250);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, confirmed: true, status: "succeeded", changedFields: ["display_name"], conflicts: [] }) });
    });
    await page.goto(`${target}/#/profile-sync`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { level: 1, name: "Sync selected details from FLAME PH." }).waitFor();
    await page.getByRole("heading", { name: "Compare before syncing" }).waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow === 0, `${width}px: profile sync page has ${overflow}px horizontal document overflow`);
    assert(await page.getByText("FLAME PH-owned · read only").count() === 2, `${width}px: source ownership is unclear`);
    const submit = page.getByRole("button", { name: "Review and sync selected fields" });
    assert(await submit.isDisabled(), `${width}px: sync enabled before field selection and consent`);
    await page.locator('[data-sync-select="display_name"]').check();
    assert(await submit.isDisabled(), `${width}px: sync enabled before explicit consent`);
    await page.locator("[data-sync-consent]").check();
    assert(await submit.isEnabled(), `${width}px: valid consent did not enable sync`);
    await submit.click();
    assert(!(await page.getByText("Sync confirmed", { exact: true }).count()), `${width}px: success appeared before server confirmation`);
    await page.getByText("Sync confirmed", { exact: true }).waitFor();
    assert(writeCount === 1, `${width}px: expected one sync write, received ${writeCount}`);
    const violations = (await new AxeBuilder({ page }).analyze()).violations.filter(item => ["serious", "critical"].includes(item.impact));
    assert(!violations.length, `${width}px: accessibility violations: ${violations.map(item => item.id).join(", ")}`);
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.getByText("You are offline", { exact: true }).waitFor();
    await context.close();
  }

  const context = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: "block" });
  const page = await context.newPage();
  await page.route("**/api/profile-sync", route => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ ok: false, error: "sign_in_or_identity_link_required" }) }));
  await page.goto(`${target}/#/profile-sync`, { waitUntil: "domcontentloaded" });
  await page.getByText("Connect your signed-in identity", { exact: true }).waitFor();
  assert(!(await page.getByText("Sync confirmed", { exact: true }).count()), "Expired/missing authorization displayed success");
  await context.close();
  console.log("Profile sync UI passed: consent, comparison, confirmation timing, offline, authorization, accessibility, and responsive states.");
} finally {
  await browser.close();
  server?.kill();
}
