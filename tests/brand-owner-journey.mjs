import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const port = Number(process.env.BRAND_OWNER_TEST_PORT || 3221);
const target = process.env.BRAND_OWNER_TEST_URL?.replace(/\/$/, "") || `http://127.0.0.1:${port}`;
const chromePath = process.env.CHROME_PATH || (process.platform === "win32" ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" : undefined);
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let server;

async function waitForServer() {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try { if ((await fetch(target)).status < 500) return; } catch {}
    await wait(400);
  }
  throw new Error(`Timed out waiting for ${target}`);
}

if (!process.env.BRAND_OWNER_TEST_URL) {
  const nextBin = import.meta.resolve("next/dist/bin/next").replace(/^file:\/\//, "").replace(/^\/(.:\/)/, "$1");
  server = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: process.cwd(), env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" }, stdio: "ignore" });
  await waitForServer();
}

const emptyDashboard = () => ({ proposals: [], reservations: [], shipments: [], receipts: [], fees: [], payments: [], paymentConfirmations: [], documents: [], messages: [], thresholds: [], handoffs: [] });
const fixture = status => ({
  ok: true,
  profile: [{ field_name: "display_name", field_value: "Synthetic Brand Owner", source_version: "flame-v3" }],
  organizations: [{ id: "6a111111-1111-4111-8111-111111111111", display_name: "Synthetic Brand", status: "active" }],
  applications: [],
  application: { id: "6b111111-1111-4111-8111-111111111111", organization_id: "6a111111-1111-4111-8111-111111111111", reference_number: "FBA-SYNTH-001", status },
  capability: { product_categories: [], required_services: [], current_service_areas: [] },
  areas: [], evidence: [], draft: { current_step: 1, draft_version: 1 },
  catalog: [], hubs: [], transactions: [], dashboard: emptyDashboard(),
  marketplaceManageUrl: "https://www.marketplaceph.com/", applicationComplete: false,
});

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    const page = await context.newPage();
    const data = fixture("draft");
    let saveCount = 0;
    await page.route("**/api/me", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, signedIn: true, member: { name: "Synthetic Owner" } }) }));
    await page.route("**/api/fulfillment/brand-owner", async route => {
      if (route.request().method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });
      const body = route.request().postDataJSON();
      if (body.action === "saveDraft") {
        saveCount += 1; await wait(150); data.draft.current_step = body.currentStep; data.draft.draft_version += 1;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, confirmed: true, savedAt: new Date().toISOString(), nextDraftVersion: data.draft.draft_version }) });
      }
      if (body.action === "submit") {
        if (body.confirmAccurate !== true) return route.fulfill({ status: 428, contentType: "application/json", body: JSON.stringify({ error: "submission_confirmation_required" }) });
        data.application.status = "submitted";
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, confirmed: true, referenceNumber: "FBA-SYNTH-001", status: "submitted" }) });
      }
      return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "unexpected_action" }) });
    });

    await page.goto(`${target}/#/fulfillmentbymsmes/brands`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { level: 1, name: "Reach more markets without duplicating your product catalog." }).waitFor();
    await page.getByRole("heading", { name: "Account and business" }).waitFor();
    assert(await page.getByText("Synthetic Brand Owner").count() === 1, `${width}px: authorized FLAME PH preview missing`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow === 0, `${width}px: brand journey has ${overflow}px document overflow`);
    const violations = (await new AxeBuilder({ page }).analyze()).violations.filter(item => ["serious", "critical"].includes(item.impact));
    assert(!violations.length, `${width}px: accessibility violations: ${violations.map(item => `${item.id} (${item.nodes.map(node => node.target.join(" ")).join("; ")})`).join(", ")}`);

    const next = page.getByRole("button", { name: "Save draft and continue" });
    await next.click();
    assert(!(await page.getByRole("heading", { name: "Target markets and distribution areas" }).count()), `${width}px: advanced before server confirmation`);
    await page.getByRole("heading", { name: "Target markets and distribution areas" }).waitFor();
    await page.getByRole("button", { name: "Add another area" }).click();
    assert(await page.locator("[data-area-row]").count() === 2, `${width}px: adding one area duplicated existing rows`);
    assert(saveCount === 1, `${width}px: expected one confirmed draft save`);

    await page.getByRole("button", { name: "Review & submit" }).click();
    await page.getByText("Submission is not approval.").waitFor();
    const submit = page.getByRole("button", { name: "Submit for review" });
    await submit.click();
    await page.getByText(/Submission stopped: Submission Confirmation Required/).waitFor();
    await page.locator("#brandSubmitConfirm").check();
    await submit.click();
    await page.getByText(/Submitted with reference/).waitFor();
    assert(!(await page.getByText(/^Approved$/).count()), `${width}px: submitted applicant was represented as approved`);
    await context.close();
  }

  const context = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: "block" });
  const page = await context.newPage();
  const approved = fixture("approved_for_pilot");
  approved.catalog = [{ id: "7a111111-1111-4111-8111-111111111111", source_listing_id: "marketplace-listing-1", title: "Synthetic Product", image_urls: ["data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="], catalog_version: 4, price_version: 7, marketplace_sku_links: [{ id: "7b111111-1111-4111-8111-111111111111", source_sku_id: "SKU-1", merchant_sku: "SYN-1", commercial_price_minor: 12500, inventory_version: 12 }] }];
  approved.hubs = [{ id: "7c111111-1111-4111-8111-111111111111", public_name: "Synthetic Approved Hub", psgc_code: "137404000" }];
  await page.route("**/api/me", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, signedIn: true }) }));
  await page.route("**/api/fulfillment/brand-owner", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(approved) }));
  await page.goto(`${target}/#/fulfillmentbymsmes/brands`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Select authorized SKUs for an approved hub proposal" }).waitFor();
  await page.getByText("Catalog v4 · Price v7").waitFor();
  await page.getByText("₱125 · Inventory v12").waitFor();
  assert(await page.getByRole("option", { name: /Synthetic Approved Hub/ }).count() === 1, "approved destination hub is missing");
  await context.close();

  console.log("Brand-owner UI passed: sync preview, confirmed draft progression, non-approval language, Marketplace snapshots, accessibility, and responsive states.");
} finally {
  await browser.close();
  server?.kill();
}
