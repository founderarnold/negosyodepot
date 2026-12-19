// Buying requirement pages at 320, 360, 412, 600, 820, 1024 and 1440px: posting a requirement (invite suppliers,
// reorder), the buyer's quote comparison (cards on phones and foldables, a table from 1024px) with questions, sample
// requests, accept, group order and reorder, and the supplier's side (matching requirements, the quote form, Q&A).
// The server answers are faked here (the real ones are covered by tests/requirements-lib.mjs and the database tests).
// `--screens` saves screenshots to docs/screenshots/requirements/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = (process.env.WIDTHS || "320,360,412,600,820,1024,1440").split(",").map(Number);
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/requirements";
if (screens) mkdirSync(shotDir, { recursive: true });
const member = { name: "Example Member", email: "member@example.com", badge: null };
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const iso = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const SUP_A = "44444444-4444-4444-8444-444444444444";
const SUP_B = "45555555-4444-4444-8444-444444444444";
const SUP_C = "46666666-4444-4444-8444-444444444444";
const REQ = "77777777-7777-4777-8777-777777777777";
const OLD = "78888888-7777-4777-8777-777777777777";
const QA = "99999999-9999-4999-8999-999999999991";
const QB = "99999999-9999-4999-8999-999999999992";
const QC = "99999999-9999-4999-8999-999999999993";
const listing = (id, name, category) => ({ id, title: `${name}: products`, summary: null, category, area_name: "Western Visayas", area_level: null, organization_name: name, published_at: "2026-12-18T00:00:00Z", mine: false, badge: null, listing_supplier_capability: [{ capability_kind: "manufacturer", product_lines: ["Dried mango"], min_order_qty: 100, min_order_unit: "packs", moq_price_tiers: [{ min_qty: 100, unit_price_centavos: 4500 }], capacity_band: "1k_10k", lead_time_days: 7, delivery_psgc: ["0600000000"], delivery_nationwide: false, sample_policy: "free" }] });
const LISTINGS = [listing(SUP_A, "Example Real Foods", "food-and-beverage"), listing(SUP_B, "Example Iloilo Snacks", "food-and-beverage"), listing(SUP_C, "Example Packaging", "retail")];
const REQUIREMENT = { id: REQ, product: "Dried mango", category: "food-and-beverage", specs: "100 g resealable pouch\nOwn label", quantity: 500, unit: "packs", target_unit_price_centavos: 4200, delivery_psgc: "0603000000", delivery_area: "Iloilo", needed_by: iso(30), sample_needed: true, visibility: "open", invited_listing_ids: [], reorder_of: null, status: "open", accepted_quote_id: null, created_at: "2026-12-19T00:00:00Z", updated_at: "2026-12-19T00:00:00Z", quote_count: 3 };
const BADGE = { level: "Silver", verified: true, counted: 4, memberSince: "2025-03", accredited: false, partnerRoles: [] };
const QUOTES = [
  { id: QA, requirement_id: REQ, listing_id: SUP_A, supplier_name: "Example Real Foods", tiers: [{ min_qty: 100, unit: "packs", unit_price_centavos: 4500 }, { min_qty: 500, unit: "packs", unit_price_centavos: 4100 }], min_order_qty: 100, unit: "packs", lead_time_days: 7, delivery_terms: "Delivered to Iloilo City, buyer pays the courier", valid_until: iso(14), note: "Own label adds ₱2 a pack.", status: "submitted", created_at: "2026-12-19T01:00:00Z", side: "buyer", sample_policy: "free", badge: BADGE },
  { id: QB, requirement_id: REQ, listing_id: SUP_B, supplier_name: "Example Iloilo Snacks", tiers: [{ min_qty: 200, unit: "packs", unit_price_centavos: 4300 }], min_order_qty: 200, unit: "packs", lead_time_days: 10, delivery_terms: "Pick up in Iloilo City", valid_until: iso(5), note: null, status: "submitted", created_at: "2026-12-19T02:00:00Z", side: "buyer", sample_policy: "none", badge: null },
  { id: QC, requirement_id: REQ, listing_id: SUP_C, supplier_name: "Example Old Quote", tiers: [{ min_qty: 100, unit: "packs", unit_price_centavos: 3900 }], min_order_qty: 100, unit: "packs", lead_time_days: 3, delivery_terms: "Delivered", valid_until: iso(-2), note: null, status: "submitted", created_at: "2026-12-19T03:00:00Z", side: "buyer", sample_policy: "paid", badge: null },
];
const OLD_REQ = { ...REQUIREMENT, id: OLD, status: "awarded", accepted_quote_id: QA, quote_count: 1, needed_by: iso(-10) };
const FOR_ME = [{ ...REQUIREMENT, invited: false, listing_id: SUP_A, my_quote_id: null, my_quote_status: null }, { ...REQUIREMENT, id: OLD, product: "Kraft boxes", invited: true, listing_id: SUP_A, my_quote_id: QA, my_quote_status: "accepted", status: "awarded" }];
const MESSAGES = [{ id: "m1", quote_id: QA, author_side: "buyer", body: "Can you print our logo?", created_at: "2026-12-19T04:00:00Z" }, { id: "m2", quote_id: QA, author_side: "supplier", body: "Yes, ₱2 more a pack.", created_at: "2026-12-19T05:00:00Z" }];

const site = await startSite(Number(process.env.REQUIREMENTS_TEST_PORT || 3271));
const browser = await launchBrowser();

async function open(width, hash, { sent = [], side = "buyer", requirement = REQUIREMENT, quotes = QUOTES, configured = true, storage = {} } = {}) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height: phone ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: phone });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member });
  if (Object.keys(storage).length) await page.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, storage);
  const reply = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const record = (r, path) => { const body = JSON.parse(r.request().postData() || "{}"); sent.push({ path, method: r.request().method(), ...body }); return body; };
  await page.route("**/api/supplier/browse**", (r) => reply(r, { configured, listings: LISTINGS }));
  await page.route("**/api/supplier/profile", (r) => reply(r, { configured, listings: [{ id: SUP_A, status: "published", listing_supplier_capability: [{ moq_price_tiers: [{ min_qty: 100, unit_price_centavos: 4500 }, { min_qty: 1000, unit_price_centavos: 4000 }], min_order_qty: 100, lead_time_days: 7, min_order_unit: "packs" }] }] }));
  await page.route("**/api/supplier/requests**", (r) => { record(r, "sample"); return reply(r, { configured, request: { id: "x", status: "open" } }, 201); });
  await page.route("**/api/requirements/quotes**", (r) => {
    const m = r.request().method();
    if (m === "GET") return reply(r, { configured, quotes: side === "buyer" ? quotes : quotes.filter((q) => q.side === "supplier") });
    const b = record(r, "quotes");
    return m === "POST" ? reply(r, { configured, quote: { id: "new", status: "submitted" } }, 201) : reply(r, { configured, quote: { id: b.id, status: b.action === "accept" ? "accepted" : "submitted" } });
  });
  await page.route("**/api/requirements/messages**", (r) => {
    if (r.request().method() === "GET") return reply(r, { configured, messages: MESSAGES });
    record(r, "messages");
    return reply(r, { configured, message: { id: "m3" } }, 201);
  });
  await page.route((u) => u.pathname === "/api/requirements", (r) => {
    const u = new URL(r.request().url());
    const m = r.request().method();
    if (m === "PATCH") { record(r, "requirements"); return reply(r, { configured, id: REQ, status: "closed" }); }
    if (m === "POST") { record(r, "requirements"); return configured ? reply(r, { configured, requirement: { id: REQ, status: "open" } }, 201) : reply(r, { configured: false }); }
    if (!configured) return reply(r, { configured: false });
    const id = u.searchParams.get("id");
    if (id) return reply(r, { configured, side: id === OLD ? "buyer" : side, requirement: id === OLD ? OLD_REQ : side === "supplier" ? { ...requirement, invited: false, listing_id: SUP_A } : requirement });
    return reply(r, { configured, requirements: u.searchParams.get("view") === "for-me" ? FOR_ME : [REQUIREMENT, OLD_REQ] });
  });
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  await page.waitForSelector(".nd-avatar");
  return { page, context, errors };
}

async function quality(page, where) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);
  // The desktop quote table scrolls inside its own box when there are many quotes; everything else must fit.
  const cut = await page.$$eval("#main *, dialog[open] *", (els) => els.filter((el) => el.offsetParent !== null && !el.closest(".nd-rq-table-wrap") && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.className || el.tagName).slice(0, 3));
  check(!cut.length, `${where}: cut off at the right edge: ${cut.join(", ")}`);
  const small = await page.$$eval("#main button, #main a.nd-fr-btn, #main a.nd-fr-link, #main a.nd-sp-tab, #main .nd-fr-field input, #main .nd-fr-field select, #main .nd-fr-check, dialog[open] button, dialog[open] textarea", (els) => els
    .filter((el) => el.offsetParent !== null && !el.closest(".nd-topbar, .nd-side, .nd-tabbar, .nd-next")).map((el) => { const r = el.getBoundingClientRect(); return { h: r.height, w: r.width, t: (el.textContent || el.name || el.className || "").trim().slice(0, 30) }; })
    .filter((r) => r.h < 44 || r.w < 44));
  check(!small.length, `${where}: touch targets under 44px: ${JSON.stringify(small.slice(0, 4))}`);
  const axe = await new AxeBuilder({ page }).include(await page.locator("dialog[open]").count() ? "dialog[open]" : "#main").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  check(!bad.length, `${where}: accessibility: ${bad.map((v) => `${v.id} (${v.nodes.length}: ${v.nodes[0].target.join(" ")})`).join(", ")}`);
  const text = await page.locator("#main").innerText();
  check(!/\bverified\b/i.test(text), `${where}: says "Verified" instead of plain words`);
}
const shoot = async (page, name) => { if (screens) await page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: false }); };

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;

    // 1. Post a requirement, invited suppliers only.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/requirements/new", { sent });
      check((await page.locator("#main h1").first().innerText()).trim() === "Post a buying requirement", `${where}: post heading`);
      await page.evaluate(() => window.scrollTo(0, 320));
      await quality(page, `${where} post form`);
      await shoot(page, `post-${width}`);
      await page.locator("#rq-product").fill("Dried mango");
      await page.locator("#rq-category").selectOption("food-and-beverage");
      await page.locator("#rq-specs").fill("100 g pouch, own label");
      await page.locator("#rq-quantity").fill("500");
      await page.locator("#rq-unit").fill("packs");
      await page.locator("#rq-targetPrice").fill("42");
      await page.locator("#rq-deliveryCode").selectOption("0603000000");
      await page.locator("#rq-neededBy").fill(iso(30));
      await page.locator("input[name=sampleNeeded][value=yes]").check();
      check(/Food and drinks.*Iloilo/s.test(await page.locator("[data-nd-rq-reach]").innerText()), `${where}: reach text does not name the category and area`);
      await page.locator("input[name=visibility][value=invited]").check();
      await page.waitForSelector("input[name=invited]");
      check(await page.locator("input[name=invited]").count() === 2, `${where}: invite list should show the 2 food suppliers, not packaging`);
      await page.locator(`input[name=invited][value="${SUP_B}"]`).check();
      await page.waitForTimeout(100);
      await quality(page, `${where} post form filled`);
      if ([360, 820, 1440].includes(width)) await shoot(page, `post-filled-${width}`);
      check(await page.locator(".nd-fr-actions button", { hasText: "Post requirement" }).isVisible(), `${where}: no sticky "Post requirement"`);
      await page.locator(".nd-fr-actions button", { hasText: "Post requirement" }).click();
      await page.waitForFunction((id) => location.hash === `#/requirements/${id}`, REQ, { timeout: 5000 }).catch(() => {});
      const post = sent.find((s) => s.path === "requirements" && s.method === "POST");
      check(post && post.product === "Dried mango" && post.category === "food-and-beverage" && post.quantity === "500" && post.targetPrice === "42" && post.deliveryCode === "0603000000" && post.deliveryArea === "Iloilo" && post.sampleNeeded === "yes" && post.visibility === "invited" && post.invited.join() === SUP_B, `${where}: requirement sent as ${JSON.stringify(post)}`);
      check(page.url().endsWith(`#/requirements/${REQ}`), `${where}: did not open the new requirement`);
      check(!errors.length, `${where}: script errors posting: ${errors.join(" | ")}`);
      await context.close();
    }

    // 2. Compare quotes: cards below 1024px, a table from 1024px. Ask, sample, group order, accept.
    {
      const sent = [];
      const { page, context, errors } = await open(width, `/requirements/${REQ}`, { sent });
      await page.waitForSelector(".nd-rq-layout");
      check((await page.locator("#main h1").innerText()).trim() === "Dried mango", `${where}: detail heading is the product`);
      const table = width >= 1024;
      check(await page.locator(".nd-rq-table").isVisible() === table, `${where}: quote table ${table ? "missing" : "shown on a small screen"}`);
      check(await page.locator(".nd-rq-cards").isVisible() === !table, `${where}: quote cards ${table ? "shown on desktop" : "missing"}`);
      const scope = table ? ".nd-rq-table" : ".nd-rq-cards";
      const text = await page.locator(scope).innerText();
      for (const t of ["₱41", "₱43", "Expired", "Lowest price", "₱1 below your target", "₱20,500", "Business documents reviewed by FLAME PH", "FLAME PH member since Mar 2025", "Delivered to Iloilo City, buyer pays the courier"]) check(text.includes(t), `${where}: quotes do not show "${t}"`);
      check(await page.locator(`${scope} [data-nd-rq-accept]`).count() === 2, `${where}: the expired quote must not be acceptable`);
      check(await page.locator(`${scope} [data-nd-rq-sample]`).count() === 2, `${where}: sample buttons only where the supplier sends samples`);
      await quality(page, `${where} compare quotes`);
      await shoot(page, `compare-${width}`);
      // Group order link carries the quantity, the quote's minimum order and the price for this quantity.
      const g = new URL(await page.locator(`${scope} a`, { hasText: "Group order at this price" }).first().getAttribute("href"));
      check(g.searchParams.get("title") === "Dried mango" && g.searchParams.get("quantity") === "500" && g.searchParams.get("min_quantity") === "100" && g.searchParams.get("price") === "41" && g.searchParams.get("from") === "negosyodepot", `${where}: group order link ${g}`);
      check(await page.locator(".nd-fr-actions a", { hasText: "Turn into a group order" }).isVisible(), `${where}: no sticky group order action`);
      // Sample request reuses the supplier request.
      await page.locator(`${scope} [data-nd-rq-sample="${QA}"]`).click();
      await page.waitForFunction(() => [...document.querySelectorAll("[data-nd-rq-msg]")].some((m) => /Sample requested/.test(m.textContent)));
      const smp = sent.find((s) => s.path === "sample");
      check(smp && smp.kind === "sample" && smp.listingId === SUP_A && smp.product === "Dried mango" && smp.deliveryCode === "0603000000", `${where}: sample request sent as ${JSON.stringify(smp)}`);
      // Ask a question.
      await page.locator(`${scope} [data-nd-rq-ask="${QA}"]`).click();
      await page.waitForSelector("dialog[data-nd-rq-dialog][open] .nd-rq-thread");
      check(/Can you print our logo/.test(await page.locator("dialog[open]").innerText()), `${where}: thread not shown`);
      if (width < 600) { const box = await page.locator("dialog[open]").boundingBox(); check(Math.abs(box.y + box.height - 780) <= 2, `${where}: questions are not a bottom sheet`); }
      await quality(page, `${where} questions`);
      if ([360, 1024].includes(width)) await shoot(page, `questions-${width}`);
      await page.locator("dialog[open] textarea").fill("Is the pouch food-grade?");
      await page.locator("dialog[open] button[type=submit]").click();
      await page.waitForFunction(() => /Sent/.test(document.querySelector("dialog[open] [data-nd-rq-ask-msg]")?.textContent || ""));
      check(sent.some((s) => s.path === "messages" && s.quoteId === QA && s.body === "Is the pouch food-grade?"), `${where}: question not sent`);
      await page.keyboard.press("Escape");
      // Accept asks first.
      await page.locator(`${scope} [data-nd-rq-accept="${QA}"]`).click();
      await page.waitForSelector("dialog[open] [data-nd-rq-yes]");
      check(/will be marked "not chosen"/.test(await page.locator("dialog[open]").innerText()), `${where}: accept dialog does not explain the other quotes`);
      await quality(page, `${where} accept dialog`);
      await page.locator("dialog[open] [data-nd-rq-yes]").click();
      await page.waitForFunction(() => !document.querySelector("dialog[open]"));
      check(sent.some((s) => s.path === "quotes" && s.method === "PATCH" && s.id === QA && s.action === "accept"), `${where}: accept not sent`);
      check(!errors.length, `${where}: script errors comparing: ${errors.join(" | ")}`);
      await context.close();
    }

    // 3. An accepted requirement offers Reorder, which copies it and invites the same supplier.
    {
      const sent = [];
      const accepted = QUOTES.map((q) => ({ ...q, status: q.id === QA ? "accepted" : "not_chosen" }));
      const { page, context, errors } = await open(width, `/requirements/${OLD}`, { sent, quotes: accepted });
      await page.waitForSelector(".nd-rq-layout");
      check(/You accepted Example Real Foods/.test(await page.locator(".nd-rq-main").innerText()), `${where}: accepted note missing`);
      check(await page.locator(".nd-fr-actions a", { hasText: "Reorder" }).isVisible(), `${where}: no sticky Reorder`);
      await quality(page, `${where} accepted requirement`);
      await page.locator(".nd-fr-actions a", { hasText: "Reorder" }).click();
      await page.waitForSelector("[data-nd-rq-form] .nd-fr-note-ok");
      await page.waitForSelector("input[name=invited]");
      check(await page.locator("#rq-product").inputValue() === "Dried mango" && await page.locator("#rq-quantity").inputValue() === "500", `${where}: reorder did not copy the requirement`);
      check(await page.locator(`input[name=invited][value="${SUP_A}"]`).isChecked(), `${where}: reorder did not invite the same supplier`);
      await page.locator("#rq-neededBy").fill(iso(20));
      await page.locator(".nd-fr-actions button", { hasText: "Post requirement" }).click();
      await page.waitForFunction(() => /^#\/requirements\/[0-9a-f-]{36}$/.test(location.hash));
      const post = sent.find((s) => s.path === "requirements" && s.method === "POST");
      check(post && post.reorderOf === OLD && post.visibility === "invited" && post.invited.join() === SUP_A, `${where}: reorder sent as ${JSON.stringify(post)}`);
      check(!errors.length, `${where}: script errors on reorder: ${errors.join(" | ")}`);
      await context.close();
    }

    // 4. Both lists.
    {
      const { page, context, errors } = await open(width, "/requirements");
      await page.waitForSelector(".nd-fb-list");
      check(await page.locator(".nd-fb-card").count() === 2, `${where}: buyer list should show 2 requirements`);
      check(await page.locator(".nd-fb-card a", { hasText: "Reorder" }).count() === 1, `${where}: the accepted requirement offers Reorder`);
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("nd_requirements_v1")));
      check(saved.open === 1 && saved.quotes === 3 && saved.awarded === 1, `${where}: buyer counts saved as ${JSON.stringify(saved)}`);
      await quality(page, `${where} buyer list`);
      await shoot(page, `mine-${width}`);
      await page.goto(`${site.origin}/#/supplier/requirements`);
      await page.waitForSelector(".nd-fb-card a[href$='" + OLD + "']");
      check(/New, no quote yet/.test(await page.locator(".nd-fb-list").innerText()) && /You were invited/.test(await page.locator(".nd-fb-list").innerText()), `${where}: supplier list labels`);
      const inbox = await page.evaluate(() => JSON.parse(localStorage.getItem("nd_requirements_inbox_v1")));
      check(inbox.waiting === 1, `${where}: supplier count saved as ${JSON.stringify(inbox)}`);
      await quality(page, `${where} supplier list`);
      await shoot(page, `for-me-${width}`);
      check(!errors.length, `${where}: script errors on lists: ${errors.join(" | ")}`);
      await context.close();
    }

    // 5. Supplier: send a quote (tiers pre-filled from the profile), then see the quote and the questions.
    {
      const sent = [];
      const { page, context, errors } = await open(width, `/requirements/${REQ}`, { sent, side: "supplier", quotes: [] });
      await page.waitForSelector("[data-nd-rq-quote]");
      check(await page.locator("#rqf-min-0").inputValue() === "100" && await page.locator("#rqf-price-1").inputValue() === "40", `${where}: quote tiers not pre-filled from the supplier profile`);
      check(!/Who can see it/.test(await page.locator(".nd-rq-summary").innerText()), `${where}: supplier sees who else can see it`);
      await quality(page, `${where} quote form`);
      await shoot(page, `quote-form-${width}`);
      await page.locator("#rqf-min-1").fill("500");
      await page.locator("#rqf-price-1").fill("41");
      await page.locator("#rqf-terms").fill("Delivered to Iloilo City");
      await page.locator("[data-nd-rq-quote] button[type=submit]").click();
      await page.waitForFunction(() => document.querySelectorAll("[data-nd-rq-detail]").length);
      await page.waitForTimeout(200);
      const q = sent.find((s) => s.path === "quotes" && s.method === "POST");
      check(q && q.requirementId === REQ && q.listingId === SUP_A && q.tiers[0].minQty === "100" && q.tiers[1].price === "41" && q.deliveryTerms === "Delivered to Iloilo City" && q.validUntil === iso(14), `${where}: quote sent as ${JSON.stringify(q)}`);
      check(!errors.length, `${where}: script errors on quote form: ${errors.join(" | ")}`);
      await context.close();

      const mine = [{ ...QUOTES[0], side: "supplier" }];
      const v = await open(width, `/requirements/${REQ}`, { side: "supplier", quotes: mine });
      await v.page.waitForSelector(".nd-rq-thread");
      check(/Your quote/.test(await v.page.locator(".nd-rq-main").innerText()) && /Yes, ₱2 more a pack/.test(await v.page.locator(".nd-rq-thread").innerText()), `${where}: supplier quote or thread missing`);
      await quality(v.page, `${where} supplier quote`);
      if ([360, 1024].includes(width)) await shoot(v.page, `supplier-quote-${width}`);
      check(!v.errors.length, `${where}: script errors on supplier quote: ${v.errors.join(" | ")}`);
      await v.context.close();
    }
  }

  // Next step: the journey rules read the counts the lists saved.
  {
    const { page, context } = await open(360, "/", { storage: { nd_requirements_v1: { open: 1, quotes: 2, awarded: 0 }, nd_requirements_inbox_v1: { waiting: 3 } } });
    const s = await page.evaluate(() => [window.NDJourney.decide("bulk", window.NDJourney.context()), window.NDJourney.decide("supplier", { ...window.NDJourney.context(), supStatus: "published" })]);
    check(s[0].href === "#/requirements" && s[0].stage === "Deal", `next step for a buyer with quotes is ${s[0].href}`);
    check(s[1].href === "#/supplier/requirements" && s[1].stage === "Connect", `next step for a supplier with matching requirements is ${s[1].href}`);
    await context.close();
  }
  // Not switched on yet: the form keeps the draft on the device.
  {
    const { page, context } = await open(360, "/requirements/new", { configured: false });
    await page.locator("#rq-product").fill("Kraft boxes");
    await page.locator("#rq-category").selectOption("retail");
    await page.locator("#rq-quantity").fill("1000");
    await page.locator("#rq-deliveryCode").selectOption("1300000000");
    await page.locator("#rq-neededBy").fill(iso(10));
    await page.locator(".nd-fr-actions button").click();
    await page.waitForSelector("[data-nd-rq-server] .nd-fr-note");
    check(/switched on/.test(await page.locator("[data-nd-rq-server]").innerText()), "not configured: no plain message");
    check((await page.evaluate(() => JSON.parse(localStorage.getItem("nd_requirement_draft_v1")))).product === "Kraft boxes", "not configured: draft not kept");
    await context.close();
  }
} finally {
  await browser.close();
  site.stop();
}

if (failures.length) {
  console.error(`requirements: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`requirements: all checks passed at ${WIDTHS.join(", ")}px`);
