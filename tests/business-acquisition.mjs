import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const port = 3229,
  target = `http://127.0.0.1:${port}`,
  chromePath =
    process.env.CHROME_PATH ||
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  assert = (c, m) => {
    if (!c) throw new Error(m);
  };
const bin = import.meta
    .resolve("next/dist/bin/next")
    .replace(/^file:\/\//, "")
    .replace(/^\/(.:\/)/, "$1"),
  server = spawn(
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
const sale = {
    listing_id: "a1111111-1111-4111-8111-111111111111",
    listing_type: "operating_business_sale",
    title: "Reviewed Neighborhood Bakery",
    summary:
      "An operating neighborhood bakery offered for structured buyer review.",
    industry: "Food",
    location_level: "city_municipality",
    location_name: "Quezon City",
    reason_category: "retirement",
    assets_inclusions: ["equipment", "operating_processes"],
    obligations_disclosure:
      "Lease and supplier obligations subject to controlled review",
    asking_structure: "range",
    asking_min_minor: 20000000,
    asking_max_minor: 30000000,
    transition_support: "Four-week operational handover",
    due_diligence_status: "seller_records_organized",
    authority_verification_status: "reviewed",
    verification_disclosure: "Authority evidence reviewed; no guarantee.",
  },
  pasalo = {
    ...sale,
    listing_id: "a2222222-2222-4222-8222-222222222222",
    listing_type: "pasalo_business_assumption",
    title: "Reviewed Retail Pasalo",
    location_name: "Cavite",
    asking_structure: "assumption_plus_cash",
  };
const privateData = {
  ok: true,
  organizations: [],
  listings: [
    {
      id: "b1111111-1111-4111-8111-111111111111",
      owner_user_id: "u",
      listing_type: "operating_business_sale",
      title: "Private Bakery Draft",
      summary: "A private structured draft for moderation testing.",
      industry: "Food",
      seller_authority_category: "owner",
      location_level: "city_municipality",
      location_name: "Quezon City",
      reason_category: "retirement",
      assets_inclusions: ["equipment"],
      asking_structure: "negotiable_asking",
      due_diligence_status: "seller_records_organized",
      status: "draft",
      moderation_status: "not_reviewed",
    },
  ],
  sellerInquiries: [],
  buyerInquiries: [],
  reviewQueue: [],
  reviewDetail: null,
  documentSharing: { enabled: false },
};
const browser = await chromium.launch({
  executablePath: chromePath,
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
    await page.route(/\/api\/business-acquisitions\/public$/, (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, listings: [sale, pasalo] }),
      }),
    );
    await page.route(/\/api\/business-acquisitions$/, async (r) => {
      if (r.request().method() === "GET")
        return r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(privateData),
        });
      const b = r.request().postDataJSON();
      if (b.action === "saveDraft")
        return r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            confirmed: true,
            listing: privateData.listings[0],
          }),
        });
      if (b.action === "submit") {
        if (!b.confirmAccurate || !b.confirmNoSensitiveData)
          return r.fulfill({
            status: 428,
            contentType: "application/json",
            body: '{"error":"submission_confirmation_required"}',
          });
        return r.fulfill({
          status: 200,
          contentType: "application/json",
          body: '{"ok":true,"confirmed":true,"status":"submitted"}',
        });
      }
      if (b.action === "inquire")
        return r.fulfill({
          status: 201,
          contentType: "application/json",
          body: '{"ok":true,"confirmed":true,"inquiry":{"public_reference":"BAI-SAFE123"}}',
        });
      if (b.action === "report")
        return r.fulfill({
          status: 201,
          contentType: "application/json",
          body: '{"ok":true,"confirmed":true,"report":{"status":"open"}}',
        });
      return r.fulfill({ status: 400, body: "{}" });
    });
    await page.goto(`${target}/#/buy-business`, {
      waitUntil: "domcontentloaded",
    });
    await page
      .getByRole("heading", {
        level: 1,
        name: "Buy a business with informed due diligence.",
      })
      .waitFor();
    await page.getByText("Reviewed Neighborhood Bakery").waitFor();
    assert(
      !(await page
        .getByText(
          /bank statement|employee name|password|government id number/i,
        )
        .count()),
      "sensitive content exposed",
    );
    assert(
      (await page.getByText(/No guarantee:/).count()) === 1,
      "no-guarantee notice missing",
    );
    assert(
      (await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      )) === 0,
      `${width}px overflow`,
    );
    const violations = (
      await new AxeBuilder({ page }).analyze()
    ).violations.filter((v) => ["serious", "critical"].includes(v.impact));
    assert(
      !violations.length,
      `${width}px accessibility ${violations.map((v) => `${v.id}:${v.nodes.map((n) => n.target)}`)}`,
    );
    await page
      .getByRole("button", { name: "Make a private inquiry" })
      .first()
      .click();
    await page
      .getByLabel("Your purpose and questions")
      .first()
      .fill("I want to understand the operating scope and next review steps.");
    await page.getByRole("button", { name: "Send private inquiry" }).first().click();
    await page.getByText(/Sent privately as BAI-SAFE123/).waitFor();
    await page.getByRole("button", { name: "Report concern" }).first().click();
    await page
      .getByLabel("What should moderators review?")
      .first()
      .fill("Please review whether the authority disclosure is still current.");
    await page.getByRole("button", { name: "Send report privately" }).first().click();
    await page.getByText(/Report sent privately/).waitFor();
    await page.goto(`${target}/#/sell-business`);
    await page
      .getByRole("heading", {
        level: 1,
        name: "Sell your business with clarity.",
      })
      .waitFor();
    await page.getByRole("heading", { name: "Prepare a business sale listing" }).waitFor();
    assert(
      (await page.getByText(/Private document sharing is disabled/).count()) >=
        1,
      "document sharing gate missing",
    );
    const submit = page.getByRole("button", { name: "Submit for moderation" });
    await submit.click();
    await page
      .getByText(/Submission stopped: Submission Confirmation Required/)
      .waitFor();
    await page.locator("#acquisitionAccurate").check();
    await page.locator("#acquisitionNoSensitive").check();
    await submit.click();
    await page
      .getByText(/Submitted for moderation—not published or verified/)
      .waitFor();
    await page.goto(`${target}/#/pasalo-business`);
    await page
      .getByRole("heading", {
        level: 1,
        name: "Pasalo a business with full disclosure.",
      })
      .waitFor();
    assert(
      (await page.locator("#acquisitionType").inputValue()) ===
        "pasalo_business_assumption",
      "pasalo filter not selected",
    );
    assert(
      await page.getByText("Reviewed Retail Pasalo").isVisible(),
      "pasalo listing missing",
    );
    assert(
      !(await page.getByText("Reviewed Neighborhood Bakery").isVisible()),
      "non-pasalo listing escaped filter",
    );
    await context.close();
  }
  console.log(
    "Business acquisition UI passed: buy/sell/pasalo paths, structured types, privacy notices, inquiry/reporting, confirmation, accessibility, and responsive layouts.",
  );
} finally {
  await browser.close();
  server.kill();
}
