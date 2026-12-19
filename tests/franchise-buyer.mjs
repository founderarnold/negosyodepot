// Buyer pages at 320, 360, 412, 600, 820, 1024 and 1440px: browse with filters (bottom sheet below 1024px), save,
// compare (3 on phones and foldables with 2 on screen, 4 from 1024px), list/detail from 600px, "Ask a question" and
// "Request a discovery call", and the buyer's inquiries. Server answers are faked. `--screens` saves screenshots to
// docs/screenshots/franchise-buyer/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/franchise-buyer";
if (screens) mkdirSync(shotDir, { recursive: true });
const member = { name: "Example Member", email: "member@example.com", badge: null };
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const REAL_ID = "44444444-4444-4444-8444-444444444444";
const REAL = { id: REAL_ID, title: "Test kiosk franchise", summary: "Test data for the automated check.", category: "food-and-beverage", area_name: "Cebu", area_level: null, organization_name: "Test Foods",
  listing_franchise: { brand_name: "Test Foods", total_investment_min_centavos: 30000000, total_investment_max_centavos: 45000000, working_capital_min_centavos: 5000000, working_capital_max_centavos: 8000000, franchise_fee_centavos: 7000000, royalty_percent: 4, marketing_fee_percent: 1, contract_term_years: 5, renewal_note: "Renew for 5 years", territory_note: "500 m radius", required_suppliers: "Sauces from us", training_note: "3 days", support_included: [], outlets_operating: 5, outlets_closed: 0, year_started: 2023,
    package_tiers: [{ format: "kiosk", name: "Kiosk", investment_min_centavos: 30000000, investment_max_centavos: 45000000, franchise_fee_centavos: null, territory_level: null, territory_name: null }] } };

const site = await startSite(Number(process.env.FRANCHISE_BUYER_TEST_PORT || 3262));
const browser = await launchBrowser();

async function open(width, hash, { signedIn = false, rows = null, sent = [] } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: width < 600 });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member: signedIn ? member : null });
  await page.route("**/api/franchise/browse", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows ? { configured: true, listings: rows } : { configured: false }) }));
  await page.route("**/api/franchise/leads**", (r) => {
    if (r.request().method() === "POST") { sent.push(JSON.parse(r.request().postData() || "{}")); return r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ configured: true, lead: { id: "55555555-5555-4555-8555-555555555555", stage: "inquiry" } }) }); }
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ configured: true, leads: [{ id: "55555555-5555-4555-8555-555555555555", listing_id: REAL_ID, kind: "question", message: "Is Cebu City open?", stage: "call", reply: "Yes, two spots left.", replied_at: "2026-12-18T09:00:00Z", created_at: "2026-12-18T08:00:00Z", title: "Test kiosk franchise" }] }) });
  });
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  if (signedIn) await page.waitForSelector(".nd-avatar");
  return { page, context, errors };
}

async function quality(page, where) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);
  const cut = await page.$$eval("#main *", (els) => els.filter((el) => el.offsetParent !== null && !el.closest(".nd-fb-compare") && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.className || el.tagName).slice(0, 3));
  check(!cut.length, `${where}: cut off at the right edge: ${cut.join(", ")}`);
  const small = await page.$$eval("#main button, #main a.nd-fr-btn, #main a.nd-fr-link, #main .nd-fb-card-title a, #main .nd-fb-col h2 a, #main .nd-fr-field input, #main .nd-fr-field select, #main .nd-fr-check, dialog[open] button, dialog[open] .nd-fr-check", (els) => els
    .filter((el) => el.offsetParent !== null).map((el) => { const r = el.getBoundingClientRect(); return { h: r.height, w: r.width, t: (el.textContent || el.name || "").trim().slice(0, 30) }; })
    .filter((r) => r.h < 44 || r.w < 44));
  check(!small.length, `${where}: touch targets under 44px: ${JSON.stringify(small.slice(0, 4))}`);
  const axe = await new AxeBuilder({ page }).include("#main").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  check(!bad.length, `${where}: accessibility: ${bad.map((v) => `${v.id} (${v.nodes.length}: ${v.nodes[0].target.join(" ")})`).join(", ")}`);
}
const shoot = async (page, name) => { if (screens) await page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: false }); };
const titles = (page) => page.$$eval(".nd-fb-card-title", (h) => h.map((x) => x.textContent.trim()));

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;
    const phone = width < 600;
    const sheet = width < 1024;

    // 1. No listings yet: honest empty state, then clearly marked examples.
    {
      const { page, context, errors } = await open(width, "/franchise");
      await page.waitForSelector("text=No franchise listings yet");
      await quality(page, `${where} empty`);
      await page.locator("a", { hasText: "Show examples" }).click();
      await page.waitForSelector(".nd-fb-card");
      const cards = await page.locator(".nd-fb-card").count();
      const flagged = await page.locator(".nd-fb-card .nd-example-flag").count();
      check(cards === 4 && flagged === 4, `${where}: ${cards} example cards, ${flagged} marked as examples`);
      await quality(page, `${where} browse`);
      if ([360, 600, 820, 1024, 1440].includes(width)) await shoot(page, `browse-${width}`);

      // Filters: bottom sheet below 1024px, side panel from 1024px.
      const filters = sheet ? "dialog[data-nd-fb-sheet]" : ".nd-fb-side";
      if (sheet) {
        await page.locator("[data-nd-fb-open-filters]").click();
        await page.waitForSelector("dialog[data-nd-fb-sheet][open]");
        if (phone) {
          const box = await page.locator("dialog[data-nd-fb-sheet]").boundingBox();
          check(Math.abs(box.y + box.height - 780) <= 2, `${where}: filters are not a bottom sheet`);
        }
        await quality(page, `${where} filter sheet`);
        if (width === 360 || width === 820) await shoot(page, `filters-${width}`);
      } else check(await page.locator(".nd-fb-side").isVisible() && !(await page.locator("[data-nd-fb-open-filters]").isVisible()), `${where}: expected side filters`);
      await page.locator(`${filters} select[name=max]`).selectOption("100000");
      await page.locator(`${filters} button[type=submit]`).click();
      // Wait for the filtered list itself: the old cards stay on screen for a moment after the address changes.
      await page.waitForFunction(() => location.hash.includes("max=100000") && document.querySelectorAll(".nd-fb-card").length === 1).catch(() => {});
      check((await titles(page)).join("|") === "Example fries cart franchise", `${where}: budget filter shows ${(await titles(page)).join("|")}`);
      await page.goto(`${site.origin}/#/franchise?format=master&examples=1`);
      await page.waitForSelector(".nd-fb-card");
      check((await titles(page)).join("|") === "Example milk tea franchise|Example print shop franchise", `${where}: format filter shows ${(await titles(page)).join("|")}`);
      await page.goto(`${site.origin}/#/franchise?area=iloilo&examples=1`);
      await page.waitForSelector(".nd-fb-card");
      check((await titles(page)).join("|") === "Example milk tea franchise|Example fries cart franchise", `${where}: area filter shows ${(await titles(page)).join("|")}`);
      await page.goto(`${site.origin}/#/franchise?cat=laundry&examples=1`);
      await page.waitForSelector(".nd-fb-card");
      check((await titles(page)).join("|") === "Example laundry franchise", `${where}: category filter shows ${(await titles(page)).join("|")}`);

      // Save and compare.
      await page.goto(`${site.origin}/#/franchise?examples=1`);
      await page.waitForSelector(".nd-fb-card");
      await page.locator('[data-nd-fb-save="example-tea"]').first().click();
      check(await page.locator('.nd-fb-list [data-nd-fb-save="example-tea"]').getAttribute("aria-pressed") === "true", `${where}: save did not toggle`);
      for (const id of ["example-tea", "example-wash", "example-fries", "example-print"]) await page.locator(`.nd-fb-list [data-nd-fb-compare="${id}"]`).click();
      const kept = await page.evaluate(() => [JSON.parse(localStorage.getItem("nd_franchise_saved")), JSON.parse(localStorage.getItem("nd_franchise_compare"))]);
      check(kept[0].join() === "example-tea", `${where}: saved list is ${kept[0]}`);
      check(kept[1].length === (width >= 1024 ? 4 : 3), `${where}: compare holds ${kept[1].length}`);
      check(await page.locator(".nd-fb-bar a", { hasText: `Compare ${kept[1].length}` }).isVisible(), `${where}: sticky compare action missing`);

      // From 600px a listing opens next to the list without leaving the page; on phones it opens its own page.
      await page.locator(".nd-fb-card-title a").first().click();
      if (phone) {
        await page.waitForFunction(() => location.hash.startsWith("#/franchise/listing/example-tea"));
        await page.waitForSelector(".nd-fr-card");
        check(await page.locator(".nd-fr-actions button", { hasText: "Ask a question" }).isVisible(), `${where}: no sticky "Ask a question"`);
        await quality(page, `${where} detail page`);
        if (width === 360) await shoot(page, `detail-${width}`);
      } else {
        await page.waitForSelector(".nd-fb-detail .nd-fr-card");
        check(page.url().includes("#/franchise?examples=1"), `${where}: list/detail changed the address`);
        await quality(page, `${where} detail pane`);
        if ([600, 820, 1440].includes(width)) await shoot(page, `detail-pane-${width}`);
      }
      await page.locator("button[data-nd-fb-ask][data-kind=question]:visible").first().click();
      await page.waitForSelector("dialog[data-nd-fb-ask-dialog][open]");
      check(/example, not a real offer/i.test(await page.locator("dialog[data-nd-fb-ask-dialog]").innerText()), `${where}: an example listing offered a real question form`);
      await page.keyboard.press("Escape");

      // Compare: 2 columns on screen and swipe below 1024px, all 4 from 1024px.
      await page.goto(`${site.origin}/#/franchise/compare`);
      await page.waitForSelector(".nd-fb-col");
      const cols = await page.locator(".nd-fb-col").count();
      check(cols === (width >= 1024 ? 4 : 3), `${where}: compare shows ${cols} columns`);
      const fit = await page.$$eval(".nd-fb-col", (els) => { const vw = document.querySelector(".nd-fb-compare").getBoundingClientRect(); return els.filter((e) => { const r = e.getBoundingClientRect(); return r.left >= vw.left - 1 && r.right <= vw.right + 1; }).length; });
      if (width < 600) check(fit === 2, `${where}: ${fit} compare columns on screen, expected 2`);
      else if (width < 1024) check(fit >= 2 && fit <= 3, `${where}: ${fit} compare columns on screen`);
      else check(fit === 4, `${where}: ${fit} of 4 compare columns on screen`);
      const swipes = await page.$eval(".nd-fb-compare", (e) => e.scrollWidth > e.clientWidth + 1);
      check(width < 600 ? swipes : width >= 1024 ? !swipes : true, `${where}: compare ${swipes ? "scrolls" : "does not scroll"} sideways`);
      const rowsText = await page.locator(".nd-fb-col").first().innerText();
      for (const want of ["Total investment, including working capital", "Royalty fee", "Territory", "Package tiers"]) check(rowsText.includes(want), `${where}: compare is missing "${want}"`);
      await quality(page, `${where} compare`);
      if ([320, 360, 600, 820, 1024, 1440].includes(width)) await shoot(page, `compare-${width}`);
      check(!errors.length, `${where} browse: ${errors.join(" | ")}`);
      await context.close();
    }

    // 2. A real listing: ask a question and request a call (signed in).
    if ([360, 820, 1440].includes(width)) {
      const sent = [];
      const { page, context, errors } = await open(width, `/franchise/listing/${REAL_ID}`, { signedIn: true, rows: [REAL], sent });
      await page.waitForSelector(".nd-fr-card");
      check((await page.locator("#main h1").innerText()).trim() === "Test kiosk franchise", `${where}: detail heading`);
      check(!(await page.locator(".nd-example-flag").count()), `${where}: a real listing is marked as an example`);
      await page.locator(".nd-fr-actions button[data-kind=discovery_call]").click();
      await page.waitForSelector("dialog[data-nd-fb-ask-dialog][open] form");
      check((await page.locator("#fbAskTitle").innerText()) === "Request a discovery call", `${where}: call dialog title`);
      await page.locator("#fbMsg").fill("Saturday morning works for me.");
      await page.locator("#fbBudget").fill("400000");
      await page.locator("#fbArea").fill("Cebu City");
      await page.locator("#fbWhen").selectOption("3_months");
      await page.locator("#fbTier").selectOption("kiosk");
      await quality(page, `${where} ask form`);
      if (width === 360 || width === 1440) await shoot(page, `ask-${width}`);
      await page.locator("dialog[data-nd-fb-ask-dialog] button[type=submit]").click();
      await page.waitForSelector("dialog[data-nd-fb-ask-dialog] >> text=Sent.");
      check(sent[0]?.listingId === REAL_ID && sent[0]?.kind === "discovery_call" && sent[0]?.timeline === "3_months" && sent[0]?.tier === "kiosk" && sent[0]?.budget === "400000", `${where}: lead sent ${JSON.stringify(sent[0])}`);
      check((await page.evaluate(() => JSON.parse(localStorage.getItem("nd_franchise_asked")))).includes(REAL_ID), `${where}: asked list not kept`);
      await page.goto(`${site.origin}/#/franchise/inquiries`);
      await page.waitForSelector("text=Yes, two spots left.");
      await quality(page, `${where} inquiries`);
      if (width === 360) await shoot(page, `inquiries-${width}`);
      check(!errors.length, `${where} ask: ${errors.join(" | ")}`);
      await context.close();
    }
  }

  // Signed out: asking explains sign-in instead of sending.
  {
    const { page, context } = await open(360, `/franchise/listing/${REAL_ID}`, { rows: [REAL] });
    await page.waitForSelector(".nd-fr-card");
    await page.locator(".nd-fr-actions button[data-kind=question]").click();
    await page.waitForSelector("dialog[data-nd-fb-ask-dialog] >> text=Sign in to ask the franchisor");
    await context.close();
  }
} finally {
  await browser.close();
  site.stop();
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`Franchise buyer checks passed: filters, save, compare, list/detail, questions at ${WIDTHS.join(", ")}px.`);
