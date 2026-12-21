// Franchisor pages at 320, 360, 412, 600, 820, 1024 and 1440px: readiness check, step-by-step listing form with the
// FLAME PH business pre-fill and the disclosure card, and the lead pipeline. The server answers are faked here
// (the real ones are covered by tests/franchise-lib.mjs and the database tests). `--screens` saves screenshots to
// docs/screenshots/franchisor/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/franchisor";
if (screens) mkdirSync(shotDir, { recursive: true });
const member = { name: "Example Member", email: "member@example.com", badge: null };
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const BUSINESS = { id: "biz-1", name: "Example Tea House", sector: "Coffee and tea", description: "Milk tea and snacks for students.", city: "Iloilo City", province: "Iloilo", region: "Western Visayas", profileUrl: null };
const LEADS = [
  { id: "11111111-1111-4111-8111-111111111111", listing_id: "22222222-2222-4222-8222-222222222222", title: "Example Tea franchise", kind: "discovery_call", message: "Can we talk on Saturday about a cart near a school?", budget_max_centavos: 25000000, area_name: "Iloilo City", timeline: "3_months", preferred_tier: "cart", contact_note: "Messenger: example.buyer", stage: "inquiry", lost_reason: null, reply: null, replied_at: null, owner_note: null, created_at: "2026-12-18T08:00:00Z" },
  { id: "33333333-3333-4333-8333-333333333333", listing_id: "22222222-2222-4222-8222-222222222222", title: "Example Tea franchise", kind: "question", message: "Is the franchise fee refundable?", budget_max_centavos: null, area_name: "Bacolod", timeline: "exploring", preferred_tier: null, contact_note: null, stage: "call", lost_reason: null, reply: null, replied_at: null, owner_note: "Called once", created_at: "2026-12-17T08:00:00Z" },
];

const site = await startSite(Number(process.env.FRANCHISOR_TEST_PORT || 3251));
const browser = await launchBrowser();

async function open(width, hash, { signedIn = true, configured = true, sent = [] } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: width < 600 });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member: signedIn ? member : null });
  await page.route("**/api/franchise/my-businesses", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ available: true, businesses: [BUSINESS] }) }));
  await page.route("**/api/franchise/listings", async (r) => {
    if (r.request().method() === "POST") {
      const body = JSON.parse(r.request().postData() || "{}");
      sent.push(body);
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(configured ? { configured: true, id: "22222222-2222-4222-8222-222222222222", status: body.action === "submit" ? "in_review" : "draft", missing: [] } : { configured: false }) });
    }
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ configured, listings: [] }) });
  });
  await page.route("**/api/franchise/leads**", async (r) => {
    if (r.request().method() === "PATCH") {
      const body = JSON.parse(r.request().postData() || "{}");
      sent.push(body);
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ configured: true, lead: { id: body.id, stage: body.stage, reply: body.reply, replied_at: null, lost_reason: null } }) });
    }
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(configured ? { configured: true, leads: LEADS } : { configured: false }) });
  });
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  if (signedIn) await page.waitForSelector(".nd-avatar");
  return { page, context, errors };
}

async function quality(page, where) {
  // Measure from the top of the page: after Playwright scrolls a control into view it can sit under the sticky top
  // bar, and axe then reports the bar as covering it (depends on page height, not on the page itself).
  if (!(await page.locator("dialog[open]").count())) await page.evaluate(() => window.scrollTo(0, 0));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);
  // The app clips sideways overflow, so also look for anything cut off at the right edge.
  const cut = await page.$$eval("#main *", (els) => els.filter((el) => el.offsetParent !== null && !el.closest(".nd-fr-steps, .nd-fr-stages") && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.className || el.tagName).slice(0, 3));
  check(!cut.length, `${where}: cut off at the right edge: ${cut.join(", ")}`);
  const small = await page.$$eval("#main [class^='nd-fr'] button, #main a.nd-fr-btn, #main a.nd-fr-link, #main .nd-fr-field input, #main .nd-fr-field select, #main .nd-fr-choice, #main .nd-fr-check", (els) => els
    .filter((el) => el.offsetParent !== null).map((el) => { const r = el.getBoundingClientRect(); return { h: r.height, w: r.width, t: (el.textContent || el.name || "").trim().slice(0, 30) }; })
    .filter((r) => r.h < 44 || r.w < 44));
  check(!small.length, `${where}: touch targets under 44px: ${JSON.stringify(small.slice(0, 4))}`);
  const axe = await new AxeBuilder({ page }).include("#main").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  check(!bad.length, `${where}: accessibility: ${bad.map((v) => `${v.id} (${v.nodes.length}: ${v.nodes[0].target.join(" ")})`).join(", ")}`);
}

const shoot = async (page, name) => { if (screens) await page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: false }); };

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;

    // 1. Readiness check: nine questions, then a result and the next step.
    {
      const { page, context, errors } = await open(width, "/franchisor");
      check((await page.locator("#main h1").first().innerText()).trim() === "Are you ready to franchise?", `${where}: readiness heading`);
      check(await page.locator(".nd-fr-q").count() === 9, `${where}: expected nine questions`);
      for (const [i, q] of (await page.locator(".nd-fr-q").all()).entries()) await q.locator(`input[value="${i < 6 ? "yes" : "no"}"]`).check();
      await page.waitForSelector(".nd-fr-result");
      const result = await page.locator(".nd-fr-result").innerText();
      check(/almost ready/i.test(result) && /6 of 9/.test(result), `${where}: readiness result reads "${result.slice(0, 80)}"`);
      check(await page.locator(".nd-fr-result li").count() === 3, `${where}: the three "Not yet" answers are not listed as gaps`);
      check(await page.locator(".nd-fr-actions a[href='#/franchisor/listing']").isVisible(), `${where}: "Start my listing" not visible`);
      check(/independent advice/i.test(await page.locator("#main").innerText()), `${where}: no independent advice note`);
      await quality(page, `${where} readiness`);
      if (width === 360 || width === 1440) await shoot(page, `readiness-${width}`);
      check(!errors.length, `${where} readiness: ${errors.join(" | ")}`);
      await context.close();
    }

    // 2. Listing form: FLAME PH pre-fill, every step, complete disclosure card, send for review.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/franchisor/listing?new=1", { sent });
      await page.waitForSelector("[data-nd-fr-flame-pick]");
      await page.locator("[data-nd-fr-flame-pick]").first().click();
      check(await page.locator("#fr-brandName").inputValue() === "Example Tea House", `${where}: brand not filled from FLAME PH`);
      check(await page.locator("#fr-areaName").inputValue() === "Iloilo City, Iloilo", `${where}: area not filled from FLAME PH`);
      check(await page.locator("#fr-category").inputValue() === "coffee-and-tea", `${where}: category not matched from the FLAME PH sector`);
      if (width === 360 || width === 820 || width === 1440) await shoot(page, `listing-step1-${width}`);
      await quality(page, `${where} listing step 1`);
      const fill = async (pairs) => { for (const [id, v] of pairs) await page.locator(`#${id}`).fill(v); };
      const next = () => page.locator(".nd-fr-actions button[type=submit]").click();
      await next();
      await fill([["fr-investmentMin", "150000"], ["fr-investmentMax", "1200000"], ["fr-workingCapitalMin", "30000"], ["fr-workingCapitalMax", "100000"], ["fr-franchiseFee", "50000"], ["fr-royaltyPercent", "5"], ["fr-marketingNote", "₱2,000 a month"]]);
      await next();
      await fill([["fr-termYears", "5"], ["fr-renewal", "Renew for 5 years"], ["fr-territory", "No other outlet within 1 km"], ["fr-suppliers", "Tea base and cups from us"]]);
      await next();
      await fill([["fr-training", "5 days of training"], ["fr-outletsOpen", "12"], ["fr-outletsClosed", "2"]]);
      await page.locator(".nd-fr-check", { hasText: "Opening day support" }).click();
      await next();
      await page.locator("[data-nd-fr-add='cart']").click();
      await fill([["fr-t0-investmentMin", "150000"], ["fr-t0-investmentMax", "200000"]]);
      await page.locator("[data-nd-fr-add='master']").click();
      await fill([["fr-t1-investmentMin", "1000000"], ["fr-t1-investmentMax", "1200000"], ["fr-t1-territoryName", "Iloilo"]]);
      await page.locator("#fr-t1-territoryLevel").selectOption("province");
      if (width === 360 || width === 1440) await shoot(page, `listing-tiers-${width}`);
      await quality(page, `${where} listing tiers`);
      await next();
      const card = await page.locator(".nd-fr-card").innerText();
      check(/complete/i.test(await page.locator(".nd-fr-note-ok").innerText()), `${where}: disclosure card not complete`);
      for (const want of ["₱150,000 to ₱1,200,000", "₱30,000 to ₱100,000", "₱50,000", "5% of sales", "₱2,000 a month", "5 years", "12 open, 2 closed", "Master franchise", "Iloilo (province)", "Opening day support"]) check(card.includes(want), `${where}: disclosure card is missing "${want}"`);
      check(!/Not given yet/.test(card), `${where}: complete card still shows "Not given yet"`);
      await quality(page, `${where} listing review`);
      if ([320, 360, 600, 820, 1024, 1440].includes(width)) await shoot(page, `listing-review-${width}`);
      await page.locator("[data-nd-fr-submit]").click();
      await page.waitForSelector(".nd-fr-note-ok >> text=Sent for review");
      const body = sent.find((b) => b.action === "submit");
      check(body?.draft?.business?.id === "biz-1" && body.draft.tiers.length === 2, `${where}: the submitted draft is wrong: ${JSON.stringify(body)?.slice(0, 200)}`);
      check(!(await page.locator("[data-nd-fr-submit]").count()), `${where}: "Send for review" still offered once in review`);
      // The draft stays on the device.
      const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("nd_franchise_draft_v1")));
      check(kept?.status === "in_review" && kept?.draft?.outletsClosed === "2", `${where}: draft not kept on this device`);
      check(!errors.length, `${where} listing: ${errors.join(" | ")}`);
      await context.close();
    }

    // 3. Pipeline: stages with counts, each lead's budget, area and timeline, moving a lead.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/franchisor/leads", { sent });
      await page.waitForSelector("[data-nd-fr-lead]");
      const stages = await page.$$eval("[data-nd-fr-stage]", (b) => b.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
      check(stages.join("|") === "All 2|Inquiry 1|Call 1|Site check 0|Offer 0|Signed 0|Lost 0", `${where}: stage filters read ${stages.join("|")}`);
      const first = await page.locator("[data-nd-fr-lead]").first().innerText();
      check(/up to ₱250,000/.test(first) && /Iloilo City/.test(first) && /Within 3 months/.test(first), `${where}: lead card is missing budget, area or timeline: ${first}`);
      await quality(page, `${where} pipeline`);
      if (width === 360 || width === 820 || width === 1440) await shoot(page, `pipeline-${width}`);
      await page.locator("[data-nd-fr-lead]").first().click();
      await page.waitForSelector(".nd-fr-lead-detail");
      if (width < 600) check(!(await page.locator(".nd-fr-lead-list").isVisible()), `${where}: phone shows list and detail together`);
      else check(await page.locator(".nd-fr-lead-list").isVisible(), `${where}: list hidden next to the detail`);
      await page.locator(".nd-fr-stage-pick .nd-fr-choice", { hasText: "Site check" }).click();
      check(!(await page.locator("#frLost").isVisible()), `${where}: "Why it was lost" shown for a lead that is not lost`);
      await page.locator("#frReply").fill("Yes, Saturday 10 AM works.");
      await quality(page, `${where} lead detail`);
      if (width === 360 || width === 820 || width === 1440) await shoot(page, `lead-detail-${width}`);
      await page.locator(".nd-fr-lead-detail button[type=submit]").click();
      await page.waitForSelector("[data-nd-fr-lead-msg] >> text=Saved.");
      check(sent[0]?.stage === "site_check" && sent[0]?.reply === "Yes, Saturday 10 AM works.", `${where}: lead update sent ${JSON.stringify(sent[0])}`);
      const counts = await page.$$eval("[data-nd-fr-stage]", (b) => b.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
      check(counts.includes("Site check 1") && counts.includes("Inquiry 0"), `${where}: counts not updated after the move: ${counts.join("|")}`);
      check(!errors.length, `${where} pipeline: ${errors.join(" | ")}`);
      await context.close();
    }
  }

  // Database off (production today): the draft is kept on the device, and the pipeline says why it is empty.
  {
    const { page, context } = await open(360, "/franchisor/listing?new=1", { configured: false });
    await page.locator("#fr-brandName").fill("Example Brand");
    await page.locator("#fr-title").fill("Example Brand franchise");
    for (let i = 0; i < 5; i++) await page.locator(".nd-fr-actions button[type=submit]").click();
    await page.locator("[data-nd-fr-save]").click();
    await page.waitForSelector("[data-nd-fr-server] >> text=database is switched on");
    check(/Still missing/.test(await page.locator(".nd-fr-note-warn").first().innerText()), "incomplete card: missing items not listed");
    await page.locator("[data-nd-fr-submit]").click();
    await page.waitForSelector("[data-nd-fr-server] >> text=Finish the disclosure card first");
    await page.goto(`${site.origin}/#/franchisor/leads`);
    await page.waitForSelector("text=Your lead pipeline opens when");
    await context.close();
  }

  // Signed out: the pages explain sign-in; nothing breaks.
  {
    const { page, context, errors } = await open(360, "/franchisor/leads", { signedIn: false });
    check(/Sign in to see your leads/.test(await page.locator("#main").innerText()), "signed out: no sign-in prompt on the pipeline");
    check(!errors.length, `signed out: ${errors.join(" | ")}`);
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
console.log(`Franchisor checks passed: readiness, listing form and pipeline at ${WIDTHS.join(", ")}px.`);
