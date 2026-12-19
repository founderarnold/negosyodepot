// Business sale pages at 320, 360, 412, 600, 820, 1024 and 1440px: the seller's preparation checklist and anonymous
// teaser, buyers browsing teasers (filters in a bottom sheet below 1024px, list and detail from 600px), the in-app NDA
// before a deal room request, the seller approving buyers, and the deal room itself (checklist, documents, questions,
// offers, timeline). Server answers are faked. `--screens` saves screenshots to docs/screenshots/business-sale/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/business-sale";
if (screens) mkdirSync(shotDir, { recursive: true });
const member = { name: "Example Member", email: "member@example.com", badge: null };
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const LISTING = "66666666-6666-4666-8666-666666666666";
const ROOM = "77777777-7777-4777-8777-777777777777";
const ROOM2 = "88888888-8888-4888-8888-888888888888";
const id = (n) => `99999999-9999-4999-8999-${String(n).padStart(12, "0")}`;
const REAL = { id: LISTING, title: "Test bakery near a school", summary: "Test data for the automated check.", category: "food-and-beverage", area_name: "Iloilo City, Iloilo",
  listing_business_for_sale: { industry: "Bakery", monthly_sales_band: "200k_500k", years_operating: 6, employees_band: "5-9", reason_category: "retiring", included_assets: ["Equipment and tools", "Training from the owner"], asking_price_min_centavos: 100000000, asking_price_max_centavos: 150000000 } };
const NDA = { version: "nd-nda-2026-12-v1", title: "Confidentiality promise for a business sale", body: "By asking for this deal room, I promise the seller that:\n1. I will use what I see only to decide.\n2. I will not share it." };
const listingRef = { id: LISTING, title: REAL.title, category: "food-and-beverage", area_name: "Iloilo City, Iloilo", listing_type: "business_for_sale", status: "published" };
const ROOMS = [
  { id: ROOM2, listing_id: LISTING, status: "requested", side: "seller", intro: "I run two bakeries and want a third one in Iloilo.", budget_band: "1m_3m", timeline: "3_months", nda_version: NDA.version, nda_accepted_at: "2026-12-18T08:00:00Z", created_at: "2026-12-18T08:00:00Z", listing: listingRef },
  { id: ROOM, listing_id: LISTING, status: "approved", side: "seller", intro: "Looking for a bakery to buy with my sister.", budget_band: "500k_1m", timeline: "now", nda_version: NDA.version, nda_accepted_at: "2026-12-17T08:00:00Z", created_at: "2026-12-17T08:00:00Z", listing: listingRef },
];
const item = (n, stage, title, seller, buyer) => ({ id: id(n), stage, title, sort_order: n * 10, added_by: null, seller_done_at: seller ? "2026-12-18T09:00:00Z" : null, buyer_done_at: buyer ? "2026-12-18T10:00:00Z" : null });
const roomData = (side) => ({
  configured: true,
  room: { ...ROOMS[1], side },
  items: [item(1, "records", "Business registration (DTI or SEC) and mayor's permit", true, true), item(2, "records", "12 months of sales and expense records", true, false), item(3, "visit", "Site visit and equipment check", false, false), item(4, "agreement", "Sale agreement reviewed by each side's own lawyer", false, false)],
  documents: [{ id: id(20), title: "Sales 2025 by month", category: "sales_records", mime_type: "application/pdf", size_bytes: 230000, shared_by: "seller", withdrawn_at: null, created_at: "2026-12-18T09:00:00Z" },
    { id: id(21), title: "Old price list", category: "other", mime_type: "image/png", size_bytes: 90000, shared_by: "seller", withdrawn_at: "2026-12-18T11:00:00Z", created_at: "2026-12-18T09:30:00Z" }],
  messages: [{ id: id(30), side: "buyer", kind: "question", reply_to: null, body: "How many regular customers buy every morning?", created_at: "2026-12-18T10:00:00Z" }],
  offers: [{ id: id(40), side: "buyer", amount_centavos: 120000000, terms: "Half on signing, half on handover, with 2 weeks of training.", valid_until: "2027-01-15", status: "open", response_note: null, responded_at: null, created_at: "2026-12-18T12:00:00Z" }],
  events: [{ id: 5, kind: "offer_made", by_side: "buyer", detail: "₱1,200,000", at: "2026-12-18T12:00:00Z" }, { id: 4, kind: "question", by_side: "buyer", detail: "How many regular customers buy every morning?", at: "2026-12-18T10:00:00Z" }, { id: 3, kind: "document_added", by_side: "seller", detail: "Sales 2025 by month", at: "2026-12-18T09:00:00Z" }, { id: 2, kind: "approved", by_side: "seller", detail: null, at: "2026-12-17T09:00:00Z" }, { id: 1, kind: "requested", by_side: "buyer", detail: "Accepted NDA nd-nda-2026-12-v1", at: "2026-12-17T08:00:00Z" }],
});

const site = await startSite(Number(process.env.SALE_TEST_PORT || 3271));
const browser = await launchBrowser();
const json = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function open(width, hash, { signedIn = false, rows = null, sent = [], side = "seller", storage = {} } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: width < 600 });
  await context.route(/^https:\/\/example\.supabase\.co\//, (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "file" }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member: signedIn ? member : null });
  await page.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
  const db = rows !== null;
  await page.route("**/api/sale/browse", (r) => json(r, db ? { configured: true, listings: rows } : { configured: false }));
  await page.route("**/api/sale/services", (r) => json(r, { configured: true, services: [] }));
  await page.route("**/api/sale/nda", (r) => json(r, { configured: true, nda: NDA }));
  await page.route("**/api/sale/listings", (r) => {
    if (r.request().method() === "POST") { sent.push({ to: "listings", ...JSON.parse(r.request().postData() || "{}") }); return json(r, { configured: true, id: LISTING, status: "in_review", missing: [] }); }
    return json(r, { configured: true, listings: [] });
  });
  await page.route("**/api/sale/rooms", (r) => {
    const m = r.request().method();
    if (m === "POST") { sent.push({ to: "request", ...JSON.parse(r.request().postData() || "{}") }); return json(r, { configured: true, room: { id: ROOM2, status: "requested" } }, 201); }
    if (m === "PATCH") { sent.push({ to: "decide", ...JSON.parse(r.request().postData() || "{}") }); return json(r, { configured: true, room: { id: ROOM2, status: "approved" } }); }
    return json(r, { configured: true, rooms: ROOMS });
  });
  await page.route(/\/api\/sale\/rooms\/[0-9a-f-]{36}(\?.*)?$/, (r) => {
    if (r.request().method() === "POST") { sent.push({ to: "room", ...JSON.parse(r.request().postData() || "{}") }); return json(r, { configured: true, ok: true, result: null }); }
    return json(r, roomData(side));
  });
  await page.route(/\/api\/sale\/rooms\/[0-9a-f-]{36}\/documents/, (r) => { sent.push({ to: "document", url: r.request().url() }); return json(r, { configured: true, url: "https://example.supabase.co/storage/v1/object/sign/deal-documents/x.pdf?token=t", expiresInSeconds: 600 }); });
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  if (signedIn) await page.waitForSelector(".nd-avatar");
  return { page, context, errors };
}

async function quality(page, where) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);
  const cut = await page.$$eval("#main *", (els) => els.filter((el) => el.offsetParent !== null && !el.closest(".nd-sl-tabs, .nd-fr-steps") && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.className || el.tagName).slice(0, 3));
  check(!cut.length, `${where}: cut off at the right edge: ${cut.join(", ")}`);
  const small = await page.$$eval("#main button, #main a.nd-fr-btn, #main a.nd-fr-link, #main .nd-fb-card-title a, #main .nd-fr-field input, #main .nd-fr-field select, #main .nd-fr-check, #main .nd-sl-add summary, dialog[open] button, dialog[open] .nd-fr-check", (els) => els
    .filter((el) => el.offsetParent !== null).map((el) => { const r = el.getBoundingClientRect(); return { h: r.height, w: r.width, t: (el.textContent || el.name || "").trim().slice(0, 30) }; })
    .filter((r) => r.h < 44 || r.w < 44));
  check(!small.length, `${where}: touch targets under 44px: ${JSON.stringify(small.slice(0, 4))}`);
  // Sticky bars cover whatever is scrolled under them, which axe reports as small targets: check from the top.
  if (!(await page.locator("dialog[open]").count())) await page.evaluate(() => window.scrollTo(0, 0));
  const axe = await new AxeBuilder({ page }).include("#main").withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact));
  check(!bad.length, `${where}: accessibility: ${bad.map((v) => `${v.id} (${v.nodes.length}: ${v.nodes[0].target.join(" ")})`).join(", ")}`);
}
const shoot = async (page, name, full = false) => { if (screens) await page.screenshot({ path: `${shotDir}/${name}.jpg`, type: "jpeg", quality: 70, fullPage: full }); };
const titles = (page) => page.$$eval(".nd-fb-card-title", (h) => h.map((x) => x.textContent.trim()));
const sticky = async (page, text) => {
  const b = page.locator(".nd-fr-actions .nd-fr-btn", { hasText: text }).first();
  if (!(await b.isVisible())) return false;
  const box = await b.boundingBox();
  return box.y + box.height <= (await page.evaluate(() => innerHeight)) + 1;
};

try {
  for (const width of WIDTHS) {
    const where = `${width}px`;
    const phone = width < 600;
    const sheet = width < 1024;

    // 1. Seller: preparation checklist, then the anonymous teaser.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/sell", { signedIn: true, sent, rows: [] });
      check((await page.locator("#main h1").innerText()).trim() === "Get your business ready to sell", `${where}: /sell heading`);
      check(await page.locator(".nd-sl-prep-item").count() === 10, `${where}: checklist does not have 10 items`);
      await page.locator('.nd-sl-prep input[name="records"]').check();
      await page.locator('.nd-sl-prep input[name="permits"]').check();
      check((await page.locator("[data-nd-sl-progress]").innerText()).startsWith("2 of 10"), `${where}: progress not updated`);
      check((await page.evaluate(() => JSON.parse(localStorage.getItem("nd_sale_prep_v1")))).records === true, `${where}: ticks not kept on the device`);
      await page.waitForSelector(".nd-sl-help >> text=No bookkeeping");
      check(await sticky(page, "Write my anonymous teaser"), `${where}: no sticky "Write my anonymous teaser"`);
      await quality(page, `${where} prep`);
      if ([360, 820, 1440].includes(width)) await shoot(page, `sell-checklist-${width}`);

      await page.locator(".nd-fr-actions a", { hasText: "Write my anonymous teaser" }).click();
      await page.waitForSelector("[data-nd-sl-form]");
      await page.locator("#sl-industry").fill("Bakery");
      await page.locator("#sl-category").selectOption("food-and-beverage");
      await page.locator("#sl-areaName").fill("Iloilo City, Iloilo");
      await page.locator("#sl-yearsOperating").fill("6");
      await page.locator("#sl-employeesBand").selectOption("5-9");
      await page.evaluate(() => window.scrollTo(0, 0));
      await quality(page, `${where} teaser step 1`);
      if ([360, 820].includes(width)) await shoot(page, `teaser-step1-${width}`);
      await page.locator("[data-nd-sl-form] button[type=submit]").click();
      await page.locator("#sl-salesBand").selectOption("200k_500k");
      await page.locator("[data-nd-sl-form] button[type=submit]").click();
      await page.locator("#sl-reason").selectOption("retiring");
      await page.locator('input[name="included"][value="Equipment and tools"]').check();
      await page.locator("#sl-includedOther").fill("Delivery motorbike");
      await page.locator("[data-nd-sl-form] button[type=submit]").click();
      await page.locator("#sl-title").fill("Busy bakery near a school");
      await page.locator("#sl-summary").fill("Call 0917 123 4567 to visit.");
      await page.waitForSelector("[data-nd-sl-reveal] >> text=a phone number");
      await page.locator("#sl-summary").fill("Pandesal and cakes, busy mornings, loyal customers.");
      await page.waitForFunction(() => !document.querySelector("[data-nd-sl-reveal]").textContent.trim());
      await page.locator("[data-nd-sl-form] button[type=submit]").click();
      await page.waitForSelector(".nd-sl-card");
      const preview = await page.locator(".nd-sl-card").innerText();
      check(/Bakery/.test(preview) && /Retiring/.test(preview) && /Delivery motorbike/.test(preview) && /Talked about in the deal room/.test(preview), `${where}: teaser preview incomplete`);
      check(await page.locator("text=Your teaser is complete").isVisible(), `${where}: complete teaser not recognised`);
      await quality(page, `${where} teaser review`);
      if ([360, 820, 1440].includes(width)) await shoot(page, `teaser-review-${width}`);
      await page.locator("[data-nd-sl-submit]").click();
      await page.waitForSelector("text=Sent for review.");
      const t = sent.find((s) => s.to === "listings");
      check(t?.action === "submit" && t.draft.industry === "Bakery" && t.draft.salesBand === "200k_500k" && !("business" in t.draft), `${where}: teaser sent ${JSON.stringify(t)}`);
      check(!errors.length, `${where} seller: ${errors.join(" | ")}`);
      await context.close();
    }

    // 2. Buyer: browse teasers, filters, list/detail, and the NDA before a request.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/buy-business", { signedIn: true, sent, rows: [] });
      await page.waitForSelector("text=No businesses for sale yet");
      await page.locator("a", { hasText: "Show examples" }).click();
      await page.waitForSelector(".nd-fb-card");
      check(await page.locator(".nd-fb-card").count() === 3 && await page.locator(".nd-fb-card .nd-example-flag").count() === 3, `${where}: examples not all marked`);
      await quality(page, `${where} browse`);
      if ([360, 600, 820, 1024, 1440].includes(width)) await shoot(page, `browse-${width}`);
      const filters = sheet ? "dialog[data-nd-sl-sheet]" : ".nd-fb-side";
      if (sheet) {
        await page.locator("[data-nd-sl-open-filters]").click();
        await page.waitForSelector("dialog[data-nd-sl-sheet][open]");
        if (phone) { const box = await page.locator("dialog[data-nd-sl-sheet]").boundingBox(); check(Math.abs(box.y + box.height - 780) <= 2, `${where}: filters are not a bottom sheet`); }
        await quality(page, `${where} filter sheet`);
      } else check(await page.locator(".nd-fb-side").isVisible() && !(await page.locator("[data-nd-sl-open-filters]").isVisible()), `${where}: expected side filters`);
      await page.locator(`${filters} select[name=years]`).selectOption("5");
      await page.locator(`${filters} button[type=submit]`).click();
      await page.waitForFunction(() => location.hash.includes("years=5") && document.querySelectorAll(".nd-fb-card").length === 2);
      check((await titles(page)).join("|") === "Example bakery near a school|Example sari-sari store with loading station", `${where}: years filter shows ${(await titles(page)).join("|")}`);
      await page.goto(`${site.origin}/#/buy-business?max=500000&examples=1`);
      await page.waitForSelector(".nd-fb-card");
      check((await titles(page)).join("|") === "Example laundry shop pasalo|Example sari-sari store with loading station", `${where}: price filter keeps unpriced teasers: ${(await titles(page)).join("|")}`);

      await page.goto(`${site.origin}/#/buy-business?examples=1`);
      await page.waitForSelector(".nd-fb-card");
      await page.locator(".nd-fb-card-title a").first().click();
      if (phone) {
        await page.waitForFunction(() => location.hash.startsWith("#/buy-business/example-bakery"));
        await page.waitForSelector(".nd-sl-card");
        check(await sticky(page, "Request the deal room"), `${where}: no sticky "Request the deal room"`);
        await quality(page, `${where} teaser page`);
        if (width === 360) await shoot(page, `teaser-page-${width}`);
      } else {
        await page.waitForSelector(".nd-fb-detail .nd-sl-card");
        check(page.url().includes("#/buy-business?examples=1"), `${where}: list/detail changed the address`);
        await quality(page, `${where} detail pane`);
        if ([600, 820, 1440].includes(width)) await shoot(page, `detail-pane-${width}`);
      }
      await page.locator('[data-nd-sl-save="example-bakery"]:visible').first().click();
      check(await page.locator('[data-nd-sl-save="example-bakery"]:visible').first().getAttribute("aria-pressed") === "true", `${where}: save did not toggle`);
      check((await page.evaluate(() => JSON.parse(localStorage.getItem("nd_sale_saved")))).join() === "example-bakery", `${where}: saved list not kept`);
      await page.locator("button[data-nd-sl-ask]:visible").first().click();
      await page.waitForSelector("dialog[data-nd-sl-nda][open]");
      check(/example, not a real offer/i.test(await page.locator("dialog[data-nd-sl-nda]").innerText()), `${where}: an example offered a real deal room request`);
      await page.keyboard.press("Escape");

      // A real teaser: the NDA must be accepted, then the request is sent.
      await page.unroute("**/api/sale/browse");
      await page.route("**/api/sale/browse", (r) => json(r, { configured: true, listings: [REAL] }));
      await page.goto(`${site.origin}/#/buy-business/${LISTING}`);
      await page.reload();
      await page.waitForSelector(".nd-sl-card");
      check((await page.locator("#main h1").innerText()).trim() === REAL.title, `${where}: teaser heading`);
      check(await page.locator(".nd-sl-trust").isVisible(), `${where}: plain-words trust lines missing`);
      await page.locator(".nd-fr-actions button[data-nd-sl-ask]").click();
      await page.waitForSelector("dialog[data-nd-sl-nda][open] form");
      check(/will not share/.test(await page.locator(".nd-sl-nda-text").innerText()), `${where}: NDA text not shown`);
      await page.locator("#slIntro").fill("I run two bakeries and want a third one in Iloilo.");
      await page.locator("#slBudget").selectOption("1m_3m");
      await page.locator("dialog[data-nd-sl-nda] button[type=submit]").click();
      await page.waitForSelector("[data-nd-sl-nda-msg] >> text=accept the confidentiality promise");
      check(!sent.some((s) => s.to === "request"), `${where}: a request was sent without the NDA`);
      await page.locator(".nd-sl-accept input").check();
      await quality(page, `${where} NDA`);
      if ([360, 820, 1440].includes(width)) await shoot(page, `nda-${width}`);
      await page.locator("dialog[data-nd-sl-nda] button[type=submit]").click();
      await page.waitForSelector("dialog[data-nd-sl-nda] >> text=Sent.");
      const q = sent.find((s) => s.to === "request");
      check(q?.listingId === LISTING && q.ndaAccepted === true && q.ndaVersion === NDA.version && q.budget === "1m_3m", `${where}: request sent ${JSON.stringify(q)}`);
      check(!errors.length, `${where} buyer: ${errors.join(" | ")}`);
      await context.close();
    }

    // 3. Seller approves a buyer.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/deal-rooms", { signedIn: true, sent, rows: [] });
      await page.waitForSelector(".nd-sl-request");
      check(/1 waiting/.test(await page.locator("#slSeller").innerText()), `${where}: waiting count missing`);
      const first = page.locator(".nd-sl-request").first();
      check(/I run two bakeries/.test(await first.innerText()) && /₱1 million to ₱3 million/.test(await first.innerText()), `${where}: request does not show intro and budget`);
      await quality(page, `${where} requests`);
      if ([360, 820, 1440].includes(width)) await shoot(page, `requests-${width}`);
      await first.locator("textarea").fill("Welcome. The records are inside.");
      await first.locator("button", { hasText: "Approve" }).click();
      await page.waitForFunction(() => true);
      await page.waitForTimeout(150);
      const d = sent.find((s) => s.to === "decide");
      check(d?.id === ROOM2 && d.decision === "approved" && d.note === "Welcome. The records are inside.", `${where}: decision sent ${JSON.stringify(d)}`);
      check((await page.evaluate(() => JSON.parse(localStorage.getItem("nd_sale_rooms_v1")))).sellerWaiting === 1, `${where}: room counts not kept for "Your next step"`);
      check(!errors.length, `${where} requests: ${errors.join(" | ")}`);
      await context.close();
    }

    // 4. The deal room.
    for (const side of width === 360 || width === 1440 ? ["seller", "buyer"] : ["buyer"]) {
      const sent = [];
      const { page, context, errors } = await open(width, `/deal-room/${ROOM}`, { signedIn: true, sent, side, rows: [] });
      await page.waitForSelector(".nd-sl-room");
      check((await page.locator("#main h1").innerText()).trim() === "Deal room" && (await page.locator("[data-nd-sl-room-lead]").innerText()).includes(REAL.title), `${where} ${side}: room heading`);
      check(await page.locator('#main [aria-label="Your next step"]').count() === 1 && !(await page.locator('.nd-context [aria-label="Your next step"]').count()), `${where} ${side}: expected exactly one "Your next step" card, for this room`);
      const next = await page.locator(".nd-sl-next h2").innerText();
      check(side === "seller" ? /Reply to the buyer's offer/.test(next) : /Tick|Check the records/.test(next), `${where} ${side}: next step is "${next}"`);
      const tabs = await page.$$eval('.nd-sl-tabs [role="tab"]', (t) => t.map((x) => x.textContent.trim().split(" ")[0]));
      check(tabs.join(",") === "Checklist,Documents,Questions,Offers,Timeline", `${where}: tabs ${tabs}`);
      // Layout: tabs above the panel on phones, beside it from 600px, plus the context panel from 1024px.
      const tb = await page.locator(".nd-sl-tabs").boundingBox();
      const pb = await page.locator(".nd-sl-panel").boundingBox();
      const cb = await page.locator(".nd-sl-context").boundingBox();
      if (phone || width >= 1024) check(tb.y + tb.height <= pb.y + 1, `${where}: tabs are not above the panel`);
      else check(tb.x + tb.width <= pb.x + 1, `${where}: tabs are not beside the panel`);
      if (width >= 1024) check(cb.x >= pb.x + pb.width - 1 && await page.locator(".nd-sl-side-timeline").isVisible(), `${where}: context panel not on the right`);
      else check(!(await page.locator(".nd-sl-side-timeline").isVisible()), `${where}: side timeline showing below 1024px`);
      await quality(page, `${where} ${side} checklist`);
      if (side === "buyer" || width === 360) await shoot(page, `room-${side}-checklist-${width}`);

      if (side === "seller") await page.locator('[data-nd-sl-tick]').nth(1).uncheck(); else await page.locator('[data-nd-sl-tick]').nth(1).check();
      await page.waitForTimeout(150);
      const tick = sent.find((s) => s.to === "room" && s.action === "tick");
      check(tick?.item === id(2) && tick.done === (side === "buyer"), `${where} ${side}: tick sent ${JSON.stringify(tick)}`);

      await page.locator('[role="tab"][data-nd-sl-tab="documents"]').click();
      await page.waitForSelector(".nd-sl-doc");
      check(await page.locator(".nd-sl-doc.is-withdrawn").count() === 1 && !(await page.locator(".nd-sl-doc.is-withdrawn button").count()), `${where}: withdrawn file can still be opened`);
      check(await sticky(page, "Share this document"), `${where}: no sticky "Share this document"`);
      await quality(page, `${where} ${side} documents`);
      if (side === "buyer") await shoot(page, `room-documents-${width}`);
      const popup = context.waitForEvent("page").catch(() => null);
      await page.locator("[data-nd-sl-open-doc]").first().click();
      await page.waitForTimeout(200);
      check(sent.some((s) => s.to === "document" && s.url.includes(`doc=${id(20)}`)), `${where}: open did not ask for a signed link`);
      const pop = await popup; if (pop) await pop.close().catch(() => {});

      await page.locator('[role="tab"][data-nd-sl-tab="questions"]').click();
      await page.waitForSelector(".nd-sl-qa");
      check(side === "seller" ? await page.locator(".nd-sl-qa summary").isVisible() : !(await page.locator(".nd-sl-qa summary").count()), `${where} ${side}: answer button shown to the wrong side`);
      await page.locator("#slQ").fill("Which months are slowest?");
      await page.locator(".nd-fr-actions button", { hasText: "Send question" }).click();
      await page.waitForTimeout(150);
      check(sent.some((s) => s.action === "message" && s.body === "Which months are slowest?"), `${where}: question not sent`);
      await quality(page, `${where} ${side} questions`);

      await page.locator('[role="tab"][data-nd-sl-tab="offers"]').click();
      await page.waitForSelector(".nd-sl-offer");
      if (side === "seller") {
        await page.locator(".nd-sl-offer button", { hasText: "Accept in principle" }).click();
        await page.waitForTimeout(150);
        check(sent.some((s) => s.action === "respond" && s.response === "accepted" && s.offer === id(40)), `${where}: accept not sent`);
      } else check(await page.locator(".nd-sl-offer button", { hasText: "Withdraw my offer" }).isVisible() && !(await page.locator(".nd-sl-offer button", { hasText: "Accept" }).count()), `${where}: buyer can accept their own offer`);
      check(/not a contract/.test(await page.locator(".nd-sl-panel").innerText()), `${where}: offers miss the "not a contract" note`);
      await quality(page, `${where} ${side} offers`);
      if (side === "buyer") await shoot(page, `room-offers-${width}`);

      await page.locator('[role="tab"][data-nd-sl-tab="timeline"]').focus();
      await page.keyboard.press("ArrowLeft");
      check(await page.evaluate(() => document.activeElement?.dataset.ndSlTab) === "offers", `${where}: arrow keys do not move between tabs`);
      check(!errors.length, `${where} room ${side}: ${errors.join(" | ")}`);
      await context.close();
    }
  }

  // Signed out: asking for a deal room explains sign-in instead of sending.
  {
    const { page, context } = await open(360, `/buy-business/${LISTING}`, { rows: [REAL] });
    await page.waitForSelector(".nd-sl-card");
    await page.locator(".nd-fr-actions button[data-nd-sl-ask]").click();
    await page.waitForSelector("dialog[data-nd-sl-nda] >> text=Sign in to ask for the deal room");
    await context.close();
  }
  // Database off: honest messages, nothing made up.
  {
    const { page, context } = await open(412, "/buy-business");
    await page.waitForSelector("text=open when NegosyoDepot's database is switched on");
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
console.log(`Business sale checks passed: checklist, teaser, browse, NDA request, approvals and deal room at ${WIDTHS.join(", ")}px.`);
