import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const port = 3233,
  target = `http://127.0.0.1:${port}`,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  assert = (c, m) => {
    if (!c) throw new Error(m);
  };
const bin = import.meta
  .resolve("next/dist/bin/next")
  .replace(/^file:\/\//, "")
  .replace(/^\/(.:\/)/, "$1");
const server = spawn(
  process.execPath,
  [bin, "dev", "--hostname", "127.0.0.1", "--port", String(port)],
  {
    cwd: process.cwd(),
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
    stdio: "ignore",
  },
);
for (let i = 0; i < 150; i++) {
  try {
    if ((await fetch(target)).status < 500) break;
  } catch {}
  await wait(400);
}
const tx = "11111111-1111-4111-8111-111111111111",
  reqId = "22222222-2222-4222-8222-222222222222";
const base = {
  ok: true,
  designGate: { approved: true, missing: [] },
  applications: [
    {
      id: "33333333-3333-4333-8333-333333333333",
      role: "brand_owner",
      reference_number: "FBM-TEST",
    },
  ],
  preferences: null,
  marketplaceHandoff: { baseUrl: "https://www.marketplaceph.com/" },
  activityRule:
    "Material fulfillment activity must be logged in NegosyoDepot. Emergency, safety, legal, accessibility, and outage exceptions must be documented afterward when safe and lawful.",
  dashboard: {
    transactions: [
      {
        id: tx,
        reference_number: "NFT-TEST-001",
        status: "accepted",
        source_version: 1,
        requested_at: new Date().toISOString(),
      },
    ],
    serviceRequests: [
      {
        id: reqId,
        transaction_id: tx,
        service_types: ["storage", "packing"],
        coverage_areas: ["Quezon City"],
      },
    ],
    matches: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        service_request_id: reqId,
        matched_role: "hub_operator",
        score: 91,
        status: "quoted",
      },
    ],
    parties: [
      { transaction_id: tx, party_role: "brand_owner", organization_id: "o" },
    ],
    acceptances: [],
    products: [
      {
        transaction_id: tx,
        title_snapshot: "Synthetic Marketplace Product",
        source_sku_id: "SKU-SYN-1",
        catalog_version: 3,
        price_version: 2,
        inventory_version: 4,
        quantity: 12,
        price_snapshot_minor: 12500,
      },
    ],
    reservations: [],
    allocations: [],
    allocationZones: [],
    ledger: [
      {
        transaction_id: tx,
        event_type: "received",
        quantity_delta: 12,
        condition: "sellable",
        aggregate_version: 1,
      },
    ],
    receipts: [],
    thresholds: [],
    fees: [
      {
        transaction_id: tx,
        fee_category: "packing",
        total_amount_minor: 2500,
        status: "proposed",
        description_snapshot: "Synthetic packing fee",
      },
    ],
    shipments: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        transaction_id: tx,
        status: "in_transit",
        external_tracking_reference: "SAFE-TRACK",
      },
    ],
    shipmentLegs: [],
    handoffs: [
      {
        shipment_id: "55555555-5555-4555-8555-555555555555",
        handoff_type: "pickup",
        condition: "accepted",
        quantity: 12,
      },
    ],
    payments: [
      {
        id: "66666666-6666-4666-8666-666666666666",
        transaction_id: tx,
        payment_method: "bank_transfer",
        amount_minor: 2500,
        status: "declared",
        safe_reference: "••••1234",
      },
    ],
    paymentConfirmations: [],
    paymentAllocations: [],
    paymentHistory: [],
    documents: [
      {
        id: "77777777-7777-4777-8777-777777777777",
        transaction_id: tx,
        document_number: "NFD-TEST-001",
        current_version: 1,
        title: "Internal stock transfer",
        acknowledgement_label:
          "Internal acknowledgement — not an official receipt",
      },
    ],
    documentPayloads: [],
    documentAcknowledgements: [],
    messages: [
      {
        transaction_id: tx,
        message_category: "clarification",
        body: "Synthetic handling clarification",
      },
    ],
    disputes: [],
    reconciliations: [],
    notifications: [],
    conductReports: [],
  },
};
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
});
try {
  for (const width of [360, 1280]) {
    const context = await browser.newContext({
        viewport: { width, height: 950 },
        serviceWorkers: "block",
      }),
      page = await context.newPage();
    await page.route("**/api/me", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"enabled":true,"signedIn":true}',
      }),
    );
    await page.route(/\/api\/fulfillment\/transactions$/, (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(base),
      }),
    );
    await page.goto(`${target}/#/transactions`, {
      waitUntil: "domcontentloaded",
    });
    await page
      .getByRole("heading", {
        level: 1,
        name: "Manage fulfillment work with every material step on record.",
      })
      .waitFor();
    await page.getByText("Owner design gate approved").waitFor();
    await page.getByText("NFT-TEST-001").waitFor();
    assert(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth ===
          document.documentElement.clientWidth,
      ),
      `${width}px overflow`,
    );
    const violations = (
      await new AxeBuilder({ page }).analyze()
    ).violations.filter((v) => ["serious", "critical"].includes(v.impact));
    assert(
      !violations.length,
      `${width}px accessibility: ${violations.map((v) => v.id)}`,
    );
    await page.getByRole("button", { name: "Open transaction" }).click();
    await page.getByText("Synthetic Marketplace Product").waitFor();
    await page.getByRole("tab", { name: "Fees & payments" }).click();
    await page
      .getByText("NegosyoDepot did not process or hold these funds.")
      .waitFor();
    await page.getByRole("tab", { name: "Documents & messages" }).click();
    await page
      .getByText("Internal acknowledgement — not an official receipt")
      .waitFor();
    await page.getByText("Accepted operating rule").waitFor();
    await page.getByText("MarketplacePH handoffs").waitFor();
    await context.close();
  }
  const context = await browser.newContext({
      viewport: { width: 390, height: 900 },
      serviceWorkers: "block",
    }),
    page = await context.newPage();
  await page.route("**/api/me", (r) =>
    r.fulfill({ status: 200, body: '{"enabled":true,"signedIn":true}' }),
  );
  await page.route(/\/api\/fulfillment\/transactions$/, (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...base,
        designGate: { approved: false, missing: ["legal", "fees"] },
      }),
    }),
  );
  await page.goto(`${target}/#/transactions`);
  await page.getByText("Automation remains paused").waitFor();
  await page.getByRole("button", { name: "Open transaction" }).click();
  assert(
    await page
      .getByRole("button", { name: "Find approved matches" })
      .isDisabled(),
    "matching enabled before approval",
  );
  await context.close();
  console.log(
    "Transaction workspace responsive, accessible, boundary, and approval-gate tests passed.",
  );
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
