// Supplier pages at 320, 360, 412, 600, 820, 1024 and 1440px: the capability profile form (FLAME PH pre-fill, price
// tiers, PSGC delivery areas, certificates shown as submitted), finding suppliers (bottom sheet filters on phones,
// list and detail from 600px), the profile with FLAME PH trust labels and its four actions, and the requests inbox.
// The server answers are faked here (the real ones are covered by tests/supplier-lib.mjs and the database tests).
// `--screens` saves screenshots to docs/screenshots/supplier/.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { isolate, launchBrowser, startSite } from "./helpers/server.mjs";

const WIDTHS = [320, 360, 412, 600, 820, 1024, 1440];
const screens = process.argv.includes("--screens");
const shotDir = "docs/screenshots/supplier";
if (screens) mkdirSync(shotDir, { recursive: true });
const member = { name: "Example Member", email: "member@example.com", badge: null };
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

const BUSINESS = { id: "biz-1", name: "Example Foods", sector: "Food processing", description: "Dried mango and banana chips.", city: "Iloilo City", province: "Iloilo", region: "Western Visayas", profileUrl: null };
const SUP_ID = "44444444-4444-4444-8444-444444444444";
const LISTING = {
  id: SUP_ID, title: "Example Real Foods: dried mango", summary: "Dried fruit made in Iloilo.", category: "food-and-beverage", area_name: "Western Visayas", area_level: null,
  organization_name: "Example Real Foods", published_at: "2026-12-18T00:00:00Z", mine: false,
  badge: { level: "Silver", verified: true, counted: 6, memberSince: "2025-03", accredited: true, partnerRoles: ["supplier"] },
  listing_supplier_capability: [{ capability_kind: "manufacturer", product_lines: ["Dried mango", "Mango puree"], min_order_qty: 100, min_order_unit: "packs",
    moq_price_tiers: [{ min_qty: 100, unit: "packs", unit_price_centavos: 4500 }, { min_qty: 500, unit: "packs", unit_price_centavos: 4000 }], capacity_band: "1k_10k", capacity_unit: "packs",
    lead_time_days: 7, delivery_psgc: ["0603000000"], delivery_nationwide: false, sample_policy: "free", sample_note: null,
    certifications: [{ kind: "fda_lto", ref: "LTO-3000000123456", label: null }], marketplaceph_url: "https://www.marketplaceph.com/store/example-real-foods" }],
};
const REQUESTS = [
  { id: "55555555-5555-4555-8555-555555555555", listing_id: SUP_ID, listing_title: "Example Real Foods: dried mango", kind: "quote", product: "Dried mango", quantity: 300, unit: "packs", needed_by: "2027-01-31", delivery_psgc: "0603000000", delivery_area: "Iloilo", message: "For our pasalubong shop.", contact_note: "Messenger: example.buyer", status: "open", reply: null, quoted_unit_price_centavos: null, quote_valid_until: null, replied_at: null, created_at: "2026-12-18T08:00:00Z" },
];
const SENT = [{ ...REQUESTS[0], status: "answered", reply: "₱44 a pack, delivered in 7 days.", quoted_unit_price_centavos: 4400, quote_valid_until: "2027-01-15", replied_at: "2026-12-19T01:00:00Z" }];

const site = await startSite(Number(process.env.SUPPLIER_TEST_PORT || 3261));
const browser = await launchBrowser();

async function open(width, hash, { signedIn = true, configured = true, sent = [], listings = [LISTING] } = {}) {
  const phone = width < 600;
  const context = await browser.newContext({ viewport: { width, height: phone ? 780 : 900 }, serviceWorkers: "block", hasTouch: width < 1024, isMobile: phone });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await isolate(page, { member: signedIn ? member : null });
  const reply = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/franchise/my-businesses", (r) => reply(r, { available: true, businesses: [BUSINESS] }));
  await page.route("**/api/supplier/profile", async (r) => {
    if (r.request().method() === "POST") {
      const body = JSON.parse(r.request().postData() || "{}");
      sent.push({ path: "profile", ...body });
      return reply(r, configured ? { configured: true, id: "66666666-6666-4666-8666-666666666666", status: body.action === "submit" ? "in_review" : "draft", missing: [] } : { configured: false });
    }
    return reply(r, { configured, listings: [] });
  });
  await page.route("**/api/supplier/browse**", (r) => reply(r, { configured, listings: configured ? listings : [] }));
  await page.route("**/api/supplier/requests**", async (r) => {
    const m = r.request().method();
    if (m !== "GET") {
      const body = JSON.parse(r.request().postData() || "{}");
      sent.push({ path: "requests", method: m, ...body });
      return m === "POST" ? reply(r, { configured: true, request: { id: "x", status: "open" } }, 201) : reply(r, { configured: true, request: { id: body.id, status: body.status } });
    }
    return reply(r, { configured: true, requests: r.request().url().includes("view=inbox") ? REQUESTS : SENT });
  });
  await page.goto(`${site.origin}/#${hash}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#main h1");
  if (signedIn) await page.waitForSelector(".nd-avatar");
  return { page, context, errors };
}

async function quality(page, where) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `${where}: page scrolls sideways by ${overflow}px`);
  const cut = await page.$$eval("#main *, dialog[open] *", (els) => els.filter((el) => el.offsetParent !== null && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.className || el.tagName).slice(0, 3));
  check(!cut.length, `${where}: cut off at the right edge: ${cut.join(", ")}`);
  const small = await page.$$eval("#main button, #main a.nd-fr-btn, #main a.nd-fr-link, #main a.nd-sp-tab, #main .nd-fr-field input, #main .nd-fr-field select, #main .nd-fr-check, dialog[open] button, dialog[open] input:not([type=checkbox]), dialog[open] select, dialog[open] .nd-fr-check, dialog[open] a.nd-fr-btn", (els) => els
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
    const phone = width < 600;

    // 1. The supplier's own profile: pre-fill from FLAME PH, tiers, areas, certificate, send for review.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/supplier", { sent });
      check((await page.locator("#main h1").first().innerText()).trim() === "Your supplier profile", `${where}: profile heading`);
      await page.waitForSelector("[data-nd-sp-flame-pick]");
      await quality(page, `${where} profile form`);
      await shoot(page, `profile-${width}`);
      await page.locator("[data-nd-sp-flame-pick]").first().click();
      check(await page.locator("#sp-businessName").inputValue() === "Example Foods", `${where}: FLAME PH business did not fill in the name`);
      check(await page.locator(".nd-sp-chips li", { hasText: "Iloilo" }).count() === 1, `${where}: FLAME PH province did not become a delivery area`);
      await page.locator("#sp-kind").selectOption("toll_manufacturer");
      await page.locator("#sp-products").fill("Dried mango, Banana chips");
      await page.locator("#sp-unit").fill("packs");
      await page.locator("#sp-minOrderQty").fill("100");
      await page.locator("[id='sp-tiers-0-minQty']").fill("100");
      await page.locator("[id='sp-tiers-0-price']").fill("45");
      await page.locator("[id='sp-tiers-1-minQty']").fill("500");
      await page.locator("[id='sp-tiers-1-price']").fill("40");
      await page.locator("#sp-capacity").selectOption("1k_10k");
      await page.locator("#sp-leadTimeDays").fill("7");
      await page.locator("#sp-area-pick").selectOption("0700000000");
      await page.locator("[data-nd-sp-add-area]").click();
      await page.locator("#sp-samplePolicy").selectOption("paid_credited");
      await page.locator("[data-nd-sp-add=certifications]").click();
      await page.locator("[id='sp-certifications-0-kind']").selectOption("fda_lto");
      await page.locator("[id='sp-certifications-0-ref']").fill("LTO-3000000123456");
      await page.locator("#sp-marketplaceUrl").fill("https://www.marketplaceph.com/store/example-foods");
      await page.waitForTimeout(400);
      check(/All 7 basics are done/.test(await page.locator("[data-nd-sp-check]").innerText()), `${where}: checklist not complete: ${await page.locator("[data-nd-sp-check]").innerText()}`);
      check(await page.locator(".nd-fr-actions button", { hasText: "Send for review" }).isVisible(), `${where}: no sticky "Send for review"`);
      await page.locator(".nd-sp-preview summary").click();
      check(/Submitted, not yet reviewed/.test(await page.locator(".nd-sp-preview").innerText()), `${where}: certificate not shown as submitted`);
      await quality(page, `${where} profile filled`);
      if ([360, 820, 1440].includes(width)) await shoot(page, `profile-filled-${width}`);
      await page.locator("[data-nd-sp-submit]").click();
      await page.waitForSelector("[data-nd-sp-server] .nd-fr-note-ok");
      const post = sent.find((s) => s.path === "profile" && s.action === "submit");
      check(post && post.draft.businessName === "Example Foods" && post.draft.business?.id === "biz-1", `${where}: submit did not send the FLAME PH business link`);
      check(post && post.draft.deliveryAreas.map((a) => a.code).join() === "0603000000,0700000000", `${where}: delivery areas sent as ${post && JSON.stringify(post.draft.deliveryAreas)}`);
      check(post && post.draft.tiers.length === 2 && post.draft.certifications[0].kind === "fda_lto" && !("status" in post.draft.certifications[0]), `${where}: tiers or certificate not sent as typed`);
      check(/In review/.test(await page.locator("[data-nd-sp-root]").innerText()), `${where}: status did not change to In review`);
      check(!errors.length, `${where}: script errors on profile: ${errors.join(" | ")}`);
      await context.close();
    }

    // 2. Find suppliers: real profile plus examples, filters, list and detail, trust labels, actions.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/suppliers?examples=1", { sent });
      await page.waitForSelector(".nd-fb-card");
      check(await page.locator(".nd-fb-card").count() === 4, `${where}: expected 4 suppliers (1 real, 3 examples)`);
      check(await page.locator(".nd-fb-card .nd-example-flag").count() === 3, `${where}: examples are not all marked`);
      await quality(page, `${where} find suppliers`);
      await shoot(page, `find-${width}`);
      const filters = width >= 1024 ? ".nd-fb-side" : "dialog[data-nd-sp-sheet]";
      if (width < 1024) {
        await page.locator("[data-nd-sp-open-filters]").click();
        await page.waitForSelector("dialog[data-nd-sp-sheet][open]");
        if (phone) {
          const box = await page.locator("dialog[data-nd-sp-sheet]").boundingBox();
          check(Math.abs(box.y + box.height - 780) <= 2, `${where}: filters are not a bottom sheet`);
        }
        await quality(page, `${where} filter sheet`);
        if (width === 360) await shoot(page, `filters-${width}`);
      } else check(await page.locator(".nd-fb-side").isVisible(), `${where}: expected side filters`);
      await page.locator(`${filters} select[name=area]`).selectOption("0603000000");
      await page.locator(`${filters} button[type=submit]`).click();
      await page.waitForFunction(() => location.hash.includes("area=0603000000") && document.querySelectorAll(".nd-fb-card").length === 3).catch(() => {});
      const names = await page.$$eval(".nd-fb-card-title", (els) => els.map((e) => e.textContent.trim()));
      check(names.join("|") === "Example Real Foods|Example Foods|Example Pack Supply", `${where}: Iloilo filter shows ${names.join("|")}`);

      await page.goto(`${site.origin}/#/suppliers?examples=1`);
      await page.waitForSelector(".nd-fb-card");
      await page.locator(".nd-fb-card-title a").first().click();
      if (phone) {
        await page.waitForFunction((id) => location.hash === `#/suppliers/${id}`, SUP_ID);
        await page.waitForSelector(".nd-sp-card");
        check(await page.locator(".nd-fr-actions button", { hasText: "Request a quote" }).isVisible(), `${where}: no sticky "Request a quote"`);
      } else {
        await page.waitForSelector(".nd-fb-detail .nd-sp-card");
        check(page.url().includes("#/suppliers?examples=1"), `${where}: list/detail changed the address`);
      }
      const detail = await page.locator(phone ? "[data-nd-sp-page]" : ".nd-fb-detail").innerText();
      for (const t of ["FLAME PH member since Mar 2025", "Business documents reviewed by FLAME PH", "6 completed transactions recorded on FLAME PH", "FLAME PH accredited partner", "Submitted, not yet reviewed", "₱45", "100 to 499 packs"]) check(detail.includes(t), `${where}: detail is missing "${t}"`);
      check(await page.locator('a[href="https://www.marketplaceph.com/store/example-real-foods"]:visible').count() === 1, `${where}: no MarketplacePH store link`);
      await quality(page, `${where} supplier detail`);
      await shoot(page, `detail-${width}`);

      // Request a quote.
      await page.locator("button[data-nd-sp-ask][data-kind=quote]:visible").first().click();
      await page.waitForSelector("dialog[data-nd-sp-dialog][open] form");
      await quality(page, `${where} quote form`);
      if ([360, 1024].includes(width)) await shoot(page, `quote-${width}`);
      await page.locator("#spAskQty").fill("300");
      await page.locator("#spAskArea").selectOption("0603000000");
      await page.locator("#spAskContact").fill("Messenger: example.buyer");
      await page.locator("[data-nd-sp-ask-form] button[type=submit]").click();
      await page.waitForSelector("dialog[data-nd-sp-dialog] .nd-fr-note-ok");
      const q = sent.find((s) => s.path === "requests" && s.method === "POST");
      check(q && q.listingId === SUP_ID && q.kind === "quote" && q.product === "Dried mango" && q.quantity === "300" && q.deliveryCode === "0603000000" && q.deliveryArea === "Iloilo", `${where}: quote request sent as ${JSON.stringify(q)}`);
      await page.keyboard.press("Escape");

      // Join a group order: opens flameph.org pre-filled.
      await page.locator("button[data-nd-sp-group]:visible").first().click();
      await page.waitForSelector("dialog[data-nd-sp-dialog][open] [data-nd-sp-group-form]");
      await page.locator("#spGroupProduct").selectOption("Mango puree");
      await page.locator("#spGroupQty").fill("25");
      const href = new URL(await page.locator("[data-nd-sp-group-link]").getAttribute("href"));
      check(href.origin + href.pathname === "https://www.flameph.org/group-order/new" && href.searchParams.get("title") === "Mango puree" && href.searchParams.get("quantity") === "25" && href.searchParams.get("min_quantity") === "100" && href.searchParams.get("unit") === "packs", `${where}: group order link is ${href}`);
      await quality(page, `${where} group order`);
      await page.keyboard.press("Escape");
      check(!errors.length, `${where}: script errors on find suppliers: ${errors.join(" | ")}`);
      await context.close();
    }

    // 3. An example supplier cannot receive requests; signed-out visitors are asked to sign in.
    if ([360, 1024].includes(width)) {
      const { page, context } = await open(width, "/suppliers/example-mango", { signedIn: false });
      await page.waitForSelector(".nd-sp-card");
      check((await page.locator("#main h1").innerText()).trim() === "Example Foods", `${where}: example detail heading`);
      check(!/FLAME PH member/.test(await page.locator("[data-nd-sp-page]").innerText()), `${where}: an example shows FLAME PH trust labels`);
      await page.locator("button[data-nd-sp-ask][data-kind=sample]:visible").first().click();
      check(/example, not a real supplier/i.test(await page.locator("dialog[data-nd-sp-dialog]").innerText()), `${where}: an example offered a real request form`);
      await page.keyboard.press("Escape");
      await page.goto(`${site.origin}/#/supplier`);
      await page.waitForSelector("[data-nd-sp-root]");
      check(/Sign in to fill in from FLAME PH/.test(await page.locator("#main").innerText()), `${where}: signed-out profile does not ask to sign in`);
      await context.close();
    }

    // 4. Requests inbox: the supplier answers; the buyer reads the answer.
    {
      const sent = [];
      const { page, context, errors } = await open(width, "/supplier/requests", { sent });
      await page.waitForSelector("[data-nd-sp-answer]");
      check(/Messenger: example\.buyer/.test(await page.locator("[data-nd-sp-requests]").innerText()), `${where}: supplier does not see how to reach the buyer`);
      check(await page.evaluate(() => JSON.parse(localStorage.getItem("nd_supplier_inbox_v1")).open) === 1, `${where}: open request count not kept for the next step`);
      await quality(page, `${where} inbox`);
      await shoot(page, `inbox-${width}`);
      await page.locator("[data-nd-sp-answer] textarea").fill("₱44 a pack, delivered in 7 days.");
      await page.locator("[data-nd-sp-answer] input[name=price]").fill("44");
      await page.locator("[data-nd-sp-answer] button[type=submit]").click();
      await page.waitForFunction(() => true);
      await page.waitForTimeout(300);
      const p = sent.find((s) => s.method === "PATCH");
      check(p && p.status === "answered" && p.price === "44" && /₱44/.test(p.reply), `${where}: answer sent as ${JSON.stringify(p)}`);
      await page.goto(`${site.origin}/#/supplier/requests?view=sent`);
      await page.waitForSelector(".nd-sp-reply");
      const t = await page.locator("[data-nd-sp-requests]").innerText();
      check(/₱44 a pack/.test(t) && /Answered/.test(t), `${where}: buyer does not see the answer`);
      await quality(page, `${where} sent requests`);
      if ([360, 1440].includes(width)) await shoot(page, `sent-${width}`);
      check(!errors.length, `${where}: script errors on requests: ${errors.join(" | ")}`);
      await context.close();
    }
  }

  // The next step for a supplier with open requests points to the inbox.
  {
    const { page, context } = await open(360, "/", { sent: [] });
    await page.evaluate(() => {
      localStorage.setItem("nd_member_profile_v1", JSON.stringify({ journey: "supplier", survey: { skippedAt: "2026-12-18T00:00:00Z" } }));
      localStorage.setItem("nd_supplier_inbox_v1", JSON.stringify({ open: 2 }));
      localStorage.setItem("nd_supplier_profile_v1", JSON.stringify({ status: "published", draft: { businessName: "Example Foods" } }));
    });
    const s = await page.evaluate(() => window.NDJourney.nextStep());
    check(s.href === "#/supplier/requests" && s.stage === "Connect", `next step for a supplier with open requests is ${s.href}`);
    await context.close();
  }
} finally {
  await browser.close();
  site.stop();
}

if (failures.length) {
  console.error(`supplier: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("supplier: all checks passed at 320, 360, 412, 600, 820, 1024 and 1440px");
